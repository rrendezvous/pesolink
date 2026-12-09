'use strict';
// ============================================================
// A typed answer longer than its database column (or a number larger than it holds) is the sender's
// problem, not a server error. Save routes call this in their catch block: when MySQL refused a value as
// too long / too large, it returns a message naming the field, so the route answers 400 instead of a
// generic "Failed to ..." 500. Nothing else changes: the save is still refused (and rolled back).
// ============================================================

const LABELS = {
  company_name: 'Company name', company_address: 'Company address', contact_person: 'Contact person',
  contact_number: 'Contact number', business_type: 'Business type', email: 'Email address',
  first_name: 'First name', middle_name: 'Middle name', last_name: 'Last name', suffix: 'Suffix',
  city: 'City / municipality', province: 'Province', address: 'Address', barangay: 'Barangay',
  preferred_occupation: 'Preferred occupation', course: 'Course', education_level: 'Education level',
  job_title: 'Job title', location: 'Location', application_email: 'Application email',
  vacancies: 'Number of vacancies', salary_min: 'Salary Min', salary_max: 'Salary Max',
};

function fieldLabel(column) {
  if (LABELS[column]) return LABELS[column];
  const words = String(column || 'One of the answers').replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Message for a too-long / too-large value refused by MySQL, or null for any other error. */
function inputTooLongMessage(err) {
  const column = /column '([^']+)'/.exec(String(err?.sqlMessage || err?.message || ''))?.[1];
  if (err?.code === 'ER_DATA_TOO_LONG') return `${fieldLabel(column)} is too long. Please shorten it and try again.`;
  if (err?.code === 'ER_WARN_DATA_OUT_OF_RANGE') return `${fieldLabel(column)} is too large. Please check the number and try again.`;
  return null;
}

/** Label of the first given field whose value is neither text nor empty (null / left out), or null if all are fine.
 *  The app always sends text; a number, true, a list or an object would otherwise be saved as odd text. */
function nonTextField(body, fields) {
  const bad = fields.find((f) => body?.[f] !== undefined && body[f] !== null && typeof body[f] !== 'string');
  return bad ? fieldLabel(bad) : null;
}

module.exports = { inputTooLongMessage, nonTextField };
