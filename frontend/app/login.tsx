// ============================================================
// Login Screen
// One sign-in for job seekers, employers and PESO Admin (final defense revision, Dec 2026): no role to pick.
// The server reads the role from the account, and the app opens that role's home screen.
// ============================================================
import React, { useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { Button, Input } from '../src/components/ui';
import { api, getApiError } from '../src/api/client';
import { useAuth } from '../src/context/AuthContext';
import { WebSignIn } from '../src/components/WebSignIn';
import { Colors, Spacing, FontSize, Radius } from '../src/constants/theme';

// The website is for PESO Admin only; job seekers and employers sign in on the mobile app.
const isWeb = Platform.OS === 'web';
const WEB_NOT_ADMIN = 'The PESO-Link MisOr website is for PESO Admin. Job seekers and employers, please sign in on the PESO-Link MisOr mobile app.';

export default function Login() {
  const router = useRouter();
  const { login, user } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  // Website only: the message shown under the form (the phone app uses popups).
  const [webError, setWebError] = useState('');

  const handleLogin = async () => {
    if (loading) return;
    if (!email || !password) {
      if (isWeb) setWebError('Enter your email and password.');
      else Alert.alert('Required', 'Please enter both email and password.');
      return;
    }
    setWebError('');
    setLoading(true);
    try {
      const res = await api.post('/auth/login', { email: email.trim(), password });
      if (isWeb && res.data.user?.role !== 'admin') {
        // Not saved: no job seeker or employer session is kept on the website.
        setWebError(WEB_NOT_ADMIN);
        return;
      }
      await login(res.data.token, res.data.user);
      const role = res.data.user.role;
      if (role === 'job_seeker') router.replace('/(seeker)/dashboard');
      else if (role === 'employer') router.replace('/(employer)/dashboard');
      else router.replace('/(admin)/dashboard');
    } catch (err: any) {
      if (isWeb) setWebError(getApiError(err));
      else Alert.alert('Sign In Failed', getApiError(err));
    } finally {
      setLoading(false);
    }
  };

  if (isWeb) {
    // Already signed in as PESO Admin (e.g. the sign-in address opened again): go to Home.
    if (user?.role === 'admin') return <Redirect href="/(admin)/dashboard" />;
    return (
      <WebSignIn
        email={email}
        setEmail={(v) => { setEmail(v); setWebError(''); }}
        password={password}
        setPassword={(v) => { setPassword(v); setWebError(''); }}
        loading={loading}
        error={webError}
        onSubmit={handleLogin}
      />
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1, backgroundColor: Colors.primaryDark }}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.topBlock}>
          <Text style={styles.kicker}>PESO-Link MisOr</Text>
          <Text style={styles.title}>Welcome</Text>
          <Text style={styles.subtitle}>
            {isWeb ? 'PESO Admin website. Sign in with your PESO Admin account.' : 'Enter your account details to continue.'}
          </Text>
        </View>

        <View style={styles.sheet}>

          <Input
            testID="login-email"
            label="Email / Login ID"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
          />
          <Input
            testID="login-password"
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="Enter your password"
            secureTextEntry
          />

          <Button
            testID="login-submit"
            title="Sign In"
            onPress={handleLogin}
            loading={loading}
            style={{ marginTop: Spacing.md }}
          />

          {isWeb ? (
            <Text style={styles.footNote}>Job seekers and employers use the PESO-Link MisOr mobile app.</Text>
          ) : (
            <>
              <Text style={styles.linkText} onPress={() => router.push('/register')} testID="go-register">
                New job seeker? <Text style={styles.link}>Create an account</Text>
              </Text>
              <Text style={styles.footNote}>Employer accounts are created by PESO Admin.</Text>
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, backgroundColor: Colors.lightBg },
  topBlock: {
    backgroundColor: Colors.primaryDark,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xxl,
    paddingBottom: Spacing.xl,
  },
  kicker: { color: Colors.cardHighlight, fontSize: FontSize.xl, fontWeight: '800', marginBottom: Spacing.md },
  title: { fontSize: FontSize.xxxl, fontWeight: '900', color: Colors.white },
  subtitle: { fontSize: FontSize.md, color: Colors.cardHighlight, marginTop: 6, lineHeight: 22 },
  sheet: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    padding: Spacing.lg,
    marginTop: -Spacing.md,
  },
  linkText: { textAlign: 'center', color: Colors.textDark, fontSize: FontSize.sm, marginTop: Spacing.lg },
  link: { color: Colors.primary, fontWeight: '800' },
  footNote: { textAlign: 'center', color: Colors.gray, fontSize: FontSize.xs, marginTop: Spacing.sm },
});
