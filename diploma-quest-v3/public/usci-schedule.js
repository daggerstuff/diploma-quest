const header = 'Course Grade Submitted % Complete Started Canceled Deadline Completed';
const date = String.raw`(?:-|\d{1,2}/\d{1,2}/\d{4})`;
const tail = new RegExp(
  String.raw`\s(-|\d+(?:\.\d+)?%)\s+(\d+) of (\d+)\s+(-|\d+% complete)\s+` +
  [date, date, date, date].map(pattern => '(' + pattern + ')').join('\\s+') + '$'
);

// Convert only the copied schedule table. Never send portal page text to the API.
export function parseSchedule(text) {
  if (typeof text !== 'string' || text.length > 120000) throw Error('Select only the Course Schedule table.');
  const flat = text.replace(/\s+/g, ' ').trim();
  const start = flat.indexOf(header);
  if (start < 0) throw Error('Copy the Course Schedule table, including its column headings.');
  const rows = flat.slice(start + header.length).trim().split(/ (?=[A-Z]{2}\d{3}-\d+\b)/);
  const courses = [];
  const seen = new Set();
  for (const row of rows) {
    const code = /^[A-Z]{2}\d{3}-\d+\b/.exec(row)?.[0];
    const cells = tail.exec(row);
    if (!code || !cells || seen.has(code)) throw Error('Unrecognized or repeated course row. Copy the complete table again.');
    seen.add(code);
    const [, grade, submitted, total, percent, started, canceled, deadline, completed] = cells;
    if (+submitted > +total || (grade !== '-' && parseFloat(grade) > 100)) throw Error('Invalid course totals.');
    const head = row.slice(0, cells.index);
    const parts = head.slice(code.length).split(/\s+Instructor:/);
    const title = parts[0].trim();
    if (!title || title.length > 150 || parts.length < 2) throw Error('Unrecognized course title.');
    if (/\d{1,2}\/\d{1,2}\/\d{4}|[A-Z]{2}\d{3}-\d+\b|%|\b\d+ of \d+\b/.test(title)
      || /\d/.test(parts.slice(1).join(' '))) throw Error('Merged course rows or leftover content. Copy the complete table again.');
    courses.push({code, title, grade: grade === '-' ? null : parseFloat(grade),
      submitted: +submitted, total: +total, percent: percent === '-' ? null : parseFloat(percent),
      started, canceled, deadline, completed});
  }
  return validateSchedule(courses);
}

export function validateSchedule(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 150) throw Error('Invalid schedule size.');
  const unique = new Set();
  return rows.map(({code, title, grade, submitted, total, percent, started, canceled, deadline, completed}) => {
    const percentage = n => n === null || (Number.isFinite(n) && n >= 0 && n <= 100);
    const count = n => Number.isSafeInteger(n) && n >= 0 && n <= 10000;
    const validDate = d => typeof d === 'string' && /^(?:-|\d{1,2}\/\d{1,2}\/\d{4})$/.test(d);
    if (typeof code !== 'string' || !/^[A-Z]{2}\d{3}-\d+$/.test(code) || unique.has(code)
      || typeof title !== 'string' || !title.trim() || title.length > 150
      || !percentage(grade) || !percentage(percent) || !count(submitted) || !count(total) || submitted > total
      || ![started, canceled, deadline, completed].every(validDate)) throw Error('Invalid course schedule row.');
    unique.add(code);
    return {code, title, grade, submitted, total, percent, started, canceled, deadline, completed};
  });
}
