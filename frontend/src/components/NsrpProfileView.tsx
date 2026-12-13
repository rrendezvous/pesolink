// ============================================================
// Read-only NSRP profile view (PESO Admin referral review + seeker monitoring)
// ============================================================
import { formatBirthDate } from '../utils/dates';
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Row } from './ui';
import { Colors, Spacing, FontSize, Radius } from '../constants/theme';
import { SEX_OPTIONS, CIVIL_OPTIONS, EMPLOYMENT_STATUS_OPTIONS, EMPLOYMENT_TYPE_OPTIONS } from './NsrpForm';

// Show the NSRP Form 1 option label (e.g. "Male") instead of the stored value ("male").
const OPTION_LABELS: Record<string, string> = Object.fromEntries(
  [...SEX_OPTIONS, ...CIVIL_OPTIONS, ...EMPLOYMENT_STATUS_OPTIONS, ...Object.values(EMPLOYMENT_TYPE_OPTIONS).flat()]
    .map((o) => [o.value, o.label]),
);
export const optionLabel = (value?: string | null) => (value ? OPTION_LABELS[value] || value : '');
// Yes/No answers and the Local/Overseas ticks are stored in lowercase ("yes", "local, overseas"); show them as on the form.
const WORD_LABELS: Record<string, string> = { yes: 'Yes', no: 'No', local: 'Local', overseas: 'Overseas', none: 'None' };
const wordLabel = (value?: string | null) => String(value || '').split(',').map((w) => w.trim()).filter(Boolean)
  .map((w) => WORD_LABELS[w.toLowerCase()] || w).join(', ');

export function NsrpRequirements({ requirements }: { requirements?: any }) {
  if (!requirements) return null;
  const complete = !!requirements.isComplete;
  return (
    <View style={[styles.reqBox, complete ? styles.reqBoxOk : styles.reqBoxMissing]}>
      <Text style={styles.reqTitle}>
        NSRP Requirements: {requirements.filled_count}/{requirements.required_count} complete
      </Text>
      {complete ? (
        <Text style={styles.reqText}>All required NSRP items are filled in.</Text>
      ) : (
        requirements.missing_fields.map((f: string) => <Text key={f} style={styles.reqText}>- {f}</Text>)
      )}
    </View>
  );
}

export function NsrpProfileView({ profile, skills }: { profile: any; skills: any[] }) {
  const p = profile || {};
  const full = p.nsrp_full_data || {};
  return (
    <>
      <Section title="I. Personal Information">
        <Field label="Suffix" value={full.suffix} />
        <Field label="Date of Birth" value={formatBirthDate(p.date_of_birth)} />
        <Field label="Place of Birth" value={full.place_of_birth} />
        <Field label="Sex" value={optionLabel(p.gender)} />
        <Field label="Civil Status" value={optionLabel(p.civil_status)} />
        <Field label="Religion" value={full.religion} />
        <Field label="Height" value={full.height} />
        {/* Older records (demo data, test accounts) hold the word "none"; show it like the other answers */}
        <Field label="Disability" value={[/^none$/i.test(String(full.disability || '').trim()) ? 'None' : full.disability, full.disability_other].filter(Boolean).join(' - ')} />
      </Section>

      <Section title="Contact and Address">
        <Field label="Contact Number" value={p.contact_number} />
        <Field label="Cell Phone" value={full.cell_phone_number} />
        <Field label="Landline" value={full.landline_number} />
        <Field label="Email (NSRP)" value={full.email_address} />
        <Field label="House No. / Street" value={full.house_street} />
        <Field label="Village" value={full.village} />
        <Field label="Barangay" value={full.barangay} />
        <Field label="City / Municipality" value={p.city} />
        <Field label="Province" value={p.province} />
      </Section>

      <Section title="Government IDs">
        <Field label="TIN" value={full.tin} />
        <Field label="GSIS / SSS No." value={full.gsis_sss_no} />
        <Field label="PAG-IBIG No." value={full.pagibig_no} />
        <Field label="PhilHealth No." value={full.philhealth_no} />
      </Section>

      <Section title="Employment Status / Type">
        <Field label="Employment Status" value={optionLabel(p.employment_status)} />
        <Field label="Employment Type" value={[optionLabel(full.employment_type), full.terminated_abroad_country, full.employment_type_other].filter(Boolean).join(' - ')} />
        <Field label="Actively Looking for Work" value={[wordLabel(full.looking_for_work), full.looking_duration].filter(Boolean).join(' - ')} />
        <Field label="Willing to Work Immediately" value={[wordLabel(full.willing_to_work_immediately), full.available_when].filter(Boolean).join(' - ')} />
        <Field label="4Ps Beneficiary" value={[wordLabel(full.four_ps_beneficiary), full.household_id && `HH ID ${full.household_id}`].filter(Boolean).join(' - ')} />
      </Section>

      <Section title="II. Job Preference">
        <Field label="Preferred Occupations" value={full.preferred_occupations || p.preferred_occupation} />
        <Field label="Preferred Work Location" value={wordLabel(full.preferred_work_location)} />
        <Field label="Local Locations" value={full.preferred_local_locations} />
        <Field label="Overseas Locations" value={full.preferred_overseas_locations} />
        <Field label="Expected Salary" value={full.expected_salary} />
        <Field label="Passport No." value={[full.passport_number, full.passport_expiry && `exp. ${full.passport_expiry}`].filter(Boolean).join(' ')} />
      </Section>

      <Section title="III. Language / Dialect Proficiency">
        <Field label="Read / Write / Speak / Understand" value={full.language_proficiency || full.language_dialect} />
      </Section>

      <Section title="IV. Educational Background">
        <Field label="Highest Level" value={[p.education_level, p.course].filter(Boolean).join(' - ')} />
        <Field label="Elementary" value={full.elementary_background} />
        <Field label="Secondary" value={full.secondary_background} />
        <Field label="Tertiary" value={full.tertiary_background} />
        <Field label="Graduate Studies" value={full.graduate_studies_background} />
      </Section>

      <Section title="V-VIII. Training, Eligibility, Work Experience, Other Skills">
        <Field label="V. Technical/Vocational Training" value={full.trainings} />
        <Field label="VI. Eligibility / Professional License" value={full.eligibility_license} />
        <Field label="VII. Work Experience" value={full.work_experience} />
        <Field label="VIII. Other Skills (no formal training)" value={full.other_skills_acquired} />
        <Field label="Years of Work Experience" value={p.years_of_experience != null ? String(p.years_of_experience) : ''} />
      </Section>

      <Section title={`Encoded Skills (${skills.length})`}>
        {skills.length ? (
          <View style={styles.skillWrap}>
            {skills.map((s) => (
              <View key={s.id} style={styles.skillPill}>
                <Text style={styles.skillText}>{s.skill_name}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.emptyText}>No skills encoded.</Text>
        )}
      </Section>
    </>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Field({ label, value }: { label: string; value?: string | null }) {
  const text = String(value ?? '').trim();
  return <Row left={label} right={text || '-'} style={text ? undefined : styles.emptyValue} />;
}

// DATE columns arrive as 'YYYY-MM-DD'; show them without timezone conversion.
export function formatDate(value?: string | null) {
  if (!value) return '';
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return String(value);
  return new Date(y, m - 1, d).toLocaleDateString();
}

const styles = StyleSheet.create({
  reqBox: { borderWidth: 1, borderRadius: Radius.md, padding: Spacing.sm, marginBottom: Spacing.sm },
  reqBoxOk: { backgroundColor: Colors.cardHighlight, borderColor: Colors.primarySoft },
  reqBoxMissing: { backgroundColor: '#FEF3C7', borderColor: Colors.warning },
  reqTitle: { fontSize: FontSize.sm, fontWeight: '900', color: Colors.textDark, marginBottom: 4 },
  reqText: { fontSize: FontSize.xs, color: Colors.textSecondary, lineHeight: 18, fontWeight: '700' },
  section: { marginTop: Spacing.md },
  sectionTitle: {
    fontSize: FontSize.sm, fontWeight: '900', color: Colors.primary,
    textTransform: 'uppercase', marginBottom: 4,
  },
  emptyValue: { color: Colors.grayLight, fontWeight: '400' },
  skillWrap: { flexDirection: 'row', flexWrap: 'wrap', marginTop: Spacing.xs },
  skillPill: {
    backgroundColor: Colors.cardHighlight,
    borderColor: Colors.primary,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginRight: 6,
    marginBottom: 6,
  },
  skillText: { color: Colors.primary, fontSize: FontSize.xs, fontWeight: '800' },
  emptyText: { color: Colors.gray, fontSize: FontSize.xs },
});
