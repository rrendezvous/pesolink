// ============================================================
// PESO Admin website only: while this screen is open and has typed answers that are not saved, the browser asks
// "Leave site?" before the page is refreshed or the tab is closed (the app's own "Leave without saving?" question
// covers the Back link and the Android Back button, not the browser). Phones: nothing happens.
// ============================================================
import { useCallback } from 'react';
import { Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';

export function useWebLeaveWarning(hasUnsaved: () => boolean) {
  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!hasUnsaved()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsaved]));
}
