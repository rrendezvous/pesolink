// ============================================================
// Reports - PESO Admin (panel revision: report generation, Excel and PDF)
// PESO Misamis Oriental's own monthly reports (Registered and Referred, Placed, Job Vacancies Solicited, LMI numbers), downloaded as
// Excel (editable) or PDF, with the Prepared by / Noted by names typed here (remembered on this device). PESO Admin ticks
// which reports go in the file (all four at the start).
// Opens from Home (Manage), like Employers and Job Posts.
// Counting rules: docs/REPORTS_COUNTING_RULES.md. Backend: routes/reports.js, services/pesoReports.js,
// pesoReportXlsx.js, pesoReportPdf.js.
// ============================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, RefreshControl,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Card, Button, BackLink, Input, Chip } from '../../src/components/ui';
import { api, getApiError } from '../../src/api/client';
import { downloadNsrpPdf as downloadPdf } from '../../src/utils/nsrpPdf';
import { todayIso, maskMdy, mdyToIso } from '../../src/utils/dates';
import { Colors, Spacing, FontSize, Radius, StatusColors } from '../../src/constants/theme';
import { useWideWeb, webHeader } from '../../src/utils/webLayout';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (v: number) => String(v).padStart(2, '0');
const monthRange = (y: number, m: number) => {
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return { from: `${y}-${pad(m + 1)}-01`, to: `${y}-${pad(m + 1)}-${pad(last)}` };
};
const num = (v: any) => (v === null || v === undefined ? '-' : Number(v).toLocaleString('en-US'));
const plural = (n: number, one: string, many: string) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`;

// Signature names for PESO's reports, remembered on this device (not saved on the server).
const SIGNERS_KEY = 'pesoReportSigners.v1';
type Signers = { prepared: { name: string; position: string }; noted: { name: string; position: string } };
const NO_SIGNERS: Signers = { prepared: { name: '', position: '' }, noted: { name: '', position: '' } };

// The reports PESO Admin can tick for the download (same names and order as the server: services/reportParts.js).
type ReportPart = 'registered' | 'placed' | 'vacancies' | 'lmi';
const REPORT_PARTS: { key: ReportPart; label: string }[] = [
  { key: 'registered', label: 'Registered and Referred' },
  { key: 'placed', label: 'Placed' },
  { key: 'vacancies', label: 'Job Vacancies Solicited' },
  { key: 'lmi', label: 'LMI' },
];

export default function Reports() {
  // PESO Admin website on a laptop: light page header (phones: unchanged).
  const wide = useWideWeb();
  const router = useRouter();
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const thisMonth = Number(today.slice(5, 7)) - 1;

  const [mode, setMode] = useState<'month' | 'custom'>('month');
  const [ym, setYm] = useState({ y: thisYear, m: thisMonth });
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const [period, setPeriod] = useState<{ from: string; to: string } | null>(monthRange(thisYear, thisMonth));
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  // Custom dates: what is wrong with each date, shown in amber under it (cleared when the date is changed).
  const [dateWarn, setDateWarn] = useState<{ from?: string; to?: string }>({});
  const [peso, setPeso] = useState<any>(null);
  const [signers, setSigners] = useState<Signers>(NO_SIGNERS);
  const [pesoDownloading, setPesoDownloading] = useState<'' | 'xlsx' | 'pdf'>('');
  // Reports to put in the download (all four at the start).
  const [parts, setParts] = useState<ReportPart[]>(REPORT_PARTS.map((p) => p.key));
  const requestId = useRef(0);

  useEffect(() => {
    AsyncStorage.getItem(SIGNERS_KEY).then((raw) => {
      if (!raw) return;
      try {
        const v = JSON.parse(raw);
        setSigners({
          prepared: { name: String(v?.prepared?.name || ''), position: String(v?.prepared?.position || '') },
          noted: { name: String(v?.noted?.name || ''), position: String(v?.noted?.position || '') },
        });
      } catch { /* ignore a damaged copy */ }
    }).catch(() => {});
  }, []);
  const setSigner = (who: 'prepared' | 'noted', field: 'name' | 'position', value: string) => {
    setSigners((cur) => {
      const next = { ...cur, [who]: { ...cur[who], [field]: value.slice(0, 80) } };
      AsyncStorage.setItem(SIGNERS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const load = useCallback(async (p: { from: string; to: string } | null) => {
    const id = ++requestId.current;
    if (!p) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin/reports/peso', { params: p });
      if (id === requestId.current) setPeso(res.data);
    } catch (err) {
      if (id === requestId.current) { setPeso(null); setError(getApiError(err)); }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  // Loads when the screen opens, when coming back to it, and whenever the chosen period changes.
  useFocusEffect(useCallback(() => { load(period); }, [load, period]));
  const show = (p: { from: string; to: string }) => {
    if (period && p.from === period.from && p.to === period.to) load(p); // same period: load again
    else setPeriod(p);
  };

  const isCurrentMonth = ym.y === thisYear && ym.m === thisMonth;
  const stepMonth = (delta: number) => {
    const d = new Date(Date.UTC(ym.y, ym.m + delta, 1));
    const next = { y: d.getUTCFullYear(), m: d.getUTCMonth() };
    setYm(next);
    show(monthRange(next.y, next.m));
  };
  const chooseMode = (next: 'month' | 'custom') => {
    if (next === mode) return;
    setMode(next);
    setDateWarn({});
    if (next === 'month') {
      show(monthRange(ym.y, ym.m));
    } else {
      // Start the custom dates from the month shown, so the numbers stay until the dates are changed.
      const r = monthRange(ym.y, ym.m);
      setFromText(`${r.from.slice(5, 7)}/${r.from.slice(8)}/${r.from.slice(0, 4)}`);
      setToText(`${r.to.slice(5, 7)}/${r.to.slice(8)}/${r.to.slice(0, 4)}`);
    }
  };
  const showCustom = () => {
    const from = mdyToIso(fromText);
    const to = mdyToIso(toText);
    const dayMs = 24 * 60 * 60 * 1000;
    const warn: { from?: string; to?: string } = {};
    if (!from) warn.from = fromText ? 'Not a real date. Use mm/dd/yyyy.' : 'Enter the start date (mm/dd/yyyy).';
    if (!to) warn.to = toText ? 'Not a real date. Use mm/dd/yyyy.' : 'Enter the end date (mm/dd/yyyy).';
    if (from && to && to < from) warn.to = 'Must be on or after the From date.';
    else if (from && to && (Date.parse(to) - Date.parse(from)) / dayMs + 1 > 366) warn.to = 'The period can be at most 366 days.';
    setDateWarn(warn);
    if (warn.from || warn.to || !from || !to) return;
    show({ from, to });
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await load(period);
    setRefreshing(false);
  };

  // An older server has no Job Vacancies Solicited report, so it is not offered there.
  const partChoices = REPORT_PARTS.filter((p) => p.key !== 'vacancies' || !!peso?.vacancies);
  const chosenParts = partChoices.filter((p) => parts.includes(p.key)).map((p) => p.key);
  const togglePart = (key: ReportPart) => setParts((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]));

  const downloadPeso = async (format: 'xlsx' | 'pdf') => {
    if (!peso || pesoDownloading || !chosenParts.length) return;
    setPesoDownloading(format);
    const trim = (v: string) => v.trim();
    const body = {
      prepared: { name: trim(signers.prepared.name), position: trim(signers.prepared.position) },
      noted: { name: trim(signers.noted.name), position: trim(signers.noted.position) },
    };
    // All ticked: no list is sent, so the file is the same as before this choice existed.
    const only = chosenParts.length < partChoices.length ? `&parts=${chosenParts.join(',')}` : '';
    const problem = await downloadPdf(`/admin/reports/peso/link?from=${peso.period.from}&to=${peso.period.to}&format=${format}${only}`, body);
    setPesoDownloading('');
    if (problem) Alert.alert('Could not download the report', problem);
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, wide && webHeader.header]}>
        {/* On the wide website this page is in the side menu, so no back link. */}
        {!wide && <BackLink testID="back-home" label="Home" onPress={() => router.navigate('/(admin)/dashboard')} />}
        <Text style={[styles.kicker, wide && webHeader.hidden]}>PESO-Link MisOr</Text>
        <Text style={[styles.headerTitle, wide && webHeader.title]}>Reports</Text>
        <Text style={[styles.headerSub, wide && webHeader.sub]}>PESO&apos;s monthly reports as Excel or PDF</Text>
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
        testID="reports-screen"
      >
        <Text style={styles.sectionTitle}>Period</Text>
        <Card style={styles.periodCard}>
          <View style={styles.modeRow}>
            <Chip testID="period-month" label="Month" active={mode === 'month'} onPress={() => chooseMode('month')} />
            <Chip testID="period-custom" label="Custom dates" active={mode === 'custom'} onPress={() => chooseMode('custom')} />
          </View>
          {mode === 'month' ? (
            <View style={styles.monthRow}>
              <TouchableOpacity testID="month-prev" onPress={() => stepMonth(-1)} style={styles.monthBtn} accessibilityLabel="Previous month">
                <Ionicons name="chevron-back" size={22} color={Colors.primary} />
              </TouchableOpacity>
              <Text testID="month-label" style={styles.monthLabel}>{`${MONTHS[ym.m]} ${ym.y}`}</Text>
              <TouchableOpacity
                testID="month-next"
                onPress={() => stepMonth(1)}
                disabled={isCurrentMonth}
                style={[styles.monthBtn, isCurrentMonth && styles.monthBtnOff]}
                accessibilityLabel="Next month"
              >
                <Ionicons name="chevron-forward" size={22} color={isCurrentMonth ? Colors.grayLight : Colors.primary} />
              </TouchableOpacity>
            </View>
          ) : (
            <View>
              <View style={styles.dateRow}>
                <View style={styles.dateCol}>
                  <Input testID="date-from" label="From" value={fromText} onChangeText={(t) => { setFromText(maskMdy(t)); setDateWarn((w) => ({ ...w, from: undefined })); }} placeholder="mm/dd/yyyy" keyboardType="number-pad" warning={dateWarn.from} warningPrefix="" />
                </View>
                <View style={styles.dateCol}>
                  <Input testID="date-to" label="To" value={toText} onChangeText={(t) => { setToText(maskMdy(t)); setDateWarn((w) => ({ ...w, to: undefined })); }} placeholder="mm/dd/yyyy" keyboardType="number-pad" warning={dateWarn.to} warningPrefix="" />
                </View>
              </View>
              <Button testID="show-custom" title="Show Report" variant="secondary" onPress={showCustom} />
            </View>
          )}
        </Card>

        {loading && !peso && <ActivityIndicator style={{ marginTop: Spacing.lg }} color={Colors.primary} />}
        {!!error && (
          <Card style={styles.errorCard} testID="report-error">
            <Text style={styles.errorText}>{error}</Text>
            {mode === 'month' && <Button title="Try Again" variant="secondary" onPress={() => load(period)} style={{ marginTop: Spacing.sm }} />}
          </Card>
        )}

        {!!peso && (
          <View style={loading ? styles.stale : undefined}>
            <Text style={styles.periodText} testID="report-period">{peso.period.label}</Text>

            <Text style={styles.sectionTitle}>PESO Reports</Text>
            <Card style={styles.tableCard} testID="report-peso">
              <Row testID="peso-row-list" label="Job Applicants Registered and Referred"
                total={peso.registered_referred.rows.length}
                note={`${plural(peso.registered_referred.summary.registered.total, 'registered', 'registered')} (PESO-Verified), ${plural(peso.registered_referred.summary.referred.total, 'referral', 'referrals')}`} />
              <Row testID="peso-row-placed" label="Job Applicants Placed" total={peso.placed.summary.total}
                note={`${plural(peso.placed.summary.total, 'job seeker', 'job seekers')} hired`} />
              {/* Shown when the server makes this report (an older server does not send it) */}
              {!!peso.vacancies && (
                <Row testID="peso-row-vacancies" label="Job Vacancies Solicited" total={peso.vacancies.total}
                  note={`${num(peso.vacancies.local.total)} local, ${num(peso.vacancies.overseas.total)} overseas`} />
              )}
              <Row testID="peso-row-lmi" label="Labor Market Information (LMI)" total={peso.lmi.vacancies_solicited.total}
                note={peso.vacancies
                  ? `${plural(peso.lmi.vacancies_solicited.total, 'job vacancy', 'job vacancies')}, ${num(peso.lmi.registered.total)} registered, ${num(peso.lmi.placed)} placed`
                  : `${plural(peso.lmi.vacancies_solicited.total, 'job vacancy', 'job vacancies')} solicited`} last />
            </Card>

            <Text style={styles.sectionTitle}>Signatures on the reports</Text>
            <Card style={styles.periodCard} testID="report-signers">
              <Text style={styles.signerHead}>Prepared by</Text>
              <View style={styles.dateRow}>
                <View style={styles.dateCol}>
                  <Input testID="prepared-name" label="Name" value={signers.prepared.name} onChangeText={(t) => setSigner('prepared', 'name', t)} placeholder="Full name" autoCapitalize="words" />
                </View>
                <View style={styles.dateCol}>
                  <Input testID="prepared-position" label="Position" value={signers.prepared.position} onChangeText={(t) => setSigner('prepared', 'position', t)} placeholder="Position" autoCapitalize="words" />
                </View>
              </View>
              <Text style={styles.signerHead}>Noted by</Text>
              <View style={styles.dateRow}>
                <View style={styles.dateCol}>
                  <Input testID="noted-name" label="Name" value={signers.noted.name} onChangeText={(t) => setSigner('noted', 'name', t)} placeholder="Full name" autoCapitalize="words" />
                </View>
                <View style={styles.dateCol}>
                  <Input testID="noted-position" label="Position" value={signers.noted.position} onChangeText={(t) => setSigner('noted', 'position', t)} placeholder="Position" autoCapitalize="words" />
                </View>
              </View>
            </Card>
            <Text style={styles.sectionTitle}>Reports to download</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} testID="report-parts">
              {partChoices.map((p) => {
                const on = parts.includes(p.key);
                return (
                  <Chip key={p.key} testID={`part-${p.key}`} label={on ? `\u2713 ${p.label}` : p.label} active={on}
                    onPress={() => togglePart(p.key)} />
                );
              })}
            </ScrollView>
            {!chosenParts.length && (
              <Text testID="report-parts-none" style={styles.partsNone}>Pick at least one report.</Text>
            )}
            <View style={styles.pesoButtons}>
              <Button testID="peso-download-xlsx" title="Download Excel" onPress={() => downloadPeso('xlsx')}
                loading={pesoDownloading === 'xlsx'} disabled={loading || !!pesoDownloading || !chosenParts.length} style={styles.pesoButton} />
              <Button testID="peso-download-pdf" title="Download PDF" variant="secondary" onPress={() => downloadPeso('pdf')}
                loading={pesoDownloading === 'pdf'} disabled={loading || !!pesoDownloading || !chosenParts.length} style={styles.pesoButton} />
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

// One report: its name, the main number at the right edge, and a short line under it.
function Row({
  label, total, note, last, testID,
}: { label: string; total: any; note?: string; last?: boolean; testID?: string }) {
  return (
    <View testID={testID} style={[styles.row, last && styles.rowLast]}>
      <View style={styles.rowMain}>
        <Text style={[styles.rowLabel, styles.labelCol]}>{label}</Text>
        <Text style={[styles.rowNum, styles.numCol]}>{num(total)}</Text>
      </View>
      {!!note && <Text style={styles.rowNote}>{note}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.lightBg },
  header: {
    backgroundColor: Colors.primaryDark,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  kicker: { color: Colors.cardHighlight, fontSize: FontSize.xs, fontWeight: '900' },
  headerTitle: { color: Colors.white, fontSize: FontSize.xl, fontWeight: '900', marginTop: 4 },
  headerSub: { color: Colors.cardHighlight, fontSize: FontSize.sm, marginTop: 4 },
  content: { padding: Spacing.md, paddingBottom: Spacing.xl },
  sectionTitle: {
    fontSize: FontSize.xs, fontWeight: '900', color: Colors.gray, textTransform: 'uppercase',
    letterSpacing: 0.8, marginTop: Spacing.sm, marginBottom: Spacing.sm,
  },
  periodCard: { borderRadius: Radius.lg },
  modeRow: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.sm },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthBtn: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.cardHighlight,
  },
  monthBtnOff: { backgroundColor: Colors.muted },
  monthLabel: { fontSize: FontSize.lg, fontWeight: '900', color: Colors.textDark },
  dateRow: { flexDirection: 'row', gap: Spacing.sm },
  dateCol: { flex: 1 },
  errorCard: { marginTop: Spacing.md, borderRadius: Radius.lg },
  errorText: { color: Colors.textDark, fontSize: FontSize.sm },
  stale: { opacity: 0.5 },
  periodText: { fontSize: FontSize.lg, fontWeight: '900', color: Colors.textDark, marginTop: Spacing.md },
  tableCard: { borderRadius: Radius.lg, paddingVertical: 4 },
  labelCol: { flex: 1 },
  numCol: { width: 58, textAlign: 'right' },
  row: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.borderSoft },
  rowLast: { borderBottomWidth: 0 },
  rowMain: { flexDirection: 'row', alignItems: 'center' },
  rowLabel: { fontSize: FontSize.sm, fontWeight: '800', color: Colors.textDark },
  rowNum: { fontSize: FontSize.md, fontWeight: '900', color: Colors.primaryDark, fontVariant: ['tabular-nums'] },
  rowNote: { fontSize: FontSize.xs, color: Colors.gray, marginTop: 3, lineHeight: 16 },
  signerHead: { fontSize: FontSize.sm, fontWeight: '800', color: Colors.textDark, marginBottom: 4 },
  partsNone: { color: StatusColors.needs_revision.text, fontSize: FontSize.xs, fontWeight: '700', marginTop: 2 },
  pesoButtons: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md },
  pesoButton: { flex: 1 },
});
