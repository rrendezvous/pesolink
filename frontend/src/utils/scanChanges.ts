// Double scan, changed fields only (panel revision, Dec 2026).
// Compares an OCR reading with the saved NSRP profile, field by field, so the review can list only the answers the
// scan read differently. Each changed answer starts on the saved answer ("Keep Saved"); the job seeker taps
// "Use Scan" for the ones they really want to update. Blank readings never count and never erase a saved answer.
//
// A field is addressed by its review key, the same key the OCR hints use under the fields (NsrpForm `flags`):
// base columns by name ("first_name"), NSRP data without the "nsrp_full_data." prefix ("barangay",
// "education.secondary.school", "training_rows.0.course", "local_location_list.1").

type Path = (string | number)[];
export type ScanChange = { key: string; label: string; path: Path; saved: any; scan: any };
export type ChangeState = 'saved' | 'scan' | 'edited';

// Summary fields the server rebuilds from the structured answers on every save (backend/services/nsrpForm.js),
// plus checklist summaries the form writes itself. Comparing them would list the same change twice.
const DERIVED_BASE = new Set(['address', 'contact_number', 'preferred_occupation', 'education_level', 'course']);
const DERIVED_FULL = new Set([
  'preferred_occupations', 'preferred_local_locations', 'preferred_overseas_locations', 'language_dialect',
  'language_proficiency', 'elementary_background', 'secondary_background', 'tertiary_background',
  'graduate_studies_background', 'trainings', 'eligibility_license', 'work_experience', 'other_skills_acquired',
  'disability',
]);
const BASE_KEYS = [
  'first_name', 'middle_name', 'last_name', 'date_of_birth', 'gender', 'civil_status', 'city', 'province',
  'years_of_experience', 'employment_status',
];

/** Text used to compare: capitals and extra spaces don't count as a change. */
export function normalizeAnswer(value: any): string {
  if (Array.isArray(value)) return value.map(normalizeAnswer).filter(Boolean).sort().join(' | ');
  if (typeof value === 'boolean') return value ? 'YES' : '';
  if (typeof value === 'number') return value === 0 ? '' : String(value);
  if (value && typeof value === 'object') return '';
  return String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}
const filled = (value: any) => normalizeAnswer(value) !== '';

/** Shown in the list and under the field. */
export function answerText(value: any): string {
  if (Array.isArray(value)) return value.map(answerText).filter(Boolean).join(', ');
  const text = String(value ?? '').trim().replace(/\s+/g, ' ');
  // Dates are kept as YYYY-MM-DD but shown as mm/dd/yyyy, like the rest of the app.
  const date = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (date) return `${date[2]}/${date[3]}/${date[1]}`;
  // Choices are saved as lowercase codes ("single", "wage_employed"); typed answers are in capitals.
  if (/^[a-z][a-z_]*$/.test(text)) return text.charAt(0).toUpperCase() + text.slice(1).replace(/_/g, ' ');
  return text;
}

/** Every answer leaf of a review object: [review key, path inside the object]. Booleans (ticks) are left out:
 * an unticked box can't be told apart from one the scan didn't read, so a tick is never a "change" (`withTicks`
 * includes them, to put back ticks a merged row left out). */
function leaves(data: any, withTicks = false): [string, Path][] {
  const out: [string, Path][] = [];
  if (!data) return out;
  BASE_KEYS.forEach((k) => out.push([k, [k]]));
  const full = data.nsrp_full_data || {};
  Object.entries(full).forEach(([k, v]) => {
    if (DERIVED_FULL.has(k) || (typeof v === 'boolean' && !withTicks)) return;
    const at: Path = ['nsrp_full_data', k];
    if (Array.isArray(v)) {
      if (v.some((x) => x && typeof x === 'object')) {
        v.forEach((row, i) => {
          if (row && typeof row === 'object') {
            Object.keys(row).forEach((f) => out.push([`${k}.${i}.${f}`, [...at, i, f]]));
          }
        });
      } else if (k.endsWith('_list')) {
        v.forEach((_, i) => out.push([`${k}.${i}`, [...at, i]]));
      } else {
        out.push([k, at]); // a checklist (e.g. disabilities): compared as one answer
      }
    } else if (v && typeof v === 'object') {
      Object.entries(v).forEach(([sub, row]) => {
        if (row && typeof row === 'object' && !Array.isArray(row)) {
          Object.entries(row).forEach(([f, x]) => {
            if (withTicks || typeof x !== 'boolean') out.push([`${k}.${sub}.${f}`, [...at, sub, f]]);
          });
        }
      });
    } else {
      out.push([k, at]);
    }
  });
  return out.filter(([k]) => !DERIVED_BASE.has(k));
}

export function getAt(data: any, path: Path): any {
  return path.reduce((o, p) => (o == null ? undefined : o[p as any]), data);
}

/** A copy of `data` with `value` at `path` (missing rows or levels are created). */
export function setAt(data: any, path: Path, value: any): any {
  if (!path.length) return value;
  const [head, ...rest] = path;
  const nextIsIndex = typeof rest[0] === 'number';
  let container: any;
  if (Array.isArray(data)) container = [...data];
  else if (data && typeof data === 'object') container = { ...data };
  else container = typeof head === 'number' ? [] : {};
  if (Array.isArray(container) && typeof head === 'number') {
    while (container.length < head) container.push(nextIsIndex ? [] : rest.length ? {} : '');
  }
  container[head as any] = setAt(container[head as any], rest, value);
  return container;
}

const LABELS: Record<string, string> = {
  first_name: 'First name', middle_name: 'Middle name', last_name: 'Surname', date_of_birth: 'Date of birth',
  gender: 'Sex', civil_status: 'Civil status', city: 'City/Municipality', province: 'Province',
  years_of_experience: 'Years of experience', employment_status: 'Employment status',
  suffix: 'Suffix', place_of_birth: 'Place of birth', religion: 'Religion', height: 'Height', weight: 'Weight',
  tin: 'TIN', gsis_sss_no: 'GSIS/SSS no.', pagibig_no: 'Pag-IBIG no.', philhealth_no: 'PhilHealth no.',
  email_address: 'Email address', landline_number: 'Landline number', cell_phone_number: 'Cellphone number',
  house_street: 'House no./Street', village: 'Subdivision/Village', barangay: 'Barangay',
  disabilities: 'Disability', disability_other: 'Disability (others)', employment_type: 'Employment type',
  looking_for_work: 'Actively looking for work', looking_duration: 'How long looking for work',
  willing_to_work_immediately: 'Willing to work immediately', available_when: 'When available',
  four_ps_beneficiary: '4Ps beneficiary', household_id: '4Ps household ID', preferred_work_location: 'Preferred work location',
  expected_salary: 'Expected salary', passport_number: 'Passport no.', passport_expiry: 'Passport expiry',
  other_skills_checked: 'Other skills (Section VIII)', other_skills_other: 'Other skills (others)',
  preferred_occupation_list: 'Preferred occupation', local_location_list: 'Preferred local location',
  overseas_location_list: 'Preferred overseas location', training_rows: 'Training', eligibility_rows: 'Eligibility',
  license_rows: 'Professional license', work_rows: 'Work experience', education: 'Education', languages: 'Language',
};
const FIELD_LABELS: Record<string, string> = {
  school: 'school', course: 'course', year_graduated: 'year graduated', level_reached: 'level reached',
  year_last_attended: 'year last attended', awards: 'awards', name: 'name', duration: 'duration',
  institution: 'institution', certificate: 'certificate', company: 'company', address: 'address',
  position: 'position', dates: 'dates', status: 'status', date_taken: 'date taken', date: 'date',
  valid_until: 'valid until', rating: 'rating', title: 'title', eligibility: 'eligibility', exam_date: 'date taken',
  license: 'license',
};
const LEVEL_LABELS: Record<string, string> = {
  elementary: 'Elementary', secondary: 'Secondary', senior_high: 'Senior high', tertiary: 'Tertiary',
  graduate: 'Graduate studies', english: 'English', filipino: 'Filipino', mandarin: 'Mandarin', other: 'Other language',
};
const pretty = (s: string) => s.replace(/_/g, ' ');

export function changeLabel(key: string): string {
  const parts = key.split('.');
  const top = LABELS[parts[0]] || pretty(parts[0]);
  if (parts.length === 1) return top;
  if (parts.length === 2 && /^\d+$/.test(parts[1])) return `${top} ${Number(parts[1]) + 1}`;
  if (/^\d+$/.test(parts[1])) return `${top} row ${Number(parts[1]) + 1}: ${FIELD_LABELS[parts[2]] || pretty(parts[2])}`;
  return `${LEVEL_LABELS[parts[1]] || pretty(parts[1])}: ${FIELD_LABELS[parts[2]] || pretty(parts[2])}`;
}

/**
 * Compares what the scans read (`reading`, OCR answers only) with the saved profile.
 * changes: answers the saved profile has and the scan read differently. added: answers the saved profile didn't have.
 */
export function compareWithSaved(saved: any, reading: any): { changes: ScanChange[]; added: number } {
  const changes: ScanChange[] = [];
  let added = 0;
  if (!saved || !reading) return { changes, added };
  leaves(reading).forEach(([key, path]) => {
    const scan = getAt(reading, path);
    if (!filled(scan)) return;
    const was = getAt(saved, path);
    if (!filled(was)) { added += 1; return; }
    if (normalizeAnswer(was) !== normalizeAnswer(scan)) {
      changes.push({ key, label: changeLabel(key), path, saved: was, scan });
    }
  });
  return { changes, added };
}

/** Where a changed answer stands in the review now. */
export function changeState(current: any, change: ScanChange): ChangeState {
  const now = normalizeAnswer(getAt(current, change.path));
  if (now === normalizeAnswer(change.saved)) return 'saved';
  if (now === normalizeAnswer(change.scan)) return 'scan';
  return 'edited';
}

const NAME_KEYS = new Set(['first_name', 'middle_name', 'last_name']);
// Answers given when the account was made (sign-up or PESO walk-in enrolment), not NSRP form answers.
const ACCOUNT_KEYS = new Set(['first_name', 'middle_name', 'last_name', 'date_of_birth']);
/** True when the saved profile already has NSRP form answers (typed or scanned), beyond the sign-up details. */
export function hasFormAnswers(saved: any): boolean {
  return leaves(saved, true).some(([key, path]) => !ACCOUNT_KEYS.has(key) && filled(getAt(saved, path)));
}
/** True when the saved profile has at least one answer (otherwise there is nothing to compare with).
 * `beyondName`: an answer other than the name typed when the account was made. */
export function hasSavedAnswers(saved: any, beyondName = false): boolean {
  return leaves(saved).some(([key, path]) => !(beyondName && NAME_KEYS.has(key)) && filled(getAt(saved, path)));
}

/**
 * After a scan is merged into the review (`merged`): puts back every answer the review had (`before`) that the merge
 * left blank, for example a training row the photo cut off (rows and education levels are merged as whole rows),
 * then starts each answer this scan changed on the saved answer.
 */
export function protectSavedAnswers(merged: any, before: any, incoming: any, changes: ScanChange[]): any {
  if (!merged) return merged;
  let next = merged;
  leaves(before, true).forEach(([, path]) => {
    const was = getAt(before, path);
    if (filled(was) && !filled(getAt(next, path))) next = setAt(next, path, was);
  });
  changes.forEach((c) => {
    if (filled(getAt(incoming, c.path))) next = setAt(next, c.path, c.saved);
  });
  return next;
}
