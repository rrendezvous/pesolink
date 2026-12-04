// ============================================================
// NSRP Form 1 (DOLE, January 2017) - editable form shared by the profile screen and the OCR review.
// Sections and labels follow the official form (I-VIII). Tables are stored as structured rows in
// nsrp_full_data; the backend fills the older summary text fields from them.
// Structured keys are only written when the job seeker edits them, so profiles encoded before this
// structure keep their free-text answers ("Previously encoded") and are not marked as changed.
// ============================================================
import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, FlatList, TextInput, Alert } from 'react-native';
import { Card, Input } from './ui';
import { Colors, Spacing, FontSize, Radius, StatusColors } from '../constants/theme';
import { birthDateError, isoToMdy, maskMdy, mdyToIso } from '../utils/dates';
import { COUNTRIES } from '../constants/countries';
import { OccupationPicker, isListedOccupation } from './OccupationPicker';
import { TAP } from '../utils/webLayout';

export const SEX_OPTIONS = [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }];
export const CIVIL_OPTIONS = [
  { value: 'single', label: 'Single' }, { value: 'married', label: 'Married' }, { value: 'widowed', label: 'Widowed' },
  { value: 'separated', label: 'Separated' }, { value: 'live-in', label: 'Live-in' },
];
// NSRP Form 1 asks for block letters: these answers show in capitals while typing and are saved in capitals
// (server: toBlockLetters in backend/services/nsrpForm.js, which is the rule that counts). ñ becomes Ñ.
const BLOCK_LETTER_KEYS = [
  'first_name', 'middle_name', 'last_name', 'city', 'province',
  'suffix', 'place_of_birth', 'religion', 'house_street', 'village', 'barangay',
  'disability_other', 'employment_type_other', 'terminated_abroad_country', 'available_when',
  'preferred_occupations', 'preferred_local_locations', 'preferred_overseas_locations',
];
const caps = (v: string) => v.toUpperCase();

export const EMPLOYMENT_STATUS_OPTIONS = [{ value: 'employed', label: 'Employed' }, { value: 'unemployed', label: 'Unemployed' }];
export const EMPLOYMENT_TYPE_OPTIONS: Record<string, { value: string; label: string }[]> = {
  employed: [
    { value: 'wage employed', label: 'Wage Employed' },
    { value: 'self employed', label: 'Self Employed' },
  ],
  unemployed: [
    { value: 'new entrant/fresh graduate', label: 'New Entrant/Fresh Graduate' },
    { value: 'finished contract', label: 'Finished Contract' },
    { value: 'resigned', label: 'Resigned' },
    { value: 'retired', label: 'Retired' },
    { value: 'terminated/laidoff(local)', label: 'Terminated/Laidoff (local)' },
    { value: 'terminated/laidoff(abroad)', label: 'Terminated/Laidoff (abroad)' },
    { value: 'others', label: 'Others' },
  ],
};
const YES_NO = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
const DISABILITIES = [
  { value: 'visual', label: 'Visual' }, { value: 'hearing', label: 'Hearing' },
  { value: 'speech', label: 'Speech' }, { value: 'physical', label: 'Physical' }, { value: 'others', label: 'Others' },
];
export const OTHER_SKILLS = [
  'Auto Mechanic', 'Beautician', 'Carpentry Work', 'Computer Literate', 'Domestic Chores', 'Driver',
  'Electrician', 'Embroidery', 'Gardening', 'Masonry', 'Painter/Artist', 'Painting Jobs',
  'Photography', 'Plumbing', 'Sewing Dresses', 'Stenography', 'Tailoring',
];
const EDUCATION_LEVELS = [
  { key: 'elementary', label: 'Elementary' }, { key: 'secondary', label: 'Secondary' },
  { key: 'tertiary', label: 'Tertiary' }, { key: 'graduate', label: 'Graduate Studies' },
];
const LANGUAGES = [{ key: 'english', label: 'English' }, { key: 'filipino', label: 'Filipino' }, { key: 'other', label: 'Others' }];
const LANGUAGE_SKILLS = [
  { key: 'read', label: 'Read' }, { key: 'write', label: 'Write' }, { key: 'speak', label: 'Speak' }, { key: 'understand', label: 'Understand' },
];

const has = (v: any) => String(v ?? '').trim().length > 0;
const anyRow = (rows: any) => Array.isArray(rows) && rows.some((r) => r && Object.values(r).some(has));

// Checklist items read from the stored summary text when the structured list was never edited.
function checkedFrom(list: string[] | undefined, legacy: string | undefined, options: string[]) {
  if (Array.isArray(list)) return list;
  const lowerLegacy = String(legacy || '').toLowerCase();
  return options.filter((o) => lowerLegacy.includes(o.toLowerCase()));
}

export type NsrpFormValue = Record<string, any> & { nsrp_full_data?: Record<string, any> };

// Educational background is filled in order (panel revision, Dec 2026): Secondary needs Elementary,
// Tertiary needs Secondary, Graduate Studies needs Tertiary. A level counts as filled when any of its
// boxes has an answer (or, for profiles encoded before the table existed, its free-text summary).
const EDUCATION_LEGACY: Record<string, string> = {
  elementary: 'elementary_background', secondary: 'secondary_background',
  tertiary: 'tertiary_background', graduate: 'graduate_studies_background',
};
const educationLevelFilled = (full: Record<string, any>, key: string) => {
  const row = (full.education || {})[key];
  return (!!row && Object.values(row).some(has)) || has(full[EDUCATION_LEGACY[key]]);
};
/** Problems with the education order, e.g. ["Fill in Elementary before Secondary"]. */
export function educationOrderProblems(full: Record<string, any>): string[] {
  const problems: string[] = [];
  EDUCATION_LEVELS.forEach((level, i) => {
    if (i === 0) return;
    const prev = EDUCATION_LEVELS[i - 1];
    if (educationLevelFilled(full, level.key) && !educationLevelFilled(full, prev.key)) {
      problems.push(`Fill in ${prev.label} before ${level.label}`);
    }
  });
  return problems;
}

export function NsrpForm({
  value, onChange, idPrefix = 'nsrp', flags, required,
}: {
  value: NsrpFormValue;
  onChange: (next: NsrpFormValue) => void;
  idPrefix?: string;
  /** OCR review hints: field key -> reason. Shown in amber; unflagged fields can still be wrong. */
  flags?: Record<string, string>;
  /** Required items still blank (item key -> message), shown in amber after the job seeker tries to save. */
  required?: Record<string, string>;
}) {
  const full = value.nsrp_full_data || {};
  // Required items that span several boxes are shown on the empty box itself, with what to enter.
  const required2: Record<string, string> = { ...(required || {}) };
  if (required?.address) {
    if (!has(full.house_street)) required2.house_street = 'Enter the House No./Street.';
    if (!has(full.barangay)) required2.barangay = 'Enter the Barangay.';
  }
  if (required?.contact_number) required2.cell_phone_number = 'Enter a cellphone number (or a landline number).';
  const setBase = (k: string, v: any) => onChange({ ...value, [k]: v });
  const setFull = (patch: Record<string, any>) => onChange({ ...value, nsrp_full_data: { ...full, ...patch } });
  const id = (s: string) => `${idPrefix}-${s}`;
  // Tick boxes: an OCR hint for this item ("Check: ...") comes first; otherwise the required-item note, if any.
  const tickWarn = (k: string) => (flags?.[k] ? `Check: ${flags[k]}` : required?.[k]);

  // --- helpers bound to this form ---
  // Called as a function (not <Text1 />) so the TextInput keeps focus while typing.
  const Text1 = ({ k, label, base, ...rest }: { k: string; label: string; base?: boolean; [x: string]: any }) => {
    const block = BLOCK_LETTER_KEYS.includes(k);
    return (
      <Input
        testID={id(k)}
        label={label}
        value={String((base ? value[k] : full[k]) ?? '')}
        onChangeText={(v) => {
          const t = block ? caps(v) : v;
          return base ? setBase(k, t) : setFull({ [k]: t });
        }}
        {...rest}
        {...(block ? { autoCapitalize: 'characters' } : {})}
        // OCR hints say "Check: ..."; a required item that is still blank says what to do, without "Check:".
        warning={flags?.[k] || required2[k]}
        warningPrefix={flags?.[k] ? 'Check: ' : ''}
      />
    );
  };
  const list = (k: string, size: number) => {
    const arr = Array.isArray(full[k]) ? [...full[k]] : [];
    while (arr.length < size) arr.push('');
    return arr;
  };
  const setListItem = (k: string, size: number, i: number, v: string) => {
    const arr = list(k, size);
    arr[i] = v;
    setFull({ [k]: arr });
  };
  const rows = (k: string, size: number) => {
    const arr = Array.isArray(full[k]) ? full[k].map((r: any) => ({ ...r })) : [];
    while (arr.length < size) arr.push({});
    return arr;
  };
  const setRow = (k: string, size: number, i: number, field: string, v: string) => {
    const arr = rows(k, size);
    arr[i] = { ...arr[i], [field]: v };
    setFull({ [k]: arr });
  };
  const legacyBox = (show: boolean, k: string, label = 'Previously encoded (free text)') => (show && has(full[k]) ? (
    <Input testID={id(`legacy-${k}`)} label={label} value={String(full[k])} onChangeText={(v) => setFull({ [k]: BLOCK_LETTER_KEYS.includes(k) ? caps(v) : v })} multiline numberOfLines={3} />
  ) : null);

  // --- checklists ---
  // Checked items are kept in the form's own order and an empty checklist is stored blank, so ticking and
  // unticking a box leaves the saved value exactly as it was (a verified profile is not sent back to PESO).
  const disabilities = checkedFrom(full.disabilities, full.disability, DISABILITIES.map((d) => d.value));
  const toggleDisability = (d: string) => {
    const next = DISABILITIES.map((o) => o.value)
      .filter((x) => (x === d ? !disabilities.includes(d) : disabilities.includes(x)));
    const summary = next.filter((x) => x !== 'others').map((x) => DISABILITIES.find((o) => o.value === x)?.label);
    if (next.includes('others')) summary.push(full.disability_other || 'Others');
    setFull({ disabilities: next, disability: summary.join(', ') });
  };
  const otherSkills = checkedFrom(full.other_skills_checked, full.other_skills_acquired, OTHER_SKILLS);
  const writeOtherSkills = (checkedList: string[], otherText: string) => {
    const checked = OTHER_SKILLS.filter((s) => checkedList.includes(s));
    const summary = [...checked, ...(has(otherText) ? [`Others: ${otherText.trim()}`] : [])];
    setFull({ other_skills_checked: checked, other_skills_other: otherText, other_skills_acquired: summary.join('\n') });
  };
  const workLocations = String(full.preferred_work_location || '').toLowerCase();
  const selectedLocations = ['local', 'overseas'].filter((l) => workLocations.split(/[ ,]+/).includes(l));
  const locationListKey = { local: 'local_location_list', overseas: 'overseas_location_list' } as const;
  const locationLegacyKey = { local: 'preferred_local_locations', overseas: 'preferred_overseas_locations' } as const;
  const locationHasAnswers = (loc: 'local' | 'overseas') => anyRowList(full[locationListKey[loc]]) || has(full[locationLegacyKey[loc]]);
  // Each list shows only when its box is ticked (or when it already has answers, e.g. an OCR scan that read
  // the cities but missed the tick). Unticking a box with answers asks before clearing that list.
  const toggleWorkLocation = (loc: 'local' | 'overseas') => {
    const ticked = selectedLocations.includes(loc);
    const next = ticked ? selectedLocations.filter((l) => l !== loc) : [...selectedLocations, loc];
    if (!ticked || !locationHasAnswers(loc)) {
      setFull({ preferred_work_location: next.join(', ') });
      return;
    }
    const name = loc === 'local' ? 'Local' : 'Overseas';
    Alert.alert(`Untick ${name}?`, `This also clears the ${loc === 'local' ? 'cities/municipalities' : 'countries'} you entered under ${name}.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Untick and Clear',
        style: 'destructive',
        onPress: () => setFull({ preferred_work_location: next.join(', '), [locationListKey[loc]]: [], [locationLegacyKey[loc]]: '' }),
      },
    ]);
  };
  const showLocationList = (loc: 'local' | 'overseas') => selectedLocations.includes(loc) || locationHasAnswers(loc);
  const languages = full.languages || {};
  const toggleLanguage = (lang: string, skill: string) => {
    const row = { ...(languages[lang] || {}) };
    row[skill] = !row[skill];
    setFull({ languages: { ...languages, [lang]: row } });
  };

  const employmentTypes = EMPLOYMENT_TYPE_OPTIONS[value.employment_status] || [];
  const typeKnown = Object.values(EMPLOYMENT_TYPE_OPTIONS).flat().some((o) => o.value === full.employment_type);
  const education = full.education || {};
  const setEducation = (level: string, field: string, v: string) => (
    setFull({ education: { ...education, [level]: { ...(education[level] || {}), [field]: v } } })
  );
  const educationEdited = Object.values(education).some((r: any) => r && Object.values(r).some(has));

  return (
    <>
      <Text style={styles.formHeader}>
        NSRP Form 1 (January 2017) - Department of Labor and Employment{'\n'}PESO Employment Information System Registration Form
      </Text>
      <Text style={styles.hint}>
        Please do not leave any items unanswered. Where the paper form says to write &quot;NA&quot; (not applicable),
        leave the item blank.
      </Text>
      <Text testID={id('required-legend')} style={styles.legend}>Items marked * are required.</Text>
      <Section title="I. Personal Information">
        {Text1({ k: "last_name", label: "Surname *", base: true, autoCapitalize: "words" })}
        {Text1({ k: "first_name", label: "First Name *", base: true, autoCapitalize: "words" })}
        {Text1({ k: "middle_name", label: "Middle Name", base: true, autoCapitalize: "words" })}
        {Text1({ k: "suffix", label: "Suffix (Ex: Sr., Jr., III, etc.)", placeholder: "Leave blank if none" })}
        <BirthDateInput testID={id('date_of_birth')} value={value.date_of_birth} onChange={(v) => setBase('date_of_birth', v)} warning={flags?.date_of_birth || required?.date_of_birth} warningPrefix={flags?.date_of_birth ? 'Check: ' : ''} />
        {Text1({ k: "place_of_birth", label: "Place of Birth *", autoCapitalize: "words" })}
        <Choice label="Sex *" options={SEX_OPTIONS} value={value.gender} onSelect={(v) => setBase('gender', v)} testID={id('gender')} warning={tickWarn('gender')} />
        {Text1({ k: "religion", label: "Religion", autoCapitalize: "words" })}
        <Choice label="Civil Status *" options={CIVIL_OPTIONS} value={value.civil_status} onSelect={(v) => setBase('civil_status', v)} testID={id('civil')} warning={tickWarn('civil_status')} />

        <SubTitle text="Present Address *" />
        {Text1({ k: "house_street", label: "House No. / Street *" })}
        {Text1({ k: "village", label: "Village" })}
        {Text1({ k: "barangay", label: "Barangay *" })}
        {Text1({ k: "city", label: "Municipality/City *", base: true, autoCapitalize: "words" })}
        {Text1({ k: "province", label: "Province *", base: true, autoCapitalize: "words" })}

        <View style={styles.twoCol}>
          <View style={styles.col}>{Text1({ k: "tin", label: "TIN" })}</View>
          <View style={styles.col}>{Text1({ k: "gsis_sss_no", label: "GSIS/SSS ID No." })}</View>
        </View>
        <View style={styles.twoCol}>
          <View style={styles.col}>{Text1({ k: "pagibig_no", label: "PAG-IBIG No." })}</View>
          <View style={styles.col}>{Text1({ k: "philhealth_no", label: "PhilHealth No." })}</View>
        </View>
        {Text1({ k: "height", label: "Height", placeholder: "e.g., 170 cm" })}
        {Text1({ k: "email_address", label: "Email Address", keyboardType: "email-address" })}
        <View style={styles.twoCol}>
          <View style={styles.col}>{Text1({ k: "landline_number", label: "Landline Number", keyboardType: "phone-pad" })}</View>
          <View style={styles.col}>{Text1({ k: "cell_phone_number", label: "Cellphone Number *", keyboardType: "phone-pad" })}</View>
        </View>
        <Text style={[styles.hint, styles.hintGap]}>* A cellphone number is required, or a landline number if you have no cellphone.</Text>

        <ChipGroup
          label="Disability (check all that apply; leave blank if none)"
          options={DISABILITIES}
          selected={disabilities}
          onToggle={toggleDisability}
          testID={id('disability')}
          warning={flags?.disabilities ? `Check: ${flags.disabilities}` : undefined}
        />
        {disabilities.includes('others') && Text1({ k: "disability_other", label: "Disability - Others, specify" })}

        <SubTitle text="Employment Status / Type *" />
        <Choice
          label="Employment Status *"
          warning={tickWarn('employment_status')}
          options={EMPLOYMENT_STATUS_OPTIONS}
          value={value.employment_status}
          // Re-tapping the current status keeps the employment type; only a real change clears it.
          onSelect={(v) => {
            if (v === value.employment_status) return;
            onChange({ ...value, employment_status: v, nsrp_full_data: { ...full, employment_type: '' } });
          }}
          testID={id('empstatus')}
        />
        {employmentTypes.length > 0 && (
          <Choice
            label={value.employment_status === 'employed' ? 'Type (Employed) *' : 'Type (Unemployed) *'}
            warning={tickWarn('employment_type')}
            options={employmentTypes}
            value={full.employment_type}
            onSelect={(v) => setFull({ employment_type: v })}
            testID={id('emptype')}
          />
        )}
        {has(full.employment_type) && !typeKnown && (
          <Text style={styles.legacyNote}>Previously encoded type: {full.employment_type}. Choose the matching option above.</Text>
        )}
        {full.employment_type === 'terminated/laidoff(abroad)' && Text1({ k: "terminated_abroad_country", label: "Terminated/Laidoff (abroad) - specify country" })}
        {full.employment_type === 'others' && Text1({ k: "employment_type_other", label: "Others, specify" })}

        <View style={styles.twoCol}>
          <View style={styles.col}>
            <Choice label="Are you actively looking for work? *" options={YES_NO} value={full.looking_for_work} onSelect={(v) => setFull({ looking_for_work: v })} testID={id('looking')} warning={tickWarn('looking_for_work')} />
          </View>
          <View style={styles.col}>{Text1({ k: "looking_duration", label: "How long have you been looking for work?" })}</View>
        </View>
        <View style={styles.twoCol}>
          <View style={styles.col}>
            <Choice label="Willing to work immediately? *" options={YES_NO} value={full.willing_to_work_immediately} onSelect={(v) => setFull({ willing_to_work_immediately: v })} testID={id('willing')} warning={tickWarn('willing_to_work_immediately')} />
          </View>
          <View style={styles.col}>{Text1({ k: "available_when", label: "If no, when?" })}</View>
        </View>
        <View style={styles.twoCol}>
          <View style={styles.col}>
            <Choice label="Are you a 4Ps beneficiary? *" options={YES_NO} value={full.four_ps_beneficiary} onSelect={(v) => setFull({ four_ps_beneficiary: v })} testID={id('4ps')} warning={tickWarn('four_ps_beneficiary')} />
          </View>
          <View style={styles.col}>{Text1({ k: "household_id", label: "If yes, Household ID No." })}</View>
        </View>
      </Section>

      <Section title="II. Job Preference">
        <SubTitle text="Preferred Occupation * (at least one)" />
        <RequiredNote message={required?.preferred_occupation} testID={id('occupation-required')} />
        <Text style={styles.hint}>Pick from the occupation list (PSOC), or choose Others and type it.</Text>
        {list('preferred_occupation_list', 4).map((v, i, all) => (
          <OccupationPicker
            key={`occ-${i}`}
            testID={id(`occupation-${i + 1}`)}
            label={`${i + 1}.`}
            value={v}
            warning={flags?.[`preferred_occupation_list.${i}`]}
            taken={all.filter((_, k) => k !== i)}
            explainUnlisted={i === all.findIndex((x) => !!String(x || '').trim() && !isListedOccupation(x))}
            onChange={(t) => setListItem('preferred_occupation_list', 4, i, caps(t))}
          />
        ))}
        {legacyBox(!anyRowList(full.preferred_occupation_list), 'preferred_occupations')}

        <ChipGroup
          label="Preferred Work Location * (tick Local and/or Overseas)"
          options={[{ value: 'local', label: 'Local' }, { value: 'overseas', label: 'Overseas' }]}
          selected={['local', 'overseas'].filter((l) => workLocations.split(/[ ,]+/).includes(l))}
          onToggle={(l) => toggleWorkLocation(l as 'local' | 'overseas')}
          testID={id('work-location')}
          warning={flags?.preferred_work_location ? `Check: ${flags.preferred_work_location}` : undefined}
        />
        {has(full.preferred_work_location) && !/^(local|overseas|local, overseas|overseas, local)$/i.test(String(full.preferred_work_location).trim()) && (
          <Text style={styles.legacyNote}>Previously encoded: {full.preferred_work_location}. Choose Local and/or Overseas above.</Text>
        )}
        <RequiredNote message={required?.preferred_work_location} testID={id('work-location-required')} />
        {showLocationList('local') && (
          <>
            <SubTitle text="Local - specify cities/municipalities" />
            {!selectedLocations.includes('local') && (
              <Text testID={id('local-not-ticked')} style={styles.legacyNote}>Local is not ticked. Tick Local above, or clear these cities.</Text>
            )}
            {list('local_location_list', 3).map((v, i) => (
              <Input key={`loc-${i}`} testID={id(`local-${i + 1}`)} warning={flags?.[`local_location_list.${i}`]} label={`${i + 1}.`} value={v} onChangeText={(t) => setListItem('local_location_list', 3, i, caps(t))} autoCapitalize="characters" />
            ))}
            {legacyBox(!anyRowList(full.local_location_list), 'preferred_local_locations')}
          </>
        )}
        {showLocationList('overseas') && (
          <>
            <SubTitle text="Overseas - specify countries" />
            {!selectedLocations.includes('overseas') && (
              <Text testID={id('overseas-not-ticked')} style={styles.legacyNote}>Overseas is not ticked. Tick Overseas above, or clear these countries.</Text>
            )}
            {list('overseas_location_list', 3).map((v, i) => (
              <CountryPicker
                key={`ovs-${i}`}
                testID={id(`overseas-${i + 1}`)}
                label={`${i + 1}.`}
                value={v}
                warning={flags?.[`overseas_location_list.${i}`]}
                onChange={(t) => setListItem('overseas_location_list', 3, i, t)}
              />
            ))}
            {legacyBox(!anyRowList(full.overseas_location_list), 'preferred_overseas_locations')}
          </>
        )}
        {Text1({ k: "expected_salary", label: "Expected Salary (Range)", placeholder: "e.g., ₱15,000 - ₱20,000" })}
        <View style={styles.twoCol}>
          <View style={styles.col}>{Text1({ k: "passport_number", label: "Passport No." })}</View>
          <View style={styles.col}>{Text1({ k: "passport_expiry", label: "Expiry Date" })}</View>
        </View>
      </Section>

      <Section title="III. Language / Dialect Proficiency">
        <Text style={styles.hint}>Check if applicable.</Text>
        {LANGUAGES.map((lang) => (
          <View key={lang.key} style={styles.langRow}>
            {lang.key === 'other' ? (
              <Input
                testID={id('language-other-name')} warning={flags?.['languages.other.name']}
                label="Others (specify)"
                value={String(languages.other?.name || '')}
                onChangeText={(t) => setFull({ languages: { ...languages, other: { ...(languages.other || {}), name: caps(t) } } })}
                autoCapitalize="characters"
              />
            ) : (
              <Text style={styles.langName}>{lang.label}</Text>
            )}
            <View style={styles.chipRow}>
              {LANGUAGE_SKILLS.map((sk) => (
                <SmallToggle
                  key={sk.key}
                  testID={id(`lang-${lang.key}-${sk.key}`)}
                  label={sk.label}
                  active={!!languages[lang.key]?.[sk.key]}
                  onPress={() => toggleLanguage(lang.key, sk.key)}
                />
              ))}
            </View>
          </View>
        ))}
        {legacyBox(!full.languages, 'language_proficiency')}
      </Section>

      <Section title="IV. Educational Background *">
        <Text style={styles.hint}>At least one level is required. Fill in the levels in order: Elementary first, then Secondary, Tertiary and Graduate Studies.</Text>
        <RequiredNote message={required?.education} testID={id('education-required')} />
        {EDUCATION_LEVELS.map((level, levelIndex) => {
          const row = education[level.key] || {};
          const prev = levelIndex > 0 ? EDUCATION_LEVELS[levelIndex - 1] : null;
          const prevMissing = !!prev && !educationLevelFilled(full, prev.key);
          // An empty level stays closed until the level before it has an answer. A level that already has
          // answers (typed earlier or read by OCR) stays open so it can be corrected; it gets a note instead.
          if (prevMissing && !educationLevelFilled(full, level.key)) {
            return (
              <View key={level.key} testID={id(`edu-${level.key}-locked`)} style={[styles.rowCard, styles.lockedCard]}>
                <Text style={styles.rowTitle}>{level.label}</Text>
                <Text style={styles.hint}>Fill in {prev!.label} first.</Text>
              </View>
            );
          }
          return (
            <View key={level.key} style={styles.rowCard}>
              <Text style={styles.rowTitle}>{level.label}</Text>
              {prevMissing && (
                <Text testID={id(`edu-${level.key}-order`)} style={styles.legacyNote}>Fill in {prev!.label} before {level.label}.</Text>
              )}
              <Input testID={id(`edu-${level.key}-school`)} warning={flags?.[`education.${level.key}.school`]} label="School" value={row.school || ''} onChangeText={(t) => setEducation(level.key, 'school', caps(t))} autoCapitalize="characters" />
              <Input testID={id(`edu-${level.key}-course`)} warning={flags?.[`education.${level.key}.course`]} label="Course" value={row.course || ''} onChangeText={(t) => setEducation(level.key, 'course', caps(t))} autoCapitalize="characters" />
              <Input testID={id(`edu-${level.key}-year`)} warning={flags?.[`education.${level.key}.year_graduated`]} label="Year Graduated" value={row.year_graduated || ''} onChangeText={(t) => setEducation(level.key, 'year_graduated', t)} keyboardType="number-pad" />
              <Text style={styles.hint}>If undergraduate:</Text>
              <View style={styles.twoCol}>
                <View style={styles.col}><Input testID={id(`edu-${level.key}-level`)} warning={flags?.[`education.${level.key}.level_reached`]} label="What level?" value={row.level_reached || ''} onChangeText={(t) => setEducation(level.key, 'level_reached', caps(t))} autoCapitalize="characters" /></View>
                <View style={styles.col}><Input testID={id(`edu-${level.key}-last`)} warning={flags?.[`education.${level.key}.year_last_attended`]} label="Year last attended" value={row.year_last_attended || ''} onChangeText={(t) => setEducation(level.key, 'year_last_attended', t)} keyboardType="number-pad" /></View>
              </View>
              <Input testID={id(`edu-${level.key}-awards`)} warning={flags?.[`education.${level.key}.awards`]} label="Awards Received" value={row.awards || ''} onChangeText={(t) => setEducation(level.key, 'awards', caps(t))} autoCapitalize="characters" />
            </View>
          );
        })}
        {!educationEdited && ['elementary_background', 'secondary_background', 'tertiary_background', 'graduate_studies_background']
          .map((k) => legacyBox(true, k, `Previously encoded - ${k.replace('_background', '').replace('_', ' ')}`))}
      </Section>

      <Section title="V. Technical/Vocational and Other Training">
        <Text style={styles.hint}>Include courses taken as part of college education.</Text>
        {rows('training_rows', 3).map((r: any, i: number) => (
          <View key={`tr-${i}`} style={styles.rowCard}>
            <Text style={styles.rowTitle}>{i + 1}.</Text>
            <Input testID={id(`training-${i + 1}-course`)} warning={flags?.[`training_rows.${i}.course`]} label="Training/Vocational Course" value={r.course || ''} onChangeText={(t) => setRow('training_rows', 3, i, 'course', caps(t))} autoCapitalize="characters" />
            <Input testID={id(`training-${i + 1}-duration`)} warning={flags?.[`training_rows.${i}.duration`]} label="Duration (mm/dd/yyyy to mm/dd/yyyy)" value={r.duration || ''} onChangeText={(t) => setRow('training_rows', 3, i, 'duration', t)} />
            <Input testID={id(`training-${i + 1}-institution`)} warning={flags?.[`training_rows.${i}.institution`]} label="Training Institution" value={r.institution || ''} onChangeText={(t) => setRow('training_rows', 3, i, 'institution', caps(t))} autoCapitalize="characters" />
            <Input testID={id(`training-${i + 1}-cert`)} warning={flags?.[`training_rows.${i}.certificate`]} label="Certificates Received (NC I, NC II, NC III, NC IV, etc.)" value={r.certificate || ''} onChangeText={(t) => setRow('training_rows', 3, i, 'certificate', caps(t))} autoCapitalize="characters" />
          </View>
        ))}
        {legacyBox(!anyRow(full.training_rows), 'trainings')}
      </Section>

      <Section title="VI. Eligibility / Professional License">
        <SubTitle text="Eligibility (Civil Service)" />
        {rows('eligibility_rows', 2).map((r: any, i: number) => (
          <View key={`el-${i}`} style={styles.rowCard}>
            <Input testID={id(`eligibility-${i + 1}`)} warning={flags?.[`eligibility_rows.${i}.eligibility`]} label={`${i + 1}. Eligibility`} value={r.eligibility || ''} onChangeText={(t) => setRow('eligibility_rows', 2, i, 'eligibility', caps(t))} autoCapitalize="characters" />
            <View style={styles.twoCol}>
              <View style={styles.col}><Input testID={id(`eligibility-${i + 1}-rating`)} warning={flags?.[`eligibility_rows.${i}.rating`]} label="Rating" value={r.rating || ''} onChangeText={(t) => setRow('eligibility_rows', 2, i, 'rating', t)} /></View>
              <View style={styles.col}><Input testID={id(`eligibility-${i + 1}-date`)} warning={flags?.[`eligibility_rows.${i}.exam_date`]} label="Date of Examination" value={r.exam_date || ''} onChangeText={(t) => setRow('eligibility_rows', 2, i, 'exam_date', t)} /></View>
            </View>
          </View>
        ))}
        <SubTitle text="Professional License (PRC)" />
        {rows('license_rows', 2).map((r: any, i: number) => (
          <View key={`lic-${i}`} style={styles.twoCol}>
            <View style={styles.col}><Input testID={id(`license-${i + 1}`)} warning={flags?.[`license_rows.${i}.license`]} label={`${i + 1}. License`} value={r.license || ''} onChangeText={(t) => setRow('license_rows', 2, i, 'license', caps(t))} autoCapitalize="characters" /></View>
            <View style={styles.col}><Input testID={id(`license-${i + 1}-valid`)} warning={flags?.[`license_rows.${i}.valid_until`]} label="Valid Until" value={r.valid_until || ''} onChangeText={(t) => setRow('license_rows', 2, i, 'valid_until', t)} /></View>
          </View>
        ))}
        {legacyBox(!anyRow(full.eligibility_rows) && !anyRow(full.license_rows), 'eligibility_license')}
      </Section>

      <Section title="VII. Work Experience">
        <Text style={styles.hint}>Limit to a 10-year period, starting with the most recent employment.</Text>
        <RequiredNote message={required?.skills} testID={id('skills-required')} />
        {rows('work_rows', Math.min(5, Math.max(2, (full.work_rows || []).filter((r: any) => r && Object.values(r).some(has)).length + 1))).map((r: any, i: number, all: any[]) => (
          <View key={`wk-${i}`} style={styles.rowCard}>
            <Text style={styles.rowTitle}>{i + 1}.</Text>
            <Input testID={id(`work-${i + 1}-company`)} warning={flags?.[`work_rows.${i}.company`]} label="Company Name" value={r.company || ''} onChangeText={(t) => setRow('work_rows', all.length, i, 'company', caps(t))} autoCapitalize="characters" />
            <Input testID={id(`work-${i + 1}-address`)} warning={flags?.[`work_rows.${i}.address`]} label="Address (City/Municipality)" value={r.address || ''} onChangeText={(t) => setRow('work_rows', all.length, i, 'address', caps(t))} autoCapitalize="characters" />
            <Input testID={id(`work-${i + 1}-position`)} warning={flags?.[`work_rows.${i}.position`]} label="Position" value={r.position || ''} onChangeText={(t) => setRow('work_rows', all.length, i, 'position', caps(t))} autoCapitalize="characters" />
            <View style={styles.twoCol}>
              <View style={styles.col}><Input testID={id(`work-${i + 1}-dates`)} warning={flags?.[`work_rows.${i}.dates`]} label="Inclusive Dates (mm/yyyy to mm/yyyy)" value={r.dates || ''} onChangeText={(t) => setRow('work_rows', all.length, i, 'dates', t)} /></View>
              <View style={styles.col}><Input testID={id(`work-${i + 1}-status`)} warning={flags?.[`work_rows.${i}.status`]} label="Status (Permanent, Contractual, Part-time, Probationary)" value={r.status || ''} onChangeText={(t) => setRow('work_rows', all.length, i, 'status', t)} /></View>
            </View>
          </View>
        ))}
        {legacyBox(!anyRow(full.work_rows), 'work_experience')}
      </Section>

      <Section title="VIII. Other Skills Acquired Without Formal Training">
        <ChipGroup
          label="Check all that apply"
          options={OTHER_SKILLS.map((s) => ({ value: s, label: s }))}
          selected={otherSkills}
          onToggle={(skill) => writeOtherSkills(
            otherSkills.includes(skill) ? otherSkills.filter((s) => s !== skill) : [...otherSkills, skill],
            full.other_skills_other || '',
          )}
          testID={id('other-skill')}
        />
        <Text testID={id('section8-matching-hint')} style={styles.hint}>
          The skills you tick here are also used for job matching. Anything typed in Others is saved on your NSRP form but is not used for matching.
        </Text>
        <Input
          testID={id('other-skills-other')} warning={flags?.['other_skills_other']}
          label="Others"
          value={String(full.other_skills_other || '')}
          onChangeText={(t) => writeOtherSkills(otherSkills, caps(t))}
          autoCapitalize="characters"
        />
        {legacyBox(!Array.isArray(full.other_skills_checked), 'other_skills_acquired')}
      </Section>
    </>
  );
}

const anyRowList = (arr: any) => Array.isArray(arr) && arr.some(has);

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </Card>
  );
}

function SubTitle({ text }: { text: string }) {
  return <Text style={styles.subTitle}>{text}</Text>;
}

// NSRP Form 1: "DATE OF BIRTH (mm/dd/yyyy)". Shown and typed as mm/dd/yyyy; the form value becomes
// YYYY-MM-DD once the typed date is complete and real, otherwise it keeps the typed text (a save is then
// refused with the message shown here).
function BirthDateInput({ value, onChange, testID, warning, warningPrefix }: { value?: string; onChange: (v: string) => void; testID?: string; warning?: string; warningPrefix?: string }) {
  const [text, setText] = useState(isoToMdy(value));
  // Follow changes made elsewhere (profile reload, OCR results); our own typed (incomplete) text is kept.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    const v = String(value ?? '');
    if (v === '') setText('');
    else if (/^\d{4}-\d{2}-\d{2}$/.test(v)) setText(isoToMdy(v));
  }
  const complete = text.length === 10;
  const problem = complete ? birthDateError(value) : null;
  return (
    <View>
      <Input
        testID={testID}
        label="Date of Birth (mm/dd/yyyy) *"
        value={text}
        placeholder="05/15/1998"
        warning={warning}
        warningPrefix={warningPrefix}
        keyboardType="number-pad"
        onChangeText={(t) => {
          const masked = maskMdy(t);
          setText(masked);
          onChange(masked === '' ? '' : (mdyToIso(masked) || masked));
        }}
      />
      {!!problem && <Text testID={`${testID}-error`} style={styles.dateHint}>{problem}</Text>}
    </View>
  );
}

function Choice({
  label, options, value, onSelect, testID, warning,
}: { label: string; options: { value: string; label: string }[]; value?: string; onSelect: (v: string) => void; testID?: string; warning?: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map((o) => (
          <SmallToggle key={o.value} testID={`${testID}-${o.value}`} label={o.label} active={value === o.value} onPress={() => onSelect(o.value)} />
        ))}
      </View>
      {!!warning && <Text testID={testID ? `${testID}-check` : undefined} style={styles.requiredNote}>{warning}</Text>}
    </View>
  );
}

// Amber note for a required item that is not one single box (address, contact, education...).
function RequiredNote({ message, testID }: { message?: string; testID?: string }) {
  if (!message) return null;
  return <Text testID={testID} style={styles.requiredNote}>{message}</Text>;
}

// NSRP Form 1 "Overseas, specify countries": picked from the country list (panel revision, Dec 2026).
// A saved answer that is not in the list (typed before, or read by OCR) is still shown, with a note.
function CountryPicker({
  label, value, onChange, testID, warning,
}: { label: string; value: string; onChange: (v: string) => void; testID?: string; warning?: string }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const current = String(value || '').trim();
  const known = !current || COUNTRIES.includes(current.toUpperCase());
  const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const q = fold(search.trim());
  const shown = q ? COUNTRIES.filter((c) => fold(c).includes(q)) : COUNTRIES;
  const close = () => { setOpen(false); setSearch(''); };
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity
        testID={testID}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        style={[styles.pickerBox, (!!warning || !known) && styles.pickerBoxWarn]}
      >
        <Text style={[styles.pickerText, !current && styles.pickerPlaceholder]}>{current || 'Select a country'}</Text>
        <Text style={styles.pickerChevron}>▾</Text>
      </TouchableOpacity>
      {!!warning && <Text testID={testID ? `${testID}-check` : undefined} style={styles.requiredNote}>{`Check: ${warning}`}</Text>}
      {!warning && !known && (
        <Text testID={testID ? `${testID}-unlisted` : undefined} style={styles.requiredNote}>{`Check: not in the country list. ${TAP} to choose the country.`}</Text>
      )}
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.sectionTitle}>Select a country</Text>
            <TextInput
              testID={testID ? `${testID}-search` : undefined}
              value={search}
              onChangeText={setSearch}
              placeholder="Search country"
              placeholderTextColor={Colors.grayLight}
              autoCapitalize="characters"
              style={styles.searchBox}
            />
            <FlatList
              data={shown}
              keyExtractor={(c) => c}
              keyboardShouldPersistTaps="handled"
              style={styles.countryList}
              ListEmptyComponent={<Text style={styles.hint}>No country matches.</Text>}
              renderItem={({ item }) => (
                <TouchableOpacity
                  testID={testID ? `${testID}-option-${item}` : undefined}
                  onPress={() => { onChange(item); close(); }}
                  style={[styles.countryRow, item === current.toUpperCase() && styles.countryRowActive]}
                >
                  <Text style={styles.countryText}>{item}</Text>
                </TouchableOpacity>
              )}
            />
            <View style={styles.modalActions}>
              {!!current && (
                <TouchableOpacity testID={testID ? `${testID}-clear` : undefined} onPress={() => { onChange(''); close(); }}>
                  <Text style={styles.modalLink}>Clear</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity testID={testID ? `${testID}-close` : undefined} onPress={close}>
                <Text style={styles.modalLink}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function ChipGroup({
  label, options, selected, onToggle, testID, warning,
}: { label: string; options: { value: string; label: string }[]; selected: string[]; onToggle: (v: string) => void; testID?: string; warning?: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map((o) => (
          <SmallToggle key={o.value} testID={`${testID}-${o.value}`} label={o.label} active={selected.includes(o.value)} onPress={() => onToggle(o.value)} />
        ))}
      </View>
      {!!warning && <Text testID={testID ? `${testID}-check` : undefined} style={styles.requiredNote}>{warning}</Text>}
    </View>
  );
}

function SmallToggle({ label, active, onPress, testID }: { label: string; active: boolean; onPress: () => void; testID?: string }) {
  return (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: active }}
      style={[styles.toggle, active && styles.toggleActive]}
    >
      <Text style={[styles.toggleText, active && styles.toggleTextActive]}>{active ? `✓ ${label}` : label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  dateHint: { color: StatusColors.needs_revision.text, fontSize: FontSize.xs, fontWeight: '700', marginTop: -8, marginBottom: Spacing.sm },
  sectionCard: { marginTop: Spacing.sm },
  sectionTitle: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark, marginBottom: Spacing.sm },
  subTitle: { fontSize: FontSize.sm, fontWeight: '900', color: Colors.primary, marginTop: Spacing.xs, marginBottom: Spacing.xs },
  formHeader: { fontSize: FontSize.xs, fontWeight: '800', color: Colors.textDark, marginBottom: Spacing.xs },
  hint: { fontSize: FontSize.xs, color: Colors.gray, marginBottom: Spacing.xs },
  legacyNote: { fontSize: FontSize.xs, color: '#92400E', fontWeight: '700', marginBottom: Spacing.sm },
  field: { marginBottom: Spacing.md },
  fieldLabel: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.textDark, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  toggle: {
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.white,
    borderRadius: Radius.pill, paddingHorizontal: 12, paddingVertical: 7,
  },
  toggleActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  toggleText: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.textDark },
  toggleTextActive: { color: Colors.white },
  twoCol: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  col: { flex: 1, minWidth: 140 },
  rowCard: {
    borderWidth: 1, borderColor: Colors.borderSoft, borderRadius: Radius.md,
    padding: Spacing.sm, marginBottom: Spacing.sm, backgroundColor: Colors.surface,
  },
  rowTitle: { fontSize: FontSize.sm, fontWeight: '900', color: Colors.primaryDark, marginBottom: 4 },
  langRow: { marginBottom: Spacing.sm },
  langName: { fontSize: FontSize.sm, fontWeight: '800', color: Colors.textDark, marginBottom: 6 },
  hintGap: { marginBottom: Spacing.md },
  legend: { fontSize: FontSize.xs, fontWeight: '800', color: Colors.textDark, marginBottom: Spacing.sm },
  requiredNote: { color: StatusColors.needs_revision.text, fontSize: FontSize.xs, fontWeight: '700', marginTop: 4, marginBottom: Spacing.xs },
  lockedCard: { opacity: 0.7 },
  pickerBox: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: Colors.white, borderWidth: 1, borderColor: Colors.borderSoft, borderRadius: Radius.sm,
    paddingHorizontal: 14, paddingVertical: 13, minHeight: 48,
  },
  pickerBoxWarn: { borderColor: StatusColors.needs_revision.border, borderWidth: 2 },
  pickerText: { fontSize: FontSize.md, color: Colors.textDark, flex: 1 },
  pickerPlaceholder: { color: Colors.grayLight },
  pickerChevron: { fontSize: FontSize.md, color: Colors.gray, marginLeft: 8 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: Spacing.lg },
  modalCard: { width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: Colors.white, borderRadius: Radius.md, padding: Spacing.md, maxHeight: '85%' },
  searchBox: {
    borderWidth: 1, borderColor: Colors.borderSoft, borderRadius: Radius.sm, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: FontSize.md, color: Colors.textDark, marginBottom: Spacing.sm,
  },
  countryList: { maxHeight: 420 },
  countryRow: { paddingVertical: 12, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: Colors.borderSoft },
  countryRowActive: { backgroundColor: Colors.surface },
  countryText: { fontSize: FontSize.md, color: Colors.textDark },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.lg, marginTop: Spacing.sm },
  modalLink: { fontSize: FontSize.md, fontWeight: '800', color: Colors.primary },
});
