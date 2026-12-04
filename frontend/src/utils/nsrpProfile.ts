// ============================================================
// NSRP profile editing rules shared by the job seeker's Profile screen and PESO Admin's "Encode NSRP form"
// screen (walk-in job seekers), so both use exactly the same required items and form loading.
// Moved unchanged from app/(seeker)/profile.tsx.
// ============================================================

// Everything Save Profile stores (profile fields, NSRP form data, selected skills), as one comparable value.
export const profileSnapshot = (form: any, fullData: any, skills: Set<number>) =>
  JSON.stringify([form, fullData, Array.from(skills).sort((a, b) => a - b)]);

export const defaultNsrpFullData = {
  suffix: '',
  place_of_birth: '',
  religion: '',
  height: '',
  weight: '',
  tin: '',
  gsis_sss_no: '',
  pagibig_no: '',
  philhealth_no: '',
  email_address: '',
  landline_number: '',
  cell_phone_number: '',
  house_street: '',
  village: '',
  barangay: '',
  disability: '',
  disability_other: '',
  employment_type: '',
  looking_for_work: '',
  looking_duration: '',
  willing_to_work_immediately: '',
  available_when: '',
  four_ps_beneficiary: '',
  household_id: '',
  language_dialect: '',
  language_proficiency: '',
  other_skills: '',
  other_skills_acquired: '',
  trainings: '',
  eligibility_license: '',
  work_experience: '',
  elementary_background: '',
  secondary_background: '',
  tertiary_background: '',
  graduate_studies_background: '',
  preferred_occupations: '',
  preferred_work_location: '',
  preferred_local_locations: '',
  preferred_overseas_locations: '',
  expected_salary: '',
  availability: '',
  passport_number: '',
  passport_expiry: '',
};

const hasText = (value: any) => String(value ?? '').trim().length > 0;
const hasAny = (...values: any[]) => values.some(hasText);
const anyRowFilled = (rows: any[]) => rows.some((r) => r && Object.values(r).some(hasText));

// The 19 required NSRP items (same list as the server: backend/services/nsrpProfileValidation.js).
export const REQUIRED_ITEM_COUNT = 19;
export function getMissingRequiredItems(form: any, full: Record<string, any>, selectedSkills: Set<number>) {
  const checks = [
    { key: 'first_name', label: 'First name', ok: hasText(form.first_name) },
    { key: 'last_name', label: 'Last name', ok: hasText(form.last_name) },
    { key: 'date_of_birth', label: 'Date of birth', ok: hasText(form.date_of_birth) },
    { key: 'place_of_birth', label: 'Place of birth', ok: hasText(full.place_of_birth) },
    { key: 'gender', label: 'Sex', ok: hasText(form.gender) },
    { key: 'civil_status', label: 'Civil status', ok: hasText(form.civil_status) },
    { key: 'contact_number', label: 'Contact number or cellphone number', ok: hasAny(form.contact_number, full.cell_phone_number, full.landline_number) },
    { key: 'address', label: 'Present address or house/street/barangay', ok: hasAny(form.address, full.house_street) && hasAny(form.address, full.barangay) },
    { key: 'city', label: 'City/Municipality', ok: hasText(form.city) },
    { key: 'province', label: 'Province', ok: hasText(form.province) },
    { key: 'employment_status', label: 'Employment status', ok: hasText(form.employment_status) },
    { key: 'employment_type', label: 'Employment type', ok: hasText(full.employment_type) },
    { key: 'looking_for_work', label: 'Actively looking for work', ok: hasText(full.looking_for_work) },
    { key: 'willing_to_work_immediately', label: 'Willing to work immediately', ok: hasText(full.willing_to_work_immediately) },
    { key: 'four_ps_beneficiary', label: '4Ps beneficiary answer', ok: hasText(full.four_ps_beneficiary) },
    { key: 'education', label: 'Educational background', ok: hasAny(form.education_level, form.course, full.elementary_background, full.secondary_background, full.tertiary_background, full.graduate_studies_background) || anyRowFilled(Object.values(full.education || {})) },
    { key: 'preferred_occupation', label: 'Preferred occupation', ok: hasAny(form.preferred_occupation, full.preferred_occupations, ...(full.preferred_occupation_list || [])) },
    { key: 'preferred_work_location', label: 'Preferred work location', ok: hasAny(full.preferred_work_location, full.preferred_local_locations, full.preferred_overseas_locations, ...(full.local_location_list || []), ...(full.overseas_location_list || [])) },
    { key: 'skills', label: 'At least one skill, training, or work experience', ok: selectedSkills.size > 0 || hasAny(full.other_skills_acquired, full.trainings, full.eligibility_license, full.work_experience) || anyRowFilled([...(full.training_rows || []), ...(full.work_rows || []), ...(full.eligibility_rows || []), ...(full.license_rows || [])]) },
  ];
  return checks.filter((check) => !check.ok).map(({ key, label }) => ({ key, label }));
}
export const REQUIRED_MESSAGE = 'Required.';

// Older profiles stored free-text answers ("Yes", "NO"); align them with the yes/no selectors.
export function normalizeYesNo(full: typeof defaultNsrpFullData) {
  const next = { ...full };
  (['looking_for_work', 'willing_to_work_immediately', 'four_ps_beneficiary'] as const).forEach((key) => {
    const v = String(next[key] ?? '').trim().toLowerCase();
    if (v === 'yes' || v === 'no') next[key] = v;
  });
  return next;
}

export function parseFullData(value: any) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

/** The editable form and NSRP form data from a saved profile row (GET .../profile). */
export function formFromProfile(prof: any) {
  const form = {
    first_name: prof.first_name || '',
    middle_name: prof.middle_name || '',
    last_name: prof.last_name || '',
    date_of_birth: prof.date_of_birth ? new Date(prof.date_of_birth).toISOString().split('T')[0] : '',
    gender: prof.gender || '',
    civil_status: prof.civil_status || '',
    contact_number: prof.contact_number || '',
    address: prof.address || '',
    city: prof.city || '',
    province: prof.province || 'MISAMIS ORIENTAL',
    education_level: prof.education_level || '',
    course: prof.course || '',
    years_of_experience: String(prof.years_of_experience ?? 0),
    employment_status: prof.employment_status || '',
    preferred_occupation: prof.preferred_occupation || '',
  };
  const fullData = normalizeYesNo({ ...defaultNsrpFullData, ...parseFullData(prof.nsrp_full_data) });
  return { form, fullData };
}

/** The body for a profile save (job seeker or PESO Admin). */
export const profileSaveBody = (form: any, fullData: any) => ({
  ...form,
  years_of_experience: parseInt(form.years_of_experience, 10) || 0,
  nsrp_full_data: fullData,
});
