// ============================================================
// PESO Admin website on a laptop (wide screen): layout helpers.
// Everything here applies ONLY when the app runs as a website on a screen at least WIDE_MIN pixels wide.
// Phones (and narrow browser windows) never use these styles, so the mobile app looks exactly as before.
// ============================================================
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { Colors, FontSize, Radius, Spacing } from '../constants/theme';

export const WIDE_MIN = 1024;
/** Width of the side menu on the wide website. */
export const SIDEBAR_WIDTH = 248;
/** Widest the page content gets beside the side menu (wider screens get even margins). */
export const CONTENT_MAX = 960;

/** "Tap" on phones, "Click" on the website (any width). */
export const TAP = Platform.OS === 'web' ? 'Click' : 'Tap';
export const tap = Platform.OS === 'web' ? 'click' : 'tap';

/** True only for the website on a wide (laptop or desktop) screen. */
export function useWideWeb() {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= WIDE_MIN;
}

/** Page header on the wide website: a calm light header instead of the phone's dark-green block. */
export const webHeader = StyleSheet.create({
  header: {
    backgroundColor: 'transparent',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.sm,
  },
  hidden: { display: 'none' },
  title: { color: Colors.textDark, fontSize: FontSize.xxl, marginTop: 0 },
  sub: { color: Colors.gray, fontSize: FontSize.md },
  link: { color: Colors.primary },
  // Room on the right for the page action button (webActions.header).
  withAction: { paddingRight: 300 },
});

/** Windows (profile, referral, employer form) on the wide website: centred over the content, not phone sheets. */
export const webDialog = StyleSheet.create({
  backdrop: { justifyContent: 'center', alignItems: 'center', padding: Spacing.lg, paddingLeft: SIDEBAR_WIDTH + Spacing.lg },
  card: { maxWidth: 760, borderRadius: Radius.xl, maxHeight: '90%' },
  narrow: { maxWidth: 640 },
});

/** Card and page actions on the wide website: compact buttons on the right (phones: full-width buttons). */
export const webActions = StyleSheet.create({
  row: { justifyContent: 'flex-end' },
  single: { alignSelf: 'flex-end', minWidth: 170 },
  item: { minWidth: 150 },
  header: { position: 'absolute', right: Spacing.md, top: Spacing.xl },
});
