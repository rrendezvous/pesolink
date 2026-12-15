// ============================================================
// PESO reports as a PDF, in the same layout as the Excel file (services/pesoReportXlsx.js), which copies
// PESO Misamis Oriental's own files: Registered and Referred, Placed, Job Vacancies Solicited, LMI numbers.
// Folio landscape (13 x 8.5 in), like PESO's Excel page setup. No packages: drawn with the hand-written PDF
// writer of services/reportPdf.js (standard Helvetica fonts).
// ============================================================
const { winAnsi, pdfString } = require('./nsrpPdf');
const { wrap, writePdf, textWidth } = require('./reportPdf');
const { dash } = require('./pesoReports');
const { REPORT_PARTS } = require('./reportParts');

// The Province of Misamis Oriental official seal (PESO approved its use), centred above the header like PESO's files.
const SEAL = require('fs').readFileSync(require('path').join(__dirname, '..', 'assets', 'misor-provincial-seal.jpg'));
const SEAL_SIZE = 217; // pixels (square JPEG)
const SEAL_PT = 52;

const PW = 936; // 13 in
const PH = 612; // 8.5 in
const L = 30;
const R = PW - 30;
const BOTTOM = 46;
const GREEN = [0.776, 0.878, 0.706];
const GREY = [0.35, 0.35, 0.35];
const n = (v) => Number(v.toFixed(2));

class Doc {
  constructor() { this.pages = []; }
  newPage() { this.ops = []; this.pages.push({ ops: this.ops, w: PW, h: PH, left: L, right: R }); this.y = 30; }
  rect(x, top, w, h, rgb) { this.ops.push(`${rgb.map(n).join(' ')} rg ${n(x)} ${n(PH - top - h)} ${n(w)} ${n(h)} re f 0 0 0 rg`); }
  box(x, top, w, h, width = 0.6) { this.ops.push(`0 0 0 RG ${n(width)} w ${n(x)} ${n(PH - top - h)} ${n(w)} ${n(h)} re S`); }
  line(x, top, x1, top1, width = 0.6) { this.ops.push(`0 0 0 RG ${n(width)} w ${n(x)} ${n(PH - top)} m ${n(x1)} ${n(PH - top1)} l S`); }
  text(x, baseline, s, { size = 8, bold = false, italic = false, rgb = [0, 0, 0], align = 'left', underline = false } = {}) {
    const t = winAnsi(s);
    if (!t) return;
    const font = bold ? '/F2' : italic ? '/F3' : '/F1';
    const w = textWidth(t, size, bold);
    const tx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    this.ops.push(`${rgb.map(n).join(' ')} rg BT ${font} ${n(size)} Tf ${n(tx)} ${n(PH - baseline)} Td ${pdfString(t)} Tj ET 0 0 0 rg`);
    if (underline) this.ops.push(`${rgb.map(n).join(' ')} RG 0.5 w ${n(tx)} ${n(PH - baseline - 1.5)} m ${n(tx + w)} ${n(PH - baseline - 1.5)} l S 0 0 0 RG`);
  }
  room(h) { return this.y + h <= PH - BOTTOM; }
}

/** Office header + title, as on PESO's files. */
function officeHeader(doc, r, title, sub) {
  doc.newPage();
  const c = PW / 2;
  doc.ops.push(`q ${SEAL_PT} 0 0 ${SEAL_PT} ${n(c - SEAL_PT / 2)} ${n(PH - doc.y - SEAL_PT)} cm /Im1 Do Q`);
  doc.y += SEAL_PT + 4;
  doc.text(c, doc.y + 11, r.office.republic, { size: 10, bold: true, align: 'center' });
  doc.text(c, doc.y + 25, r.office.province, { size: 12, bold: true, align: 'center' });
  doc.text(c, doc.y + 42, r.office.office, { size: 14, bold: true, align: 'center' });
  doc.text(c, doc.y + 55, r.office.website, { size: 8.5, align: 'center', rgb: [0.02, 0.39, 0.76], underline: true });
  doc.line(L, doc.y + 60, R, doc.y + 60, 0.6);
  doc.text(c, doc.y + 78, title, { size: 10.5, bold: true, align: 'center' });
  doc.text(c, doc.y + 91, sub, { size: 10.5, bold: true, align: 'center' });
  doc.y += 100;
}

/**
 * A bordered table. cols: [{ w, align }] (widths are scaled to the page). head(doc, xs, top) draws the header and
 * returns its height. rows: arrays of cell texts (newlines allowed). Repeats the header on each new page.
 * pair: two column indexes whose lines belong together (Referred As / Referred To): each pair starts on the same line.
 */
function table(doc, { cols, head, rows, pair }) {
  const total = cols.reduce((s, c) => s + c.w, 0);
  const xs = [L];
  cols.forEach((c) => xs.push(xs[xs.length - 1] + (c.w / total) * (R - L)));
  const size = 7.5;
  const drawHead = () => { doc.y += head(doc, xs, doc.y); };
  drawHead();
  // No rows: one row of "-" (PESO writes "-" in a cell with no answer)
  const body = rows.length ? rows : [cols.map(() => '-')];
  for (const cells of body) {
    const wrapCell = (v, i) => String(v ?? '').split('\n').map((part) => wrap(part, size, xs[i + 1] - xs[i] - 6));
    const lines = cells.map((v, i) => wrapCell(v, i).flat());
    if (pair) {
      const [a, b] = pair;
      const pa = wrapCell(cells[a], a);
      const pb = wrapCell(cells[b], b);
      const outA = [];
      const outB = [];
      for (let k = 0; k < Math.max(pa.length, pb.length); k += 1) {
        const la = pa[k] || [];
        const lb = pb[k] || [];
        const n = Math.max(la.length, lb.length);
        outA.push(...la, ...Array(n - la.length).fill(''));
        outB.push(...lb, ...Array(n - lb.length).fill(''));
      }
      lines[a] = outA;
      lines[b] = outB;
    }
    const h =Math.max(20, Math.max(...lines.map((l) => l.length)) * 9 + 8);
    if (!doc.room(h)) {
      doc.newPage(); // column headings repeat on the next page, as when Excel prints a long list
      drawHead();
    }
    const top = doc.y;
    cells.forEach((_, i) => {
      doc.box(xs[i], top, xs[i + 1] - xs[i], h);
      const block = lines[i];
      const startY = top + h / 2 - ((block.length - 1) * 9) / 2 + 2.8;
      block.forEach((l, k) => {
        const align = l === '-' ? 'center' : cols[i].align || 'left';
        const x = align === 'center' ? (xs[i] + xs[i + 1]) / 2 : xs[i] + 3;
        doc.text(x, startY + k * 9, l, { size, align });
      });
    });
    doc.y = top + h;
  }
}

/** A header cell: box + centred, wrapped bold text. */
function headCell(doc, x, top, w, h, label, { fill } = {}) {
  if (fill) doc.rect(x, top, w, h, fill);
  doc.box(x, top, w, h);
  const lines = wrap(label, 7, w - 4, true);
  const startY = top + h / 2 - ((lines.length - 1) * 8) / 2 + 2.5;
  lines.forEach((l, i) => doc.text(x + w / 2, startY + i * 8, l, { size: 7, bold: true, align: 'center' }));
}

/** GENDER summary table at x. columns: [{ label, data }]; order: [[label, key]]. Returns the bottom y. */
function genderTable(doc, x, top, columns, order) {
  const cw = 78;
  const rh = 15;
  const anyMissing = columns.some((c) => c.data.not_given > 0);
  const kinds = [...order, ...(anyMissing ? [['NOT GIVEN', 'not_given']] : []), ['TOTAL', 'total']];
  headCell(doc, x, top, cw, rh * 1.4, 'GENDER', { fill: GREEN });
  columns.forEach((c, i) => headCell(doc, x + cw * (i + 1), top, cw, rh * 1.4, c.label, { fill: GREEN }));
  let y = top + rh * 1.4;
  for (const [label, key] of kinds) {
    const isTotal = key === 'total';
    if (isTotal) doc.rect(x, y, cw * (columns.length + 1), rh, GREEN);
    doc.box(x, y, cw, rh);
    doc.text(x + cw / 2, y + 10.5, label, { size: 8, bold: true, align: 'center' });
    columns.forEach((c, i) => {
      doc.box(x + cw * (i + 1), y, cw, rh);
      doc.text(x + cw * (i + 1.5), y + 10.5, String(c.data[key]), { size: 8.5, bold: isTotal, align: 'center', rgb: isTotal ? [1, 0, 0] : [0, 0, 0] });
    });
    y += rh;
  }
  return y;
}

/** Prepared by / Noted by. Blank names get a line for writing. */
function signatures(doc, x1, x2, top, sig) {
  const one = (x, label, p) => {
    doc.text(x, top + 8, label, { size: 8 });
    const name = String(p?.name || '').trim().toUpperCase();
    const pos = String(p?.position || '').trim();
    if (name) doc.text(x + 90, top + 44, name, { size: 8.5, bold: true, align: 'center' });
    else doc.line(x, top + 46, x + 180, top + 46, 0.6);
    if (pos) doc.text(x + 90, top + 55, pos, { size: 8, align: 'center' });
  };
  one(x1, 'Prepared by:', sig?.prepared);
  one(x2, 'Noted by:', sig?.noted);
  return top + 62;
}

function registeredPart(doc, r, sig) {
  const rr = r.registered_referred;
  officeHeader(doc, r, rr.title, r.period.title);
  const cols = [4.66, 28.89, 29.89, 25.33, 7.11, 6.55, 10.89, 24.11, 10.66, 13.11, 11.22, 15.44]
    .map((w, i) => ({ w, align: [1, 2, 3, 10, 11].includes(i) ? 'left' : 'center' }));
  const heads = ['NO.', 'Names of Applicants', 'Address', 'Skills', 'Age', 'Sex', 'Civil Status',
    'Educational Qualification', 'Years of Experience', 'Employment Status'];
  table(doc, {
    cols,
    head: (d, xs, top) => {
      heads.forEach((h, i) => headCell(d, xs[i], top, xs[i + 1] - xs[i], 36, h));
      headCell(d, xs[10], top, xs[11] - xs[10], 20, 'Indicate Position');
      headCell(d, xs[10], top + 20, xs[11] - xs[10], 16, 'Referred As');
      headCell(d, xs[11], top, xs[12] - xs[11], 20, 'Indicate Co/Est.');
      headCell(d, xs[11], top + 20, xs[12] - xs[11], 16, 'Referred To');
      return 36;
    },
    rows: rr.rows.map((p, i) => [i + 1, p.name, p.address, p.skills, p.age, p.sex, p.civil_status, p.education,
      p.years_experience, p.employment_status, p.referred_as.join('\n'), p.referred_to.join('\n')].map(dash)),
    pair: [10, 11],
  });
  if (!doc.room(120)) doc.newPage();
  const top = doc.y + 16;
  const bottom = genderTable(doc, 560, top, [{ label: 'REGISTERED', data: rr.summary.registered }, { label: 'REFERRED', data: rr.summary.referred }],
    [['MALE', 'male'], ['FEMALE', 'female']]);
  const sigBottom = signatures(doc, L + 30, L + 250, top + 4, sig);
  doc.y = Math.max(bottom, sigBottom) + 4;
}

function placedPart(doc, r, sig) {
  const pl = r.placed;
  officeHeader(doc, r, pl.title, r.period.title);
  doc.text(PW / 2, doc.y + 2, 'MSR Form No.', { size: 8, align: 'center' });
  doc.y += 10;
  const cols = [5, 30, 18, 24, 20, 28, 13].map((w, i) => ({ w, align: i === 0 || i === 6 ? 'center' : 'left' }));
  table(doc, {
    cols,
    head: (d, xs, top) => {
      headCell(d, xs[0], top, xs[1] - xs[0], 30, 'No.');
      headCell(d, xs[1], top, xs[2] - xs[1], 30, 'Name of Applicants');
      headCell(d, xs[2], top, xs[4] - xs[2], 15, 'LAST REFERRED');
      headCell(d, xs[4], top, xs[6] - xs[4], 15, 'PLACED');
      headCell(d, xs[6], top, xs[7] - xs[6], 30, 'DATE');
      ['As', 'To', 'As', 'To'].forEach((h, i) => headCell(d, xs[2 + i], top + 15, xs[3 + i] - xs[2 + i], 15, h));
      return 30;
    },
    rows: pl.rows.map((p, i) => [i + 1, p.name, p.last_referred_as, p.last_referred_to, p.placed_as, p.placed_to, p.date].map(dash)),
  });
  if (!doc.room(170)) doc.newPage();
  const bottom = genderTable(doc, PW / 2 - 78, doc.y + 16, [{ label: 'PLACED', data: pl.summary }], [['FEMALE', 'female'], ['MALE', 'male']]);
  doc.y = signatures(doc, L + 30, PW / 2 + 60, bottom + 14, sig) + 4;
}

/** One part (LOCAL or OVERSEAS) of Job Vacancies Solicited, like PESO's Excel: title, period, the 6 columns, one row
 *  per job post with NO., company and the company total on the company's first row, then TOTAL VACANCIES. */
function vacancyPart(doc, part, periodTitle) {
  if (!doc.room(110)) doc.newPage();
  const c = PW / 2;
  doc.text(c, doc.y + 12, part.title, { size: 11, bold: true, align: 'center' });
  doc.text(c, doc.y + 26, periodTitle, { size: 10.5, bold: true, align: 'center' });
  doc.y += 36;
  const cols = [7.55, 48.11, 49.78, 27.22, 27.11, 28.66].map((w, i) => ({ w, align: [1, 2, 5].includes(i) ? 'left' : 'center' }));
  const heads = ['NO.', 'NAME OF COMPANY/ESTABLISHMENT', 'VACANT POSITION/S', 'NUMBER OF VACANCIES', 'TOTAL NO. OF VACANCIES', 'WORK LOCATION'];
  let xs = [];
  const rows = [];
  part.companies.forEach((co, i) => co.jobs.forEach((j, k) => rows.push([
    k === 0 ? i + 1 : '', k === 0 ? co.company : '', dash(j.position), j.vacancies, k === 0 ? co.total : '', dash(j.location),
  ])));
  table(doc, {
    cols,
    head: (d, x, top) => { xs = x; heads.forEach((h, i) => headCell(d, x[i], top, x[i + 1] - x[i], 24, h)); return 24; },
    rows,
  });
  if (!doc.room(20)) doc.newPage();
  doc.rect(xs[3], doc.y, xs[5] - xs[3], 18, GREEN);
  doc.box(xs[3], doc.y, xs[4] - xs[3], 18);
  doc.box(xs[4], doc.y, xs[5] - xs[4], 18);
  doc.text((xs[3] + xs[4]) / 2, doc.y + 12, 'TOTAL VACANCIES', { size: 8, bold: true, align: 'center' });
  doc.text((xs[4] + xs[5]) / 2, doc.y + 12, String(part.total), { size: 8.5, bold: true, align: 'center', rgb: [1, 0, 0] });
  doc.y += 18;
}

function vacanciesPart(doc, r, sig) {
  const v = r.vacancies;
  doc.newPage();
  vacancyPart(doc, v.local, r.period.title);
  doc.y += 24;
  vacancyPart(doc, v.overseas, r.period.title);
  if (!doc.room(80)) doc.newPage();
  doc.y = signatures(doc, L + 30, PW / 2 + 60, doc.y + 18, sig) + 4;
}

function lmiPart(doc, r) {
  const l = r.lmi;
  doc.newPage();
  const c = PW / 2;
  doc.text(c, doc.y + 14, l.title, { size: 14, bold: true, align: 'center' });
  doc.text(c, doc.y + 30, r.office.province, { size: 11, bold: true, align: 'center' });
  doc.text(c, doc.y + 45, r.period.title.toUpperCase(), { size: 10.5, bold: true, align: 'center' });
  doc.y += 58;
  const pct = (v) => (v === null || v === undefined ? '-' : `${v.toFixed(2)}%`);
  // Small tables side by side: two columns of sections
  const colX = [L, L + (R - L) / 2 + 10];
  const colW = (R - L) / 2 - 10;
  const section = (x, top, title, headers, rows, after) => {
    doc.text(x, top + 9, title, { size: 9, bold: true });
    const widths = headers.length === 3 ? [colW * 0.5, colW * 0.25, colW * 0.25] : [colW * 0.7, colW * 0.3];
    let y = top + 14;
    let cx = x;
    headers.forEach((h, i) => { headCell(doc, cx, y, widths[i], 15, h, { fill: GREEN }); cx += widths[i]; });
    y += 15;
    for (const row of rows) {
      const isTotal = row[0] === 'TOTAL';
      if (isTotal) doc.rect(x, y, colW, 14, GREEN);
      cx = x;
      row.forEach((v, i) => {
        doc.box(cx, y, widths[i], 14);
        doc.text(i === 0 ? cx + 4 : cx + widths[i] / 2, y + 10, String(v), { size: 8, bold: isTotal, align: i === 0 ? 'left' : 'center', rgb: isTotal && i > 0 ? [1, 0, 0] : [0, 0, 0] });
        cx += widths[i];
      });
      y += 14;
    }
    if (after) { doc.text(x, y + 9, after, { size: 7, italic: true, rgb: GREY }); y += 12; }
    // Analysis box for PESO
    y += 6;
    doc.box(x, y, colW, 40);
    doc.text(x + 4, y + 10, `Analysis ${title[0]}.`, { size: 7.5, italic: true, rgb: GREY });
    return y + 40;
  };
  const reg = l.registered;
  const sexRows = [['FEMALE', reg.female, pct(reg.female_percent)], ['MALE', reg.male, pct(reg.male_percent)]];
  if (reg.not_given) sexRows.push(['NOT GIVEN', reg.not_given, pct(reg.total ? Math.round((reg.not_given / reg.total) * 10000) / 100 : null)]);
  sexRows.push(['TOTAL', reg.total, reg.total ? '100.00%' : '-']);
  const top = doc.y;
  const a = section(colX[0], top, 'A. JOB APPLICANTS REGISTERED', ['SEX', 'NUMBER', 'PERCENT'], sexRows);
  const b = section(colX[1], top, 'B. JOB APPLICANTS REGISTERED BY AGE GROUP', ['AGE GROUP', 'NUMBER'],
    [...l.age_groups.map((g) => [g.label, g.total]), ['TOTAL', reg.total]]);
  const top2 = Math.max(a, b) + 14;
  const vs = l.vacancies_solicited;
  const c2 = section(colX[0], top2, 'C. JOB VACANCIES SOLICITED', ['JOB VACANCIES', 'NUMBER', 'PERCENT'],
    [['LOCAL', vs.local, pct(vs.local_percent)], ['OVERSEAS', vs.overseas, pct(vs.overseas_percent)],
      ['TOTAL', vs.total, vs.total ? '100.00%' : '-'], ['Job posts', vs.job_posts, '']]);
  const d2 = section(colX[1], top2, 'D. JOB APPLICANTS PLACED', ['', 'NUMBER'],
    [['Job applicants referred', l.referred], ['Job applicants placed', l.placed], ['Placed out of referred', pct(l.placed_percent_of_referred)]]);
  doc.y = Math.max(c2, d2) + 14;
  // Activities table for PESO to fill in
  if (!doc.room(90)) doc.newPage();
  const w1 = (R - L) * 0.75;
  headCell(doc, L, doc.y, w1, 15, 'ACTIVITIES/PROGRAMS IMPLEMENTED', { fill: GREEN });
  headCell(doc, L + w1, doc.y, R - L - w1, 15, 'DATE', { fill: GREEN });
  doc.y += 15;
  for (let i = 0; i < 3; i++) { doc.box(L, doc.y, w1, 16); doc.box(L + w1, doc.y, R - L - w1, 16); doc.y += 16; }
}

/** parts: which reports to include (see services/reportParts.js); all four when not given. */
function buildPesoReportPdf(r, sig, parts = REPORT_PARTS) {
  const doc = new Doc();
  if (parts.includes('registered')) registeredPart(doc, r, sig);
  if (parts.includes('placed')) placedPart(doc, r, sig);
  if (parts.includes('vacancies')) vacanciesPart(doc, r, sig);
  if (parts.includes('lmi')) lmiPart(doc, r);
  return writePdf(doc.pages, {
    title: 'PESO reports',
    images: [{ name: 'Im1', data: SEAL, width: SEAL_SIZE, height: SEAL_SIZE }],
  });
}

module.exports = { buildPesoReportPdf };
