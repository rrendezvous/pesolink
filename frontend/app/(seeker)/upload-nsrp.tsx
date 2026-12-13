// ============================================================
// Upload NSRP Form + OCR-assisted NSRP review (combined)
// OCR is OPTIONAL & ASSISTIVE - User must review/confirm before saving.
// ============================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Image, Alert, KeyboardAvoidingView, Platform, TouchableOpacity,
} from 'react-native';
import { useSafeAreaInsets, SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Button, Card, BackLink, Chip } from '../../src/components/ui';
import { NsrpForm } from '../../src/components/NsrpForm';
import { api, getApiError } from '../../src/api/client';
import { sentBackMessage } from '../../src/utils/referral';
import { birthDateError } from '../../src/utils/dates';
import {
  answerText, changeState, compareWithSaved, getAt, hasFormAnswers, hasSavedAnswers, protectSavedAnswers, setAt, type ScanChange,
} from '../../src/utils/scanChanges';
import { Colors, Spacing, FontSize, Radius, StatusColors } from '../../src/constants/theme';

const OCR_UPLOAD_TIMEOUT_MS = 90000;
const OCR_EXTRACT_TIMEOUT_MS = 210000;

const defaultNsrpFullData = {
  suffix: '', place_of_birth: '', religion: '', height: '', weight: '',
  tin: '', gsis_sss_no: '', pagibig_no: '', philhealth_no: '',
  email_address: '', landline_number: '', cell_phone_number: '',
  house_street: '', village: '', barangay: '',
  disability: '', disability_other: '', employment_type: '',
  looking_for_work: '', looking_duration: '', willing_to_work_immediately: '',
  available_when: '', four_ps_beneficiary: '', household_id: '',
  language_dialect: '', language_proficiency: '', other_skills: '',
  other_skills_acquired: '', trainings: '', eligibility_license: '',
  work_experience: '', elementary_background: '', secondary_background: '',
  tertiary_background: '', graduate_studies_background: '',
  preferred_occupations: '', preferred_work_location: '',
  preferred_local_locations: '', preferred_overseas_locations: '',
  expected_salary: '', availability: '', passport_number: '', passport_expiry: '',
};

const emptyExtracted = {
  first_name: '', middle_name: '', last_name: '',
  date_of_birth: '', gender: '', civil_status: '',
  contact_number: '', address: '', city: '', province: '',
  education_level: '', course: '', years_of_experience: 0,
  employment_status: '', preferred_occupation: '',
  nsrp_full_data: defaultNsrpFullData,
};

// True when OCR actually read something (empty rows/objects from a page that wasn't scanned don't count).
const hasMergeValue = (value: any): boolean => {
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.some(hasMergeValue);
  if (value && typeof value === 'object') return Object.values(value).some(hasMergeValue);
  return String(value ?? '').trim().length > 0;
};

// Education levels and language rows are merged one level/row at a time.
const mergeNested = (previous: any, incoming: any) => {
  const merged = { ...(previous || {}) };
  Object.entries(incoming || {}).forEach(([key, value]) => {
    if (hasMergeValue(value)) merged[key] = value;
  });
  return merged;
};

const mergeExtractedData = (previous: any, incoming: any) => {
  if (!previous) {
    return {
      ...emptyExtracted,
      ...(incoming || {}),
      nsrp_full_data: {
        ...defaultNsrpFullData,
        ...(incoming?.nsrp_full_data || {}),
      },
    };
  }
  if (!incoming) return previous;

  const merged: any = {
    ...previous,
    nsrp_full_data: {
      ...defaultNsrpFullData,
      ...(previous.nsrp_full_data || {}),
    },
  };

  Object.keys(incoming).forEach((key) => {
    if (key === 'nsrp_full_data') return;
    if (hasMergeValue(incoming[key])) merged[key] = incoming[key];
  });

  Object.entries(incoming.nsrp_full_data || {}).forEach(([key, value]) => {
    if (!hasMergeValue(value)) return;
    merged.nsrp_full_data[key] = (key === 'education' || key === 'languages')
      ? mergeNested(merged.nsrp_full_data[key], value)
      : value;
  });

  return merged;
};

export default function UploadNSRP() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [uploadId, setUploadId] = useState<number | null>(null);
  // Every page scanned into the current review (page 1 and page 2 are confirmed together).
  const [reviewUploadIds, setReviewUploadIds] = useState<number[]>([]);
  const [extracted, setExtracted] = useState<any | null>(null);
  // The saved profile: OCR results are merged on top of it, so scanning one page never blanks the other page's fields.
  const [savedProfile, setSavedProfile] = useState<any | null>(null);
  // The saved profile a review started from. If the profile is saved elsewhere (Profile tab) during a review,
  // confirming would put the older values back, so the review starts over instead.
  // Recorded only once the saved profile has loaded; without it (still loading or failed) there is nothing
  // to compare, so no "Profile Changed" notice is shown.
  const reviewBase = useRef<string | null>(null);
  const extractedRef = useRef<any | null>(null);
  useEffect(() => { extractedRef.current = extracted; }, [extracted]);
  // What the scans in this review read (OCR answers only, without the saved profile), to list the answers that
  // differ from the saved profile. Each changed answer starts on the saved answer (Keep Saved).
  const [scanReading, setScanReading] = useState<any | null>(null);
  const scanReadingRef = useRef<any | null>(null);
  const [savedStatus, setSavedStatus] = useState<string>('');

  const [ocrSuccess, setOcrSuccess] = useState<boolean | null>(null);
  const [ocrStatus, setOcrStatus] = useState('');
  const [fieldCount, setFieldCount] = useState(0);
  const [ocrMessage, setOcrMessage] = useState('');
  const [pageType, setPageType] = useState('');
  const [rawText, setRawText] = useState('');
  const [ocrRegions, setOcrRegions] = useState<any | null>(null);
  const [showRawText, setShowRawText] = useState(false);
  // OCR review hints per scanned page (page 1 and page 2 can both be in one review).
  const [reviewFlags, setReviewFlags] = useState<Record<string, { key: string; label: string; reason: string }[]>>({});
  const [uploading, setUploading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Earlier scans this job seeker already confirmed into the profile (for the double-entry warning).
  const [scanHistory, setScanHistory] = useState<{
    confirmed_uploads: number; last_confirmed_at: string | null; unconfirmed_uploads?: number; last_upload_at?: string | null;
  } | null>(null);

  // Only state setters and refs inside, so these keep one identity across renders.
  const resetReview = useCallback(() => {
    setUploadId(null);
    setReviewUploadIds([]);
    setExtracted(null);
    setOcrSuccess(null);
    setOcrStatus('');
    setFieldCount(0);
    setOcrMessage('');
    setPageType('');
    setRawText('');
    setOcrRegions(null);
    setShowRawText(false);
    setReviewFlags({});
    scanReadingRef.current = null;
    setScanReading(null);
  }, []);

  const clearAll = useCallback(() => {
    reviewBase.current = null;
    setImageBase64(null);
    setImageUri(null);
    resetReview();
  }, [resetReview]);

  // Reloaded on every focus: this hidden tab stays mounted, and the profile may have been edited since.
  useFocusEffect(useCallback(() => {
    api.get('/job-seeker/profile')
      .then((res) => {
        const prof = res.data.profile || {};
        let full = prof.nsrp_full_data || {};
        if (typeof full === 'string') {
          try { full = JSON.parse(full); } catch { full = {}; }
        }
        const base: any = {};
        Object.keys(emptyExtracted).forEach((k) => {
          if (k !== 'nsrp_full_data' && prof[k] != null) base[k] = prof[k];
        });
        const next = { ...emptyExtracted, ...base, nsrp_full_data: { ...defaultNsrpFullData, ...full } };
        if (extractedRef.current && reviewBase.current !== null && reviewBase.current !== JSON.stringify(next)) {
          clearAll();
          Alert.alert(
            'Profile Changed',
            'Your NSRP profile was saved after this scan started. Scan the form again so the review starts from your latest profile. Nothing from the old scan was saved.',
          );
        }
        setSavedProfile(next);
        setSavedStatus(prof.nsrp_status || '');
      })
      .catch(() => { setSavedProfile(null); setSavedStatus(''); });
    api.get('/nsrp/scan-history')
      .then((res) => setScanHistory(res.data))
      .catch(() => setScanHistory(null));
  }, [clearAll]));

  const imageMimeType = (asset: ImagePicker.ImagePickerAsset) => {
    if (asset.mimeType?.startsWith('image/')) return asset.mimeType;
    const uri = asset.uri.toLowerCase();
    if (uri.endsWith('.png')) return 'image/png';
    if (uri.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  };

  const setPickedAsset = (asset: ImagePicker.ImagePickerAsset) => {
    if (!asset.base64) {
      Alert.alert('Image error', 'The selected image did not include readable image data. Please try again.');
      return;
    }
    setImageBase64(`data:${imageMimeType(asset)};base64,${asset.base64}`);
    setImageUri(asset.uri);
    if (!extracted) {
      setUploadId(null);
      setReviewUploadIds([]);
    }
    setOcrSuccess(null);
    setOcrStatus('');
    setFieldCount(0);
    setOcrMessage(extracted ? 'Selected image is ready to scan and merge into the current editable review.' : '');
    setPageType('');
    setRawText('');
    setOcrRegions(null);
    setShowRawText(false);
  };

  // One hint per field (both pages can carry a "whole page" hint).
  const allFlags = [...(reviewFlags.page1 || []), ...(reviewFlags.page2 || [])]
    .filter((f, i, list) => list.findIndex((g) => g.key === f.key) === i);
  const scanFlagMap: Record<string, string> = Object.fromEntries(allFlags.map((f) => [f.key, f.reason]));

  // Answers the scan read differently from the saved profile (only when there is a saved profile to compare with).
  const comparing = !!extracted && !!scanReading && !!savedProfile && hasSavedAnswers(savedProfile);
  const { changes, added } = comparing ? compareWithSaved(savedProfile, scanReading) : { changes: [] as ScanChange[], added: 0 };
  const states = changes.map((c) => changeState(extracted, c));
  // The card is shown when something differs, or (green) when there were saved answers to compare with. A first
  // scan of a new account (only the name typed at sign-up is saved) shows no card unless the name differs.
  const showChanges = comparing && (changes.length > 0 || hasSavedAnswers(savedProfile, true));
  const changeNote = (c: ScanChange, i: number) => {
    if (states[i] === 'saved') return `The scan read "${answerText(c.scan)}". Your saved answer is kept (see the list above).`;
    if (states[i] === 'scan') return `Changed from your saved answer "${answerText(c.saved)}".`;
    return `Edited by you. Saved answer: "${answerText(c.saved)}"; scan: "${answerText(c.scan)}".`;
  };
  const flagMap: Record<string, string> = { ...scanFlagMap };
  changes.forEach((c, i) => {
    flagMap[c.key] = flagMap[c.key] ? `${flagMap[c.key]} ${changeNote(c, i)}` : changeNote(c, i);
  });
  const pickAnswer = (c: ScanChange, which: 'saved' | 'scan') => {
    setExtracted((current: any) => setAt(current, c.path, which === 'saved' ? c.saved : c.scan));
  };
  const pickAll = (which: 'saved' | 'scan') => {
    setExtracted((current: any) => changes.reduce((acc, c) => setAt(acc, c.path, which === 'saved' ? c.saved : c.scan), current));
  };

  const getOcrRequestMessage = (err: any, stage: 'upload' | 'extract') => {
    if (err?.code === 'ECONNABORTED' || String(err?.message || '').toLowerCase().includes('timeout')) {
      return stage === 'extract'
        ? 'OCR timed out before the backend finished reading the form. Try a clearer compressed image, or encode the NSRP-based profile manually below.'
        : 'The NSRP image upload timed out. Try a smaller clear JPEG or PNG, then scan again.';
    }
    if (err?.response?.status === 413) {
      return 'This photo is too large to send. Take it again (or pick a smaller copy of the image), then scan again.';
    }
    if (err?.response) return getApiError(err);
    if (err?.request) {
      return 'Backend could not be reached. Check that the API server is running and that EXPO_PUBLIC_BACKEND_URL points to your computer IP when using an Android device/emulator.';
    }
    return getApiError(err);
  };

  const getRequestFailureStatus = (err: any) => {
    if (err?.code === 'ECONNABORTED' || String(err?.message || '').toLowerCase().includes('timeout')) {
      return 'timeout';
    }
    if (err?.request && !err?.response) return 'backend_unreachable';
    if (err?.response?.status === 413) return 'too_large';
    return 'backend_error';
  };

  const ocrStatusTitle = (status: string) => {
    if (status === 'backend_unreachable') return 'Backend could not be reached';
    if (status === 'timeout') return 'OCR timed out';
    if (status === 'backend_error') return 'OCR backend error';
    if (status === 'too_large') return 'Photo is too large';
    if (status === 'unreadable_image') return 'Image could not be opened';
    if (status === 'no_text') return 'OCR ran but found no text';
    if (status === 'no_fields') return 'OCR ran but found no reliable NSRP fields';
    if (status === 'not_nsrp') return 'This is not an NSRP Form 1 page';
    return 'OCR did not extract usable text';
  };
  const getOcrStatusTitle = () => ocrStatusTitle(ocrStatus);

  const getOcrStatusMessage = () => {
    if (ocrStatus === 'fields_extracted') {
      const pageLabel = pageType === 'page2' ? 'page 2' : pageType === 'page1' ? 'page 1' : 'the NSRP form';
      return fieldCount > 0
        ? `OCR extracted ${fieldCount} editable field${fieldCount === 1 ? '' : 's'} from ${pageLabel}. Please review every field before saving.`
        : 'OCR extracted editable fields. Please review every field before saving.';
    }
    return ocrMessage || 'Please encode each NSRP field manually below.';
  };

  const pickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== 'granted') {
      Alert.alert('Permission required', 'Please allow gallery access to pick the NSRP form image.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      base64: true,
      // Full resolution (what the OCR needs) with normal JPEG compression: quality 1 made phone photos
      // about 25 MB once encoded, over the server's 15 MB upload limit.
      quality: 0.8,
      allowsEditing: false,
    });
    if (!result.canceled && result.assets?.[0]) {
      setPickedAsset(result.assets[0]);
    }
  };

  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (perm.status !== 'granted') {
      Alert.alert('Permission required', 'Please allow camera access to capture the NSRP form.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      base64: true,
      // Full resolution (what the OCR needs) with normal JPEG compression: quality 1 made phone photos
      // about 25 MB once encoded, over the server's 15 MB upload limit.
      quality: 0.8,
      allowsEditing: false,
    });
    if (!result.canceled && result.assets?.[0]) {
      setPickedAsset(result.assets[0]);
    }
  };

  // Panel revision (Dec 2026): before a new scan starts (before the photo is uploaded), the job seeker is warned of a
  // possible double entry when the profile already has NSRP answers (scanned and saved, or typed) or when an earlier
  // scan was never saved. Pages added to the same review (page 2 after page 1) are not asked again.
  const fmtDate = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString() : null);
  const lastScanDate = fmtDate(scanHistory?.last_confirmed_at);
  const lastUploadDate = fmtDate(scanHistory?.last_upload_at);
  const doubleEntryKind: 'scanned' | 'typed' | 'unsaved' | null = (scanHistory?.confirmed_uploads || 0) > 0
    ? 'scanned'
    : savedProfile && hasFormAnswers(savedProfile)
      ? 'typed'
      : (scanHistory?.unconfirmed_uploads || 0) > 0 ? 'unsaved' : null;
  const doubleEntryText = doubleEntryKind === 'scanned'
    ? `You already scanned an NSRP form and saved it to your profile${lastScanDate ? ` (last scan: ${lastScanDate})` : ''}.`
    : doubleEntryKind === 'typed'
      ? 'Your profile already has NSRP answers saved (typed in the Profile).'
      : doubleEntryKind === 'unsaved'
        ? `You scanned an NSRP form before${lastUploadDate ? ` (${lastUploadDate})` : ''} but did not save it.`
        : '';
  const uploadAndExtract = () => {
    if (!imageBase64) {
      Alert.alert('No image', 'Please pick or capture an NSRP form first.');
      return;
    }
    if (!extractedRef.current && doubleEntryKind) {
      Alert.alert(
        'Possible Double Entry',
        `${doubleEntryText} Entering the same form again may be a double entry.

`
          + 'Tap Scan Anyway only for a page you have not entered yet (for example page 2) or to update your answers. '
          + 'Nothing is saved until you tap Confirm and Save.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Scan Anyway', onPress: () => { runUploadAndExtract(); } },
        ],
      );
      return;
    }
    runUploadAndExtract();
  };

  const runUploadAndExtract = async () => {
    setUploading(true);
    setOcrSuccess(null);
    setOcrStatus('');
    setFieldCount(0);
    setOcrMessage('');
    setPageType('');
    setRawText('');
    setOcrRegions(null);
    setShowRawText(false);
    let stage: 'upload' | 'extract' = 'upload';
    try {
      const upRes = await api.post(
        '/nsrp/upload',
        { image_base64: imageBase64 },
        { timeout: OCR_UPLOAD_TIMEOUT_MS }
      );
      const newUploadId = upRes.data.upload_id;
      setUploadId(newUploadId);
      setReviewUploadIds((ids) => [...ids, newUploadId]);
      setUploading(false);
      setExtracting(true);
      stage = 'extract';
      const exRes = await api.post('/nsrp/extract', { upload_id: newUploadId }, { timeout: OCR_EXTRACT_TIMEOUT_MS });
      const nextStatus = exRes.data.ocr_status || (exRes.data.success ? 'fields_extracted' : 'no_text');
      const nextFieldCount = Number(exRes.data.field_count || 0);
      const nextPageType = exRes.data.page_type || '';
      if (!extractedRef.current && savedProfile) reviewBase.current = JSON.stringify(savedProfile);
      const incoming = mergeExtractedData(null, exRes.data.extracted_data);
      const reading = mergeExtractedData(scanReadingRef.current, exRes.data.extracted_data);
      scanReadingRef.current = reading;
      setScanReading(reading);
      const { changes: found } = compareWithSaved(savedProfile, reading);
      setExtracted((current: any) => {
        const before = current || savedProfile;
        return protectSavedAnswers(mergeExtractedData(before, exRes.data.extracted_data), before, incoming, found);
      });
      setRawText(exRes.data.raw_text || '');
      setOcrRegions(exRes.data.ocr_regions || null);
      if (nextPageType === 'page1' || nextPageType === 'page2') {
        setReviewFlags((current) => ({ ...current, [nextPageType]: Array.isArray(exRes.data.review_flags) ? exRes.data.review_flags : [] }));
      }
      setOcrSuccess(!!exRes.data.success);
      setOcrStatus(nextStatus);
      setFieldCount(nextFieldCount);
      setPageType(nextPageType);
      setOcrMessage(exRes.data.notice || exRes.data.error_message || '');
      
      if (nextStatus === 'fields_extracted') {
        // A scan that read the form counts as an earlier scan from now on (until it is confirmed), so a later
        // scan warns of a double entry. Failed readings (blurry photo, not a form) do not count.
        setScanHistory((h) => ({
          confirmed_uploads: h?.confirmed_uploads || 0,
          last_confirmed_at: h?.last_confirmed_at ?? null,
          unconfirmed_uploads: (h?.unconfirmed_uploads || 0) + 1,
          last_upload_at: new Date().toISOString(),
        }));
        const title = nextPageType === 'page2' ? 'Page 2 OCR Complete' : 'OCR Complete';
        Alert.alert(title, 'Text was extracted into editable fields. Please scroll down to review and edit before saving.');
      } else {
        // Nothing usable was read (blank page, not a form, no text): say so here too, not only in the card below
        // the buttons, so the end of the spinner is never the only sign.
        Alert.alert(ocrStatusTitle(nextStatus), exRes.data.notice || exRes.data.error_message || 'Please encode each NSRP field manually below.');
      }

    } catch (err) {
      if (!extractedRef.current && savedProfile) reviewBase.current = JSON.stringify(savedProfile);
      setExtracted((current: any) => current || savedProfile || emptyExtracted);
      setOcrRegions(null);
      setOcrSuccess(false);
      const failure = getRequestFailureStatus(err);
      const failureMessage = getOcrRequestMessage(err, stage);
      setOcrStatus(failure);
      setFieldCount(0);
      setPageType('');
      setOcrMessage(failureMessage);
      Alert.alert(ocrStatusTitle(failure), failureMessage);
    } finally {
      setUploading(false);
      setExtracting(false);
    }
  };

  const confirmAndSave = () => {
    if (!extracted) return;
    const dobProblem = birthDateError(extracted.date_of_birth);
    if (dobProblem) {
      Alert.alert('Check Date of Birth', dobProblem);
      return;
    }
    if (!changes.length) {
      saveReview();
      return;
    }
    // A short summary first, so nothing saved is replaced without the job seeker seeing it.
    const replaced = states.filter((st) => st !== 'saved').length;
    const kept = states.length - replaced;
    const lines = [
      `${replaced} saved answer${replaced === 1 ? '' : 's'} will change.`,
      `${kept} saved answer${kept === 1 ? '' : 's'} will stay as saved.`,
    ];
    if (added > 0) lines.push(`${added} new answer${added === 1 ? '' : 's'} will be added.`);
    if (savedStatus === 'verified' && (replaced > 0 || added > 0)) {
      lines.push('Your profile is PESO-verified, so it will go back to PESO for checking.');
    }
    Alert.alert('Save These Answers?', lines.join('\n'), [
      { text: 'Go Back', style: 'cancel' },
      { text: 'Save', onPress: () => { saveReview(); } },
    ]);
  };

  const saveReview = async () => {
    if (!extracted) return;
    setConfirming(true);
    try {
      const res = await api.post('/nsrp/confirm', { upload_id: uploadId, upload_ids: reviewUploadIds, confirmed_data: extracted });
      clearAll();
      Alert.alert(
        'Saved',
        sentBackMessage(res.data?.nsrp_status_changed_to)
          ? `Your reviewed NSRP data has been saved to your profile. ${sentBackMessage(res.data?.nsrp_status_changed_to)}`
          : 'Your reviewed NSRP data has been saved to your profile.',
        [{ text: 'OK', onPress: () => router.replace('/(seeker)/profile') }]
      );
    } catch (err) {
      Alert.alert('Error', getApiError(err));
    } finally {
      setConfirming(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: Colors.lightBg }} edges={['left', 'right']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.container}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 12 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <BackLink testID="ocr-back" label="Profile" onPress={() => router.navigate('/(seeker)/profile')} />
            <Text style={styles.kicker}>OCR ASSISTANT</Text>
            <Text style={styles.headerTitle}>Scan NSRP Form</Text>
            <Text style={styles.headerSub}>Auto-fill is optional. Human review is mandatory before saving.</Text>
          </View>

          <View style={styles.body}>
            <Card style={styles.captureCard}>
              <Text style={styles.section}>Step 1: Capture or select form</Text>
              {!!doubleEntryKind && !extracted && (
                <Text testID="scan-history-note" style={styles.scanHistoryNote}>
                  {`${doubleEntryText} Scan only a page you have not entered yet, or to update your answers: entering the same form twice may be a double entry.`}
                </Text>
              )}
              {imageUri ? (
                <Image source={{ uri: imageUri }} style={styles.preview} resizeMode="contain" />
              ) : (
                <View style={styles.placeholder}>
                  <Text style={styles.cameraIcon}>[]</Text>
                  <Text style={styles.placeholderTitle}>Place NSRP form within frame</Text>
                  <Text style={styles.placeholderSub}>Select an image or use the camera to begin.</Text>
                  <View style={styles.tipBox} testID="photo-tips">
                    <Text style={styles.tipTitle}>For a clearer scan</Text>
                    <Text style={styles.tipItem}>{'• Handwritten forms should be in CAPITAL (block) letters'}</Text>
                    <Text style={styles.tipItem}>{'• One page per photo: page 1 and page 2 separately'}</Text>
                    <Text style={styles.tipItem}>{'• Lay the form flat in good, even light (no shadow)'}</Text>
                    <Text style={styles.tipItem}>{'• Hold the phone straight above it; the whole page in view'}</Text>
                    <Text style={styles.tipItem}>{'• Paper forms read best; photos of a screen are harder'}</Text>
                  </View>
                </View>
              )}
              <View style={styles.pickRow}>
                <View style={{ flex: 1 }}>
                  <Button testID="pick-image" title="Gallery" variant="secondary" onPress={pickImage} />
                </View>
                <View style={{ width: Spacing.sm }} />
                <View style={{ flex: 1 }}>
                  <Button testID="take-photo" title="Camera" variant="secondary" onPress={takePhoto} />
                </View>
              </View>
              <View style={{ marginTop: Spacing.sm }}>
                <Button
                  testID="upload-extract"
                  title={uploading ? 'Uploading...' : extracting ? 'Extracting OCR...' : 'Scan and Pre-fill'}
                  onPress={uploadAndExtract}
                  loading={uploading || extracting}
                  disabled={!imageBase64}
                />
              </View>
              {(imageBase64 || extracted) && (
                <View style={{ marginTop: Spacing.sm }}>
                  <Button
                    testID="clear-review"
                    title="Start Over"
                    variant="secondary"
                    onPress={clearAll}
                    disabled={uploading || extracting || confirming}
                  />
                </View>
              )}
            </Card>

            <Card style={styles.noticeCard}>
              <Text style={styles.noticeTitle}>OCR Notice</Text>
              <Text style={styles.notice}>
                OCR extracts raw text and places possible values into editable fields. It does not auto-save,
                validate identity, rank, screen, or make decisions. If OCR fails, manually encode the form below.
              </Text>
            </Card>

            {extracted && (
              <Card style={styles.reviewCard}>
                <Text style={styles.section}>Step 2: Review and confirm</Text>
                {ocrSuccess === false ? (
                  <View style={styles.warningBox}>
                    <Text style={styles.warningTitle}>{getOcrStatusTitle()}</Text>
                    <Text style={styles.warningText}>
                      {getOcrStatusMessage()}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.noticeInline}>
                    {getOcrStatusMessage()}
                  </Text>
                )}

                {!!rawText && (
                  <TouchableOpacity onPress={() => setShowRawText((v) => !v)} testID="toggle-raw-text" style={styles.rawToggle}>
                    <Text style={styles.rawToggleText}>
                      {showRawText ? 'Hide raw extracted text' : 'View raw extracted text'}
                    </Text>
                  </TouchableOpacity>
                )}
                {showRawText && !!rawText && (
                  <View style={styles.rawBox}>
                    <Text style={styles.rawText}>{rawText}</Text>
                    {!!ocrRegions && (
                      <Text style={styles.rawText}>
                        {`\n\n--- OCR cell regions ---\n${JSON.stringify(ocrRegions, null, 2)}`}
                      </Text>
                    )}
                  </View>
                )}

                {allFlags.length > 0 && (
                  <View style={styles.flagBox} testID="ocr-flags">
                    <Text style={styles.flagTitle}>{`Please check these ${allFlags.length} field${allFlags.length === 1 ? '' : 's'} closely`}</Text>
                    {allFlags.map((f) => (
                      <Text key={f.key} style={styles.flagItem}>{`\u2022 ${f.label}: ${f.reason}`}</Text>
                    ))}
                    <Text style={styles.flagNote}>
                      These are only hints from the scan. A field without a hint can still be wrong.
                    </Text>
                  </View>
                )}

                <Text style={styles.reviewHint}>
                  Review every field below against your paper form. Fix anything the OCR read wrong, then confirm.
                </Text>
              </Card>
            )}
            {showChanges && (
              <Card style={changes.length > 0 ? styles.changesCard : styles.sameCard} testID="scan-changes">
                {changes.length > 0 ? (
                  <View>
                    <Text style={styles.flagTitle} testID="scan-changes-title">
                      {`${changes.length} answer${changes.length === 1 ? '' : 's'} differ${changes.length === 1 ? 's' : ''} from your saved profile`}
                    </Text>
                    <Text style={styles.changeIntro}>
                      Each answer starts on your saved answer. Tap Use Scan only where the scan is right and your paper form has changed.
                    </Text>
                    {changes.map((c, i) => (
                      <View key={c.key} style={styles.changeRow} testID={`change-${c.key}`}>
                        <Text style={styles.changeLabel}>{c.label}</Text>
                        <Text style={styles.changeValue}>{`Saved: ${answerText(c.saved)}`}</Text>
                        <Text style={styles.changeValue}>{`Scan: ${answerText(c.scan)}`}</Text>
                        {states[i] === 'edited' && (
                          <Text style={styles.changeEdited}>{`You edited this answer below: ${answerText(getAt(extracted, c.path)) || '(blank)'}`}</Text>
                        )}
                        <View style={styles.changeChoices}>
                          <Chip testID={`keep-${c.key}`} label="Keep Saved" active={states[i] === 'saved'} onPress={() => pickAnswer(c, 'saved')} />
                          <Chip testID={`use-${c.key}`} label="Use Scan" active={states[i] === 'scan'} onPress={() => pickAnswer(c, 'scan')} />
                        </View>
                      </View>
                    ))}
                    {changes.length > 1 && (
                      <View style={styles.changeAll}>
                        <Chip testID="keep-all-saved" label="Keep All Saved" active={states.every((st) => st === 'saved')} onPress={() => pickAll('saved')} />
                        <Chip testID="use-all-scan" label="Use All Scan Answers" active={states.every((st) => st === 'scan')} onPress={() => pickAll('scan')} />
                      </View>
                    )}
                  </View>
                ) : (
                  <Text style={styles.sameTitle} testID="scan-no-changes">No saved answers differ from this scan</Text>
                )}
                {added > 0 && (
                  <Text style={styles.addedLine} testID="scan-added">
                    {`${added} new answer${added === 1 ? ' was' : 's were'} added from the scan (fields that were empty in your profile).`}
                  </Text>
                )}
                {savedStatus === 'verified' && changes.length > 0 && (
                  <Text style={styles.addedLine}>Your profile is PESO-verified: if any saved answer changes, it goes back to PESO for checking.</Text>
                )}
              </Card>
            )}
            {extracted && <NsrpForm value={extracted} onChange={setExtracted} idPrefix="rev" flags={flagMap} />}
            {extracted && (
              <Card style={styles.reviewCard}>
                <View style={{ marginTop: Spacing.sm }}>
                  <Button testID="confirm-save" title="Confirm and Save" onPress={confirmAndSave} loading={confirming} />
                </View>
              </Card>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  scanHistoryNote: {
    color: StatusColors.needs_revision.text, backgroundColor: StatusColors.needs_revision.bg,
    borderRadius: Radius.sm, padding: Spacing.sm, fontSize: FontSize.xs, fontWeight: '700', marginBottom: Spacing.sm,
  },
  container: { flex: 1, backgroundColor: Colors.lightBg },
  content: { paddingBottom: 0 },
  header: {
    backgroundColor: Colors.primaryDark,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  kicker: { color: Colors.cardHighlight, fontSize: FontSize.xs, fontWeight: '900' },
  headerTitle: { color: Colors.white, fontSize: FontSize.xl, fontWeight: '900', marginTop: 4 },
  headerSub: { color: Colors.cardHighlight, fontSize: FontSize.sm, lineHeight: 20, marginTop: 8 },
  body: { padding: Spacing.md },
  captureCard: { marginBottom: Spacing.xs },
  noticeCard: { backgroundColor: Colors.cardHighlight, marginBottom: Spacing.sm },
  reviewCard: { marginTop: Spacing.sm },
  reviewHint: { fontSize: FontSize.sm, color: Colors.textDark, lineHeight: 20, marginTop: Spacing.sm },
  noticeTitle: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark, marginBottom: 6 },
  notice: { fontSize: FontSize.xs, color: Colors.textDark, lineHeight: 18 },
  noticeInline: { fontSize: FontSize.xs, color: Colors.primary, marginBottom: Spacing.sm, fontWeight: '700', lineHeight: 18 },
  section: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark, marginBottom: Spacing.sm },
  preview: { width: '100%', height: 250, borderRadius: Radius.lg, backgroundColor: Colors.white, borderColor: Colors.borderSoft, borderWidth: 1 },
  placeholder: {
    height: 280,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Colors.primarySoft,
    borderRadius: Radius.xl,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: Spacing.lg,
  },
  cameraIcon: { color: Colors.textDark, fontSize: FontSize.xxxl, fontWeight: '900', marginBottom: Spacing.sm },
  placeholderTitle: { color: Colors.textDark, textAlign: 'center', fontSize: FontSize.md, fontWeight: '900', textTransform: 'uppercase' },
  placeholderSub: { color: Colors.gray, textAlign: 'center', fontSize: FontSize.xs, marginTop: 8, lineHeight: 18 },
  pickRow: { flexDirection: 'row', marginTop: Spacing.md },
  tipBox: { marginTop: Spacing.md, alignSelf: 'stretch', paddingHorizontal: Spacing.md },
  tipTitle: { color: Colors.gray, fontSize: FontSize.xs, fontWeight: '700', marginBottom: 2 },
  tipItem: { color: Colors.gray, fontSize: FontSize.xs, lineHeight: 18 },
  warningBox: {
    backgroundColor: '#FEF3C7',
    borderColor: Colors.warning,
    borderWidth: 1,
    padding: Spacing.sm,
    borderRadius: Radius.md,
    marginBottom: Spacing.sm,
  },
  warningTitle: { fontWeight: '900', color: '#92400E', fontSize: FontSize.sm },
  flagBox: {
    backgroundColor: StatusColors.needs_revision.bg,
    borderColor: StatusColors.needs_revision.border,
    borderWidth: 1,
    padding: Spacing.sm,
    borderRadius: Radius.md,
    marginBottom: Spacing.sm,
  },
  flagTitle: { fontWeight: '900', color: StatusColors.needs_revision.text, fontSize: FontSize.sm, marginBottom: 4 },
  flagItem: { color: StatusColors.needs_revision.text, fontSize: FontSize.xs, lineHeight: 17 },
  flagNote: { color: StatusColors.needs_revision.text, fontSize: FontSize.xs, marginTop: 6, fontStyle: 'italic' },
  changeIntro: { color: StatusColors.needs_revision.text, fontSize: FontSize.xs, lineHeight: 17, marginBottom: Spacing.sm },
  changeRow: {
    borderTopWidth: 1, borderTopColor: StatusColors.needs_revision.border, paddingTop: Spacing.sm, marginTop: 4,
  },
  changeLabel: { fontWeight: '900', color: Colors.textDark, fontSize: FontSize.sm, marginBottom: 2 },
  changeValue: { color: Colors.textDark, fontSize: FontSize.xs, lineHeight: 17 },
  changeEdited: { color: StatusColors.needs_revision.text, fontSize: FontSize.xs, fontStyle: 'italic', marginTop: 2 },
  changeChoices: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  changeAll: {
    flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderTopColor: StatusColors.needs_revision.border,
    paddingTop: Spacing.sm, marginTop: 4,
  },
  changesCard: {
    marginTop: Spacing.sm, backgroundColor: StatusColors.needs_revision.bg, borderColor: StatusColors.needs_revision.border,
  },
  sameCard: { marginTop: Spacing.sm, backgroundColor: StatusColors.hired.bg, borderColor: StatusColors.hired.border },
  sameTitle: { fontWeight: '900', color: StatusColors.hired.text, fontSize: FontSize.sm },
  addedLine: { color: Colors.textDark, fontSize: FontSize.xs, lineHeight: 17, marginTop: Spacing.sm },
  warningText: { color: '#92400E', fontSize: FontSize.xs, marginTop: 4, lineHeight: 16 },
  rawToggle: { marginBottom: Spacing.sm },
  rawToggleText: { color: Colors.primary, fontSize: FontSize.xs, fontWeight: '900' },
  rawBox: { backgroundColor: Colors.surface, padding: 10, borderRadius: Radius.md, marginBottom: Spacing.sm },
  rawText: { fontSize: FontSize.xs, color: Colors.gray, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  formGroup: {
    color: Colors.primary,
    fontSize: FontSize.sm,
    fontWeight: '900',
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
    textTransform: 'uppercase',
  },
});
