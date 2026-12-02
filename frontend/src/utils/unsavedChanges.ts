// ============================================================
// Warning before leaving a screen with unsaved edits (used by the seeker Profile).
// The screen registers a guard while it is open; tab presses, Back and in-screen links ask first.
// Nothing is saved to the profile automatically. A screen may offer to keep the unsaved answers as a draft
// on this phone (Profile, Dec 2026). A forced sign-out does not go through this, so it is never blocked.
// ============================================================
import { Alert } from 'react-native';

type Guard = {
  hasUnsavedChanges: () => boolean;
  // Called when the user chooses to leave without saving.
  discard: () => void;
  // Optional: keep the unsaved answers as a draft on this phone, then leave (the screen offers it back later).
  keepDraft?: () => void;
};

let current: Guard | null = null;

export function setUnsavedChangesGuard(guard: Guard | null) {
  current = guard;
}

export function hasUnsavedChanges() {
  return !!current && current.hasUnsavedChanges();
}

// Runs `leave` right away when nothing is unsaved; otherwise asks first.
export function confirmLeave(leave: () => void) {
  if (!hasUnsavedChanges()) {
    leave();
    return;
  }
  const keep = current?.keepDraft;
  if (keep) {
    Alert.alert(
      'Unsaved Changes',
      'Your NSRP profile has answers that are not saved yet. Keep them on this phone to finish later, or discard them.',
      [
        { text: 'Keep Editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            current?.discard();
            leave();
          },
        },
        {
          text: 'Keep for Later',
          onPress: () => {
            keep();
            leave();
          },
        },
      ],
    );
    return;
  }
  Alert.alert(
    'Unsaved Changes',
    'Your NSRP profile has changes that are not saved yet. If you leave now, they will be lost.',
    [
      { text: 'Keep Editing', style: 'cancel' },
      {
        text: 'Discard Changes and Leave',
        style: 'destructive',
        onPress: () => {
          current?.discard();
          leave();
        },
      },
    ],
  );
}
