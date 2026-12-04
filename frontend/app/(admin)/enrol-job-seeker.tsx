// ============================================================
// PESO Admin: enrol a walk-in job seeker at the PESO office (panel revision, Dec 2026)
// Step 1 of 2: the account. The job seeker types their own password on this device (PESO does not choose or
// keep it). A possible duplicate (same name and date of birth) is shown before anything is created.
// Step 2: app/(admin)/encode-nsrp.tsx (the NSRP form, same rules as the job seeker's Profile).
// Backend: routes/adminEncode.js.
// ============================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Card, Button, BackLink, Input } from '../../src/components/ui';
import { api, getApiError } from '../../src/api/client';
import { maskMdy, mdyToIso, birthDateError } from '../../src/utils/dates';
import { useWebLeaveWarning } from '../../src/utils/webLeaveWarning';
import { Colors, Spacing, FontSize, Radius } from '../../src/constants/theme';
import { tap, useWideWeb, webHeader } from '../../src/utils/webLayout';

type Warn = Partial<Record<'first_name' | 'last_name' | 'dob' | 'email' | 'password' | 'password2', string>>;
const caps = (t: string) => t.toUpperCase();
// Same quick check as Register and Create Employer; the server checks it fully.
const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export default function EnrolJobSeeker() {
  // PESO Admin website on a laptop: light page header (phones: unchanged).
  const wide = useWideWeb();
  const router = useRouter();
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [suffix, setSuffix] = useState('');
  const [dobText, setDobText] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [warn, setWarn] = useState<Warn>({});
  const [saving, setSaving] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  // PESO Admin website: the browser asks before a refresh or closing the tab loses what was typed here.
  const typed = useRef(false);
  useEffect(() => {
    typed.current = [firstName, middleName, lastName, suffix, dobText, email, password, password2].some((v) => v.trim() !== '');
  });
  const hasTyped = useCallback(() => typed.current, []);
  useWebLeaveWarning(hasTyped);
  const clear = (k: keyof Warn) => setWarn((w) => ({ ...w, [k]: undefined }));
  const resetForm = () => {
    setFirstName(''); setMiddleName(''); setLastName(''); setSuffix(''); setDobText('');
    setEmail(''); setPassword(''); setPassword2(''); setWarn({});
  };
  const back = () => router.navigate('/(admin)/manage-job-seekers');

  const check = (): Warn => {
    const w: Warn = {};
    if (!firstName.trim()) w.first_name = 'Required.';
    if (!lastName.trim()) w.last_name = 'Required.';
    const dob = mdyToIso(dobText);
    if (!dobText.trim()) w.dob = 'Required.';
    else if (!dob) w.dob = 'Not a real date. Use mm/dd/yyyy.';
    else if (birthDateError(dob)) w.dob = birthDateError(dob) || undefined;
    if (!email.trim()) w.email = 'Required.';
    else if (!looksLikeEmail(email.trim())) w.email = 'Enter a valid email address.';
    if (password.length < 6) w.password = 'At least 6 characters.';
    if (password2 !== password) w.password2 = 'The two passwords are not the same.';
    return w;
  };

  const create = async (confirmNewPerson = false) => {
    const w = check();
    setWarn(w);
    // Show the marked boxes: the first ones (names) are above the Create Account button.
    if (Object.values(w).some(Boolean)) { scrollRef.current?.scrollTo({ y: 0, animated: true }); return; }
    setSaving(true);
    try {
      const res = await api.post('/admin/encode/enrol', {
        first_name: firstName, middle_name: middleName, last_name: lastName, suffix,
        date_of_birth: mdyToIso(dobText), email: email.trim(), password, confirm_new_person: confirmNewPerson,
      });
      const id = res.data.job_seeker_id;
      // This screen stays in memory between visits: clear it so the next enrolment starts empty.
      resetForm();
      Alert.alert(
        'Account Created',
        'Next, encode the job seeker\'s NSRP Form 1 from the paper form they signed.',
        [{ text: 'Encode NSRP Form', onPress: () => router.replace({ pathname: '/(admin)/encode-nsrp', params: { id: String(id) } }) }],
        { cancelable: false },
      );
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.code === 'POSSIBLE_DUPLICATE') {
        const list = (data.matches || []).slice(0, 3).map((m: any) => `- ${m.name} (${m.email})`).join('\n');
        Alert.alert(
          'Possible Duplicate',
          `A job seeker with the same name and date of birth already has an account:\n\n${list}\n\nIf this is the same person, `
            + 'do not create another account: find them in the NSRP list instead. Create a new account only for a different person.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Different Person', onPress: () => create(true) },
          ],
        );
      } else if (data?.code === 'EMAIL_TAKEN') {
        setWarn((x) => ({ ...x, email: 'This email already has an account.' }));
      } else {
        Alert.alert('Could not create the account', getApiError(err));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={styles.container}>
        <View style={[styles.header, wide && webHeader.header]}>
          <BackLink testID="enrol-back" label="NSRP" onPress={back} />
          <Text style={[styles.kicker, wide && webHeader.hidden]}>PESO-Link MisOr</Text>
          <Text style={[styles.headerTitle, wide && webHeader.title]}>Enrol Walk-in Job Seeker</Text>
          <Text style={[styles.headerSub, wide && webHeader.sub]}>For a job seeker at the PESO office. Step 1 of 2: the account. Step 2: the NSRP form.</Text>
        </View>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="enrol-screen">
          <Text style={styles.sectionTitle}>Job Seeker</Text>
          <Card style={styles.card}>
            <Input testID="enrol-first" label="First Name *" value={firstName} onChangeText={(t) => { setFirstName(caps(t)); clear('first_name'); }} autoCapitalize="characters" warning={warn.first_name} warningPrefix="" />
            <Input testID="enrol-middle" label="Middle Name" value={middleName} onChangeText={(t) => setMiddleName(caps(t))} autoCapitalize="characters" />
            <Input testID="enrol-last" label="Last Name *" value={lastName} onChangeText={(t) => { setLastName(caps(t)); clear('last_name'); }} autoCapitalize="characters" warning={warn.last_name} warningPrefix="" />
            <Input testID="enrol-suffix" label="Suffix (Ex: Sr., Jr., III)" value={suffix} onChangeText={(t) => setSuffix(caps(t))} autoCapitalize="characters" placeholder="Leave blank if none" />
            <Input testID="enrol-dob" label="Date of Birth (mm/dd/yyyy) *" value={dobText} onChangeText={(t) => { setDobText(maskMdy(t)); clear('dob'); }} placeholder="mm/dd/yyyy" keyboardType="number-pad" warning={warn.dob} warningPrefix="" />
            <Input testID="enrol-email" label="Email *" value={email} onChangeText={(t) => { setEmail(t); clear('email'); }} keyboardType="email-address" autoCapitalize="none" placeholder="name@example.com" warning={warn.email} warningPrefix="" />
            <Text style={styles.hint}>The job seeker signs in with this email. The name and date of birth are checked against existing accounts.</Text>
          </Card>

          <Text style={styles.sectionTitle}>Password</Text>
          <Card style={styles.card}>
            <View style={styles.handOver} testID="enrol-handover">
              <Ionicons name="phone-portrait-outline" size={20} color={Colors.primaryDark} />
              <Text style={styles.handOverText}>Hand the device to the job seeker so they type their own password. PESO does not choose or keep it.</Text>
            </View>
            <Input testID="enrol-password" label="Password *" value={password} onChangeText={(t) => { setPassword(t); clear('password'); }} secureTextEntry autoCapitalize="none" placeholder="At least 6 characters" warning={warn.password} warningPrefix="" />
            <Input testID="enrol-password2" label="Type the password again *" value={password2} onChangeText={(t) => { setPassword2(t); clear('password2'); }} secureTextEntry autoCapitalize="none" warning={warn.password2} warningPrefix="" />
          </Card>

          <Button testID="enrol-create" title="Create Account" onPress={() => create(false)} loading={saving} style={{ marginTop: Spacing.sm }} />
          <Text style={styles.footNote}>{`Nothing is created until you ${tap} Create Account.`}</Text>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.lightBg },
  header: { backgroundColor: Colors.primaryDark, paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, paddingBottom: Spacing.md },
  kicker: { color: Colors.cardHighlight, fontSize: FontSize.xs, fontWeight: '900' },
  headerTitle: { color: Colors.white, fontSize: FontSize.xl, fontWeight: '900', marginTop: 4 },
  headerSub: { color: Colors.cardHighlight, fontSize: FontSize.sm, marginTop: 4 },
  content: { padding: Spacing.md, paddingBottom: Spacing.xl },
  sectionTitle: {
    fontSize: FontSize.xs, fontWeight: '900', color: Colors.gray, textTransform: 'uppercase',
    letterSpacing: 0.8, marginTop: Spacing.sm, marginBottom: Spacing.sm,
  },
  card: { borderRadius: Radius.lg },
  hint: { fontSize: FontSize.xs, color: Colors.gray, lineHeight: 17, marginTop: -4 },
  handOver: {
    flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start', backgroundColor: Colors.cardHighlight,
    borderRadius: Radius.md, padding: Spacing.sm, marginBottom: Spacing.md,
  },
  handOverText: { flex: 1, fontSize: FontSize.sm, color: Colors.primaryDark, fontWeight: '700', lineHeight: 20 },
  footNote: { fontSize: FontSize.xs, color: Colors.gray, textAlign: 'center', marginTop: Spacing.sm },
});
