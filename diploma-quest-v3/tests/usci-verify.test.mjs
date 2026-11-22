import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSchedule, parseScheduleSummary} from '../public/usci-schedule.js';
import {checkScheduleIntegrity, computeProgressSummary, gradeToGpa} from '../public/usci-verify.js';

function createTailerScheduleFixture() {
  const summaryHeader = '2.5 of 24 credits 10% complete 89% cumulative grade 3.4 GPA';
  const tableHeader = 'Course Grade Submitted % Complete Started Canceled Deadline Completed';

  const completedCourses = [
    'HS002-1 Strategies for Academic Success\nInstructor: Jane Doe\n92.00% 8 of 8 100% complete 1/2/2025 - 2/15/2025 1/20/2025',
    'EL008-1 Introduction to Writing\nInstructor: Jane Doe\n91.00% 10 of 10 100% complete 1/21/2025 - 3/1/2025 2/10/2025',
    'MT001-1 Pre-Algebra\nInstructor: Jane Doe\n88.00% 8 of 8 100% complete 2/11/2025 - 4/1/2025 3/5/2025',
    'SN003-1 Physical Science\nInstructor: Jane Doe\n87.00% 8 of 8 100% complete 3/6/2025 - 4/15/2025 3/28/2025',
    'SS004-1 Geography\nInstructor: Jane Doe\n88.00% 8 of 8 100% complete 3/29/2025 - 5/1/2025 4/22/2025',
  ];

  // 1 active course: Civics at 0 of 8 graded submissions
  const activeCourse = 'SS001-1 Civics\nInstructor: Jane Doe\n- 0 of 8 0% complete 4/25/2025 - 6/1/2025 -';

  // 30 upcoming courses
  const upcomingCourses = [];
  for (let i = 1; i <= 30; i++) {
    const code = `UP${String(i).padStart(3, '0')}-1`;
    upcomingCourses.push(`${code} Upcoming Course ${i}\nInstructor: Jane Doe\n- 0 of 8 - - - - -`);
  }

  const allRows = [...completedCourses, activeCourse, ...upcomingCourses];
  assert.equal(allRows.length, 36);

  const fullText = `${summaryHeader}\n${tableHeader}\n${allRows.join('\n')}`;
  return {fullText, summaryHeader, tableHeader, completedCourses, activeCourse, upcomingCourses};
}

test('gradeToGpa maps percentage grades to standard 4.0 scale', () => {
  assert.equal(gradeToGpa(95), 4.0);
  assert.equal(gradeToGpa(90), 4.0);
  assert.equal(gradeToGpa(85), 3.0);
  assert.equal(gradeToGpa(75), 2.0);
  assert.equal(gradeToGpa(65), 1.0);
  assert.equal(gradeToGpa(55), 0.0);
  assert.equal(gradeToGpa(null), 0.0);
});

test('Real Tailer schedule fixture passes math checks', () => {
  const {fullText, summaryHeader} = createTailerScheduleFixture();
  const directSummary = parseScheduleSummary(summaryHeader);
  assert.equal(directSummary.earnedCredits, 2.5);
  assert.equal(directSummary.totalCredits, 24);
  assert.equal(directSummary.percentComplete, 10);
  assert.equal(directSummary.cumulativeGrade, 89);
  assert.equal(directSummary.gpa, 3.4);

  const courses = parseSchedule(fullText);
  assert.equal(courses.length, 36);
  assert.ok(courses.summary, 'Summary header parsed');
  assert.equal(courses.summary.earnedCredits, 2.5);
  assert.equal(courses.summary.totalCredits, 24);
  assert.equal(courses.summary.percentComplete, 10);
  assert.equal(courses.summary.cumulativeGrade, 89);
  assert.equal(courses.summary.gpa, 3.4);

  const summary = computeProgressSummary(courses);
  assert.equal(summary.completedCourses, 5);
  assert.equal(summary.activeCourses, 1);
  assert.equal(summary.upcomingCourses, 30);
  assert.equal(summary.earnedCredits, 2.5);
  assert.equal(summary.totalCredits, 24);
  assert.equal(summary.percentComplete, 10.4);
  assert.equal(summary.cumulativeGrade, 89.2);
  assert.equal(summary.gpa, 3.4);

  const result = checkScheduleIntegrity({
    currentCourses: courses,
    summary: courses.summary,
  });

  assert.equal(result.verification_status, 'unverified_paste');
  assert.equal(result.integrity_checks.failures.length, 0);
  assert.ok(result.proof_score >= 75, `Expected high proof score, got ${result.proof_score}`);

  // With evidence attached, proof score goes to 100 and status to evidence_attached
  const resultWithEvidence = checkScheduleIntegrity({
    currentCourses: courses,
    summary: courses.summary,
    evidenceHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  });
  assert.equal(resultWithEvidence.verification_status, 'evidence_attached');
  assert.equal(resultWithEvidence.proof_score, 100);
});

test('Tampered GPA or credit total triggers a math mismatch failure and flag', () => {
  const {fullText} = createTailerScheduleFixture();
  const courses = parseSchedule(fullText);

  // Tamper GPA to 3.9
  const tamperedGpa = checkScheduleIntegrity({
    currentCourses: courses,
    summary: {...courses.summary, gpa: 3.9},
  });
  assert.equal(tamperedGpa.verification_status, 'flagged');
  assert.ok(tamperedGpa.integrity_checks.failures.some(f => f.includes('math_gpa_mismatch')));
  assert.ok(tamperedGpa.proof_score < 40);

  // Tamper credits to 5.0
  const tamperedCredits = checkScheduleIntegrity({
    currentCourses: courses,
    summary: {...courses.summary, earnedCredits: 5.0},
  });
  assert.equal(tamperedCredits.verification_status, 'flagged');
  assert.ok(tamperedCredits.integrity_checks.failures.some(f => f.includes('math_credits_mismatch')));

  // Tamper cumulative grade to 98%
  const tamperedGrade = checkScheduleIntegrity({
    currentCourses: courses,
    summary: {...courses.summary, cumulativeGrade: 98.0},
  });
  assert.equal(tamperedGrade.verification_status, 'flagged');
  assert.ok(tamperedGrade.integrity_checks.failures.some(f => f.includes('math_grade_mismatch')));

  // Tamper percentComplete just outside the 2.0% tolerance without rounding hiding it
  const tamperedPercent = checkScheduleIntegrity({
    currentCourses: courses,
    summary: {...courses.summary, percentComplete: 12.401},
  });
  assert.equal(tamperedPercent.verification_status, 'flagged');
  assert.ok(tamperedPercent.integrity_checks.failures.some(f => f.includes('math_percent_mismatch')));
});

test('Credit/course regression or unbacked multi-course jump triggers a delta flag', () => {
  const {fullText} = createTailerScheduleFixture();
  const baselineCourses = parseSchedule(fullText);

  // 1. Credit regression: one completed course dropped
  const regressedCourses = baselineCourses.map(c => {
    if (c.code === 'SS004-1') {
      return {...c, completed: '-', submitted: 0, percent: null, grade: null};
    }
    return c;
  });
  const regressionCheck = checkScheduleIntegrity({
    currentCourses: regressedCourses,
    previousCourses: baselineCourses,
  });
  assert.equal(regressionCheck.verification_status, 'flagged');
  assert.ok(regressionCheck.integrity_checks.failures.some(f => f.includes('monotonicity_credit_regression') || f.includes('monotonicity_course_regression')));

  // 2. Unbacked multi-course jump: 2 upcoming courses suddenly completed without evidence
  const jumpedCourses = baselineCourses.map(c => {
    if (c.code === 'UP001-1' || c.code === 'UP002-1') {
      return {...c, completed: '5/1/2025', submitted: 8, total: 8, percent: 100, grade: 90};
    }
    return c;
  });
  const unbackedCheck = checkScheduleIntegrity({
    currentCourses: jumpedCourses,
    previousCourses: baselineCourses,
    evidenceHash: null,
  });
  assert.equal(unbackedCheck.verification_status, 'flagged');
  assert.ok(unbackedCheck.integrity_checks.failures.some(f => f.includes('unbacked_jump')));

  // But with evidence attached, the jump is accepted and verified
  const backedCheck = checkScheduleIntegrity({
    currentCourses: jumpedCourses,
    previousCourses: baselineCourses,
    evidenceHash: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
  });
  assert.equal(backedCheck.verification_status, 'evidence_attached');
  assert.equal(backedCheck.integrity_checks.failures.length, 0);

  // 3. Active course submission delta tracking
  // Progress from 0 of 8 -> 2 of 8 on Civics
  const civicsProgressCourses = baselineCourses.map(c => {
    if (c.code === 'SS001-1') {
      return {...c, submitted: 2, percent: 25};
    }
    return c;
  });
  const deltaProgressCheck = checkScheduleIntegrity({
    currentCourses: civicsProgressCourses,
    previousCourses: baselineCourses,
  });
  assert.equal(deltaProgressCheck.verification_status, 'unverified_paste');
  assert.ok(deltaProgressCheck.integrity_checks.passed.some(p => p.includes('submission_progress') && p.includes('Civics')));

  // Regression on active course submissions (2 of 8 back down to 0 of 8)
  const civicsRegressCheck = checkScheduleIntegrity({
    currentCourses: baselineCourses,
    previousCourses: civicsProgressCourses,
  });
  assert.equal(civicsRegressCheck.verification_status, 'flagged');
  assert.ok(civicsRegressCheck.integrity_checks.failures.some(f => f.includes('submission_regression')));
});

test('Reused evidence_hash across different progress states triggers deduplication flag', () => {
  const {fullText} = createTailerScheduleFixture();
  const baselineCourses = parseSchedule(fullText);

  const sharedHash = '1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef';

  const priorSnapshots = [
    {
      id: 'snap-1',
      courses: baselineCourses,
      evidence_hash: sharedHash,
      saved: '2025-04-20T12:00:00.000Z',
    },
  ];

  // Current snapshot claims an additional completed course (3.0 credits instead of 2.5) with the SAME evidence hash
  const advancedCourses = baselineCourses.map(c => {
    if (c.code === 'UP001-1') {
      return {...c, completed: '5/1/2025', submitted: 8, total: 8, percent: 100, grade: 90};
    }
    return c;
  });

  const dupCheck = checkScheduleIntegrity({
    currentCourses: advancedCourses,
    previousCourses: baselineCourses,
    evidenceHash: sharedHash,
    priorSnapshots,
  });

  assert.equal(dupCheck.verification_status, 'flagged');
  assert.ok(dupCheck.integrity_checks.failures.some(f => f.includes('evidence_hash_reuse')));

  // Identical progress numbers with same hash does not trigger reuse failure
  const sameProgressCheck = checkScheduleIntegrity({
    currentCourses: baselineCourses,
    previousCourses: baselineCourses,
    evidenceHash: sharedHash,
    priorSnapshots,
  });
  assert.equal(sameProgressCheck.verification_status, 'evidence_attached');
  assert.ok(!sameProgressCheck.integrity_checks.failures.some(f => f.includes('evidence_hash_reuse')));

  // Reordering identical course rows with the same hash does NOT trigger reuse failure
  const reorderedCourses = [...baselineCourses].reverse();
  const reorderedProgressCheck = checkScheduleIntegrity({
    currentCourses: reorderedCourses,
    previousCourses: baselineCourses,
    evidenceHash: sharedHash,
    priorSnapshots,
  });
  assert.equal(reorderedProgressCheck.verification_status, 'evidence_attached');
  assert.ok(!reorderedProgressCheck.integrity_checks.failures.some(f => f.includes('evidence_hash_reuse')));
});
