import React, { useEffect } from 'react';
import { Platform, View, StyleSheet } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { installWebAlert, WebAlertHost } from '../src/components/WebAlertHost';
import { Colors } from '../src/constants/theme';
import { useWideWeb } from '../src/utils/webLayout';

// On the web, popups are drawn by the app (react-native-web's Alert.alert does nothing).
installWebAlert();

const isWeb = Platform.OS === 'web';

/**
 * The website is for PESO Admin only (panel revision Dec 2026: "Create a simple Admin side").
 * Job seekers and employers use the mobile app, so on the web their screens and sign-up are not opened.
 */
function WebAdminOnly() {
  const segments = useSegments();
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const first = segments[0] as string | undefined;

  useEffect(() => {
    if (!isWeb || loading) return;
    if (user && user.role !== 'admin') {
      // A job seeker or employer session (e.g. from an old browser tab): not used on the website.
      logout().then(() => router.replace('/'));
      return;
    }
    if (first === '(seeker)' || first === '(employer)' || first === 'register') router.replace('/');
    // An admin page opened while signed out (a bookmark, or a refresh after signing out): go to the start page.
    else if (!user && first === '(admin)') router.replace('/');
  }, [first, user, loading, logout, router]);

  return null;
}

export default function RootLayout() {
  // Laptop-size website: the page uses the whole window (side menu + content); narrower windows keep the column.
  const wide = useWideWeb();
  const stack = (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: Colors.primary },
        headerTintColor: Colors.white,
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: Colors.lightBg },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* The website's sign-in page has its own layout (no phone header bar). */}
      <Stack.Screen name="login" options={{ title: 'Sign In', headerShown: !isWeb }} />
      <Stack.Screen name="register" options={{ title: 'Create Account' }} />
      <Stack.Screen name="(seeker)" options={{ headerShown: false }} />
      <Stack.Screen name="(employer)" options={{ headerShown: false }} />
      <Stack.Screen name="(admin)" options={{ headerShown: false }} />
      <Stack.Screen name="+not-found" options={{ headerShown: false, title: 'Page not found' }} />
    </Stack>
  );

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="light" />
        {isWeb ? (
          // Laptop screens: the app keeps a comfortable reading width, centred on the page.
          <View style={[styles.webPage, wide && styles.webPageWide]}>
            <View style={[styles.webColumn, wide && styles.webColumnWide]}>{stack}</View>
          </View>
        ) : stack}
        {isWeb && <WebAdminOnly />}
        <WebAlertHost />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  webPage: { flex: 1, backgroundColor: Colors.primaryDark, alignItems: 'center' },
  webColumn: { flex: 1, width: '100%', maxWidth: 960, backgroundColor: Colors.lightBg },
  webPageWide: { backgroundColor: Colors.lightBg },
  webColumnWide: { maxWidth: '100%' as any },
});
