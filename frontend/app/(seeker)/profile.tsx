// ============================================================
// NSRP Profile + Skills Management (combined screen)
// ============================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Alert, TouchableOpacity, KeyboardAvoidingView, Platform, BackHandler,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect, useNavigation } from 'expo-router';
import { Button, Input, Card, StatusBadge } from '../../src/components/ui';
import { NsrpForm, educationOrderProblems } from '../../src/components/NsrpForm';
import { SkillPicker } from '../../src/components/SkillPicker';
import { NSRP_SKILL_CATEGORY, section8SkillIds } from '../../src/utils/skills';
import { api, getApiError } from '../../src/api/client';
import { nsrpStatusMessage, sentBackMessage } from '../../src/utils/referral';
import { birthDateError } from '../../src/utils/dates';
import { Colors, Spacing, FontSize, Radius, StatusColors } from '../../src/constants/theme';
import { setUnsavedChangesGuard, confirmLeave, hasUnsavedChanges } from '../../src/utils/unsavedChanges';
import { downloadNsrpPdf } from '../../src/utils/nsrpPdf';
import { useAuth } from '../../src/context/AuthContext';
import { saveDraft, loadDraft, clearDraft, draftTime, ProfileDraft } from '../../src/utils/profileDraft';


// Everything Save Profile stores (profile fields, NSRP form data, selected skills), as one comparable value.
const profileSnapshot = (form: any, fullData: any, skills: Set<number>) =>
  JSON.stringify([form, fullData, Array.from(skills).sort((a, b) => a - b)]);

const defaultNsrpFullData = {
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
function getMissingRequiredItems(form: any, full: Record<string, any>, selectedSkills: Set<number>) {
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
const REQUIRED_MESSAGE = 'Required.';

export default function ProfileScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<any>({
    first_name: '', middle_name: '', last_name: '',
    date_of_birth: '', gender: '', civil_status: '',
    contact_number: '', address: '', city: '', province: 'MISAMIS ORIENTAL',
    education_level: '', course: '',
    years_of_experience: '0',
    employment_status: '', preferred_occupation: '',
  });
  const [nsrpFullData, setNsrpFullData] = useState(defaultNsrpFullData);
  const [allSkills, setAllSkills] = useState<any[]>([]);
  const [selectedSkills, setSelectedSkills] = useState<Set<number>>(new Set());
  // Required items PESO's records count for the saved profile (what Home shows), to flag unsaved changes.
  const [savedFilled, setSavedFilled] = useState<number | null>(null);
  const [nsrp, setNsrp] = useState<{ status: string; notes?: string | null }>({ status: 'not_submitted' });
  const [submitting, setSubmitting] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  // After a Save/Submit try with blanks, the form marks each required item that is still blank.
  const [showRequired, setShowRequired] = useState(false);
  // Draft of unsaved typing on this phone (src/utils/profileDraft.ts). While the "Restore?" question is
  // open (or the profile is loading), no draft is written, so the old draft is not replaced before the
  // job seeker answers.
  const { user } = useAuth();
  const userIdRef = useRef<number | null>(user?.id ?? null);
  // Declared before the focus effect that loads the profile, so the id is set before a load reads it.
  useEffect(() => { userIdRef.current = user?.id ?? null; }, [user]);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const draftCheckPending = useRef(true);

  // The PDF is made from the SAVED profile, so unsaved edits would be missing from it.
  const handleDownloadPdf = async () => {
    if (hasUnsavedChanges()) {
      Alert.alert('Save first', 'The NSRP form PDF uses your saved profile. Tap Save Profile first so your latest changes are included.');
      return;
    }
    setDownloadingPdf(true);
    const error = await downloadNsrpPdf('/nsrp-pdf/link');
    setDownloadingPdf(false);
    if (error) Alert.alert('Could not download', error);
  };
  const [certified, setCertified] = useState(false);
  // Set when the profile could not be loaded: the form is hidden so a blank or outdated form is never saved
  // over the saved profile (saving replaces every field and the skills list).
  const [loadError, setLoadError] = useState('');

  const goToDashboard = () => {
    router.replace('/(seeker)/dashboard');
  };

  // Reload on every focus: this tab stays mounted, so returning from the OCR Assistant (which saves
  // straight to the profile) would otherwise show the old form, and saving it would overwrite the OCR data.
  // Every load shows "Loading..." in place of the form, so the previous values cannot be saved while fresh data
  // is on its way. Replies from an older load, or arriving after leaving the screen, are ignored.
  const loadToken = useRef(0);
  // What was last loaded or saved; null while loading or after the user chose to discard their edits.
  const savedSnapshot = useRef<string | null>(null);
  // After the saved profile loads: offer the account's draft from this phone, if it differs from what is saved.
  const offerDraft = useCallback(async (saved: string, active: () => boolean) => {
    const uid = userIdRef.current;
    const d: ProfileDraft | null = uid ? await loadDraft(uid) : null;
    if (!active()) return;
    if (!d || !uid) { draftCheckPending.current = false; return; }
    if (profileSnapshot(d.form, d.nsrpFullData, new Set(d.skills)) === saved) {
      await clearDraft(uid);
      draftCheckPending.current = false;
      return;
    }
    // The profile was saved after these answers were typed (e.g. a scanned form was confirmed, or a save on
    // another phone): restoring would put the older answers back, so say so.
    const changedSince = d.base !== saved;
    Alert.alert(
      changedSince ? 'Older Unsaved Answers' : 'Unsaved Answers',
      changedSince
        ? `You have unsaved answers on this phone from ${draftTime(d.savedAt)}, but your profile was updated after that (for example, a scanned form was saved). Restoring puts the older answers back in the form.`
        : `You have unsaved answers on this phone from ${draftTime(d.savedAt)}. Restore them to keep going?`,
      [
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => { clearDraft(uid); setDraftSavedAt(null); draftCheckPending.current = false; },
        },
        {
          text: changedSince ? 'Restore Anyway' : 'Restore',
          onPress: () => {
            if (!active()) return;
            setForm(d.form);
            setNsrpFullData(d.nsrpFullData as any);
            setSelectedSkills(new Set(d.skills));
            setDraftSavedAt(d.savedAt);
            draftCheckPending.current = false;
          },
        },
      ],
      { cancelable: false },
    );
  }, []);

  const loadProfile = useCallback(() => {
    savedSnapshot.current = null;
    draftCheckPending.current = true;
    const token = ++loadToken.current;
    const active = () => token === loadToken.current;
    setLoadError('');
    setLoading(true);
    (async () => {
      try {
        const [p, s] = await Promise.all([
          api.get('/job-seeker/profile'),
          api.get('/skills'),
        ]);
        if (!active()) return;
        const prof = p.data.profile;
        setSavedFilled(p.data.referral_requirements?.filled_count ?? null);
        const parsedFullData = parseFullData(prof.nsrp_full_data);
        const loadedForm = {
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
        const loadedFullData = normalizeYesNo({ ...defaultNsrpFullData, ...parsedFullData });
        const loadedSkills = new Set<number>((p.data.skills || []).map((sk: any) => sk.id));
        setForm(loadedForm);
        setNsrpFullData(loadedFullData);
        setAllSkills(s.data.skills);
        setSelectedSkills(loadedSkills);
        savedSnapshot.current = profileSnapshot(loadedForm, loadedFullData, loadedSkills);
        setNsrp({ status: prof.nsrp_status || 'not_submitted', notes: prof.nsrp_review_notes });
        offerDraft(savedSnapshot.current, active);
      } catch (err) {
        if (active()) setLoadError(getApiError(err));
      } finally {
        if (active()) setLoading(false);
      }
    })();
  }, [offerDraft]);

  useFocusEffect(useCallback(() => {
    loadProfile();
    return () => { loadToken.current += 1; };
  }, [loadProfile]));

  // Warning before leaving with unsaved edits (tab bar, Back, OCR Assistant link). Nothing is saved
  // automatically; choosing to leave drops the edits, and the profile reloads from the server on return.
  const latest = useRef({ form, nsrpFullData, selectedSkills });
  useEffect(() => { latest.current = { form, nsrpFullData, selectedSkills }; });
  const navigation = useNavigation();
  useFocusEffect(useCallback(() => {
    setUnsavedChangesGuard({
      hasUnsavedChanges: () => savedSnapshot.current !== null
        && profileSnapshot(latest.current.form, latest.current.nsrpFullData, latest.current.selectedSkills) !== savedSnapshot.current,
      // Discarding also reloads the saved profile, so the edits are gone even if the user stays
      // (e.g. cancels the sign-out box). When leaving, this reply is ignored and the profile reloads on return.
      discard: () => {
        if (userIdRef.current) clearDraft(userIdRef.current);
        setDraftSavedAt(null);
        savedSnapshot.current = null;
        loadProfile();
      },
      // Keep for Later: write the draft now (no waiting for the automatic draft), then leave. On return, the
      // profile reloads and offers the draft back.
      keepDraft: () => {
        const uid = userIdRef.current;
        const base = savedSnapshot.current;
        if (!uid || base === null) return;
        const at = Date.now();
        const { form: f, nsrpFullData: n, selectedSkills: k } = latest.current;
        saveDraft(uid, { savedAt: at, base, form: f, nsrpFullData: n, skills: Array.from(k) });
        setDraftSavedAt(at);
      },
    });
    // Nothing unsaved: Back works as usual. Unsaved: show the warning instead.
    const onBack = () => {
      if (!hasUnsavedChanges()) return false;
      confirmLeave(() => {
        if (navigation.canGoBack()) navigation.goBack();
        else router.navigate('/(seeker)/dashboard');
      });
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => {
      sub.remove();
      setUnsavedChangesGuard(null);
    };
  }, [navigation, router, loadProfile]));

  // Automatic draft: about 1 s after typing stops, unsaved answers are kept on this phone for this account;
  // with nothing unsaved, the draft is removed.
  useEffect(() => {
    const uid = userIdRef.current;
    if (loading || loadError || !uid || savedSnapshot.current === null || draftCheckPending.current) return undefined;
    const t = setTimeout(() => {
      if (savedSnapshot.current === null || draftCheckPending.current) return;
      if (profileSnapshot(form, nsrpFullData, selectedSkills) === savedSnapshot.current) {
        clearDraft(uid);
        setDraftSavedAt(null);
      } else {
        const at = Date.now();
        saveDraft(uid, { savedAt: at, base: savedSnapshot.current, form, nsrpFullData, skills: Array.from(selectedSkills) });
        setDraftSavedAt(at);
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [form, nsrpFullData, selectedSkills, loading, loadError]);

  const setField = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  const toggleSkill = (id: number) => {
    setSelectedSkills((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // Saves the profile and skills. Returns the new NSRP status if saving changed it
  // (a changed PESO-verified profile goes back to PESO for re-checking).
  const saveProfileDraft = async (): Promise<string | null> => {
    const sent = profileSnapshot(form, nsrpFullData, selectedSkills);
    const res = await api.post('/job-seeker/profile', {
        ...form,
        years_of_experience: parseInt(form.years_of_experience, 10) || 0,
        nsrp_full_data: nsrpFullData,
      });
    const skillsRes = await api.post('/job-seeker/skills', {
      skills: Array.from(selectedSkills).map((id) => ({ skill_id: id, proficiency_level: 'intermediate' })),
    });
    // Saved: these values no longer count as unsaved (edits made while saving still do), and the draft on
    // this phone is no longer needed (edits made while saving are drafted again by the automatic draft).
    savedSnapshot.current = sent;
    if (userIdRef.current) clearDraft(userIdRef.current);
    setDraftSavedAt(null);
    const changedTo = res.data.nsrp_status_changed_to || skillsRes.data.nsrp_status_changed_to || null;
    if (changedTo) setNsrp({ status: changedTo, notes: null });
    const fresh = await api.get('/job-seeker/profile');
    setSavedFilled(fresh.data.referral_requirements?.filled_count ?? null);
    return changedTo;
  };


  // Panel revision (Dec 2026): Save and Submit both stop while a required item is blank or the education
  // levels are out of order. The server still checks the same 19 items before a submission.
  const blockedByRequired = () => {
    const missing = getMissingRequiredItems(form, nsrpFullData, selectedSkills).map((m) => m.label);
    const order = educationOrderProblems(nsrpFullData);
    if (!missing.length && !order.length) return false;
    setShowRequired(true);
    const lines = [...missing.map((m) => `- ${m}`), ...order.map((o) => `- ${o}`)];
    Alert.alert(
      'Complete the required items',
      `Fill in these first (marked in the form):\n\n${lines.slice(0, 10).join('\n')}${lines.length > 10 ? `\n- ${lines.length - 10} more` : ''}`,
    );
    return true;
  };

  const handleSubmitToPeso = async () => {
    // Only after a successful load, and one save at a time: Save and Submit both replace the saved profile and skills.
    if (loading || loadError || saving || submitting) return;
    if (!form.first_name || !form.last_name) {
      Alert.alert('Required', 'First and last name are required.');
      return;
    }
    const dobProblem = birthDateError(form.date_of_birth);
    if (dobProblem) {
      Alert.alert('Check Date of Birth', dobProblem);
      return;
    }
    if (blockedByRequired()) return;
    setSubmitting(true);
    try {
      await saveProfileDraft();
      await api.post('/job-seeker/profile/submit-nsrp', { certified });
      setNsrp({ status: 'submitted', notes: null });
      Alert.alert(
        'Sent to PESO',
        'Your NSRP profile was sent to PESO Misamis Oriental for verification. You will be notified when PESO verifies it, then you can apply to jobs with one tap.',
      );
    } catch (err: any) {
      const missing = err?.response?.data?.missing_fields;
      Alert.alert(
        'Not Submitted',
        Array.isArray(missing) && missing.length ? `Complete these first:\n\n${missing.slice(0, 8).join('\n')}` : getApiError(err),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSave = async () => {
    // Only after a successful load, and one save at a time: Save and Submit both replace the saved profile and skills.
    if (loading || loadError || saving || submitting) return;
    if (!form.first_name || !form.last_name) {
      Alert.alert('Required', 'First and last name are required.');
      return;
    }
    const dobProblem = birthDateError(form.date_of_birth);
    if (dobProblem) {
      Alert.alert('Check Date of Birth', dobProblem);
      return;
    }
    if (blockedByRequired()) return;
    setSaving(true);
    try {
      const changedTo = await saveProfileDraft();
      Alert.alert('Saved', sentBackMessage(changedTo) || 'Profile updated successfully.', [
        { text: 'OK', onPress: goToDashboard },
      ]);
    } catch (err) {
      Alert.alert('Error', getApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const missingRequired = getMissingRequiredItems(form, nsrpFullData, selectedSkills);
  const missingReferralFields = missingRequired.map((m) => m.label);
  const requiredMarks = showRequired
    ? Object.fromEntries(missingRequired.map((m) => [m.key, REQUIRED_MESSAGE])) as Record<string, string>
    : undefined;
  const requiredReferralCount = 19;
  const filledReferralCount = requiredReferralCount - missingReferralFields.length;

  if (loading) {
    return <View style={styles.center}><Text style={styles.loadingText}>Loading...</Text></View>;
  }

  if (loadError) {
    return (
      <View style={[styles.container, styles.errorWrap]}>
        <Card>
          <Text style={styles.errorTitle}>Could not load your profile</Text>
          <Text testID="prof-load-error" style={styles.errorText}>
            Nothing was changed. Check the connection and try again. ({loadError})
          </Text>
          <Button testID="prof-retry" title="Try Again" onPress={loadProfile} />
        </Card>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.kicker}>NSRP PROFILE</Text>
          <Text style={styles.headerTitle}>Profile and Skills</Text>
          <Text style={styles.headerSub}>
            Fill in your NSRP Form 1. PESO verifies it once; after that you can apply to any job with PESO referral.
          </Text>
        </View>

        <View style={styles.body}>
          {/* One status card: verification, required items, PESO note, then certify and submit. */}
          <Card style={styles.statusCard} testID="profile-status-card">
            <View style={styles.statusHead}>
              <Text style={styles.noticeTitle}>PESO Verification</Text>
              <StatusBadge status={nsrp.status as any} />
            </View>
            <Text style={styles.noticeText}>{nsrpStatusMessage(nsrp.status)}</Text>
            {!!nsrp.notes && (
              <Text style={[styles.pesoNote, nsrp.status !== 'needs_revision' && styles.pesoNoteNeutral]}>
                PESO note: {nsrp.notes}
              </Text>
            )}

            <View style={styles.progressHead}>
              <Text style={styles.progressLabel}>Required NSRP items</Text>
              <Text style={[styles.progressCount, missingReferralFields.length === 0 && styles.progressCountDone]}>
                {filledReferralCount}/{requiredReferralCount}
              </Text>
            </View>
            {/* One "not saved" line: whether the typing is kept on this phone, and/or why Home shows another count. */}
            {((draftSavedAt !== null && hasUnsavedChanges()) || (savedFilled !== null && savedFilled !== filledReferralCount)) && (
              <Text testID="unsaved-progress-note" style={styles.unsavedNote}>
                {'Not saved yet'}
                {draftSavedAt !== null && hasUnsavedChanges() ? ` (kept on this phone since ${draftTime(draftSavedAt)})` : ''}
                {savedFilled !== null && savedFilled !== filledReferralCount
                  ? `: Home shows ${savedFilled}/${requiredReferralCount} until your profile is saved.`
                  : '. Tap Save Profile to save your answers.'}
              </Text>
            )}
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${Math.round((filledReferralCount / requiredReferralCount) * 100)}%` },
                  missingReferralFields.length > 0 && styles.progressFillPartial,
                ]}
              />
            </View>
            {missingReferralFields.length > 0 ? (
              <View style={styles.missingBox}>
                <Text style={styles.requirementsIntro}>Complete these before you can save or submit to PESO:</Text>
                {missingReferralFields.slice(0, 8).map((field) => (
                  <Text key={field} style={styles.missingItem}>- {field}</Text>
                ))}
                {missingReferralFields.length > 8 && (
                  <Text style={styles.missingItem}>- {missingReferralFields.length - 8} more required item(s)</Text>
                )}
              </View>
            ) : (
              <Text style={styles.readyText}>All required items are filled in.</Text>
            )}

            {['not_submitted', 'needs_revision'].includes(nsrp.status) && (
              <TouchableOpacity
                testID="nsrp-certify"
                onPress={() => setCertified((c) => !c)}
                activeOpacity={0.8}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: certified }}
                style={styles.certifyRow}
              >
                <View style={[styles.checkbox, certified && styles.checkboxOn]}>
                  {certified && <Text style={styles.checkMark}>✓</Text>}
                </View>
                <Text style={styles.certifyText}>
                  This is to certify that all data/information that I have provided in this form are true to the best
                  of my knowledge. This is also to authorize the DOLE to include my profile in the PESO Employment
                  Information System, which is a subsystem of the PhilJobNet. It is understood that my name shall be
                  made available to employers who have access to the Registry. I am also aware that DOLE is not obliged
                  to seek employment on my behalf.
                </Text>
              </TouchableOpacity>
            )}
            {['not_submitted', 'needs_revision'].includes(nsrp.status) && (
              <Button
                testID="submit-nsrp"
                title={nsrp.status === 'needs_revision' ? 'Save and Resubmit to PESO' : 'Save and Submit to PESO'}
                onPress={handleSubmitToPeso}
                loading={submitting}
                disabled={missingReferralFields.length > 0 || !certified}
                style={{ marginTop: Spacing.md }}
              />
            )}

            <TouchableOpacity
              testID="profile-upload-shortcut"
              onPress={() => confirmLeave(() => router.push('/(seeker)/upload-nsrp'))}
              style={styles.ocrLink}
              accessibilityRole="button"
            >
              <Ionicons name="scan-outline" size={18} color={Colors.primary} />
              <Text style={styles.ocrLinkText}>Fill from a scanned NSRP form (OCR Assistant, optional)</Text>
              <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
            </TouchableOpacity>

            <TouchableOpacity
              testID="profile-download-nsrp-pdf"
              onPress={handleDownloadPdf}
              disabled={downloadingPdf}
              style={styles.ocrLink}
              accessibilityRole="button"
            >
              <Ionicons name="document-text-outline" size={18} color={Colors.primary} />
              <Text style={styles.ocrLinkText}>
                {downloadingPdf ? 'Preparing your NSRP form...' : 'Download NSRP Form 1 (PDF) with your saved answers'}
              </Text>
              <Ionicons name="download-outline" size={16} color={Colors.primary} />
            </TouchableOpacity>
          </Card>

          <NsrpForm
            value={{ ...form, nsrp_full_data: nsrpFullData }}
            onChange={(next) => {
              const { nsrp_full_data: nextFull, ...base } = next;
              setForm(base);
              setNsrpFullData(nextFull as any);
            }}
            idPrefix="prof"
            required={requiredMarks}
          />

          <ProfileSection title="Additional Information (not on the NSRP form)">
            <Input testID="prof-exp" label="Years of Work Experience" value={form.years_of_experience} onChangeText={(v) => setField('years_of_experience', v)} keyboardType="number-pad" />
          </ProfileSection>

          <ProfileSection title="Skills for Job Matching *">
            {/* One helper line. The amber line appears only after a Save/Submit try while the required item is
                missing (a skill here, or a training, eligibility/license, work experience or Section VIII answer). */}
            <Text style={styles.help}>Tap the skills you have. Skills you ticked in NSRP Section VIII are added automatically.</Text>
            {!!requiredMarks?.skills && (
              <Text testID="prof-skills-required" style={styles.requiredNote}>
                Required: pick at least one skill, or fill in NSRP Section V, VI, VII or VIII.
              </Text>
            )}
            <SkillPicker
              skills={allSkills}
              selected={selectedSkills}
              onToggle={toggleSkill}
              testIDPrefix="skill"
              fromSection8={section8SkillIds(nsrpFullData, allSkills)}
              hideCategory={NSRP_SKILL_CATEGORY}
            />
          </ProfileSection>

          <View style={{ marginVertical: Spacing.md }}>
            <Button testID="prof-save" title="Save Profile" onPress={handleSave} loading={saving} />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// Older profiles stored free-text answers ("Yes", "NO"); align them with the yes/no selectors.
function normalizeYesNo(full: typeof defaultNsrpFullData) {
  const next = { ...full };
  (['looking_for_work', 'willing_to_work_immediately', 'four_ps_beneficiary'] as const).forEach((key) => {
    const v = String(next[key] ?? '').trim().toLowerCase();
    if (v === 'yes' || v === 'no') next[key] = v;
  });
  return next;
}

function parseFullData(value: any) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

function ProfileSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card style={styles.sectionCard}>
      <Text style={styles.formTitle}>{title}</Text>
      {children}
    </Card>
  );
}


const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.lightBg },
  content: { paddingBottom: Spacing.xl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.lightBg },
  loadingText: { color: Colors.textDark, fontSize: FontSize.md },
  errorWrap: { padding: Spacing.md, justifyContent: 'center' },
  errorTitle: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark, marginBottom: Spacing.sm },
  errorText: { fontSize: FontSize.sm, color: Colors.gray, lineHeight: 20, marginBottom: Spacing.md },
  header: {
    backgroundColor: Colors.primaryDark,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  statusCard: { marginBottom: Spacing.md },
  statusHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm, marginBottom: 4 },
  pesoNoteNeutral: { color: Colors.textSecondary },
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: Spacing.md },
  progressLabel: { color: Colors.textDark, fontSize: FontSize.sm, fontWeight: '800' },
  progressCount: { color: '#92400E', fontSize: FontSize.sm, fontWeight: '900', fontVariant: ['tabular-nums'] },
  progressCountDone: { color: Colors.primary },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: Colors.borderSoft, marginTop: 6, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: Colors.primary },
  progressFillPartial: { backgroundColor: '#D97706' },
  missingBox: { backgroundColor: '#FEF3C7', borderRadius: Radius.md, padding: Spacing.sm, marginTop: Spacing.sm },
  ocrLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderTopColor: Colors.borderSoft,
    borderTopWidth: 1,
    paddingTop: Spacing.md,
    marginTop: Spacing.md,
  },
  ocrLinkText: { flex: 1, color: Colors.primary, fontSize: FontSize.sm, fontWeight: '800' },
  kicker: { color: Colors.cardHighlight, fontSize: FontSize.xs, fontWeight: '900' },
  headerTitle: { color: Colors.white, fontSize: FontSize.xl, fontWeight: '900', marginTop: 4 },
  headerSub: { color: Colors.cardHighlight, fontSize: FontSize.sm, lineHeight: 20, marginTop: 8 },
  body: { padding: Spacing.md },
  noticeCard: { backgroundColor: Colors.cardHighlight },
  noticeTitle: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark, marginBottom: 6 },
  noticeText: { fontSize: FontSize.sm, color: Colors.gray, lineHeight: 20, marginBottom: Spacing.md },
  requirementsCard: { backgroundColor: '#FEF3C7', borderColor: Colors.warning, borderWidth: 1, marginTop: Spacing.sm, marginBottom: Spacing.md },
  readyCard: { backgroundColor: Colors.cardHighlight, borderColor: Colors.primarySoft, borderWidth: 1, marginTop: Spacing.sm, marginBottom: Spacing.md },
  requiredNote: { fontSize: FontSize.xs, fontWeight: '700', color: StatusColors.needs_revision.text, marginTop: 4, marginBottom: Spacing.xs },
  unsavedNote: { fontSize: FontSize.xs, color: StatusColors.needs_revision.text, marginBottom: Spacing.xs },
  requirementsIntro: { fontSize: FontSize.xs, color: '#92400E', fontWeight: '900', marginBottom: 6 },
  missingItem: { fontSize: FontSize.xs, color: '#92400E', lineHeight: 18, fontWeight: '700' },
  nsrpStatusRow: { flexDirection: 'row', marginBottom: Spacing.sm },
  pesoNote: { color: '#92400E', fontSize: FontSize.sm, fontWeight: '700', lineHeight: 20, marginTop: Spacing.sm },
  certifyRow: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start', marginTop: Spacing.md },
  checkbox: {
    width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: Colors.primary,
    alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.white, marginTop: 2,
  },
  checkboxOn: { backgroundColor: Colors.primary },
  checkMark: { color: Colors.white, fontWeight: '900', fontSize: FontSize.sm },
  certifyText: { flex: 1, fontSize: FontSize.xs, color: Colors.textDark, lineHeight: 18 },
  readyText: { fontSize: FontSize.xs, color: Colors.primaryDark, lineHeight: 18, fontWeight: '900' },
  sectionCard: { marginBottom: Spacing.md, borderRadius: Radius.lg },
  formTitle: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark, marginBottom: Spacing.md },
  help: { fontSize: FontSize.xs, color: Colors.gray, marginBottom: 4, lineHeight: 18 },
  selectLabel: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.textDark, marginBottom: 6 },
  optBtn: { borderWidth: 1, borderRadius: Radius.pill, paddingHorizontal: 12, paddingVertical: 7, marginRight: 6, marginBottom: 6 },
  twoColumn: { flexDirection: 'row' },
});
