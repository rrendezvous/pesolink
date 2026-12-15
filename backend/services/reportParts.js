// Which of PESO's reports go into one download (Excel sheets or PDF pages), always in PESO's order.
//   registered = Job Applicants Registered and Referred, placed = Job Applicants Placed,
//   vacancies = Job Vacancies Solicited, lmi = Labor Market Information (LMI)
const REPORT_PARTS = ['registered', 'placed', 'vacancies', 'lmi'];

// Used in the file name when only one report is downloaded.
const PART_FILE_LABELS = {
  registered: 'Registered-and-Referred',
  placed: 'Placed',
  vacancies: 'Job-Vacancies-Solicited',
  lmi: 'LMI',
};

/**
 * Reads the chosen reports: "registered,placed" -> { parts: ['registered', 'placed'] }.
 * Nothing given -> all four (as before this option existed). Unknown or no names -> { error }.
 */
function readParts(value) {
  if (value === undefined || value === null) return { parts: [...REPORT_PARTS] };
  if (typeof value !== 'string') return { error: 'Choose at least one report.' };
  const names = value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!names.length) return { error: 'Choose at least one report.' };
  if (names.some((n) => !REPORT_PARTS.includes(n))) return { error: 'Unknown report. Choose from the reports listed.' };
  return { parts: REPORT_PARTS.filter((p) => names.includes(p)) };
}

module.exports = { REPORT_PARTS, PART_FILE_LABELS, readParts };
