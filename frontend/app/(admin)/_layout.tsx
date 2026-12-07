import React, { useEffect, useState } from 'react';
import { Platform, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Redirect, Tabs, usePathname, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/AuthContext';
import { api } from '../../src/api/client';
import { onNsrpCountChanged } from '../../src/utils/adminBadge';
import { alertBadge, ALERT_BADGE_STYLE, useUnreadAlertCount } from '../../src/utils/alertBadge';
import { SignOutModal } from '../../src/components/SignOutModal';
import { Colors, FontSize } from '../../src/constants/theme';
import { WebSidebar } from '../../src/components/WebSidebar';
import { CONTENT_MAX, SIDEBAR_WIDTH, useWideWeb } from '../../src/utils/webLayout';

function LogoutTabButton({ children, ...props }: any) {
  const router = useRouter();
  const { logout } = useAuth();
  const [showModal, setShowModal] = useState(false);

  return (
    <>
      <TouchableOpacity
        {...props}
        onPress={(e: any) => {
          e?.preventDefault?.();
          setShowModal(true);
        }}
      >
        {children}
      </TouchableOpacity>
      <SignOutModal
        visible={showModal}
        onCancel={() => setShowModal(false)}
        onConfirm={async () => {
          setShowModal(false);
          await logout();
          router.replace('/');
        }}
      />
    </>
  );
}

export default function AdminLayout() {
  const insets = useSafeAreaInsets();
  const bottomInset = insets.bottom || 0;
  // On the PESO Admin website the phone padding left no room for the tab labels (they were squeezed to 0 height).
  const isWeb = Platform.OS === 'web';
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  // PESO Admin website on a laptop: side menu and a centred content area (phones: the bottom tabs, unchanged).
  const wide = useWideWeb();
  const { width } = useWindowDimensions();
  const sidePad = Math.max(24, Math.round((width - SIDEBAR_WIDTH - CONTENT_MAX) / 2));
  const tabBarBottomPadding = isWeb ? 8 : Math.max(8 + bottomInset, 16);
  const pathname = usePathname();
  // No alert count while signed out (nothing to ask the server for).
  const unreadAlerts = useUnreadAlertCount(user ? pathname : null);
  const [pendingNsrp, setPendingNsrp] = useState(0);
  // Bumped by the NSRP screen after its list reloads, so the badge recounts without changing screens.
  const [badgeTick, setBadgeTick] = useState(0);
  useEffect(() => {
    onNsrpCountChanged(() => setBadgeTick((t) => t + 1));
    return () => onNsrpCountChanged(null);
  }, []);

  // Badge on the NSRP tab: profiles waiting for PESO. Refreshed when the admin moves between screens and after the NSRP list reloads.
  useEffect(() => {
    // Skip once the admin has signed out and left the admin screens.
    if (!pathname || pathname === '/' || !user) return undefined;
    let active = true;
    api.get('/admin/stats')
      .then((res) => { if (active) setPendingNsrp(Number(res.data?.pending_nsrp_reviews) || 0); })
      .catch(() => {});
    return () => { active = false; };
  }, [pathname, badgeTick, user]);

  // PESO Admin website: each page's name in the browser tab.
  useEffect(() => {
    if (!isWeb || typeof document === 'undefined') return;
    const titles: Record<string, string> = {
      '/dashboard': 'Home', '/manage-job-seekers': 'NSRP Verification', '/monitor-apps': 'Referrals',
      '/manage-employers': 'Employers', '/monitor-jobs': 'Job Posts', '/reports': 'Reports', '/notifications': 'Alerts',
      '/enrol-job-seeker': 'Enroll Walk-in Job Seeker', '/encode-nsrp': 'Encode NSRP Form', '/employer-approvals': 'Employer Approvals',
    };
    const name = titles[pathname || ''];
    document.title = name ? `${name} · PESO-Link MisOr` : 'PESO-Link MisOr';
  }, [isWeb, pathname]);

  // PESO Admin website: an admin page opened while signed out shows nothing and goes to the start page.
  if (isWeb && !user) return loading ? null : <Redirect href="/" />;

  return (
    <Tabs
      tabBar={wide ? (props) => (
        <WebSidebar
          state={props.state}
          navigation={props.navigation}
          email={user?.email}
          pendingNsrp={pendingNsrp}
          unreadAlerts={unreadAlerts}
          onSignOut={async () => { await logout(); router.replace('/'); }}
        />
      ) : undefined}
      screenOptions={{
        headerShown: false,
        // Keep every tab screen below the phone's status bar; headers share this green.
        sceneStyle: { paddingTop: insets.top, backgroundColor: Colors.primaryDark },
        tabBarActiveTintColor: Colors.primary,
        tabBarInactiveTintColor: Colors.gray,
        tabBarShowLabel: true,
        tabBarLabelPosition: 'below-icon',
        tabBarStyle: {
          height: (isWeb ? 68 : 64) + bottomInset,
          paddingTop: 6,
          paddingBottom: tabBarBottomPadding,
          borderTopWidth: 0,
          backgroundColor: Colors.white,
          shadowColor: '#0F2F26',
          shadowOpacity: 0.06,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: -3 },
          elevation: 6,
        },
        tabBarItemStyle: { paddingVertical: 2, marginHorizontal: 2 },
        tabBarLabelStyle: { fontSize: FontSize.xs, fontWeight: '700' },
        tabBarHideOnKeyboard: false,
        ...(wide ? {
          tabBarPosition: 'left' as const,
          sceneStyle: { paddingHorizontal: sidePad, backgroundColor: Colors.lightBg },
        } : {}),
      }}
    >
      {/* Five tabs, like the seeker and employer: daily tasks first, then Alerts and Exit.
          Employers and Job Posts are opened from the Home dashboard. */}
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="manage-job-seekers"
        options={{
          title: 'NSRP',
          tabBarBadge: pendingNsrp > 0 ? pendingNsrp : undefined,
          tabBarBadgeStyle: { backgroundColor: Colors.error, fontSize: 10, fontWeight: '800' },
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'people' : 'people-outline'} size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="monitor-apps"
        options={{
          title: 'Referrals',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'document-text' : 'document-text-outline'} size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: 'Alerts',
          tabBarBadge: alertBadge(unreadAlerts),
          tabBarBadgeStyle: ALERT_BADGE_STYLE,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'notifications' : 'notifications-outline'} size={size} color={color} />
          ),
        }}
      />
      {/* Sign-out tab — press opens SignOutModal via LogoutTabButton */}
      <Tabs.Screen
        name="logout"
        options={{
          title: 'Exit',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'log-out' : 'log-out-outline'} size={size} color={color} />
          ),
          tabBarButton: (props) => <LogoutTabButton {...props} />,
        }}
      />
      {/* Opened from the Home dashboard, not shown in the tab bar */}
      <Tabs.Screen name="manage-employers" options={{ href: null }} />
      <Tabs.Screen name="monitor-jobs" options={{ href: null }} />
      <Tabs.Screen name="reports" options={{ href: null }} />
      <Tabs.Screen name="enrol-job-seeker" options={{ href: null }} />
      <Tabs.Screen name="encode-nsrp" options={{ href: null }} />
      <Tabs.Screen name="employer-approvals" options={{ href: null }} />
    </Tabs>
  );
}

