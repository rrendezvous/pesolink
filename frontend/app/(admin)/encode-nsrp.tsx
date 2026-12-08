// ============================================================
// PESO Admin: encode a job seeker's NSRP Form 1 at the PESO office (panel revision, Dec 2026)
// Step 2 of enrolling a walk-in job seeker, or helping a job seeker at the office. Same NSRP form, Skills box and
// required items as the job seeker's Profile (src/utils/nsrpProfile.ts); the server saves it with the same code.
// Only Not Submitted / Needs Revision profiles of active accounts. Instead of the job seeker's in-app certification,
// PESO confirms that the job seeker signed the paper NSRP Form 1 kept at PESO. Verification stays in the NSRP list.
// Backend: routes/adminEncode.js.
// ============================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Alert, TouchableOpacity, KeyboardAvoidingView, Platform, BackHandler, ActivityIndicator,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Card, Button, BackLink, Input, StatusBadge } from '../../src/components/ui';
import { NsrpForm } from '../../src/components/NsrpForm';
import { nsrpAnswerProblems, answerProblemMap } from '../../src/utils/nsrpChecks';
import { SkillPicker } from '../../src/components/SkillPicker';
import { NSRP_SKILL_CATEGORY, section8SkillIds } from '../../src/utils/skills';
import { api, getApiError } from '../../src/api/client';
import { birthDateError } from '../../src/utils/dates';
import { NSRP_STATUS_LABELS } from '../../src/utils/referral';
import { nsrpCountChanged } from '../../src/utils/adminBadge';
import { alertCountChanged } from '../../src/utils/alertBadge';
import { useWebLeaveWarning } from '../../src/utils/webLeaveWarning';
import {
  profileSnapshot, defaultNsrpFullData, getMissingRequiredItems, REQUIRED_MESSAGE, REQUIRED_ITEM_COUNT, formFromProfile, profileSaveBody,
} from '../../src/utils/nsrpProfile';
import { Colors, Spacing, FontSize, Radius, StatusColors } from '../../src/constants/theme';
import { TAP, useWideWeb, webHeader } from '../../src/utils/webLayout';

export default function EncodeNsrp() {
  // PESO Admin website on a laptop: light page header (phones: unchanged).
  const wide = useWideWeb();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [info, setInfo] = useState<{ id: string; name: string; email: string; status: string; canEncode: boolean; notes: string | null } | null>(null);
  const [form, setForm] = useState<any>({});
  const [full, setFull] = useState<any>(defaultNsrpFullData);
  const [allSkills, setAllSkills] = useState<any[]>([]);
  const [skills, setSkills] = useState<Set<number>>(new Set());
  const [paperSigned, setPaperSigned] = useState(false);
  const [showRequired, setShowRequired] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const saved = useRef<string | null>(null);
  const loadToken = useRef(0);
  const loadedId = useRef<string | null>(null);

  const load = useCallback(() => {
    const token = ++loadToken.current;
    setLoading(true);
    setLoadError('');
    // This screen stays in memory between visits: never show another job seeker's answers while loading.
    setInfo((prev) => (prev && prev.id === String(id) ? prev : null));
    setPaperSigned(false);
    setShowRequired(false);
    (async () => {
      try {
        const [p, s] = await Promise.all([api.get(`/admin/encode/${id}`), api.get('/skills')]);
        if (token !== loadToken.current) return;
        const prof = p.data.profile;
        const { form: f, fullData } = formFromProfile(prof, prof.email);
        const k = new Set<number>((p.data.skills || []).map((sk: any) => sk.id));
        setForm(f);
        setFull(fullData);
        setSkills(k);
        setAllSkills(s.data.skills || []);
        saved.current = profileSnapshot(f, fullData, k);
        loadedId.current = String(id);
        setInfo({
          id: String(id),
          name: [prof.first_name, prof.middle_name, prof.last_name].filter(Boolean).join(' '),
          email: prof.email,
          status: prof.nsrp_status || 'not_submitted',
          canEncode: !!p.data.can_encode,
          notes: prof.nsrp_review_notes || null,
        });
      } catch (err) {
        if (token === loadToken.current) setLoadError(getApiError(err));
      } finally {
        if (token === loadToken.current) setLoading(false);
      }
    })();
  }, [id]);
  const unsaved = () => saved.current !== null && profileSnapshot(form, full, skills) !== saved.current;
  const unsavedRef = useRef(unsaved);
  useEffect(() => { unsavedRef.current = unsaved; });
  // PESO Admin website: the browser also asks before a refresh or closing the tab loses typed answers.
  const hasUnsaved = useCallback(() => unsavedRef.current(), []);
  useWebLeaveWarning(hasUnsaved);
  // Coming back to this screen (e.g. after a tab) reloads it, except while this job seeker's typed answers are
  // not saved yet: those stay (reloading would replace them with the saved copy).
  useFocusEffect(useCallback(() => {
    if (!(loadedId.current === String(id) && unsavedRef.current())) load();
    return () => { loadToken.current += 1; };
  }, [load, id]));

  const backToList = useCallback(() => router.navigate('/(admin)/manage-job-seekers'), [router]);
  // Leaving with unsaved answers asks first (Back link and the Android Back button).
  const leave = useCallback(() => {
    if (!unsavedRef.current()) { backToList(); return; }
    Alert.alert('Unsaved Answers', 'The answers typed here are not saved yet. Leave without saving?', [
      { text: 'Keep Encoding', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: backToList },
    ]);
  }, [backToList]);
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { leave(); return true; });
    return () => sub.remove();
  }, [leave]));

  const missing = getMissingRequiredItems(form, full, skills);
  const filled = REQUIRED_ITEM_COUNT - missing.length;
  const requiredMarks = showRequired ? Object.fromEntries(missing.map((m) => [m.key, REQUIRED_MESSAGE])) as Record<string, string> : undefined;

  // Same checks as the job seeker's Save and Submit.
  const blocked = () => {
    if (!String(form.first_name || '').trim() || !String(form.last_name || '').trim()) {
      Alert.alert('Required', 'First and last name are required.');
      return true;
    }
    const dobProblem = birthDateError(form.date_of_birth);
    if (dobProblem) { Alert.alert('Check Date of Birth', dobProblem); return true; }
    const order = nsrpAnswerProblems(form, full).map((p) => p.label);
    const lines = [...missing.map((m) => `- ${m.label}`), ...order.map((o) => `- ${o}`)];
    if (!lines.length) return false;
    setShowRequired(true);
    Alert.alert(
      order.length && lines.length === order.length ? 'Check these answers' : 'Complete the required items',
      `Fix these first (marked in the form):\n\n${lines.slice(0, 10).join('\n')}${lines.length > 10 ? `\n- ${lines.length - 10} more` : ''}`,
    );
    return true;
  };

  const saveAll = async () => {
    const sent = profileSnapshot(form, full, skills);
    await api.post(`/admin/encode/${id}/profile`, profileSaveBody(form, full));
    await api.post(`/admin/encode/${id}/skills`, {
      skills: Array.from(skills).map((sid) => ({ skill_id: sid, proficiency_level: 'intermediate' })),
    });
    saved.current = sent;
  };

  const onSave = async () => {
    if (saving || submitting || blocked()) return;
    setSaving(true);
    try {
      await saveAll();
      Alert.alert('Saved', 'The NSRP form is saved. Submit it for verification when it matches the signed paper form.');
    } catch (err) {
      Alert.alert('Not Saved', getApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const onSubmit = async () => {
    if (saving || submitting || blocked()) return;
    if (!paperSigned) {
      Alert.alert('Paper Form', 'Confirm that the job seeker signed the paper NSRP Form 1 kept at PESO.');
      return;
    }
    setSubmitting(true);
    try {
      await saveAll();
      await api.post(`/admin/encode/${id}/submit`, { paper_form_signed: true });
      // A new Submitted profile and a new alert for PESO: refresh the NSRP and Alerts tab badges.
      nsrpCountChanged();
      alertCountChanged();
      Alert.alert(
        'Sent for Verification',
        `${info?.name || 'The job seeker'}'s NSRP profile is now Submitted. Verify it in the NSRP list, as for any job seeker.`,
        [{ text: 'OK', onPress: backToList }],
        { cancelable: false },
      );
    } catch (err: any) {
      const m = err?.response?.data?.missing_fields;
      Alert.alert('Not Submitted', Array.isArray(m) && m.length ? `Complete these first:\n\n${m.slice(0, 8).join('\n')}` : getApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const header = (
    <View style={[styles.header, wide && webHeader.header]}>
      <BackLink testID="encode-back" label="NSRP" onPress={leave} />
      <Text style={[styles.kicker, wide && webHeader.hidden]}>PESO-Link MisOr</Text>
      <Text style={[styles.headerTitle, wide && webHeader.title]}>Encode NSRP Form</Text>
      <Text style={[styles.headerSub, wide && webHeader.sub]} numberOfLines={2}>
        {info ? `${info.name} · ${info.email}` : 'At the PESO office, from the signed paper NSRP Form 1'}
      </Text>
    </View>
  );

  if (loading && !info) {
    return <View style={styles.container}>{header}<ActivityIndicator style={{ marginTop: Spacing.xl }} color={Colors.primary} /></View>;
  }
  if (loadError) {
    return (
      <View style={styles.container}>
        {header}
        <View style={styles.content}>
          <Card>
            <Text style={styles.cardTitle}>Could not open the profile</Text>
            <Text style={styles.cardText}>{loadError}</Text>
            <Button title="Try Again" variant="secondary" onPress={load} />
          </Card>
        </View>
      </View>
    );
  }
  if (info && !info.canEncode) {
    return (
      <View style={styles.container}>
        {header}
        <View style={styles.content}>
          <Card testID="encode-not-allowed">
            <View style={styles.statusHead}>
              <Text style={styles.cardTitle}>Cannot be encoded now</Text>
              <StatusBadge status={info.status as any} />
            </View>
            <Text style={styles.cardText}>
              {`PESO can encode only a Not Submitted or Needs Revision profile of an active account. This profile is ${NSRP_STATUS_LABELS[info.status] || info.status}.`}
            </Text>
            <Button title="Back to NSRP List" variant="secondary" onPress={backToList} />
          </Card>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: Spacing.xl }} keyboardShouldPersistTaps="handled" testID="encode-screen">
        {header}
        <View style={styles.content}>
          <Card style={styles.statusCard} testID="encode-status-card">
            <View style={styles.statusHead}>
              <Text style={styles.cardTitle}>Encoding at the PESO office</Text>
              <StatusBadge status={(info?.status || 'not_submitted') as any} />
            </View>
            <Text style={styles.cardText}>
              Copy the answers from the paper NSRP Form 1 the job seeker signed. After you submit, verify it in the NSRP list as usual.
            </Text>
            {!!info?.notes && <Text style={styles.pesoNote}>PESO note: {info.notes}</Text>}
            <View style={styles.progressHead}>
              <Text style={styles.progressLabel}>Required NSRP items</Text>
              <Text style={[styles.progressCount, missing.length === 0 && styles.progressDone]}>{filled}/{REQUIRED_ITEM_COUNT}</Text>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round((filled / REQUIRED_ITEM_COUNT) * 100)}%` }, missing.length > 0 && styles.progressPartial]} />
            </View>
            {missing.length > 0 ? (
              <View style={styles.missingBox}>
                <Text style={styles.missingIntro}>Still to fill in:</Text>
                {missing.slice(0, 8).map((m) => <Text key={m.key} style={styles.missingItem}>- {m.label}</Text>)}
                {missing.length > 8 && <Text style={styles.missingItem}>- {missing.length - 8} more required item(s)</Text>}
              </View>
            ) : (
              <Text style={styles.ready}>All required items are filled in.</Text>
            )}
          </Card>

          <NsrpForm
            value={{ ...form, nsrp_full_data: full }}
            onChange={(next) => { const { nsrp_full_data: n, ...base } = next; setForm(base); setFull(n as any); }}
            idPrefix="enc"
            required={requiredMarks}
            checks={showRequired ? answerProblemMap(nsrpAnswerProblems(form, full)) : undefined}
          />

          <Card style={styles.sectionCard}>
            <Text style={styles.formTitle}>Additional Information (not on the NSRP form)</Text>
            <Input testID="enc-exp" label="Years of Work Experience" value={form.years_of_experience} onChangeText={(v) => setForm((f: any) => ({ ...f, years_of_experience: v }))} keyboardType="number-pad" />
          </Card>

          <Card style={styles.sectionCard}>
            <Text style={styles.formTitle}>Skills for Job Matching *</Text>
            <Text style={styles.help}>{TAP} the job seeker&apos;s skills. Skills ticked in NSRP Section VIII are added automatically.</Text>
            {!!requiredMarks?.skills && (
              <Text style={styles.requiredNote}>Required: pick at least one skill, or fill in NSRP Section V, VI, VII or VIII.</Text>
            )}
            <SkillPicker
              skills={allSkills}
              selected={skills}
              onToggle={(sid) => setSkills((prev) => { const n = new Set(prev); if (n.has(sid)) n.delete(sid); else n.add(sid); return n; })}
              testIDPrefix="enc-skill"
              fromSection8={section8SkillIds(full, allSkills)}
              hideCategory={NSRP_SKILL_CATEGORY}
            />
          </Card>

          <Card style={styles.sectionCard} testID="encode-submit-card">
            <TouchableOpacity
              testID="encode-paper-signed"
              onPress={() => setPaperSigned((v) => !v)}
              activeOpacity={0.8}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: paperSigned }}
              style={styles.checkRow}
            >
              <View style={[styles.checkbox, paperSigned && styles.checkboxOn]}>
                {paperSigned && <Text style={styles.checkMark}>✓</Text>}
              </View>
              <Text style={styles.checkText}>
                The job seeker signed the paper NSRP Form 1 (certification and authorization), kept on file at PESO.
              </Text>
            </TouchableOpacity>
            <Button
              testID="encode-submit"
              title={info?.status === 'needs_revision' ? 'Save and Resubmit for Verification' : 'Save and Submit for Verification'}
              onPress={onSubmit}
              loading={submitting}
              disabled={saving || missing.length > 0 || !paperSigned}
              style={{ marginTop: Spacing.md }}
            />
            <Button testID="encode-save" title="Save Only" variant="secondary" onPress={onSave} loading={saving} disabled={submitting} style={{ marginTop: Spacing.sm }} />
          </Card>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const amber = StatusColors.needs_revision;
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.lightBg },
  header: { backgroundColor: Colors.primaryDark, paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, paddingBottom: Spacing.md },
  kicker: { color: Colors.cardHighlight, fontSize: FontSize.xs, fontWeight: '900' },
  headerTitle: { color: Colors.white, fontSize: FontSize.xl, fontWeight: '900', marginTop: 4 },
  headerSub: { color: Colors.cardHighlight, fontSize: FontSize.sm, marginTop: 4 },
  content: { padding: Spacing.md },
  statusCard: { marginBottom: Spacing.md },
  statusHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm, marginBottom: 4 },
  cardTitle: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark },
  cardText: { fontSize: FontSize.sm, color: Colors.gray, lineHeight: 20, marginBottom: Spacing.sm },
  pesoNote: { color: amber.text, fontSize: FontSize.sm, fontWeight: '700', lineHeight: 20, marginBottom: Spacing.sm },
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: Spacing.sm },
  progressLabel: { color: Colors.textDark, fontSize: FontSize.sm, fontWeight: '800' },
  progressCount: { color: amber.text, fontSize: FontSize.sm, fontWeight: '900', fontVariant: ['tabular-nums'] },
  progressDone: { color: Colors.primary },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: Colors.borderSoft, marginTop: 6, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: Colors.primary },
  progressPartial: { backgroundColor: '#D97706' },
  missingBox: { backgroundColor: amber.bg, borderRadius: Radius.md, padding: Spacing.sm, marginTop: Spacing.sm },
  missingIntro: { fontSize: FontSize.xs, color: amber.text, fontWeight: '900', marginBottom: 6 },
  missingItem: { fontSize: FontSize.xs, color: amber.text, lineHeight: 18, fontWeight: '700' },
  ready: { fontSize: FontSize.xs, color: Colors.primaryDark, fontWeight: '900', marginTop: Spacing.sm },
  sectionCard: { marginBottom: Spacing.md, borderRadius: Radius.lg },
  formTitle: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark, marginBottom: Spacing.md },
  help: { fontSize: FontSize.xs, color: Colors.gray, marginBottom: 4, lineHeight: 18 },
  requiredNote: { fontSize: FontSize.xs, fontWeight: '700', color: amber.text, marginTop: 4, marginBottom: Spacing.xs },
  checkRow: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' },
  checkbox: {
    width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: Colors.primary,
    alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.white, marginTop: 2,
  },
  checkboxOn: { backgroundColor: Colors.primary },
  checkMark: { color: Colors.white, fontWeight: '900', fontSize: FontSize.sm },
  checkText: { flex: 1, fontSize: FontSize.sm, color: Colors.textDark, lineHeight: 20 },
});
