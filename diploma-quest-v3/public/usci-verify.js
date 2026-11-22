// Deterministic verification and integrity checks for USCI schedule snapshots.

export function normalizePortalSummary(s) {
  if (!s || typeof s !== 'object') return null;
  const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const earnedCredits = num(s.earnedCredits);
  const totalCredits = num(s.totalCredits);
  const percentComplete = num(s.percentComplete);
  const cumulativeGrade = num(s.cumulativeGrade);
  const gpa = num(s.gpa);
  if (earnedCredits === null && totalCredits === null && percentComplete === null && cumulativeGrade === null && gpa === null) return null;
  return { earnedCredits, totalCredits, percentComplete, cumulativeGrade, gpa };
}

export function gradeToGpa(grade) {
  if (grade === null || grade === undefined || Number.isNaN(grade)) return 0.0;
  if (grade >= 89.5) return 4.0;
  if (grade >= 79.5) return 3.0;
  if (grade >= 69.5) return 2.0;
  if (grade >= 59.5) return 1.0;
  return 0.0;
}

export function computeProgressSummary(courses) {
  if (!Array.isArray(courses)) return null;
  const completed = courses.filter(c => c.completed !== '-' && c.canceled === '-');
  const active = courses.filter(c => c.started !== '-' && c.completed === '-' && c.canceled === '-');
  const upcoming = courses.filter(c => c.started === '-' && c.completed === '-' && c.canceled === '-');
  const canceled = courses.filter(c => c.canceled !== '-');

  // Standard USCI semester course is 0.5 credits unless specified otherwise.
  // In the USCI course schedule table, each row represents a semester module part
  // (e.g. HS002-1, EL001-1, EL001-2) worth 0.5 credits, summing to the 24-credit requirement.
  const earnedCredits = Number(completed.reduce((sum, c) => sum + (c.credits || 0.5), 0).toFixed(2));
  const totalCredits = 24;
  const percentComplete = Number(((earnedCredits / totalCredits) * 100).toFixed(1));

  const gradedCompleted = completed.filter(c => c.grade !== null);
  const cumulativeGrade = gradedCompleted.length
    ? Number((gradedCompleted.reduce((sum, c) => sum + c.grade, 0) / gradedCompleted.length).toFixed(1))
    : null;

  const gpa = gradedCompleted.length
    ? Number((gradedCompleted.reduce((sum, c) => sum + gradeToGpa(c.grade), 0) / gradedCompleted.length).toFixed(2))
    : null;

  return {
    totalCourses: courses.length,
    completedCourses: completed.length,
    activeCourses: active.length,
    upcomingCourses: upcoming.length,
    canceledCourses: canceled.length,
    earnedCredits,
    totalCredits,
    percentComplete,
    cumulativeGrade,
    gpa,
    activeCourseDetails: active.map(c => ({
      code: c.code,
      title: c.title,
      submitted: c.submitted,
      total: c.total,
      grade: c.grade,
    })),
  };
}

export function checkScheduleIntegrity({
  currentCourses,
  previousCourses = null,
  summary = null,
  evidenceHash = null,
  priorSnapshots = [],
}) {
  const passed = [];
  const warnings = [];
  const failures = [];

  if (!Array.isArray(currentCourses) || !currentCourses.length || currentCourses.length > 150) {
    failures.push('invalid_schedule_size: Schedule must contain between 1 and 150 course rows');
    return {
      proof_score: 0,
      verification_status: 'flagged',
      integrity_checks: { passed, warnings, failures, summary: null },
      summary: null,
    };
  }

  const computed = computeProgressSummary(currentCourses);
  const normSummary = normalizePortalSummary(summary);

  // 1. Course row internal consistency
  let courseRowsConsistent = true;
  for (const c of currentCourses) {
    if (c.submitted < 0 || c.total < 0 || c.submitted > c.total) {
      failures.push(`invalid_submissions: Course ${c.code} (${c.title}) has invalid submissions (${c.submitted} of ${c.total})`);
      courseRowsConsistent = false;
    }
    const isCompleted = c.completed !== '-' && c.canceled === '-';
    if (isCompleted) {
      if (c.submitted < c.total) {
        failures.push(`incomplete_completed_submissions: Completed course ${c.code} (${c.title}) has incomplete graded submissions (${c.submitted} of ${c.total})`);
        courseRowsConsistent = false;
      }
      if (c.grade === null) {
        failures.push(`missing_completed_grade: Completed course ${c.code} (${c.title}) is missing a final grade`);
        courseRowsConsistent = false;
      }
    }
  }
  if (courseRowsConsistent) {
    passed.push(`course_totals: All ${currentCourses.length} course rows have valid submission counts and completion states`);
  }

  // 2. Math consistency against summary header (if provided)
  if (normSummary) {
    if (normSummary.earnedCredits !== null && normSummary.earnedCredits !== undefined) {
      if (Math.abs(computed.earnedCredits - normSummary.earnedCredits) > 0.05) {
        failures.push(`math_credits_mismatch: Earned credits mismatch: computed ${computed.earnedCredits} vs summary ${normSummary.earnedCredits}`);
      } else {
        passed.push(`math_credits_match: Earned credits (${computed.earnedCredits}) match summary header (${normSummary.earnedCredits})`);
      }
    }
    if (normSummary.totalCredits !== null && normSummary.totalCredits !== undefined) {
      if (normSummary.totalCredits !== 24) {
        warnings.push(`math_total_credits_warning: Summary total credits is ${normSummary.totalCredits} (expected 24)`);
      } else {
        passed.push(`math_total_credits_match: Total curriculum requirement matches 24 credits`);
      }
    }
    if (normSummary.percentComplete !== null && normSummary.percentComplete !== undefined) {
      if (Math.abs(computed.percentComplete - normSummary.percentComplete) > 2.0) {
        failures.push(`math_percent_mismatch: Completion percentage mismatch: computed ${computed.percentComplete}% vs summary ${normSummary.percentComplete}%`);
      } else {
        passed.push(`math_percent_match: Completion percentage (${computed.percentComplete}%) matches summary within tolerance (${normSummary.percentComplete}%)`);
      }
    }
    if (normSummary.cumulativeGrade !== null && normSummary.cumulativeGrade !== undefined && computed.cumulativeGrade !== null) {
      if (Math.abs(computed.cumulativeGrade - normSummary.cumulativeGrade) > 1.5) {
        failures.push(`math_grade_mismatch: Cumulative grade mismatch: computed ${computed.cumulativeGrade}% vs summary ${normSummary.cumulativeGrade}%`);
      } else {
        passed.push(`math_grade_match: Cumulative grade (${computed.cumulativeGrade}%) matches summary within tolerance (${normSummary.cumulativeGrade}%)`);
      }
    }
    if (normSummary.gpa !== null && normSummary.gpa !== undefined && computed.gpa !== null) {
      if (Math.abs(computed.gpa - normSummary.gpa) > 0.25) {
        failures.push(`math_gpa_mismatch: GPA mismatch: computed ${computed.gpa} vs summary ${normSummary.gpa}`);
      } else {
        passed.push(`math_gpa_match: Cumulative GPA (${computed.gpa}) matches completed course grades within tolerance (${normSummary.gpa})`);
      }
    }
  }

  // 3. Monotonicity & delta checks vs previous snapshot
  if (Array.isArray(previousCourses) && previousCourses.length) {
    const prevComputed = computeProgressSummary(previousCourses);

    // Monotonicity: credits and courses must not regress
    if (computed.earnedCredits < prevComputed.earnedCredits) {
      failures.push(`monotonicity_credit_regression: Earned credits regressed from ${prevComputed.earnedCredits} to ${computed.earnedCredits}`);
    } else if (computed.completedCourses < prevComputed.completedCourses) {
      failures.push(`monotonicity_course_regression: Completed course count regressed from ${prevComputed.completedCourses} to ${computed.completedCourses}`);
    } else {
      passed.push(`monotonicity_credits: Earned credits (${computed.earnedCredits}) and completed courses (${computed.completedCourses}) maintained or progressed`);
    }

    // Specific course regressions
    for (const prevCourse of previousCourses) {
      if (prevCourse.completed !== '-' && prevCourse.canceled === '-') {
        const cur = currentCourses.find(c => c.code === prevCourse.code);
        if (!cur || cur.completed === '-' || cur.canceled !== '-') {
          failures.push(`monotonicity_course_lost: Previously completed course ${prevCourse.code} (${prevCourse.title}) is no longer marked completed`);
        }
      }
    }

    // Unbacked multi-course jumps
    const prevCompletedCodes = new Set(previousCourses.filter(c => c.completed !== '-' && c.canceled === '-').map(c => c.code));
    const newlyCompleted = currentCourses.filter(c => c.completed !== '-' && c.canceled === '-' && !prevCompletedCodes.has(c.code));
    if (newlyCompleted.length >= 2 && !evidenceHash) {
      failures.push(`unbacked_jump: Multiple courses (${newlyCompleted.length}) newly completed in a single update without attached evidence proof`);
    } else if (newlyCompleted.length > 0) {
      passed.push(`newly_completed_courses: ${newlyCompleted.length} newly completed course(s) verified${evidenceHash ? ' with evidence proof' : ''}`);
    }

    // Active course submission count deltas
    for (const cur of currentCourses) {
      const prevCourse = previousCourses.find(c => c.code === cur.code);
      if (prevCourse && cur.completed === '-' && cur.canceled === '-' && cur.started !== '-') {
        const delta = cur.submitted - prevCourse.submitted;
        if (delta < 0) {
          failures.push(`submission_regression: Graded submissions for ${cur.code} (${cur.title}) regressed from ${prevCourse.submitted} to ${cur.submitted}`);
        } else if (delta > 0) {
          passed.push(`submission_progress: Graded submissions for ${cur.code} (${cur.title}) progressed from ${prevCourse.submitted} to ${cur.submitted} of ${cur.total}`);
        }
      }
    }
  } else {
    passed.push('baseline_snapshot: Initial schedule snapshot established');
  }

  // 4. Artifact deduplication
  if (evidenceHash) {
    let duplicateReuse = false;
    const courseSig = list => [...list]
      .sort((a, b) => (a.code || '').localeCompare(b.code || ''))
      .map(c => `${c.code}:${c.grade}:${c.submitted}:${c.total}:${c.completed}`)
      .join('|');
    const currentSig = courseSig(currentCourses);
    for (const prior of priorSnapshots) {
      if (prior.evidence_hash === evidenceHash) {
        const priorCourses = typeof prior.courses === 'string' ? JSON.parse(prior.courses) : (prior.courses || []);
        const priorSig = courseSig(priorCourses);
        if (priorSig !== currentSig) {
          failures.push(`evidence_hash_reuse: Evidence artifact hash (${evidenceHash.slice(0, 10)}...) was already used on an earlier snapshot with different course progress`);
          duplicateReuse = true;
          break;
        }
      }
    }
    if (!duplicateReuse) {
      passed.push('deduplication: Evidence artifact hash is verified and not reused across differing progress states');
    }
  }

  // 5. Proof score and initial status computation
  let proof_score = 0;
  let verification_status = 'unverified_paste';

  if (failures.length > 0) {
    verification_status = 'flagged';
    proof_score = Math.max(0, 35 - failures.length * 10);
  } else {
    let score = 50; // base score for valid course rows
    if (normSummary) score += 15; // math verified against summary header
    if (previousCourses && previousCourses.length) score += 15; // monotonicity verified
    else score += 15; // valid baseline established

    if (evidenceHash) {
      score += 20; // original evidence proof attached and deduplicated
      verification_status = 'evidence_attached';
    } else {
      verification_status = 'unverified_paste';
    }

    if (warnings.length > 0) {
      score -= warnings.length * 5;
    }
    proof_score = Math.min(100, Math.max(0, score));
  }

  return {
    proof_score,
    verification_status,
    integrity_checks: {
      passed,
      warnings,
      failures,
      summary: computed,
      portal_summary: normSummary,
    },
    summary: computed,
  };
}
