// ============================================================
// PESO Admin website on a laptop: side menu (replaces the phone's bottom tabs on wide screens only).
// Used by app/(admin)/_layout.tsx when useWideWeb() is true; phones keep their bottom tab bar.
// ============================================================
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontSize, Radius, Spacing } from '../constants/theme';
import { SIDEBAR_WIDTH } from '../utils/webLayout';
import { SignOutModal } from './SignOutModal';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
type Item = { route: string; label: string; icon: IconName; iconActive: IconName; badge?: number; also?: string[] };

export function WebSidebar({
  state, navigation, email, pendingNsrp, unreadAlerts, onSignOut,
}: {
  state: any; navigation: any; email?: string; pendingNsrp: number; unreadAlerts: number; onSignOut: () => Promise<void>;
}) {
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const current = state?.routes?.[state.index]?.name;
  const items: Item[] = [
    { route: 'dashboard', label: 'Home', icon: 'home-outline', iconActive: 'home' },
    {
      route: 'manage-job-seekers', label: 'NSRP Verification', icon: 'people-outline', iconActive: 'people',
      badge: pendingNsrp, also: ['enrol-job-seeker', 'encode-nsrp'],
    },
    { route: 'monitor-apps', label: 'Referrals', icon: 'document-text-outline', iconActive: 'document-text' },
    {
      route: 'manage-employers', label: 'Employers', icon: 'business-outline', iconActive: 'business',
      also: ['employer-approvals'],
    },
    { route: 'monitor-jobs', label: 'Job Posts', icon: 'briefcase-outline', iconActive: 'briefcase' },
    { route: 'reports', label: 'Reports', icon: 'bar-chart-outline', iconActive: 'bar-chart' },
    { route: 'notifications', label: 'Alerts', icon: 'notifications-outline', iconActive: 'notifications', badge: unreadAlerts },
  ];

  return (
    <View style={styles.bar} testID="web-sidebar">
      <View style={styles.brand}>
        <View style={styles.brandMark}><Ionicons name="briefcase" size={18} color={Colors.white} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.brandName}>PESO-Link MisOr</Text>
          <Text style={styles.brandRole}>PESO Admin</Text>
        </View>
      </View>

      <View style={styles.menu} accessibilityRole="menu">
        {items.map((it) => {
          const active = current === it.route || (it.also || []).includes(current);
          return (
            <Pressable
              key={it.route}
              testID={`side-${it.route}`}
              accessibilityRole="menuitem"
              accessibilityState={{ selected: active }}
              onPress={() => navigation.navigate(it.route)}
              style={({ hovered }: any) => [styles.item, active ? styles.itemActive : hovered && styles.itemHover]}
            >
              <Ionicons name={active ? it.iconActive : it.icon} size={20} color={active ? Colors.primary : Colors.gray} />
              <Text style={[styles.itemText, active && styles.itemTextActive]}>{it.label}</Text>
              {!!it.badge && it.badge > 0 && (
                <View style={styles.badge}><Text style={styles.badgeText}>{it.badge > 99 ? '99+' : it.badge}</Text></View>
              )}
            </Pressable>
          );
        })}
      </View>

      <View style={styles.footer}>
        {!!email && <Text style={styles.email} numberOfLines={1}>{email}</Text>}
        <Pressable
          testID="side-signout"
          accessibilityRole="button"
          onPress={() => setConfirmSignOut(true)}
          style={({ hovered }: any) => [styles.item, hovered && styles.itemHover]}
        >
          <Ionicons name="log-out-outline" size={20} color={Colors.gray} />
          <Text style={styles.itemText}>Sign out</Text>
        </Pressable>
      </View>

      <SignOutModal
        visible={confirmSignOut}
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={async () => { setConfirmSignOut(false); await onSignOut(); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    width: SIDEBAR_WIDTH, height: '100%', backgroundColor: Colors.white, borderRightWidth: 1,
    borderRightColor: Colors.borderSoft, paddingVertical: Spacing.md, paddingHorizontal: Spacing.sm,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Spacing.sm, paddingBottom: Spacing.lg },
  brandMark: {
    width: 36, height: 36, borderRadius: Radius.md, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center',
  },
  brandName: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark },
  brandRole: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.gray },
  menu: { flex: 1, gap: 2 },
  item: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: Spacing.sm,
    borderRadius: Radius.md,
  },
  itemHover: { backgroundColor: Colors.surfaceMuted },
  itemActive: { backgroundColor: Colors.cardHighlight },
  itemText: { flex: 1, fontSize: FontSize.sm, fontWeight: '700', color: Colors.textDark },
  itemTextActive: { color: Colors.primary },
  badge: {
    minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: Colors.error,
    alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { color: Colors.white, fontSize: 11, fontWeight: '800' },
  footer: { borderTopWidth: 1, borderTopColor: Colors.borderSoft, paddingTop: Spacing.sm, gap: 4 },
  email: { fontSize: FontSize.xs, color: Colors.gray, paddingHorizontal: Spacing.sm, paddingVertical: 4 },
});
