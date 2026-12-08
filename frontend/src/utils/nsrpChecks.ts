// ============================================================
// Answer checks for the NSRP form (panel re-demo, Dec 2026), used by the job seeker's Profile and PESO Admin's
// "Encode NSRP Form" screen before Save and Submit. They catch half-filled or impossible answers; boxes that
// are optional on the paper NSRP Form 1 stay optional.
//  - Educational background: a level counts once its School is filled in, and levels go in order.
//  - Table rows (training, eligibility, license, work): a row with any answer needs its name.
//  - "Others, specify" answers need the text.
//  - Formats: names without numbers, cellphone 09XXXXXXXXX, landline digits, email, height, ID numbers, years.
// No React Native imports here, so the same rules can be tested on their own.
// ============================================================

export type AnswerProblem = {
  /** The form box the note goes under, e.g. "cell_phone_number" or "work_rows.0.company". */
  key: string;
  /** Short note shown under the box. */
  message: string;
  /** Line in the "Complete the required items" list. */
  label: string;
};

export const EDUCATION_LEVELS = [
  { key: 'elementary', label: 'Elementary' }, { key: 'secondary', label: 'Secondary' },
  { key: 'tertiary', label: 'Tertiary' }, { key: 'graduate', label: 'Graduate Studies' },
];
const EDUCATION_LEGACY: Record<string, string> = {
  elementary: 'elementary_background', secondary: 'secondary_background',
  tertiary: 'tertiary_background', graduate: 'graduate_studies_background',
};

const has = (v: any) => String(v ?? '').trim().length > 0;
// Keys starting with "__" are internal (e.g. an OCR row number), not answers.
const rowHasAnswer = (row: any) => !!row && typeof row === 'object'
  && Object.entries(row).some(([k, v]) => !k.startsWith('__') && has(v));

/** The level has any answer (a box in its row, or an older free-text summary). */
export function educationLevelHasAnswer(full: Record<string, any>, key: string) {
  return rowHasAnswer((full.education || {})[key]) || has(full[EDUCATION_LEGACY[key]]);
}
/** The level counts as filled in: its School is typed (older profiles: only a free-text summary). */
export function educationLevelDone(full: Record<string, any>, key: string) {
  const row = (full.education || {})[key];
  if (rowHasAnswer(row)) return has(row.school);
  return has(full[EDUCATION_LEGACY[key]]);
}

const digits = (v: any) => String(v ?? '').replace(/\D/g, '');
const clean = (v: any) => String(v ?? '').trim();

export function cellphoneProblem(v: any) {
  const s = clean(v).replace(/[\s-]/g, '');
  if (!s) return '';
  if (/^09\d{9}$/.test(s) || /^\+639\d{9}$/.test(s)) return '';
  return 'Use 11 digits starting with 09.';
}
export function landlineProblem(v: any) {
  const s = clean(v);
  if (!s) return '';
  const n = digits(s).length;
  if (/^[\d\s()+-]+$/.test(s) && n >= 7 && n <= 11) return '';
  return 'Digits only, or leave blank.';
}
export function emailProblem(v: any) {
  const s = clean(v);
  if (!s) return '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? '' : 'Enter a valid email address (e.g. name@gmail.com).';
}
// Height: a number with an optional unit: 160, 160 cm, 1.60 m, 5'3", 5 ft 3 in.
const HEIGHT_RE = /^\d{1,3}(\.\d{1,2})?\s*(cm|m|ft|feet|'|’)?\s*(\d{1,2}(\.\d)?\s*(in|inches|"|''|”)?)?$/i;
export function heightProblem(v: any) {
  const s = clean(v).replace(/\.$/, '');
  if (!s) return '';
  return HEIGHT_RE.test(s) ? '' : 'Enter the height as a number (e.g. 160 cm or 5\'3").';
}
export function idNumberProblem(v: any) {
  const s = clean(v);
  if (!s) return '';
  return /^[\d\s-]+$/.test(s) && digits(s).length > 0 ? '' : 'Digits only, or leave blank.';
}
export function nameProblem(v: any) {
  return /\d/.test(clean(v)) ? 'Names cannot have numbers.' : '';
}
/** A year box: 4 digits, not after this year, not before the birth year. */
export function yearProblem(v: any, birthYear: number | null, now = new Date()) {
  const s = clean(v);
  if (!s) return '';
  if (!/^\d{4}$/.test(s)) return 'Enter a 4-digit year (e.g. 2015).';
  const y = Number(s);
  if (y > now.getFullYear()) return `The year cannot be later than ${now.getFullYear()}.`;
  if (birthYear && y <= birthYear) return `The year must be after your birth year (${birthYear}).`;
  if (y < 1900) return 'Enter a 4-digit year (e.g. 2015).';
  return '';
}

const TABLES = [
  { key: 'training_rows', name: 'course', what: 'training course name', title: 'Training' },
  { key: 'eligibility_rows', name: 'eligibility', what: 'eligibility name', title: 'Eligibility' },
  { key: 'license_rows', name: 'license', what: 'license name', title: 'License' },
  { key: 'work_rows', name: 'company', what: 'company name', title: 'Work experience' },
  { key: 'work_rows', name: 'position', what: 'position', title: 'Work experience' },
];

/** Every answer problem in the form, in form order. `form` = base fields (names, date_of_birth), `full` = NSRP data. */
export function nsrpAnswerProblems(form: Record<string, any>, full: Record<string, any>, now = new Date()): AnswerProblem[] {
  const out: AnswerProblem[] = [];
  const add = (key: string, message: string, label: string) => { if (message) out.push({ key, message, label }); };

  // I. Personal information
  add('last_name', nameProblem(form.last_name), 'Surname: no numbers');
  add('first_name', nameProblem(form.first_name), 'First name: no numbers');
  add('middle_name', nameProblem(form.middle_name), 'Middle name: no numbers');
  (['tin', 'gsis_sss_no', 'pagibig_no', 'philhealth_no'] as const).forEach((k) => {
    const label = { tin: 'TIN', gsis_sss_no: 'GSIS/SSS ID No.', pagibig_no: 'PAG-IBIG No.', philhealth_no: 'PhilHealth No.' }[k];
    add(k, idNumberProblem(full[k]), `${label}: digits only`);
  });
  add('height', heightProblem(full.height), 'Height: a number (e.g. 160 cm)');
  add('email_address', emailProblem(full.email_address), 'Email address: a valid email');
  add('landline_number', landlineProblem(full.landline_number), 'Landline number: digits only');
  add('cell_phone_number', cellphoneProblem(full.cell_phone_number), 'Cellphone number: 11 digits starting with 09');
  const disabilities: string[] = Array.isArray(full.disabilities) ? full.disabilities : [];
  if (disabilities.includes('others') && !has(full.disability_other)) {
    add('disability_other', 'Type the disability.', 'Disability - Others: type the disability');
  }
  if (full.employment_type === 'others' && !has(full.employment_type_other)) {
    add('employment_type_other', 'Type the employment type.', 'Employment type - Others: type it');
  }
  if (full.employment_type === 'terminated/laidoff(abroad)' && !has(full.terminated_abroad_country)) {
    add('terminated_abroad_country', 'Type the country.', 'Terminated/Laidoff (abroad): type the country');
  }

  // III. Language: ticks under "Others" need the language name.
  const other = (full.languages || {}).other || {};
  if (['read', 'write', 'speak', 'understand'].some((k) => !!other[k]) && !has(other.name)) {
    add('languages.other.name', 'Type the language name.', 'Language - Others: type the language');
  }

  // IV. Educational background
  const birthYear = /^\d{4}/.test(clean(form.date_of_birth)) ? Number(clean(form.date_of_birth).slice(0, 4)) : null;
  EDUCATION_LEVELS.forEach((level, i) => {
    const row = (full.education || {})[level.key] || {};
    if (rowHasAnswer(row) && !has(row.school)) {
      add(`education.${level.key}.school`, 'Type the school name.', `${level.label}: type the school name`);
    } else if (i > 0 && educationLevelHasAnswer(full, level.key)) {
      const prev = EDUCATION_LEVELS[i - 1];
      // Only when the level before is empty (a level with answers but no school is already listed above).
      if (!educationLevelHasAnswer(full, prev.key)) {
        add(`education.${level.key}.order`, `Fill in ${prev.label} before ${level.label}.`, `Fill in ${prev.label} before ${level.label}`);
      }
    }
    (['year_graduated', 'year_last_attended'] as const).forEach((k) => {
      add(`education.${level.key}.${k}`, yearProblem(row[k], birthYear, now),
        `${level.label}: ${k === 'year_graduated' ? 'year graduated' : 'year last attended'}`);
    });
  });

  // V-VII. Table rows: a row with any answer needs its name.
  TABLES.forEach((t) => {
    const rows = Array.isArray(full[t.key]) ? full[t.key] : [];
    rows.forEach((row: any, i: number) => {
      if (rowHasAnswer(row) && !has(row[t.name])) {
        add(`${t.key}.${i}.${t.name}`, `Type the ${t.what}.`, `${t.title} ${i + 1}: type the ${t.what}`);
      }
    });
  });
  return out;
}

/** The problems as a map for the form: box key -> note. */
export function answerProblemMap(problems: AnswerProblem[]) {
  const map: Record<string, string> = {};
  problems.forEach((p) => { if (!map[p.key]) map[p.key] = p.message; });
  return map;
}
