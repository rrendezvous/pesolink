// ============================================================
// Preferred Occupation picker (NSRP Form 1 Section II; panel revision, Dec 2026)
// A searchable list of the PSOC unit groups (src/constants/occupations.ts), plus "Others" with a
// "Please specify" box. Only the text is saved, as before (no database change):
//   - a title from the list is saved as that title
//   - "Others" saves what the job seeker types
//   - a saved answer that is not in the list (typed earlier, or read by the OCR Assistant) is shown as
//     Others with its text, never deleted or changed
// ============================================================
import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, Modal, FlatList } from 'react-native';
import { Input } from './ui';
import { Colors, Spacing, FontSize, Radius, StatusColors } from '../constants/theme';
import { OCCUPATIONS, Occupation } from '../constants/occupations';
import { TAP } from '../utils/webLayout';

type Shown = Occupation & { via: string };
// Typed search text goes into a RegExp: escape everything that is not a letter or digit.
const escapeRx = (v: string) => v.replace(/[^A-Z0-9]/g, '\\$&');

const fold = (v: string) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const TITLES = new Set(OCCUPATIONS.map((o) => fold(o.title)));
export const isListedOccupation = (v: string) => TITLES.has(fold(v));

export function OccupationPicker({
  label, value, onChange, testID, warning, taken = [], explainUnlisted = true,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  testID?: string;
  /** OCR review hint for this slot (shown in amber). */
  warning?: string;
  /** Titles already picked in the other slots (left out of the list so one is not picked twice). */
  taken?: string[];
  /** Show the "not in the list" note here (the form shows it once, under the first such answer). */
  explainUnlisted?: boolean;
}) {
  const current = String(value || '').trim();
  const listed = !!current && isListedOccupation(current);
  // "Others" is open when the saved answer is not in the list, or when the job seeker chose Others.
  const [othersChosen, setOthersChosen] = useState(false);
  const othersOpen = (!!current && !listed) || (othersChosen && !current) || (othersChosen && !listed);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const takenSet = useMemo(() => new Set(taken.map(fold).filter(Boolean)), [taken]);
  const q = fold(search);
  // Search the PSOC title and code, and the PSA's example job titles of each group (so "encoder" finds
  // DATA ENTRY CLERKS). Order: whole-word title matches, whole-word example matches, then partial matches
  // (so "nurse" lists NURSING PROFESSIONALS before NURSERY GROWERS). A group found through an example
  // shows which example matched.
  const shown = useMemo(() => {
    const words = q ? q.split(' ') : [];
    if (!words.length) return OCCUPATIONS.filter((o) => !takenSet.has(fold(o.title)) || fold(o.title) === fold(current)).map((o) => ({ ...o, via: '' }));
    const alt = (w: string) => (w.length > 4 && w.endsWith('S') ? [w, w.slice(0, -1)] : [w]);
    const part = (hay: string) => words.every((w) => alt(w).some((x) => hay.includes(x)));
    const whole = (hay: string) => words.every((w) => alt(w).some((x) => new RegExp(`(^|[^A-Z])${escapeRx(x)}(S|ES)?([^A-Z]|$)`).test(hay)));
    const ranked: { o: Shown; rank: number }[] = [];
    for (const o of OCCUPATIONS) {
      const t = fold(o.title);
      if (takenSet.has(t) && t !== fold(current)) continue;
      const hay = `${t} ${o.code}`;
      const exWhole = o.examples.find((e) => whole(fold(e)));
      const exPart = exWhole || o.examples.find((e) => part(fold(e)));
      let rank = -1;
      let via = '';
      const exExact = o.examples.find((e) => fold(e) === q);
      if (whole(hay)) rank = 0;
      else if (exExact) { rank = 0; via = exExact; }
      else if (exWhole) { rank = 1; via = exWhole; }
      else if (part(hay)) rank = 2;
      else if (exPart) { rank = 3; via = exPart; }
      if (rank >= 0) ranked.push({ o: { ...o, via }, rank });
    }
    return ranked.sort((x, y) => x.rank - y.rank).map((r) => r.o);
  }, [q, takenSet, current]);
  const close = () => { setOpen(false); setSearch(''); };
  const pick = (title: string) => { setOthersChosen(false); onChange(title); close(); };
  const chooseOthers = () => { setOthersChosen(true); if (listed) onChange(''); close(); };

  const boxText = listed ? current : othersOpen ? 'Others (please specify below)' : 'Select an occupation';
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity
        testID={testID}
        onPress={() => {
          // An answer not in the list (typed earlier or read from a scanned form) starts the search,
          // so the matching PSOC groups show at once (e.g. ELECTRICIAN -> BUILDING AND RELATED ELECTRICIANS).
          setSearch(current && !listed ? current : '');
          setOpen(true);
        }}
        accessibilityRole="button"
        style={[styles.pickerBox, !!warning && styles.pickerBoxWarn]}
      >
        <Text style={[styles.pickerText, !listed && !othersOpen && styles.pickerPlaceholder]}>{boxText}</Text>
        <Text style={styles.pickerChevron}>▾</Text>
      </TouchableOpacity>
      {othersOpen && (
        <View style={styles.otherBox}>
          <Input
            testID={testID ? `${testID}-other` : undefined}
            label="Please specify"
            value={listed ? '' : current}
            onChangeText={(t) => onChange(t.toUpperCase())}
            placeholder="Type the occupation"
            autoCapitalize="characters"
            warning={warning}
            warningPrefix="Check: "
          />
          {explainUnlisted && !warning && !!current && !listed && !othersChosen && (
            <Text testID={testID ? `${testID}-unlisted` : undefined} style={styles.hint}>
              {`Answers not in the occupation list are kept as Others. ${TAP} a box to pick from the list if one fits.`}
            </Text>
          )}
        </View>
      )}
      {!othersOpen && !!warning && (
        <Text testID={testID ? `${testID}-check` : undefined} style={styles.requiredNote}>{`Check: ${warning}`}</Text>
      )}
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select an occupation</Text>
            <Text style={styles.source}>From the Philippine Standard Occupational Classification (PSA)</Text>
            <TextInput
              testID={testID ? `${testID}-search` : undefined}
              value={search}
              onChangeText={setSearch}
              placeholder="Search, e.g. cashier, driver, nurse"
              placeholderTextColor={Colors.grayLight}
              autoCapitalize="characters"
              style={styles.searchBox}
            />
            <FlatList
              data={shown}
              keyExtractor={(o) => o.code}
              keyboardShouldPersistTaps="handled"
              style={styles.list}
              initialNumToRender={20}
              ListEmptyComponent={<Text testID={testID ? `${testID}-no-match` : undefined} style={styles.empty}>No occupation in the list matches. Use Others below to type it.</Text>}
              renderItem={({ item }) => (
                <TouchableOpacity
                  testID={testID ? `${testID}-option-${item.code}` : undefined}
                  onPress={() => pick(item.title)}
                  style={[styles.row, fold(item.title) === fold(current) && styles.rowActive]}
                >
                  <View style={styles.rowMain}>
                    <Text style={styles.rowText}>{item.title}</Text>
                    {!!item.via && <Text style={styles.rowVia}>{`Includes: ${item.via}`}</Text>}
                  </View>
                  <Text style={styles.rowCode}>{item.code}</Text>
                </TouchableOpacity>
              )}
            />
            <TouchableOpacity testID={testID ? `${testID}-others` : undefined} onPress={chooseOthers} style={styles.othersRow}>
              <Text style={styles.othersText}>Others (not in the list): type it yourself</Text>
            </TouchableOpacity>
            <View style={styles.modalActions}>
              {(!!current || othersOpen) && (
                <TouchableOpacity testID={testID ? `${testID}-clear` : undefined} onPress={() => { setOthersChosen(false); onChange(''); close(); }}>
                  <Text style={styles.modalLink}>Clear</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity testID={testID ? `${testID}-close` : undefined} onPress={close}>
                <Text style={styles.modalLink}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginBottom: Spacing.md },
  fieldLabel: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.textDark, marginBottom: 6 },
  pickerBox: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: Colors.white, borderWidth: 1, borderColor: Colors.borderSoft, borderRadius: Radius.sm,
    paddingHorizontal: 14, paddingVertical: 13, minHeight: 48,
  },
  pickerBoxWarn: { borderColor: StatusColors.needs_revision.border, borderWidth: 2 },
  pickerText: { fontSize: FontSize.md, color: Colors.textDark, flex: 1 },
  pickerPlaceholder: { color: Colors.grayLight },
  pickerChevron: { fontSize: FontSize.md, color: Colors.gray, marginLeft: 8 },
  otherBox: { marginTop: Spacing.sm, marginLeft: Spacing.md },
  hint: { fontSize: FontSize.xs, color: Colors.gray, marginTop: -8 },
  empty: { fontSize: FontSize.sm, color: Colors.gray, paddingVertical: 12, paddingHorizontal: 8 },
  requiredNote: { color: StatusColors.needs_revision.text, fontSize: FontSize.xs, fontWeight: '700', marginTop: 4 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: Spacing.lg },
  modalCard: { width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: Colors.white, borderRadius: Radius.md, padding: Spacing.md, maxHeight: '88%' },
  modalTitle: { fontSize: FontSize.md, fontWeight: '900', color: Colors.textDark },
  source: { fontSize: FontSize.xs, color: Colors.gray, marginBottom: Spacing.sm },
  searchBox: {
    borderWidth: 1, borderColor: Colors.borderSoft, borderRadius: Radius.sm, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: FontSize.md, color: Colors.textDark, marginBottom: Spacing.sm,
  },
  list: { maxHeight: 380 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 11, paddingHorizontal: 8,
    borderBottomWidth: 1, borderBottomColor: Colors.borderSoft,
  },
  rowActive: { backgroundColor: Colors.surface },
  rowMain: { flex: 1 },
  rowText: { fontSize: FontSize.sm, color: Colors.textDark },
  rowVia: { fontSize: FontSize.xs, color: Colors.gray, marginTop: 2 },
  rowCode: { fontSize: FontSize.xs, color: Colors.gray },
  othersRow: { paddingVertical: 12, paddingHorizontal: 8, borderTopWidth: 1, borderTopColor: Colors.border, marginTop: 4 },
  othersText: { fontSize: FontSize.sm, fontWeight: '800', color: Colors.primary },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.lg, marginTop: Spacing.sm },
  modalLink: { fontSize: FontSize.md, fontWeight: '800', color: Colors.primary },
});
