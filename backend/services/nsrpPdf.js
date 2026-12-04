'use strict';

// ============================================================
// Filled NSRP Form 1 (January 2017) as a PDF
// The official 2-page form file (assets/nsrp-form-1-january-2017.pdf) is kept byte for byte. The job
// seeker's saved answers are added on top of it as a text layer through a PDF incremental update
// (new objects appended after the original %%EOF), the same way a PDF editor adds typed text.
// No packages: PDF objects are written by hand; fonts are the standard Helvetica and ZapfDingbats
// (built into every PDF viewer, nothing embedded).
// Positions are in PDF points measured from the TOP-LEFT of the A4 page (595.2 x 841.92).
// The signature, its Date and the "FOR USE OF PESO ONLY" part stay blank.
// ============================================================

const fs = require('fs');
const path = require('path');

const FORM_PATH = path.join(__dirname, '..', 'assets', 'nsrp-form-1-january-2017.pdf');
const PAGE_H = 841.92;
// The original file's page objects, content streams and cross-reference data (checked when loading).
const ORIGINAL = { pages: [{ obj: 3, contents: 4 }, { obj: 42, contents: 43 }], size: 770, root: '1 0 R', info: '46 0 R' };

// Helvetica widths (standard AFM, 1/1000 em) for sizing text to its box.
const HELV = {
  ' ': 278, '!': 278, '"': 355, '#': 556, $: 556, '%': 889, '&': 667, "'": 191, '(': 333, ')': 333, '*': 389, '+': 584,
  ',': 278, '-': 333, '.': 278, '/': 278, ':': 278, ';': 278, '<': 584, '=': 584, '>': 584, '?': 556, '@': 1015,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722,
  O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611, '[': 278,
  '\\': 278, ']': 278, _: 556, a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222,
  k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500,
  y: 500, z: 500, '|': 260,
};
const widthOf = (s, size) => [...s].reduce((w, c) => w + (HELV[c] ?? (/[0-9]/.test(c) ? 556 : 667)), 0) * size / 1000;

// Text for a standard font with WinAnsi encoding: accented Latin letters (Ñ, É...) are kept, other
// characters are replaced (the peso sign becomes "PHP ").
function winAnsi(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().replace(/₱\s*/g, 'PHP ')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}
const pdfString = (s) => {
  let out = '(';
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    if (ch === '(' || ch === ')' || ch === '\\') out += `\\${ch}`;
    else if (code > 126) out += `\\${code.toString(8).padStart(3, '0')}`;
    else out += ch;
  }
  return `${out})`;
};

const has = (v) => String(v ?? '').trim() !== '';
const n = (v) => Number(v.toFixed(2));

// ---------- page drawing ----------
class Page {
  constructor() { this.ops = []; this.cut = []; }

  // Writes text inside the box [x0, top, x1, bottom]: bottom-aligned with a little padding, shrunk to fit
  // (9 pt down to 5.5 pt), or wrapped onto 2 lines when the box is tall enough. Anything that still does
  // not fit is listed in `cut` so the caller can warn.
  box(b, value, { size = 9, align = 'left', field } = {}) {
    const s = winAnsi(value);
    if (!s) return;
    const [x0, top, x1, bottom] = b;
    const w = x1 - x0 - 4; const h = bottom - top;
    const tall = h >= 2 * 6.5 + 3;
    let fs = size;
    const floor = tall ? 7 : 5.5; // in a tall box, wrap onto 2 lines before the text gets smaller than 7 pt
    while (fs > floor && widthOf(s, fs) > w) fs -= 0.25;
    if (!tall) while (fs > 5.5 && widthOf(s, fs) > w) fs -= 0.25;
    if (widthOf(s, fs) <= w || !tall) {
      let line = s;
      if (widthOf(line, fs) > w) { while (line && widthOf(line, fs) > w) line = line.slice(0, -1); this.cut.push(field || s); }
      const x = align === 'center' ? x0 + (x1 - x0 - widthOf(line, fs)) / 2 : x0 + 2;
      this.text(x, bottom - Math.max(2.5, (h - fs) / 2 - 0.5), line, fs);
      return;
    }
    // Two lines: split at the space nearest the middle that fits.
    fs = Math.min(size, (h - 3) / 2);
    let best = null;
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== ' ') continue;
      const a = s.slice(0, i); const c = s.slice(i + 1);
      const worst = Math.max(widthOf(a, 1), widthOf(c, 1));
      if (!best || worst < best.worst) best = { a, c, worst };
    }
    const [a, c] = best ? [best.a, best.c] : [s.slice(0, Math.ceil(s.length / 2)), s.slice(Math.ceil(s.length / 2))];
    while (fs > 5 && Math.max(widthOf(a, fs), widthOf(c, fs)) > w) fs -= 0.25;
    const fit = (t) => { let l = t; while (l && widthOf(l, fs) > w) l = l.slice(0, -1); if (l !== t) this.cut.push(field || s); return l; };
    this.text(x0 + 2, bottom - h / 2 - 1, fit(a), fs);
    this.text(x0 + 2, bottom - 2.5, fit(c), fs);
  }

  // Text on a printed underline: starts at x, baseline just above the line.
  line(x, baseline, x1, value, opts = {}) { this.box([x, baseline - 12.5, x1, baseline + 0.5], value, { ...opts, size: opts.size || 9 }); }

  text(x, baseline, s, size) {
    this.ops.push(`BT /PLHelv ${n(size)} Tf ${n(x)} ${n(PAGE_H - baseline)} Td ${pdfString(s)} Tj ET`);
  }

  // A check mark centred on a printed box (centre x, centre y).
  tick(cx, cy, size = 8) {
    // ZapfDingbats "4" (check mark): ink from x 35 to 791 and y -14 to 705 (1/1000 em), so its centre is
    // 0.413 em right of the start and 0.3455 em above the baseline. Box centres were measured on the form.
    this.ops.push(`BT /PLZapf ${n(size)} Tf ${n(cx - 0.413 * size)} ${n(PAGE_H - cy - 0.3455 * size)} Td (4) Tj ET`);
  }

  stream() { return `Q q 0 0 0 rg\n${this.ops.join('\n')}\n`; }
}

// ---------- form layout (points from the top-left) ----------
const mdy = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v instanceof Date ? v.toISOString() : String(v ?? ''));
  return m ? `${m[2]}/${m[3]}/${m[1]}` : winAnsi(v);
};
const listOf = (arr, legacy) => {
  if (Array.isArray(arr) && arr.some(has)) return arr.map((v) => String(v ?? ''));
  return String(legacy ?? '').split(/\n|;/).map((s) => s.trim()).filter(Boolean);
};
const lower = (v) => String(v ?? '').trim().toLowerCase();

function drawPage1(p, base, full) {
  // Name row (above the dashed line)
  p.box([31, 140, 162, 162], base.last_name, { field: 'Surname' });
  p.box([163, 140, 300, 162], base.first_name, { field: 'First name' });
  p.box([300, 140, 432, 162], base.middle_name, { field: 'Middle name' });
  p.box([432, 140, 567, 162], full.suffix, { field: 'Suffix' });

  p.box([169, 178, 315, 192], mdy(base.date_of_birth), { field: 'Date of birth' });
  p.box([412, 178, 567, 192], full.place_of_birth, { field: 'Place of birth' });
  if (lower(base.gender) === 'male') p.tick(178.4, 197.8);
  if (lower(base.gender) === 'female') p.tick(251.4, 197.8);
  p.box([169, 206, 315, 228], full.religion, { field: 'Religion' });

  const civil = { single: [108.1, 235.6], separated: [202, 235.6], married: [108.1, 249.2], 'live-in': [202, 249.2], widowed: [108.1, 263.4] }[lower(base.civil_status)];
  if (civil) p.tick(...civil);

  // Present address
  p.box([412, 206, 567, 228], [full.house_street, full.village].filter(has).join(', '), { field: 'House No./Street, Village' });
  p.box([412, 229, 567, 242], full.barangay, { field: 'Barangay' });
  p.box([412, 243, 567, 256], base.city, { field: 'Municipality/City' });
  p.box([412, 257, 567, 270], base.province, { field: 'Province' });

  p.box([121, 271, 315, 284.5], full.tin, { field: 'TIN' });
  p.box([121, 284.5, 315, 298.5], full.gsis_sss_no, { field: 'GSIS/SSS ID No.' });
  p.box([121, 298.5, 315, 312.5], full.pagibig_no, { field: 'PAG-IBIG No.' });
  p.box([121, 312.5, 315, 326.5], full.philhealth_no, { field: 'PhilHealth No.' });
  p.box([441, 271, 567, 284.5], full.height, { field: 'Height' });
  p.box([441, 284.5, 567, 298.5], full.email_address, { field: 'Email address' });
  p.box([441, 298.5, 567, 312.5], full.landline_number, { field: 'Landline number' });
  p.box([441, 312.5, 567, 326.5], full.cell_phone_number, { field: 'Cellphone number' });

  // Disability
  const dis = Array.isArray(full.disabilities) ? full.disabilities.map(lower)
    : ['visual', 'hearing', 'speech', 'physical'].filter((d) => lower(full.disability).includes(d));
  const disBox = { visual: [131.5, 334], speech: [210.4, 334], others: [286.1, 334], hearing: [131.5, 349.8], physical: [210.4, 348.2] };
  for (const d of dis) if (disBox[d]) p.tick(...disBox[d]);
  if (dis.includes('others') || has(full.disability_other)) p.line(279, 350.5, 366, full.disability_other, { field: 'Disability (others)' });

  // Employment status / type
  const status = lower(base.employment_status);
  if (status === 'employed') p.tick(117.5, 367.5);
  if (status === 'unemployed') p.tick(244.5, 366.9);
  const type = {
    'wage employed': [132.6, 393.5], 'self employed': [132.6, 417.9], 'new entrant/fresh graduate': [260.2, 394.6],
    'finished contract': [260.9, 415.7], resigned: [260.9, 436.9], retired: [260.9, 460.2],
    'terminated/laidoff(local)': [403.4, 393.6], 'terminated/laidoff(abroad)': [404.2, 416.2], others: [404.2, 447.1],
  }[lower(full.employment_type)];
  if (type) p.tick(...type);
  if (lower(full.employment_type) === 'terminated/laidoff(abroad)') p.line(474, 431.5, 526, full.terminated_abroad_country, { field: 'Country (terminated abroad)' });
  if (lower(full.employment_type) === 'others') p.line(478, 452.5, 516, full.employment_type_other, { field: 'Employment type (others)' });

  // Looking for work: the printed line has a single box, placed before "No"; "Yes" gets a mark before the word.
  if (lower(full.looking_for_work) === 'yes') p.tick(195, 477);
  if (lower(full.looking_for_work) === 'no') p.tick(228, 477);
  p.line(455, 481, 498, full.looking_duration, { field: 'How long looking for work' });
  if (lower(full.willing_to_work_immediately) === 'yes') p.tick(193, 489);
  if (lower(full.willing_to_work_immediately) === 'no') p.tick(228.5, 488.9);
  p.line(322, 494.5, 501, full.available_when, { field: 'If no, when' });
  if (lower(full.four_ps_beneficiary) === 'yes') p.tick(159.7, 510.6);
  if (lower(full.four_ps_beneficiary) === 'no') p.tick(193.4, 511.4);
  p.line(336, 516.5, 450, full.household_id, { field: '4Ps Household ID No.' });

  // II. Job preference
  const occ = listOf(full.preferred_occupation_list, full.preferred_occupations || base.preferred_occupation);
  [[556, 578], [578, 600], [600, 622.5], [622.5, 645]].forEach(([t, b], i) => p.box([50, t, 185, b], occ[i], { field: `Preferred occupation ${i + 1}` }));
  const where = lower(full.preferred_work_location);
  if (/\blocal\b/.test(where)) p.tick(194.1, 562.2);
  if (/\boverseas\b/.test(where)) p.tick(356.2, 562.8);
  const loc = listOf(full.local_location_list, full.preferred_local_locations);
  const ovs = listOf(full.overseas_location_list, full.preferred_overseas_locations);
  [[578, 600], [600, 622.5], [622.5, 645]].forEach(([t, b], i) => {
    p.box([207, t, 347, b], loc[i], { field: `Local location ${i + 1}` });
    p.box([375, t, 567, b], ovs[i], { field: `Overseas location ${i + 1}` });
  });
  p.box([154, 645, 259, 667.5], full.expected_salary, { field: 'Expected salary' });
  p.box([338, 645, 412, 667.5], full.passport_number, { field: 'Passport No.' });
  p.box([491, 645, 567, 667.5], full.passport_expiry, { field: 'Passport expiry date' });

  // III. Language / dialect proficiency
  const cols = { read: 195.5, write: 315, speak: 423.5, understand: 520.5 };
  const rows = { english: 716, filipino: 736, other: 756 };
  const langs = full.languages || {};
  for (const [lang, cy] of Object.entries(rows)) {
    const row = langs[lang] || {};
    for (const [skill, cx] of Object.entries(cols)) if (row[skill] === true) p.tick(cx, cy);
  }
  if (has(langs.other?.name)) p.line(68, 755.5, 121, langs.other.name, { field: 'Other language' });
}

// Profiles encoded before the form's tables were added keep their answers as summary text (one line per
// row); those lines are written across the row so nothing saved is left off the form.
const filledRow = (r) => !!r && typeof r === 'object' && Object.values(r).some(has);
const legacyLines = (v) => (has(v) ? String(v).split('\n').map((l) => l.trim()).filter(Boolean) : null);

function drawPage2(p, full) {
  // IV. Educational background
  const edu = full.education || {};
  const eduRows = { elementary: [63, 85.5], secondary: [85.5, 108], tertiary: [108, 130.5], graduate: [130.5, 157] };
  const cols = [['school', 95, 257], ['course', 257, 361], ['year_graduated', 361, 410], ['level_reached', 410, 473], ['year_last_attended', 473, 518], ['awards', 518, 568]];
  for (const [level, [t, b]] of Object.entries(eduRows)) {
    const row = edu[level] || {};
    const legacy = full[`${level === 'graduate' ? 'graduate_studies' : level}_background`];
    if (!filledRow(row) && has(legacy)) { p.box([95, t, 568, b], legacy, { field: `Education ${level}` }); continue; }
    for (const [k, x0, x1] of cols) p.box([x0, t, x1, b], row[k], { field: `Education ${level} ${k}`, align: /year/.test(k) ? 'center' : 'left' });
  }

  // V. Technical/vocational and other training (3 rows)
  const training = Array.isArray(full.training_rows) ? full.training_rows : [];
  const trainingText = !training.some(filledRow) && legacyLines(full.trainings);
  [[193, 206], [206, 220], [220, 234]].forEach(([t, b], i) => {
    if (trainingText) { p.box([50, t, 568, b], trainingText[i], { field: `Training ${i + 1}` }); return; }
    const r = training[i] || {};
    p.box([50, t, 243.5, b], r.course, { field: `Training ${i + 1} course` });
    p.box([243.5, t, 329, b], r.duration, { field: `Training ${i + 1} duration` });
    p.box([329, t, 459.5, b], r.institution, { field: `Training ${i + 1} institution` });
    p.box([459.5, t, 568, b], r.certificate, { field: `Training ${i + 1} certificate` });
  });

  // VI. Eligibility / professional license (2 rows each)
  const elig = Array.isArray(full.eligibility_rows) ? full.eligibility_rows : [];
  const lic = Array.isArray(full.license_rows) ? full.license_rows : [];
  const eligText = !elig.some(filledRow) && !lic.some(filledRow) && legacyLines(full.eligibility_license);
  [[263, 276.5], [276.5, 290]].forEach(([t, b], i) => {
    if (eligText) { p.box([50, t, 320, b], eligText[i], { field: `Eligibility ${i + 1}` }); return; }
    const e = elig[i] || {}; const l = lic[i] || {};
    p.box([50, t, 165.5, b], e.eligibility, { field: `Eligibility ${i + 1}` });
    p.box([165.5, t, 212, b], e.rating, { field: `Eligibility ${i + 1} rating`, align: 'center' });
    p.box([212, t, 320, b], e.exam_date, { field: `Eligibility ${i + 1} exam date`, align: 'center' });
    p.box([343, t, 473, b], l.license, { field: `License ${i + 1}` });
    p.box([473, t, 568, b], l.valid_until, { field: `License ${i + 1} valid until`, align: 'center' });
  });

  // VII. Work experience (5 rows)
  const work = Array.isArray(full.work_rows) ? full.work_rows : [];
  const workText = !work.some(filledRow) && legacyLines(full.work_experience);
  [[338, 352], [352, 366], [366, 380], [380, 394], [394, 408]].forEach(([t, b], i) => {
    if (workText) { p.box([28, t, 568, b], workText[i], { field: `Work ${i + 1}` }); return; }
    const r = work[i] || {};
    p.box([28, t, 135, b], r.company, { field: `Work ${i + 1} company` });
    p.box([135, t, 243.5, b], r.address, { field: `Work ${i + 1} address` });
    p.box([243.5, t, 351.5, b], r.position, { field: `Work ${i + 1} position` });
    p.box([351.5, t, 459.5, b], r.dates, { field: `Work ${i + 1} dates`, align: 'center' });
    p.box([459.5, t, 568, b], r.status, { field: `Work ${i + 1} status`, align: 'center' });
  });

  // VIII. Other skills acquired without formal training
  const skillBoxes = {
    'auto mechanic': [37.4, 427.2], beautician: [37.4, 440.7], 'carpentry work': [37.4, 454.2], 'computer literate': [37.4, 467.7],
    'domestic chores': [37.4, 484.9], driver: [37.4, 498.4],
    electrician: [235.7, 427.2], embroidery: [235.7, 440.7], gardening: [235.7, 454.2], masonry: [235.7, 471.9],
    'painter/artist': [235.7, 484.9], 'painting jobs': [235.7, 498.4],
    photography: [415.7, 427.2], plumbing: [415.7, 440.7], 'sewing dresses': [415.7, 454.2], stenography: [415.7, 471.9],
    tailoring: [415.7, 484.9], others: [415.7, 498.4],
  };
  const checked = Array.isArray(full.other_skills_checked) ? full.other_skills_checked.map(lower)
    // Older profiles: whole items of the summary only; the "Others: ..." free text never ticks a box.
    : (() => {
      const items = String(full.other_skills_acquired || '').split(/\n|,|;/).map(lower).filter((s) => s && !s.startsWith('others:'));
      return Object.keys(skillBoxes).filter((s) => s !== 'others' && items.includes(s));
    })();
  for (const s of checked) if (skillBoxes[s]) p.tick(...skillBoxes[s]);
  if (has(full.other_skills_other)) {
    p.tick(...skillBoxes.others);
    p.line(434, 516.5, 538, full.other_skills_other, { field: 'Other skills (others)' });
  }

  // Certification: the signature and its Date stay blank; the applicant signs and dates the printed copy
  // (decided 2026-12-01; PESO may later ask for the in-app certification date here).
}

// ---------- PDF incremental update ----------
let formBytes = null;
function loadForm() {
  if (formBytes) return formBytes;
  const bytes = fs.readFileSync(FORM_PATH);
  const text = bytes.toString('latin1');
  for (const { obj } of ORIGINAL.pages) {
    if (!new RegExp(`\\n${obj} 0 obj\\r?\\n<</Type/Page/`).test(text)) throw new Error('NSRP form file is not the expected January 2017 file');
  }
  formBytes = bytes;
  return bytes;
}

// The original page dictionary with our fonts added to its resources and our streams around its contents.
function pageDict(text, obj, contents, before, overlay) {
  const start = text.indexOf(`\n${obj} 0 obj`);
  const dictStart = text.indexOf('<<', start);
  const end = text.indexOf('endobj', dictStart);
  let dict = text.slice(dictStart, end).trim();
  dict = dict.replace('/Font<<', '/Font<</PLHelv 770 0 R/PLZapf 771 0 R');
  dict = dict.replace(`/Contents ${contents} 0 R`, `/Contents[${before} 0 R ${contents} 0 R ${overlay} 0 R]`);
  if (!dict.includes('/PLHelv') || !dict.includes(`/Contents[${before}`)) throw new Error('NSRP form page could not be updated');
  return dict;
}

/**
 * Builds the filled form. `profile` = a job_seekers row (nsrp_full_data may be a JSON string or object).
 * Returns { pdf: Buffer, cut: [field names whose text did not fully fit] }.
 */
function buildNsrpPdf(profile) {
  const original = loadForm();
  const text = original.toString('latin1');
  let full = profile.nsrp_full_data || {};
  if (typeof full === 'string') { try { full = JSON.parse(full); } catch { full = {}; } }

  const p1 = new Page(); const p2 = new Page();
  drawPage1(p1, profile, full);
  drawPage2(p2, full);

  // New objects: 770 Helvetica, 771 ZapfDingbats, 772 "q" (saves the graphics state before the original
  // content), 773/774 the answers for pages 1/2, then the two updated page objects (same numbers as before).
  const objects = [
    [770, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'],
    [771, '<</Type/Font/Subtype/Type1/BaseFont/ZapfDingbats>>'],
    [772, streamObj('q\n')],
    [773, streamObj(p1.stream())],
    [774, streamObj(p2.stream())],
    [ORIGINAL.pages[0].obj, pageDict(text, ORIGINAL.pages[0].obj, ORIGINAL.pages[0].contents, 772, 773)],
    [ORIGINAL.pages[1].obj, pageDict(text, ORIGINAL.pages[1].obj, ORIGINAL.pages[1].contents, 772, 774)],
  ];
  const prev = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)[1]);
  const id = /\/ID\s*(\[<[0-9A-Fa-f]+><[0-9A-Fa-f]+>\])/.exec(text.slice(text.lastIndexOf('trailer')))[1];

  const parts = [original, Buffer.from('\n', 'latin1')];
  let offset = original.length + 1;
  const offsets = {};
  for (const [num, body] of objects) {
    const chunk = Buffer.from(`${num} 0 obj\n${body}\nendobj\n`, 'latin1');
    offsets[num] = offset; offset += chunk.length; parts.push(chunk);
  }
  const nums = Object.keys(offsets).map(Number).sort((a, b) => a - b);
  let xref = 'xref\n';
  // Subsections of consecutive object numbers.
  for (let i = 0; i < nums.length;) {
    let j = i; while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    xref += `${nums[i]} ${j - i + 1}\n`;
    for (let k = i; k <= j; k++) xref += `${String(offsets[nums[k]]).padStart(10, '0')} 00000 n\r\n`;
    i = j + 1;
  }
  xref += `trailer\n<</Size ${ORIGINAL.size + 5}/Root ${ORIGINAL.root}/Info ${ORIGINAL.info}/ID${id}/Prev ${prev}>>\nstartxref\n${offset}\n%%EOF\n`;
  parts.push(Buffer.from(xref, 'latin1'));
  return { pdf: Buffer.concat(parts), cut: [...new Set([...p1.cut, ...p2.cut])] };
}

function streamObj(content) {
  const data = Buffer.from(content, 'latin1');
  return `<</Length ${data.length}>>\nstream\n${content}\nendstream`;
}

module.exports = { buildNsrpPdf, winAnsi, widthOf, pdfString };
