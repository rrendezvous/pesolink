// ============================================================
// Reports - PESO Admin (panel revision: report generation with PDF export)
// 1. PESO Reports: PESO Misamis Oriental's own monthly reports (Registered and Referred, Placed, LMI numbers),
//    downloaded as Excel (editable) or PDF, with the Prepared by / Noted by names typed here (remembered on
//    this device). Backend: services/pesoReports.js, pesoReportXlsx.js, pesoReportPdf.js.
// 2. DOLE SPRS summary (the earlier temporary format), with its own PDF.
// Opens from Home (Manage), like Employers and Job Posts.
// Counting rules: docs/REPORTS_COUNTING_RULES.md. Backend: routes/reports.js, services/sprsReport.js.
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
import { Colors, Spacing, FontSize, Radius } from '../../src/constants/theme';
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
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  // Custom dates: what is wrong with each date, shown in amber under it (cleared when the date is changed).
  const [dateWarn, setDateWarn] = useState<{ from?: string; to?: string }>({});
  const [downloading, setDownloading] = useState(false);
  const [peso, setPeso] = useState<any>(null);
  const [signers, setSigners] = useState<Signers>(NO_SIGNERS);
  const [pesoDownloading, setPesoDownloading] = useState<'' | 'xlsx' | 'pdf'>('');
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
      const [res, pesoRes] = await Promise.all([
        api.get('/admin/reports/sprs', { params: p }),
        api.get('/admin/reports/peso', { params: p }),
      ]);
      if (id === requestId.current) { setReport(res.data); setPeso(pesoRes.data); }
    } catch (err) {
      if (id === requestId.current) { setReport(null); setPeso(null); setError(getApiError(err)); }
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

  const download = async () => {
    if (!report) return;
    setDownloading(true);
    const problem = await downloadPdf(`/admin/reports/sprs/pdf-link?from=${report.period.from}&to=${report.period.to}`);
    setDownloading(false);
    if (problem) Alert.alert('Could not download the report', problem);
  };

  const downloadPeso = async (format: 'xlsx' | 'pdf') => {
    if (!report || pesoDownloading) return;
    setPesoDownloading(format);
    const trim = (v: string) => v.trim();
    const body = {
      prepared: { name: trim(signers.prepared.name), position: trim(signers.prepared.position) },
      noted: { name: trim(signers.noted.name), position: trim(signers.noted.position) },
    };
    const problem = await downloadPdf(`/admin/reports/peso/link?from=${report.period.from}&to=${report.period.to}&format=${format}`, body);
    setPesoDownloading('');
    if (problem) Alert.alert('Could not download the report', problem);
  };

  const pes = report?.public_employment_services;
  const act = report?.peso_link_activity;

  return (
    <View style={styles.container}>
      <View style={[styles.header, wide && webHeader.header]}>
        {/* On the wide website this page is in the side menu, so no back link. */}
        {!wide && <BackLink testID="back-home" label="Home" onPress={() => router.navigate('/(admin)/dashboard')} />}
        <Text style={[styles.kicker, wide && webHeader.hidden]}>PESO-Link MisOr</Text>
        <Text style={[styles.headerTitle, wide && webHeader.title]}>Reports</Text>
        <Text style={[styles.headerSub, wide && webHeader.sub]}>PESO&apos;s monthly reports as Excel or PDF, and the DOLE SPRS summary</Text>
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

        {loading && !report && <ActivityIndicator style={{ marginTop: Spacing.lg }} color={Colors.primary} />}
        {!!error && (
          <Card style={styles.errorCard} testID="report-error">
            <Text style={styles.errorText}>{error}</Text>
            {mode === 'month' && <Button title="Try Again" variant="secondary" onPress={() => load(period)} style={{ marginTop: Spacing.sm }} />}
          </Card>
        )}

        {!!report && (
          <View style={loading ? styles.stale : undefined}>
            <Text style={styles.periodText} testID="report-period">{report.period.label}</Text>

            {!!peso && (
              <>
                <Text style={styles.sectionTitle}>PESO Reports</Text>
                <Card style={styles.tableCard} testID="report-peso">
                  <Text style={styles.pesoIntro}>
                    In PESO Misamis Oriental&apos;s own format. The Excel file can be edited before printing.
                  </Text>
                  <Row alone testID="peso-row-list" label="Job Applicants Registered and Referred"
                    total={peso.registered_referred.rows.length}
                    note={`${plural(peso.registered_referred.summary.registered.total, 'registered', 'registered')}, ${plural(peso.registered_referred.summary.referred.total, 'referred', 'referred')}`} />
                  <Row alone testID="peso-row-placed" label="Job Applicants Placed" total={peso.placed.summary.total}
                    note="Placed = Hired by the employer in PESO-Link" />
                  <Row alone testID="peso-row-lmi" label="Labor Market Information (LMI)" total={peso.lmi.vacancies_solicited.total}
                    note={`${plural(peso.lmi.vacancies_solicited.total, 'job vacancy', 'job vacancies')} solicited. Also has registered by sex and age group, and placed out of referred.`} last />
                </Card>
                <Text style={styles.notRecorded}>
                  Not recorded in PESO-Link: the Local / Overseas / Government split and TUPAD. The LMI written analysis and activities are left blank for PESO.
                </Text>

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
                  <Text style={styles.signerNote}>Remembered on this device. Leave blank to sign on a line instead.</Text>
                </Card>
                <View style={styles.pesoButtons}>
                  <Button testID="peso-download-xlsx" title="Download Excel" onPress={() => downloadPeso('xlsx')}
                    loading={pesoDownloading === 'xlsx'} disabled={loading || !!pesoDownloading} style={styles.pesoButton} />
                  <Button testID="peso-download-pdf" title="Download PDF" variant="secondary" onPress={() => downloadPeso('pdf')}
                    loading={pesoDownloading === 'pdf'} disabled={loading || !!pesoDownloading} style={styles.pesoButton} />
                </View>
              </>
            )}

            <Text style={[styles.sectionTitle, { marginTop: Spacing.lg }]}>DOLE SPRS Summary</Text>
            <Text style={styles.formatNote}>
              Based on DOLE&apos;s PESO Statistical Performance Reporting System (SPRS).
            </Text>
            <Text style={styles.sectionTitle}>Public Employment Services through PESO</Text>
            <Card style={styles.tableCard} testID="report-pes">
              <View style={styles.headRow}>
                <Text style={[styles.headCell, styles.labelCol]}>Indicator</Text>
                <Text style={[styles.headCell, styles.numCol]}>Total</Text>
                <Text style={[styles.headCell, styles.numCol]}>Female</Text>
              </View>
              <Row testID="row-vacancies" label="Job vacancies solicited" total={pes.job_vacancies_solicited.total}
                note={`From ${plural(pes.job_vacancies_solicited.job_posts, 'job post', 'job posts')} posted in this period`} />
              <Row testID="row-registered" label="Job applicants registered" total={pes.job_applicants_registered.total} female={pes.job_applicants_registered.female}
                note={`Job seeker accounts created in this period${pes.job_applicants_registered.sex_not_given
                  ? `. ${plural(pes.job_applicants_registered.sex_not_given, 'has', 'have')} not given their sex yet.` : ''}`} />
              <Row testID="row-referred" label="Job applicants referred" total={pes.job_applicants_referred.total} female={pes.job_applicants_referred.female}
                note={`${plural(pes.job_applicants_referred.referral_entries, 'referral', 'referrals')} in all (one job seeker can be referred to several jobs)`} />
              <Row testID="row-referred-placement" label="Referred for placement" total={pes.referred_for_placement.total} female={pes.referred_for_placement.female} sub />
              <Row testID="row-placed" label="Job applicants placed" total={pes.job_applicants_placed.total} female={pes.job_applicants_placed.female}
                note="Still Hired, with the Hired change in this period" />
              <Row testID="row-rate" label="Placement rate"
                total={pes.placement_rate === null ? '-' : `${pes.placement_rate.toFixed(1)}%`}
                note={pes.placement_rate === null
                  ? 'No referrals in this period'
                  : 'Placed / referred x 100. Placed and referred in one period may be different people, so it can be above 100%.'}
                last />
            </Card>
            <Text style={styles.notRecorded} testID="not-recorded">
              Not recorded in PESO-Link: referrals for training, and placements by sector (private, government, overseas).
            </Text>

            <Text style={styles.sectionTitle}>PESO-Link Activity</Text>
            <Card style={styles.tableCard} testID="report-activity">
              <Row alone testID="row-verified" label="NSRP profiles verified by PESO" total={act.nsrp_profiles_verified} note="Latest verification in this period" />
              <Row alone testID="row-scanned" label="NSRP form pages scanned" total={act.nsrp_pages_scanned}
                note={`${plural(act.nsrp_pages_confirmed, 'page', 'pages')} confirmed by the job seeker`} />
              <Row alone testID="row-employers" label="Active employers" total={act.active_employers} note="As of today" />
              <Row alone testID="row-jobs" label="Active job posts" total={act.active_job_posts} note="As of today" last />
            </Card>
            <Text style={styles.notRecorded}>
              Other SPRS programs (SPES, GIP, JobStart, LMI, Job Fairs and others) are handled by PESO outside PESO-Link.
            </Text>

            <Button testID="report-download" title="Download SPRS PDF" variant="secondary" onPress={download} loading={downloading} disabled={loading} style={{ marginTop: Spacing.md }} />
            <Text style={styles.generated}>{`Report made ${report.generated_at}. The PDF has lines for Prepared by and Certified correct by.`}</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

// One indicator. In the SPRS table the number sits under Total (and Female); `alone` (a card without the
// Total/Female columns) puts the single number at the right edge.
function Row({
  label, total, female, note, sub, last, alone, testID,
}: { label: string; total: any; female?: any; note?: string; sub?: boolean; last?: boolean; alone?: boolean; testID?: string }) {
  const value = typeof total === 'string' ? total : num(total);
  return (
    <View testID={testID} style={[styles.row, last && styles.rowLast]}>
      <View style={styles.rowMain}>
        <Text style={[styles.rowLabel, styles.labelCol, sub && styles.rowLabelSub]}>{label}</Text>
        <Text style={[styles.rowNum, styles.numCol]}>{value}</Text>
        {!alone && <Text style={[styles.rowNum, styles.numCol]}>{female === undefined ? '' : num(female)}</Text>}
      </View>
      {!!note && <Text style={[styles.rowNote, sub && styles.rowNoteSub]}>{note}</Text>}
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
  formatNote: { fontSize: FontSize.xs, color: Colors.gray, marginTop: 4, marginBottom: Spacing.sm, lineHeight: 17 },
  tableCard: { borderRadius: Radius.lg, paddingVertical: 4 },
  headRow: { flexDirection: 'row', paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: Colors.borderSoft },
  headCell: { fontSize: FontSize.xs, fontWeight: '900', color: Colors.gray, textTransform: 'uppercase' },
  labelCol: { flex: 1 },
  numCol: { width: 58, textAlign: 'right' },
  row: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.borderSoft },
  rowLast: { borderBottomWidth: 0 },
  rowMain: { flexDirection: 'row', alignItems: 'center' },
  rowLabel: { fontSize: FontSize.sm, fontWeight: '800', color: Colors.textDark },
  rowLabelSub: { fontWeight: '600', paddingLeft: Spacing.md, color: Colors.gray },
  rowNum: { fontSize: FontSize.md, fontWeight: '900', color: Colors.primaryDark, fontVariant: ['tabular-nums'] },
  rowNote: { fontSize: FontSize.xs, color: Colors.gray, marginTop: 3, lineHeight: 16 },
  rowNoteSub: { paddingLeft: Spacing.md },
  notRecorded: { fontSize: FontSize.xs, color: Colors.gray, marginTop: 6, marginBottom: Spacing.sm, lineHeight: 16 },
  pesoIntro: { fontSize: FontSize.xs, color: Colors.gray, lineHeight: 17, paddingTop: 6, paddingBottom: 4 },
  signerHead: { fontSize: FontSize.sm, fontWeight: '800', color: Colors.textDark, marginBottom: 4 },
  signerNote: { fontSize: FontSize.xs, color: Colors.gray, lineHeight: 16 },
  pesoButtons: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md },
  pesoButton: { flex: 1 },
  generated: { fontSize: FontSize.xs, color: Colors.gray, marginTop: Spacing.sm, textAlign: 'center', lineHeight: 16 },
});
