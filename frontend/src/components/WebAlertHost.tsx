// ============================================================
// Phones (Android): nothing to do. Alert.alert is the normal Android popup.
// The PESO Admin website uses WebAlertHost.web.tsx (same exports), which draws the popups on the web.
// ============================================================
export function installWebAlert() {}

export function WebAlertHost() {
  return null;
}
