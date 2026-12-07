// ============================================================
// PESO Admin website: sign-in page (web only; the phone app keeps its own sign-in screen in app/login.tsx).
// Laptop: green brand panel on the left, a compact form on the right. Narrow window: one centred card.
// Enter signs in; Show/Hide password; errors are shown under the form (no popups).
// ============================================================
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontSize, Radius, Spacing, StatusColors } from '../constants/theme';
import { useWideWeb } from '../utils/webLayout';

export function WebSignIn({
  email, setEmail, password, setPassword, loading, error, onSubmit,
}: {
  email: string; setEmail: (v: string) => void; password: string; setPassword: (v: string) => void;
  loading: boolean; error: string; onSubmit: () => void;
}) {
  const wide = useWideWeb();
  const [show, setShow] = useState(false);
  const [focused, setFocused] = useState<'email' | 'password' | null>(null);
  const passwordRef = useRef<TextInput>(null);
  useEffect(() => { if (typeof document !== 'undefined') document.title = 'Sign in · PESO-Link MisOr'; }, []);

  return (
    <View style={[s.page, wide && s.pageWide]}>
      {wide && (
        <View style={s.brand}>
          <View style={s.brandMark}><Ionicons name="briefcase" size={34} color={Colors.white} /></View>
          <Text style={s.brandName}>PESO-Link MisOr</Text>
          <Text style={s.brandRole}>PESO Admin website</Text>
          <Text style={s.brandText}>
            NSRP verification, walk-in enrollment, employers, job posts, referrals and reports for PESO Misamis Oriental.
          </Text>
          <View style={s.brandNote}>
            <Ionicons name="phone-portrait-outline" size={18} color={Colors.cardHighlight} />
            <Text style={s.brandNoteText}>Job seekers and employers use the PESO-Link MisOr mobile app.</Text>
          </View>
        </View>
      )}

      <View style={[s.formSide, wide && s.formSideWide]}>
        <View style={s.card}>
          {!wide && (
            <View style={s.smallBrand}>
              <View style={s.smallMark}><Ionicons name="briefcase" size={18} color={Colors.white} /></View>
              <View>
                <Text style={s.smallName}>PESO-Link MisOr</Text>
                <Text style={s.smallRole}>PESO Admin website</Text>
              </View>
            </View>
          )}
          <Text style={s.title} accessibilityRole="header">Sign in</Text>
          <Text style={s.subtitle}>Use your PESO Admin account.</Text>

          <Text style={s.label} nativeID="email-label">Email</Text>
          <TextInput
            testID="login-email"
            accessibilityLabelledBy="email-label"
            value={email}
            onChangeText={setEmail}
            placeholder="name@example.com"
            placeholderTextColor={Colors.gray}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            autoFocus
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            onFocus={() => setFocused('email')}
            onBlur={() => setFocused(null)}
            style={[s.input, focused === 'email' && s.inputFocused]}
          />

          <Text style={[s.label, { marginTop: Spacing.md }]} nativeID="password-label">Password</Text>
          <View style={[s.passwordBox, focused === 'password' && s.inputFocused]}>
            <TextInput
              ref={passwordRef}
              testID="login-password"
              accessibilityLabelledBy="password-label"
              value={password}
              onChangeText={setPassword}
              placeholder="Your password"
              placeholderTextColor={Colors.gray}
              secureTextEntry={!show}
              autoComplete="current-password"
              returnKeyType="go"
              onSubmitEditing={onSubmit}
              onFocus={() => setFocused('password')}
              onBlur={() => setFocused(null)}
              style={s.passwordInput}
            />
            <Pressable
              testID="toggle-password"
              onPress={() => setShow((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={show ? 'Hide password' : 'Show password'}
              style={s.showBtn}
            >
              <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={18} color={Colors.gray} />
              <Text style={s.showText}>{show ? 'Hide' : 'Show'}</Text>
            </Pressable>
          </View>

          {!!error && (
            <View style={s.errorBox} testID="login-error" accessibilityRole="alert">
              <Ionicons name="alert-circle" size={18} color={StatusColors.needs_revision.text} />
              <Text style={s.errorText}>{error}</Text>
            </View>
          )}

          <Pressable
            testID="login-submit"
            onPress={onSubmit}
            disabled={loading}
            accessibilityRole="button"
            style={({ hovered }: any) => [s.submit, hovered && !loading && s.submitHover, loading && s.submitBusy]}
          >
            {loading ? <ActivityIndicator color={Colors.white} /> : <Text style={s.submitText}>Sign in</Text>}
          </Pressable>

          {/* On a laptop the green panel already says this. */}
          {!wide && <Text style={s.foot}>Job seekers and employers: please use the PESO-Link MisOr mobile app.</Text>}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.lightBg },
  pageWide: { flexDirection: 'row' },
  brand: {
    width: '42%', maxWidth: 560, backgroundColor: Colors.primaryDark, paddingHorizontal: 56,
    justifyContent: 'center',
  },
  brandMark: {
    width: 64, height: 64, borderRadius: Radius.lg, backgroundColor: Colors.primarySoft,
    alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.lg,
  },
  brandName: { color: Colors.white, fontSize: FontSize.xxxl, fontWeight: '900' },
  brandRole: { color: Colors.cardHighlight, fontSize: FontSize.lg, fontWeight: '700', marginTop: 4 },
  brandText: { color: Colors.cardHighlight, fontSize: FontSize.md, lineHeight: 24, marginTop: Spacing.lg, maxWidth: 420 },
  brandNote: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: Spacing.xl, paddingTop: Spacing.lg,
    borderTopWidth: 1, borderTopColor: 'rgba(236, 253, 245, 0.25)', maxWidth: 420,
  },
  brandNoteText: { color: Colors.cardHighlight, fontSize: FontSize.sm, flex: 1 },
  formSide: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.lg },
  formSideWide: { padding: Spacing.xl },
  card: {
    width: '100%', maxWidth: 400, backgroundColor: Colors.white, borderRadius: Radius.lg, padding: Spacing.xl,
    borderWidth: 1, borderColor: Colors.borderSoft,
  },
  smallBrand: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: Spacing.lg },
  smallMark: {
    width: 36, height: 36, borderRadius: Radius.md, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center',
  },
  smallName: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark },
  smallRole: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.gray },
  title: { fontSize: FontSize.xxl, fontWeight: '900', color: Colors.textDark },
  subtitle: { fontSize: FontSize.sm, color: Colors.gray, marginTop: 4, marginBottom: Spacing.lg },
  label: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.textDark, marginBottom: 6 },
  input: {
    borderWidth: 1, borderColor: Colors.borderSoft, borderRadius: Radius.sm, paddingHorizontal: 14, height: 44,
    fontSize: FontSize.md, color: Colors.textDark, backgroundColor: Colors.white, outlineStyle: 'none',
  } as any,
  inputFocused: { borderColor: Colors.primary, boxShadow: '0px 0px 0px 3px rgba(4, 120, 87, 0.15)' } as any,
  passwordBox: {
    flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: Colors.borderSoft,
    borderRadius: Radius.sm, backgroundColor: Colors.white, height: 44,
  },
  passwordInput: {
    flex: 1, height: '100%', paddingHorizontal: 14, fontSize: FontSize.md, color: Colors.textDark, outlineStyle: 'none',
  } as any,
  showBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, height: '100%' },
  showText: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.gray },
  errorBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: Spacing.md, padding: Spacing.sm,
    borderRadius: Radius.sm, backgroundColor: StatusColors.needs_revision.bg, borderWidth: 1,
    borderColor: StatusColors.needs_revision.border,
  },
  errorText: { flex: 1, fontSize: FontSize.sm, color: StatusColors.needs_revision.text, lineHeight: 20 },
  submit: {
    marginTop: Spacing.lg, height: 46, borderRadius: Radius.sm, backgroundColor: Colors.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  submitHover: { backgroundColor: Colors.primaryDark },
  submitBusy: { opacity: 0.8 },
  submitText: { color: Colors.white, fontSize: FontSize.md, fontWeight: '800' },
  foot: { fontSize: FontSize.xs, color: Colors.gray, textAlign: 'center', marginTop: Spacing.lg, lineHeight: 18 },
});
