// ============================================================
// Alert popups on the web (PESO Admin website, panel revision Dec 2026).
// react-native-web's Alert.alert does nothing (`static alert() {}`), so on the web every confirmation, error and
// "Saved" message of the app would silently disappear. installWebAlert() replaces Alert.alert on the web only with
// a popup drawn by the app (same title, message and buttons, in the app's style); WebAlertHost shows it.
// Web only (this .web.tsx file); phones use WebAlertHost.tsx, which does nothing, so Android keeps its own popup.
// The popup is attached to the page body (a portal) above everything: a popup opened from an open sheet (a Modal,
// e.g. Verify on a job seeker's profile) must be in front of that sheet, which is also attached to the body.
// ============================================================
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Alert, Platform, Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Colors, Spacing, FontSize, Radius } from '../constants/theme';

type AlertButton = { text?: string; onPress?: (value?: string) => void; style?: 'default' | 'cancel' | 'destructive' };
type Dialog = { id: number; title: string; message?: string; buttons: AlertButton[] };

let showDialog: ((d: Dialog) => void) | null = null;
const waiting: Dialog[] = [];
let nextId = 1;

export function installWebAlert() {
  if (Platform.OS !== 'web') return;
  (Alert as any).alert = (title: string, message?: string, buttons?: AlertButton[]) => {
    const dialog: Dialog = {
      id: nextId++,
      title: String(title ?? ''),
      message: message ? String(message) : undefined,
      buttons: buttons && buttons.length ? buttons : [{ text: 'OK' }],
    };
    if (showDialog) showDialog(dialog);
    else waiting.push(dialog);
  };
}

export function WebAlertHost() {
  const [queue, setQueue] = useState<Dialog[]>([]);

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    showDialog = (d) => setQueue((q) => [...q, d]);
    waiting.splice(0).forEach((d) => showDialog?.(d));
    return () => { showDialog = null; };
  }, []);

  const current = queue[0];
  // Each popup acts once: a fast double-click must not run its action (e.g. Verify, Save) twice.
  const answered = useRef<Set<number>>(new Set());
  const press = (button: AlertButton) => {
    if (!current || answered.current.has(current.id)) return;
    answered.current.add(current.id);
    // Close first, then run the action (it may open the next popup).
    setQueue((q) => q.filter((d) => d.id !== current.id));
    button.onPress?.();
  };

  // Escape closes a popup that has a Cancel button (like the Android back button).
  useEffect(() => {
    if (Platform.OS !== 'web' || !current) return undefined;
    const cancel = current.buttons.find((b) => b.style === 'cancel');
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && cancel) press(cancel); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (Platform.OS !== 'web' || !current || typeof document === 'undefined') return null;

  return createPortal(
    <View style={styles.layer}>
      <View style={styles.backdrop}>
        {current && (
          <View style={styles.box} accessibilityRole="alert" testID="web-alert">
            <Text style={styles.title}>{current.title}</Text>
            {!!current.message && <Text style={styles.message}>{current.message}</Text>}
            <View style={styles.buttons}>
              {current.buttons.map((b, i) => (
                <TouchableOpacity
                  key={`${current.id}-${i}`}
                  testID={`web-alert-${(b.text || 'OK').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                  onPress={() => press(b)}
                  style={[
                    styles.button,
                    b.style === 'cancel' ? styles.cancel : b.style === 'destructive' ? styles.destructive : styles.primary,
                  ]}
                >
                  <Text style={[styles.buttonText, b.style === 'cancel' && styles.cancelText]}>{b.text || 'OK'}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
      </View>
    </View>,
    document.body,
  );
}

const styles = StyleSheet.create({
  // 'fixed' is a web-only position (this component renders only on the web).
  layer: { position: 'fixed' as any, top: 0, left: 0, right: 0, bottom: 0, zIndex: 100000 },
  backdrop: {
    flex: 1, backgroundColor: 'rgba(15, 23, 20, 0.45)', alignItems: 'center', justifyContent: 'center', padding: Spacing.lg,
  },
  box: {
    width: '100%', maxWidth: 440, backgroundColor: Colors.white, borderRadius: Radius.lg, padding: Spacing.lg,
  },
  title: { fontSize: FontSize.lg, fontWeight: '900', color: Colors.textDark, marginBottom: Spacing.sm },
  message: { fontSize: FontSize.sm, color: Colors.textDark, lineHeight: 21 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', marginTop: Spacing.lg, gap: Spacing.sm },
  button: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: Radius.md, borderWidth: 1 },
  primary: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  destructive: { backgroundColor: Colors.error, borderColor: Colors.error },
  cancel: { backgroundColor: Colors.white, borderColor: Colors.borderSoft },
  buttonText: { color: Colors.white, fontWeight: '800', fontSize: FontSize.sm },
  cancelText: { color: Colors.textDark },
});
