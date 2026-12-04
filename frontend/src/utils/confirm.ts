// ============================================================
// Cross-platform confirm dialog
// On the web, Alert.alert is drawn by the app (src/components/WebAlertHost.tsx), so the same popup with the
// same button names works on phones and on the PESO Admin website.
// ============================================================
import { Alert } from 'react-native';

export function confirmAction(
  title: string,
  message: string,
  onConfirm: () => void,
  confirmLabel: string = 'Confirm',
  destructive: boolean = false,
) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: onConfirm },
  ]);
}
