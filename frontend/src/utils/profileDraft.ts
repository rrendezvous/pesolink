// ============================================================
// Profile draft on this phone (final defense revision, Dec 2026)
// Save Profile needs all 23 required items, and the NSRP form is long. So that a job seeker who closes
// the app halfway does not lose the typing, the Profile screen keeps an automatic draft of the unsaved
// answers in the app's private storage on this phone:
//   - one draft per account (key includes the user id); other accounts on the phone never see it
//   - it stays when the app is closed, the phone restarts, or the job seeker signs out and back in
//   - it is deleted after a successful Save, when the job seeker discards it, or after 7 days unused
//   - it never goes to the server; only Save Profile does that
// Only typing on the Profile screen is kept; the OCR scan review is not part of the draft.
// ============================================================
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ProfileDraft = {
  v: 1;
  savedAt: number; // when the draft was last written (ms)
  base: string;    // the saved profile the edits started from (to tell if the profile changed since)
  form: Record<string, any>;
  nsrpFullData: Record<string, any>;
  skills: number[];
};

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const keyFor = (userId: number | string) => `peso_profile_draft_${userId}`;

export async function saveDraft(userId: number | string, draft: Omit<ProfileDraft, 'v'>): Promise<void> {
  try {
    await AsyncStorage.setItem(keyFor(userId), JSON.stringify({ v: 1, ...draft }));
  } catch {
    // Storage full or unavailable: the screen still works, only the draft is missing.
  }
}

/** The account's draft, or null. A draft older than 7 days (or unreadable) is deleted and not returned. */
export async function loadDraft(userId: number | string): Promise<ProfileDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    if (!raw) return null;
    const d = JSON.parse(raw) as ProfileDraft;
    if (!d || d.v !== 1 || typeof d.savedAt !== 'number' || Date.now() - d.savedAt > MAX_AGE_MS
      || typeof d.form !== 'object' || typeof d.nsrpFullData !== 'object' || !Array.isArray(d.skills)) {
      await AsyncStorage.removeItem(keyFor(userId));
      return null;
    }
    return d;
  } catch {
    return null;
  }
}

export async function clearDraft(userId: number | string): Promise<void> {
  try {
    await AsyncStorage.removeItem(keyFor(userId));
  } catch {
    // Nothing to do: an old draft is deleted after 7 days anyway.
  }
}

/** "Dec 2, 3:41 PM" */
export function draftTime(ms: number): string {
  const d = new Date(ms);
  const month = d.toLocaleString('en-US', { month: 'short' });
  let h = d.getHours();
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${month} ${d.getDate()}, ${h}:${String(d.getMinutes()).padStart(2, '0')} ${ampm}`;
}
