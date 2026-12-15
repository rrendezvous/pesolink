// ============================================================
// PESO reports as an Excel file (editable), copying the layout of PESO Misamis Oriental's own files:
//   Sheet 1 "Registered and Referred" = 3.-JOB-APPLICANTS-REGISTERED (Excel): same title rows, the same 12
//            columns and widths, Folio landscape, GENDER / REGISTERED / REFERRED summary, Prepared by / Noted by.
//   Sheet 2 "Placed" = 2.-JOB-APPLICANTS-PLACED (Word table): No., Name, LAST REFERRED As/To, PLACED As/To,
//            DATE, GENDER / PLACED summary, Prepared by / Noted by.
//   Sheet 3 "Job Vacancies Solicited" = 4.-JOB-VACANCIES-SOLICITED (Excel), PESO's January-April layout: LOCAL and
//            OVERSEAS parts (company, vacant position, number, company total, work location), Prepared by / Noted by.
//   Sheet 4 "LMI" = the numbers of 5.-LMI-ANALYSIS (Word): registered by sex and age group, vacancies
//            solicited (local / overseas), placed; empty "Analysis" boxes and an activities table for PESO to fill in.
// Left out (not recorded in PESO-Link): the Local / Overseas / Government direct-hired columns, TUPAD. Header: the Province seal only
// (PESO approved it); PESO's other two logos (Bagong Pilipinas, Unity) are not added.
// Input: services/pesoReports.js buildPesoReports(); signatories { prepared: {name, position}, noted: {...} }.
// PESO Admin may download all four or only some of them (parts, services/reportParts.js); the order stays the same.
// ============================================================
const fs = require('fs');
const path = require('path');
const { Workbook } = require('./xlsxWriter');
const { dash } = require('./pesoReports');
const { REPORT_PARTS, PART_FILE_LABELS } = require('./reportParts');

const GREEN = 'FFC6E0B4'; // PESO's summary fill (Office green, 60% lighter)
const thin = '<border><left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right>'
  + '<top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/></border>';
const bottomOnly = '<border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border>';
const font = (name, size, { b, i, u, color } = {}) => `<font>${b ? '<b/>' : ''}${i ? '<i/>' : ''}${u ? '<u/>' : ''}`
  + `<sz val="${size}"/>${color ? `<color rgb="${color}"/>` : '<color theme="1"/>'}<name val="${name}"/><family val="2"/></font>`;

// Fonts 1.. (0 = Calibri 11 default)
const FONTS = [
  font('Arial', 12, { b: true }), // 1 Republic / titles
  font('Arial', 14, { b: true }), // 2 province
  font('Arial', 16, { b: true }), // 3 office
  font('Calibri', 11, { u: true, color: 'FF0563C1' }), // 4 website
  font('Tahoma', 8, { b: true }), // 5 table head
  font('Arial', 10), // 6 cells
  font('Tahoma', 10, { b: true }), // 7 summary head / labels
  font('Tahoma', 10), // 8 summary numbers
  font('Tahoma', 10, { b: true, color: 'FFFF0000' }), // 9 summary total (red, as PESO's)
  font('Arial', 8), // 10 signature labels / positions
  font('Arial', 8, { b: true }), // 11 signature names
  font('Arial', 8, { i: true, color: 'FF595959' }), // 12 notes
  font('Arial', 10, { b: true }), // 13 LMI section titles
];
const X = {}; // style name -> index
const XFS = [];
const def = (name, x) => { XFS.push(x); X[name] = XFS.length; };
def('republic', { font: 1, align: { h: 'center' } });
def('province', { font: 2, align: { h: 'center' } });
def('office', { font: 3, align: { h: 'center' } });
def('website', { font: 4, border: 2, align: { h: 'center' } });
def('title', { font: 1, align: { h: 'center' } });
def('head', { font: 5, border: 1, align: { h: 'center', v: 'center', wrap: true } });
def('cellL', { font: 6, border: 1, align: { h: 'left', v: 'center', wrap: true } });
def('cellC', { font: 6, border: 1, align: { h: 'center', v: 'center', wrap: true } });
def('sumHead', { font: 7, fill: 2, border: 1, align: { h: 'center', v: 'center', wrap: true } });
def('sumLabel', { font: 7, border: 1, align: { h: 'center', v: 'center' } });
def('sumNum', { font: 8, border: 1, align: { h: 'center', v: 'center' } });
def('sumTotalLabel', { font: 7, fill: 2, border: 1, align: { h: 'center', v: 'center' } });
def('sumTotal', { font: 9, fill: 2, border: 1, align: { h: 'center', v: 'center' } });
def('sigLabel', { font: 10, align: { h: 'left' } });
def('sigName', { font: 11, align: { h: 'center' } });
def('sigBlank', { font: 11, border: 2, align: { h: 'center' } });
def('sigPos', { font: 10, align: { h: 'center', v: 'top' } });
def('note', { font: 12, align: { h: 'left', v: 'top', wrap: true } });
def('section', { font: 13, align: { h: 'left' } });
def('sumPct', { font: 8, border: 1, numFmt: 10, align: { h: 'center', v: 'center' } });
def('small', { font: 10, align: { h: 'center' } });
def('box', { font: 6, border: 1, align: { h: 'left', v: 'top', wrap: true } });

const STYLES = {
  fonts: FONTS,
  fills: [`<fill><patternFill patternType="solid"><fgColor rgb="${GREEN}"/><bgColor indexed="64"/></patternFill></fill>`],
  borders: [thin, bottomOnly],
  xfs: XFS,
};

/** Rough number of lines a text needs in a column `width` characters wide (for row heights). */
function linesFor(text, width) {
  return String(text || '').split('\n').reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / Math.max(1, width - 1))), 0);
}

// The Province of Misamis Oriental official seal, as on PESO's own files (used with PESO's permission).
const SEAL = fs.readFileSync(path.join(__dirname, '..', 'assets', 'misor-provincial-seal.jpg'));
const SEAL_ROWS = 5; // rows 1-5 hold the seal, like PESO's sheet (its text starts on row 6)
const SEAL_PX = 88;

/** Seal (rows 1-5, centred), office header and the report title, merged across `lastCol`. Returns the next row. */
function officeHeader(sh, r, lastCol, title, sub) {
  for (let i = 1; i <= SEAL_ROWS; i++) sh.height(i, 14.4);
  sh.image(SEAL, { widthPx: SEAL_PX, heightPx: SEAL_PX, xPx: Math.round(sh.widthPx(lastCol) / 2 - SEAL_PX / 2), yPx: 2 });
  const t = SEAL_ROWS;
  const line = (row, text, style, height) => { sh.set(row, 1, text, X[style]); sh.merge(row, 1, row, lastCol); if (height) sh.height(row, height); };
  line(t + 1, r.office.republic, 'republic', 15.6);
  line(t + 2, r.office.province, 'province', 17.4);
  line(t + 3, r.office.office, 'office', 21);
  line(t + 4, r.office.website, 'website', 16.2);
  for (let c = 2; c <= lastCol; c++) sh.set(t + 4, c, null, X.website); // the bottom line runs across the merged row
  sh.height(t + 5, 7.2);
  line(t + 6, title, 'title', 15.6);
  line(t + 7, sub, 'title', 15.6);
  return t + 9;
}

/** Prepared by / Noted by, PESO style: label, two empty rows, the name (bold), the position. */
function signatures(sh, row, prepCol, notedCol, sig) {
  sh.set(row, prepCol, 'Prepared by:', X.sigLabel);
  sh.set(row, notedCol, 'Noted by:', X.sigLabel);
  const person = (col, p) => {
    const name = String(p?.name || '').trim();
    sh.set(row + 3, col, name ? name.toUpperCase() : null, name ? X.sigName : X.sigBlank);
    sh.set(row + 4, col, String(p?.position || '').trim() || null, X.sigPos);
  };
  person(prepCol, sig?.prepared);
  person(notedCol, sig?.noted);
  return row + 5;
}

/** GENDER table rows: MALE/FEMALE (+ NOT GIVEN when any) and TOTAL with SUM formulas. */
function genderRows(sh, row, labelCol, columns, order) {
  const anyMissing = columns.some((c) => c.data.not_given > 0);
  const kinds = [...order, ...(anyMissing ? [['NOT GIVEN', 'not_given']] : [])];
  let r = row;
  for (const [label, key] of kinds) {
    sh.set(r, labelCol, label, X.sumLabel);
    columns.forEach((c, i) => sh.set(r, labelCol + 1 + i, c.data[key], X.sumNum));
    r += 1;
  }
  sh.set(r, labelCol, 'TOTAL', X.sumTotalLabel);
  columns.forEach((c, i) => {
    const col = labelCol + 1 + i;
    const letter = String.fromCharCode(64 + col);
    sh.formula(r, col, `SUM(${letter}${row}:${letter}${r - 1})`, c.data.total, X.sumTotal);
  });
  return r + 1;
}

function registeredSheet(book, r, sig) {
  const rr = r.registered_referred;
  const sh = book.sheet('Registered and Referred', {
    cols: [4.66, 28.89, 29.89, 25.33, 7.11, 6.55, 10.89, 24.11, 10.66, 13.11, 11.22, 15.44],
    landscape: true,
  });
  let row = officeHeader(sh, r, 12, rr.title, r.period.title);
  // Two header rows, as PESO's: A-J merged down; K/L = Indicate Position / Co/Est. over Referred As / To
  const heads = ['NO.', 'Names of Applicants', 'Address', 'Skills', 'Age', 'Sex', 'Civil Status',
    'Educational Qualification', 'Years of Experience', 'Employment Status'];
  heads.forEach((h, i) => { sh.set(row, i + 1, h, X.head); sh.merge(row, i + 1, row + 1, i + 1, X.head); });
  sh.set(row, 11, 'Indicate Position', X.head); sh.set(row + 1, 11, 'Referred As', X.head);
  sh.set(row, 12, 'Indicate Co/Est.', X.head); sh.set(row + 1, 12, 'Referred To', X.head);
  sh.height(row, 20.4); sh.height(row + 1, 20.4);
  row += 2;

  if (!rr.rows.length) {
    for (let c = 1; c <= 12; c += 1) sh.set(row, c, '-', X.cellC); // PESO writes "-" in a cell with no answer
    sh.height(row, 29.25);
    row += 1;
  }
  rr.rows.forEach((p, i) => {
    // Each referral's "As" and "To" start on the same line (blank lines pad the shorter one)
    const asParts = [];
    const toParts = [];
    p.referred_as.forEach((a, k) => {
      const t = p.referred_to[k] || '';
      const n = Math.max(linesFor(a, 11), linesFor(t, 15));
      asParts.push(a + '\n'.repeat(n - linesFor(a, 11)));
      toParts.push(t + '\n'.repeat(n - linesFor(t, 15)));
    });
    const as = asParts.join('\n').replace(/\n+$/, '');
    const to = toParts.join('\n').replace(/\n+$/, '');
    const values = [i + 1, p.name, p.address, p.skills, p.age, p.sex, p.civil_status, p.education,
      p.years_experience, p.employment_status, as, to].map(dash);
    values.forEach((v, c) => sh.set(row, c + 1, v, [1, 2, 3, 10, 11].includes(c) && v !== '-' ? X.cellL : X.cellC));
    const lines = Math.max(linesFor(p.name, 29), linesFor(p.address, 30), linesFor(p.skills, 25), linesFor(p.education, 24),
      linesFor(as, 11), linesFor(to, 15));
    sh.height(row, Math.max(29.25, lines * 13 + 4));
    row += 1;
  });

  // Summary (G-I) beside the signatures (B, C), as on PESO's sheet
  row += 1;
  const top = row;
  sh.set(top, 7, 'GENDER', X.sumHead); sh.merge(top, 7, top + 1, 7, X.sumHead);
  sh.set(top, 8, 'REGISTERED', X.sumHead); sh.merge(top, 8, top + 1, 8, X.sumHead);
  sh.set(top, 9, 'REFERRED', X.sumHead); sh.set(top + 1, 9, 'TOTAL', X.sumHead);
  const after = genderRows(sh, top + 2, 7, [{ data: rr.summary.registered }, { data: rr.summary.referred }], [['MALE', 'male'], ['FEMALE', 'female']]);
  signatures(sh, top + 1, 2, 3, sig);
  return after;
}

function placedSheet(book, r, sig) {
  const pl = r.placed;
  const sh = book.sheet('Placed', { cols: [5, 30, 18, 24, 20, 28, 13], landscape: false });
  let row = officeHeader(sh, r, 7, pl.title, r.period.title);
  sh.set(row - 1, 1, 'MSR Form No.', X.small); sh.merge(row - 1, 1, row - 1, 7);
  row += 1;
  sh.set(row, 1, 'No.', X.head); sh.merge(row, 1, row + 1, 1, X.head);
  sh.set(row, 2, 'Name of Applicants', X.head); sh.merge(row, 2, row + 1, 2, X.head);
  sh.set(row, 3, 'LAST REFERRED', X.head); sh.merge(row, 3, row, 4, X.head);
  sh.set(row, 5, 'PLACED', X.head); sh.merge(row, 5, row, 6, X.head);
  sh.set(row, 7, 'DATE', X.head); sh.merge(row, 7, row + 1, 7, X.head);
  ['As', 'To', 'As', 'To'].forEach((h, i) => sh.set(row + 1, 3 + i, h, X.head));
  sh.height(row, 18); sh.height(row + 1, 18);
  row += 2;
  if (!pl.rows.length) {
    for (let c = 1; c <= 7; c += 1) sh.set(row, c, '-', X.cellC);
    sh.height(row, 24);
    row += 1;
  }
  pl.rows.forEach((p, i) => {
    const values = [i + 1, p.name, p.last_referred_as, p.last_referred_to, p.placed_as, p.placed_to, p.date].map(dash);
    values.forEach((v, c) => sh.set(row, c + 1, v, c === 0 || c === 6 || v === '-' ? X.cellC : X.cellL));
    const lines = Math.max(linesFor(p.name, 30), linesFor(p.last_referred_as, 18), linesFor(p.last_referred_to, 24),
      linesFor(p.placed_as, 20), linesFor(p.placed_to, 28));
    sh.height(row, Math.max(24, lines * 13 + 4));
    row += 1;
  });
  row += 1;
  sh.set(row, 2, 'GENDER', X.sumHead);
  sh.set(row, 3, 'PLACED', X.sumHead);
  const after = genderRows(sh, row + 1, 2, [{ data: pl.summary }], [['FEMALE', 'female'], ['MALE', 'male']]);
  signatures(sh, after + 1, 2, 5, sig);
}

/** One part (LOCAL or OVERSEAS) of the Job Vacancies Solicited sheet, as PESO's: title, period, the 6 columns,
 *  one block per company (NO., company and the company total as a SUM formula on its first row), then the TOTAL row. */
function vacancyPart(sh, row, part, periodTitle) {
  const line = (text) => { sh.set(row, 1, text, X.title); sh.merge(row, 1, row, 6); sh.height(row, 15.6); row += 1; };
  line(part.title);
  line(periodTitle);
  row += 1;
  ['NO.', 'NAME OF COMPANY/ESTABLISHMENT', 'VACANT POSITION/S', 'NUMBER OF VACANCIES', 'TOTAL NO. OF VACANCIES', 'WORK LOCATION']
    .forEach((h, i) => sh.set(row, i + 1, h, X.head));
  sh.height(row, 20.4);
  row += 1;
  const first = row;
  if (!part.companies.length) {
    for (let c = 1; c <= 6; c += 1) sh.set(row, c, '-', X.cellC); // PESO writes "-" in a cell with no answer
    sh.height(row, 18);
    row += 1;
  }
  part.companies.forEach((co, i) => {
    // As PESO's sheet: NO., company and the company total on the company's first row only (no merged cells,
    // so the company name prints on its first row even when the list runs onto the next page)
    const top = row;
    co.jobs.forEach((j, k) => {
      const position = dash(j.position);
      const location = dash(j.location);
      sh.set(row, 1, k === 0 ? i + 1 : null, X.cellC);
      sh.set(row, 2, k === 0 ? co.company : null, X.cellL);
      sh.set(row, 3, position, position === '-' ? X.cellC : X.cellL);
      sh.set(row, 4, j.vacancies, X.cellC);
      if (k > 0) sh.set(row, 5, null, X.cellC);
      sh.set(row, 6, location, location === '-' ? X.cellC : X.cellL);
      const lines = Math.max(linesFor(j.position, 49), linesFor(j.location, 28), k === 0 ? linesFor(co.company, 48) : 1);
      sh.height(row, Math.max(18, lines * 13 + 4));
      row += 1;
    });
    sh.formula(top, 5, `SUM(D${top}:D${row - 1})`, co.total, X.cellC);
  });
  sh.set(row, 4, 'TOTAL VACANCIES', X.sumTotalLabel);
  if (part.companies.length) sh.formula(row, 5, `SUM(E${first}:E${row - 1})`, part.total, X.sumTotal);
  else sh.set(row, 5, 0, X.sumTotal);
  return row + 1;
}

/** Sheet "Job Vacancies Solicited" = 4.-JOB-VACANCIES-SOLICITED (Excel), PESO's January-April layout:
 *  LOCAL JOB VACANCIES UPDATES and OVERSEAS JOB VACANCIES UPDATES, then Prepared by / Noted by. */
function vacanciesSheet(book, r, sig) {
  const v = r.vacancies;
  const sh = book.sheet('Job Vacancies Solicited', { cols: [7.55, 48.11, 49.78, 27.22, 27.11, 28.66], landscape: true });
  let row = vacancyPart(sh, 1, v.local, r.period.title);
  row = vacancyPart(sh, row + 2, v.overseas, r.period.title);
  signatures(sh, row + 2, 2, 4, sig);
}

function lmiSheet(book, r) {
  const l = r.lmi;
  const sh = book.sheet('LMI', { cols: [40, 16, 16, 30], landscape: false });
  const line = (row, text, style) => { sh.set(row, 1, text, X[style]); sh.merge(row, 1, row, 4); };
  line(1, l.title, 'office'); sh.height(1, 21);
  line(2, r.office.province, 'province');
  line(3, r.period.title.toUpperCase(), 'title');
  let row = 5;
  const analysis = (letter) => {
    sh.set(row, 1, `Analysis ${letter}.`, X.box);
    sh.merge(row, 1, row, 4, X.box);
    sh.height(row, 48);
    row += 2;
  };

  sh.set(row, 1, 'A. JOB APPLICANTS REGISTERED', X.section); row += 1;
  ['SEX', 'NUMBER', 'PERCENT'].forEach((h, i) => sh.set(row, i + 1, h, X.sumHead)); row += 1;
  const reg = l.registered;
  const sexRows = [['FEMALE', reg.female, reg.female_percent], ['MALE', reg.male, reg.male_percent]];
  if (reg.not_given) sexRows.push(['NOT GIVEN', reg.not_given, reg.total ? Math.round((reg.not_given / reg.total) * 10000) / 100 : null]);
  for (const [label, n, p] of sexRows) {
    sh.set(row, 1, label, X.sumLabel); sh.set(row, 2, n, X.sumNum); sh.set(row, 3, p === null ? null : p / 100, X.sumPct); row += 1;
  }
  sh.set(row, 1, 'TOTAL', X.sumTotalLabel); sh.set(row, 2, reg.total, X.sumTotal); sh.set(row, 3, reg.total ? 1 : null, X.sumPct); row += 2;
  analysis('A');

  sh.set(row, 1, 'B. JOB APPLICANTS REGISTERED BY AGE GROUP', X.section); row += 1;
  ['AGE GROUP', 'NUMBER'].forEach((h, i) => sh.set(row, i + 1, h, X.sumHead)); row += 1;
  for (const g of l.age_groups) { sh.set(row, 1, g.label, X.sumLabel); sh.set(row, 2, g.total, X.sumNum); row += 1; }
  sh.set(row, 1, 'TOTAL', X.sumTotalLabel); sh.set(row, 2, reg.total, X.sumTotal); row += 2;
  analysis('B');

  sh.set(row, 1, 'C. JOB VACANCIES SOLICITED', X.section); row += 1;
  ['JOB VACANCIES', 'NUMBER', 'PERCENT'].forEach((h, i) => sh.set(row, i + 1, h, X.sumHead)); row += 1;
  const vs = l.vacancies_solicited;
  for (const [label, n, p] of [['LOCAL', vs.local, vs.local_percent], ['OVERSEAS', vs.overseas, vs.overseas_percent]]) {
    sh.set(row, 1, label, X.sumLabel); sh.set(row, 2, n, X.sumNum); sh.set(row, 3, p === null ? null : p / 100, X.sumPct); row += 1;
  }
  sh.set(row, 1, 'TOTAL', X.sumTotalLabel); sh.set(row, 2, vs.total, X.sumTotal); sh.set(row, 3, vs.total ? 1 : null, X.sumPct); row += 1;
  sh.set(row, 1, 'Job posts', X.sumLabel); sh.set(row, 2, vs.job_posts, X.sumNum); row += 1;
  row += 1;
  analysis('C');

  sh.set(row, 1, 'D. JOB APPLICANTS PLACED', X.section); row += 1;
  ['', 'NUMBER'].forEach((h, i) => sh.set(row, i + 1, h || null, X.sumHead)); row += 1;
  sh.set(row, 1, 'Job applicants referred', X.sumLabel); sh.set(row, 2, l.referred, X.sumNum); row += 1;
  sh.set(row, 1, 'Job applicants placed', X.sumLabel); sh.set(row, 2, l.placed, X.sumNum); row += 1;
  sh.set(row, 1, 'Placed out of referred', X.sumLabel);
  sh.set(row, 2, l.placed_percent_of_referred === null ? null : l.placed_percent_of_referred / 100, X.sumPct); row += 1;
  row += 1;
  analysis('D');

  sh.set(row, 1, 'ACTIVITIES/PROGRAMS IMPLEMENTED', X.sumHead); sh.merge(row, 1, row, 3, X.sumHead);
  sh.set(row, 4, 'DATE', X.sumHead); row += 1;
  for (let i = 0; i < 4; i++) { sh.merge(row, 1, row, 3, X.box); sh.set(row, 4, null, X.box); sh.height(row, 20); row += 1; }
}

/** parts: which reports to include (see services/reportParts.js); all four when not given. */
function buildPesoReportXlsx(r, sig, parts = REPORT_PARTS) {
  const book = new Workbook(STYLES, { title: `PESO reports - ${r.period.label}` });
  if (parts.includes('registered')) registeredSheet(book, r, sig);
  if (parts.includes('placed')) placedSheet(book, r, sig);
  if (parts.includes('vacancies')) vacanciesSheet(book, r, sig);
  if (parts.includes('lmi')) lmiSheet(book, r);
  return book.toBuffer();
}

/** "PESO-Reports-2026-12-01-to-2026-12-31.xlsx" (or .pdf); one report only: "PESO-Placed-2026-12-01-to-2026-12-31.xlsx" */
const pesoReportFileName = (from, to, ext, parts = REPORT_PARTS) => {
  const what = parts.length === 1 ? PART_FILE_LABELS[parts[0]] : 'Reports';
  return `PESO-${what}-${from}${from === to ? '' : `-to-${to}`}.${ext}`;
};

module.exports = { buildPesoReportXlsx, pesoReportFileName };
