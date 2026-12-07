'use strict';

// ============================================================
// PESO report as a PDF (temporary format): DOLE SPRS "Public Employment Services through PESO" section
// Laid out like the SPRS form: title, Period covered, PESO, one table (Program/Indicators | Actual
// Accomplishments: Total, Female | Remarks), notes, and Prepared by / Certified correct by for signing.
// No packages: the PDF is written by hand with the standard Helvetica fonts (built into every PDF viewer).
// Input: the object from services/sprsReport.js buildSprsReport(). Positions are in points from the TOP-LEFT
// of an A4 page (595.2 x 841.92).
// ============================================================

const { winAnsi, widthOf, pdfString } = require('./nsrpPdf');

const W = 595.2;
const H = 841.92;
const LEFT = 42;
const RIGHT = W - 42;
const BOTTOM = 70; // room for the page footer
// Table columns: Program/Indicators | Total | Female | Remarks
const COL = { ind: LEFT, total: 318, female: 378, remarks: 438, end: RIGHT };
const BOLD = 1.07; // Helvetica-Bold is a little wider than Helvetica; wrap with a safety margin
const BLUE = [0.16, 0.42, 0.68];
const PEACH = [0.99, 0.89, 0.84];
const GREY_LINE = [0.72, 0.72, 0.72];

const n = (v) => Number(v.toFixed(2));
const fmt = (v) => (v === null || v === undefined ? '' : Number(v).toLocaleString('en-US'));
const textWidth = (s, size, bold) => widthOf(winAnsi(s), size) * (bold ? BOLD : 1);

/** Splits text into lines no wider than `width`. Words longer than a line are kept whole. */
function wrap(text, size, width, bold = false) {
  const words = winAnsi(text).split(' ').filter(Boolean);
  const lines = [];
  let cur = '';
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && textWidth(next, size, bold) > width) { lines.push(cur); cur = word; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

class Doc {
  constructor() { this.pages = []; this.newPage(); }
  newPage() { this.ops = []; this.pages.push(this.ops); this.y = 48; }
  fill(rgb) { this.ops.push(`${rgb.map(n).join(' ')} rg`); }
  stroke(rgb) { this.ops.push(`${rgb.map(n).join(' ')} RG`); }
  rect(x, top, w, h, rgb) { this.fill(rgb); this.ops.push(`${n(x)} ${n(H - top - h)} ${n(w)} ${n(h)} re f`); this.fill([0, 0, 0]); }
  line(x, top, x1, top1, rgb = [0, 0, 0], width = 0.6) {
    this.stroke(rgb);
    this.ops.push(`${n(width)} w ${n(x)} ${n(H - top)} m ${n(x1)} ${n(H - top1)} l S`);
  }
  text(x, baseline, s, { size = 9, bold = false, italic = false, rgb = [0, 0, 0], align = 'left' } = {}) {
    const t = winAnsi(s);
    if (!t) return;
    const font = bold ? '/F2' : italic ? '/F3' : '/F1';
    const w = textWidth(t, size, bold);
    const tx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    this.fill(rgb);
    this.ops.push(`BT ${font} ${n(size)} Tf ${n(tx)} ${n(H - baseline)} Td ${pdfString(t)} Tj ET`);
    this.fill([0, 0, 0]);
  }
  /** Starts a new page when `needed` points do not fit above the footer. Returns true if it did. */
  room(needed) {
    if (this.y + needed <= H - BOTTOM) return false;
    this.newPage();
    return true;
  }
}

// ---------- parts of the report ----------

function header(doc, r) {
  const top = doc.y;
  doc.text(W / 2, top + 14, 'PESO STATISTICAL PERFORMANCE REPORTING SYSTEM', { size: 13, bold: true, align: 'center' });
  doc.text(W / 2, top + 31, `Period covered: ${r.period.label}`, { size: 10.5, align: 'center' });
  doc.line(LEFT, top + 56, RIGHT, top + 56, [0, 0, 0], 1.2);
  doc.text(LEFT, top + 73, 'PESO:', { size: 10.5 });
  doc.text(LEFT + 36, top + 73, r.peso, { size: 10.5, bold: true });
  doc.text(RIGHT, top + 73, `Generated: ${r.generated_at}`, { size: 8, rgb: [0.35, 0.35, 0.35], align: 'right' });
  doc.y = top + 84;
}

function tableHead(doc) {
  const top = doc.y;
  doc.line(LEFT, top, RIGHT, top, [0, 0, 0], 1);
  doc.text((COL.ind + COL.total) / 2, top + 21, 'Program/Indicators', { size: 9.5, bold: true, align: 'center' });
  doc.text((COL.total + COL.remarks) / 2, top + 12, 'Actual Accomplishments', { size: 8.5, align: 'center' });
  doc.line(COL.total + 4, top + 16, COL.remarks - 4, top + 16, GREY_LINE);
  doc.text((COL.total + COL.female) / 2, top + 27, 'Total', { size: 9, align: 'center' });
  doc.text((COL.female + COL.remarks) / 2, top + 27, 'Female', { size: 9, align: 'center' });
  doc.text((COL.remarks + COL.end) / 2, top + 21, 'Remarks', { size: 9.5, bold: true, align: 'center' });
  doc.line(LEFT, top + 33, RIGHT, top + 33, [0, 0, 0], 1);
  // Same borders as the rows: outer edges, and the column lines (Total/Female share the top label)
  doc.line(LEFT, top, LEFT, top + 33, [0, 0, 0], 1);
  doc.line(RIGHT, top, RIGHT, top + 33, [0, 0, 0], 1);
  doc.line(COL.total, top, COL.total, top + 33, GREY_LINE, 0.5);
  doc.line(COL.remarks, top, COL.remarks, top + 33, GREY_LINE, 0.5);
  doc.line(COL.female, top + 16, COL.female, top + 33, GREY_LINE, 0.5);
  doc.y = top + 33;
}

function band(doc, label, { rgb = BLUE, textRgb = [1, 1, 1], size = 9.5 } = {}) {
  if (doc.room(18 + 22)) tableHead(doc); // a band never sits alone at the bottom of a page
  doc.rect(LEFT, doc.y, RIGHT - LEFT, 16, rgb);
  doc.text(LEFT + 4, doc.y + 11.5, label, { size, bold: true, rgb: textRgb });
  doc.y += 16;
}

/** One table row. level 0 = indicator, 1 = sub-indicator (indented). total/female: numbers or text. */
function row(doc, label, total, female, remarks, level = 0) {
  const indent = 14 + level * 16;
  const labelLines = wrap(label, 9, COL.total - COL.ind - indent - 6);
  const remarkLines = remarks ? wrap(remarks, 7.5, COL.end - COL.remarks - 8) : [];
  const h = Math.max(labelLines.length * 11, remarkLines.length * 9.5) + 8;
  if (doc.room(h)) tableHead(doc);
  const top = doc.y;
  labelLines.forEach((l, i) => doc.text(COL.ind + indent, top + 12 + i * 11, l, { size: 9, rgb: level ? [0.1, 0.1, 0.1] : [0, 0, 0] }));
  const cell = (v) => (typeof v === 'number' ? fmt(v) : (v ?? ''));
  const strong = (v) => v !== '' && v !== '-' && v !== null && v !== undefined; // a value, not "-" or blank
  doc.text((COL.total + COL.female) / 2, top + 12, cell(total), { size: 9.5, bold: strong(total), align: 'center' });
  doc.text((COL.female + COL.remarks) / 2, top + 12, cell(female), { size: 9.5, bold: strong(female), align: 'center' });
  remarkLines.forEach((l, i) => doc.text(COL.remarks + 4, top + 11 + i * 9.5, l, { size: 7.5, rgb: [0.25, 0.25, 0.25] }));
  doc.y = top + h;
  doc.line(LEFT, doc.y, RIGHT, doc.y, GREY_LINE, 0.5);
  // Column lines for this row
  for (const x of [COL.total, COL.female, COL.remarks]) doc.line(x, top, x, doc.y, GREY_LINE, 0.5);
  doc.line(LEFT, top, LEFT, doc.y, [0, 0, 0], 1);
  doc.line(RIGHT, top, RIGHT, doc.y, [0, 0, 0], 1);
}

function closeTable(doc) { doc.line(LEFT, doc.y, RIGHT, doc.y, [0, 0, 0], 1); doc.y += 14; }

function notes(doc, list) {
  const lines = list.map((t) => wrap(t, 8, RIGHT - LEFT - 14));
  const h = 14 + lines.reduce((s, l) => s + l.length * 10 + 2, 0);
  doc.room(h);
  doc.text(LEFT, doc.y + 8, 'Notes', { size: 9, bold: true });
  doc.y += 14;
  for (const l of lines) {
    doc.text(LEFT + 2, doc.y + 8, '-', { size: 8 });
    l.forEach((line, i) => doc.text(LEFT + 12, doc.y + 8 + i * 10, line, { size: 8, rgb: [0.2, 0.2, 0.2] }));
    doc.y += l.length * 10 + 2;
  }
}

function signatures(doc) {
  doc.room(70);
  doc.y += 22;
  const top = doc.y;
  const col = (x, label) => {
    doc.text(x, top + 8, label, { size: 9 });
    doc.line(x, top + 38, x + 200, top + 38, [0, 0, 0], 0.6);
    doc.text(x, top + 48, 'Signature over printed name', { size: 7.5, rgb: [0.35, 0.35, 0.35] });
    doc.text(x, top + 64, 'Date:', { size: 9 });
    doc.line(x + 26, top + 66, x + 120, top + 66, [0, 0, 0], 0.6);
  };
  col(LEFT, 'Prepared by:');
  col(W / 2 + 10, 'Certified correct by:');
  doc.y = top + 72;
}

// ---------- the report ----------

function buildReportPdf(r) {
  const doc = new Doc();
  const pes = r.public_employment_services;
  const act = r.peso_link_activity;
  const NOT_RECORDED = 'Not recorded in PESO-Link';

  header(doc, r);
  tableHead(doc);
  band(doc, 'Job Search Assistance', { rgb: PEACH, textRgb: [0, 0, 0] });
  band(doc, 'Public Employment Services through PESO');
  row(doc, 'Number of Job vacancies solicited', pes.job_vacancies_solicited.total, '',
    `From ${fmt(pes.job_vacancies_solicited.job_posts)} job post${pes.job_vacancies_solicited.job_posts === 1 ? '' : 's'} posted in the period`);
  const noSex = pes.job_applicants_registered.sex_not_given;
  row(doc, 'Number of Job applicants registered', pes.job_applicants_registered.total, pes.job_applicants_registered.female,
    `Job seeker accounts created in the period${noSex ? `. ${fmt(noSex)} ${noSex === 1 ? 'has' : 'have'} not given their sex yet.` : ''}`);
  row(doc, 'Number of Job applicants referred', pes.job_applicants_referred.total, pes.job_applicants_referred.female,
    `${fmt(pes.job_applicants_referred.referral_entries)} referral${pes.job_applicants_referred.referral_entries === 1 ? '' : 's'} in all (one job seeker can be referred to several jobs)`);
  row(doc, 'Job applicants referred for placement', pes.referred_for_placement.total, pes.referred_for_placement.female, '', 1);
  row(doc, 'Job applicants referred for training', '-', '-', NOT_RECORDED, 1);
  row(doc, 'Number of Job applicants placed', pes.job_applicants_placed.total, pes.job_applicants_placed.female,
    'Still Hired, with the Hired change in the period');
  row(doc, 'Private sector', '-', '-', NOT_RECORDED, 1);
  row(doc, 'Government sector', '-', '-', NOT_RECORDED, 1);
  row(doc, 'Overseas', '-', '-', NOT_RECORDED, 1);
  row(doc, 'Placement Rate', pes.placement_rate === null ? '-' : `${pes.placement_rate.toFixed(1)}%`, '',
    pes.placement_rate === null ? 'No referrals in this period' : 'Placed / referred x 100');
  band(doc, 'PESO-Link activity (not an SPRS indicator)', { rgb: PEACH, textRgb: [0, 0, 0] });
  row(doc, 'NSRP profiles verified by PESO', act.nsrp_profiles_verified, '', 'Latest verification date in the period');
  row(doc, 'NSRP form pages scanned (OCR Assistant)', act.nsrp_pages_scanned, '',
    `${fmt(act.nsrp_pages_confirmed)} confirmed by the job seeker`);
  row(doc, 'Active employers', act.active_employers, '', 'As of the day this report was made');
  row(doc, 'Active job posts', act.active_job_posts, '', 'As of the day this report was made');
  closeTable(doc);
  // The two "as of" rows already say so in Remarks.
  notes(doc, r.notes.filter((t) => !/as of the day this report was made\.$/i.test(t)));
  signatures(doc);

  return writePdf(doc.pages);
}

// ---------- PDF file ----------

/**
 * pages: arrays of drawing operators (A4 portrait), or { ops, w, h, left, right } for another page size.
 * footerText: the small grey line at the bottom left of every page (with "Page x of y"); footer: false leaves both out.
 * images: pictures (baseline RGB JPEG) every page can draw, e.g. [{ name: 'Im1', data, width, height }].
 */
function writePdf(pages, { footerText = 'PESO-Link MisOr - PESO report', title = 'PESO report', images = [], footer = true } = {}) {
  const objs = []; // 1-based object bodies
  const add = (body) => { objs.push(body); return objs.length; };
  const catalog = add(null);
  const pagesObj = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const f3 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');
  // Pictures (baseline JPEG, RGB): { name: 'Im1', data, width, height }; drawn with `/Im1 Do`.
  const xobjects = images.map((im) => {
    const obj = add(`<< /Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>\nstream\n${im.data.toString('latin1')}\nendstream`);
    return `/${im.name} ${obj} 0 R`;
  });
  const xobjectRes = xobjects.length ? ` /XObject << ${xobjects.join(' ')} >>` : '';
  const kids = [];
  pages.forEach((page, i) => {
    const ops = Array.isArray(page) ? page : page.ops;
    const pw = page.w || W;
    const ph = page.h || H;
    const left = page.left || LEFT;
    const right = page.right || RIGHT;
    const footerOps = !footer ? [] : [
      `0.4 0.4 0.4 rg BT /F1 7.5 Tf ${left} 36 Td ${pdfString(winAnsi(footerText))} Tj ET`,
      `BT /F1 7.5 Tf ${n(right - widthOf(`Page ${i + 1} of ${pages.length}`, 7.5))} 36 Td ${pdfString(`Page ${i + 1} of ${pages.length}`)} Tj ET 0 0 0 rg`,
    ];
    const content = Buffer.from([...ops, ...footerOps].join('\n'), 'latin1');
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content.toString('latin1')}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${pw} ${ph}] /Contents ${stream} 0 R /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >>${xobjectRes} >> >>`));
  });
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title ${pdfString(winAnsi(title))} /Producer ${pdfString('PESO-Link MisOr')} >>`);

  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** "PESO-Link-Report-2026-12-01-to-2026-12-31.pdf" */
const reportFileName = (from, to) => `PESO-Link-Report-${from}${from === to ? '' : `-to-${to}`}.pdf`;

module.exports = { buildReportPdf, reportFileName, wrap, writePdf, textWidth };
