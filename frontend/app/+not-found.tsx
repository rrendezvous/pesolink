// ============================================================
// Unknown page address (mostly on the PESO Admin website, e.g. a mistyped address or an old bookmark).
// Replaces the framework's developer "Unmatched Route" page with a plain message and a way back.
// ============================================================
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../src/components/ui';
import { Colors, FontSize, Radius, Spacing } from '../src/constants/theme';

export default function NotFound() {
  const router = useRouter();
  return (
    <View style={styles.page} testID="not-found">
      <View style={styles.card}>
        <Ionicons name="compass-outline" size={40} color={Colors.primary} />
        <Text style={styles.title}>Page not found</Text>
        <Text style={styles.text}>This page does not exist in PESO-Link MisOr. It may have been mistyped or moved.</Text>
        <Button testID="not-found-home" title="Go to the start page" onPress={() => router.replace('/')} style={styles.button} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.lightBg, alignItems: 'center', justifyContent: 'center', padding: Spacing.lg },
  card: {
    width: '100%', maxWidth: 420, backgroundColor: Colors.white, borderRadius: Radius.lg, padding: Spacing.xl,
    borderWidth: 1, borderColor: Colors.borderSoft, alignItems: 'center',
  },
  title: { fontSize: FontSize.xl, fontWeight: '900', color: Colors.textDark, marginTop: Spacing.sm },
  text: { fontSize: FontSize.sm, color: Colors.gray, textAlign: 'center', marginTop: Spacing.sm, lineHeight: 20 },
  button: { marginTop: Spacing.lg, alignSelf: 'stretch' },
});
