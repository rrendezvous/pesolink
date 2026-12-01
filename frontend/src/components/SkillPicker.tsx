// ============================================================
// Skill picker (panel revision, Dec 2026: "organize the skills")
// The same 67 catalog skills, organized: a search box, a "Selected" row (tap a skill to remove it), and
// each field (category) opens and closes. The field is the main item and its skills are listed under it.
// Every field starts closed and shows how many of its skills are selected; NSRP Section VIII-related comes first.
// Section VIII (final defense revision, Dec 2026): skills that come from ticked NSRP Section VIII boxes are
// shown in the Selected row as "from Section VIII" (removed by unticking the box in the form), and the
// "NSRP Section VIII-related skills" field can be hidden so the same skills are not asked twice.
// ============================================================
import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Chip } from './ui';
import { Colors, Spacing, FontSize, Radius } from '../constants/theme';
import { orderSkillCategories, SECTION8_TO_SKILL } from '../utils/skills';

export type PickerSkill = { id: number; skill_name: string; category?: string | null };

const SECTION8_BOX_FOR_SKILL: Record<string, string> = Object.fromEntries(
  Object.entries(SECTION8_TO_SKILL).map(([box, skill]) => [skill, box]),
);

export function SkillPicker({
  skills, selected, onToggle, testIDPrefix = 'skill', fromSection8, hideCategory,
}: {
  skills: PickerSkill[];
  selected: Set<number>;
  onToggle: (id: number) => void;
  testIDPrefix?: string;
  /** Skill id -> the ticked NSRP Section VIII box it comes from. */
  fromSection8?: Map<number, string>;
  /** A field not shown (its skills come from Section VIII instead). Skills picked earlier still show in Selected. */
  hideCategory?: string;
}) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  const byCategory = useMemo(() => {
    const map: Record<string, PickerSkill[]> = {};
    for (const sk of skills) {
      const cat = sk.category || 'Other';
      if (cat === hideCategory) continue;
      (map[cat] = map[cat] || []).push(sk);
    }
    return map;
  }, [skills, hideCategory]);
  const categories = orderSkillCategories(Object.keys(byCategory));
  const q = search.trim().toLowerCase();
  const viaSection8 = fromSection8 || new Map<number, string>();
  const chosen = skills.filter((s) => selected.has(s.id) || viaSection8.has(s.id));
  const explainSection8 = (box: string, skill: string) => Alert.alert(
    'From NSRP Section VIII',
    `${skill} counts for job matching because "${box}" is ticked in NSRP Section VIII. To remove it, untick "${box}" in Section VIII above.`,
  );
  const toggleOpen = (cat: string) => setOpen((cur) => {
    const next = new Set(cur);
    if (next.has(cat)) next.delete(cat); else next.add(cat);
    return next;
  });

  return (
    <View>
      <View style={styles.searchRow}>
        <Ionicons name="search" size={18} color={Colors.gray} />
        <TextInput
          testID={`${testIDPrefix}-search`}
          value={search}
          onChangeText={setSearch}
          placeholder="Search skills"
          placeholderTextColor={Colors.grayLight}
          style={styles.searchInput}
          autoCapitalize="none"
        />
        {!!search && (
          <TouchableOpacity testID={`${testIDPrefix}-search-clear`} onPress={() => setSearch('')} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={Colors.gray} />
          </TouchableOpacity>
        )}
      </View>

      <Text style={styles.selectedTitle}>{`Selected (${chosen.length})`}</Text>
      {chosen.length === 0 ? (
        <Text style={styles.empty}>No skills selected yet.</Text>
      ) : (
        <View style={styles.wrap}>
          {chosen.map((sk) => (viaSection8.has(sk.id) ? (
            <TouchableOpacity
              key={sk.id}
              testID={`${testIDPrefix}-section8-${sk.id}`}
              onPress={() => explainSection8(viaSection8.get(sk.id)!, sk.skill_name)}
              style={styles.section8Chip}
              accessibilityRole="button"
              accessibilityLabel={`${sk.skill_name}, from NSRP Section VIII`}
            >
              <Text style={styles.section8ChipText}>{sk.skill_name}</Text>
              <Text style={styles.section8ChipNote}>Section VIII</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              key={sk.id}
              testID={`${testIDPrefix}-selected-${sk.id}`}
              onPress={() => onToggle(sk.id)}
              style={styles.selectedChip}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${sk.skill_name}`}
            >
              <Text style={styles.selectedChipText}>{sk.skill_name}</Text>
              <Ionicons name="close" size={14} color={Colors.white} />
            </TouchableOpacity>
          )))}
        </View>
      )}

      {q ? (
        // While searching, every matching skill is shown (fields are not collapsed).
        (() => {
          const matches = skills.filter((s) => s.skill_name.toLowerCase().includes(q));
          const hits = matches.filter((s) => (s.category || 'Other') !== hideCategory);
          // A skill that now comes from Section VIII: say which box to tick instead of showing it twice.
          const viaForm = matches.filter((s) => (s.category || 'Other') === hideCategory && SECTION8_BOX_FOR_SKILL[s.skill_name]);
          return (
            <View style={{ marginTop: Spacing.sm }}>
              {viaForm.map((sk) => (
                <Text key={sk.id} testID={`${testIDPrefix}-search-section8-${sk.id}`} style={styles.empty}>
                  {`${sk.skill_name}: tick "${SECTION8_BOX_FOR_SKILL[sk.skill_name]}" in NSRP Section VIII above.`}
                </Text>
              ))}
              {hits.length > 0 ? (
                <View style={styles.wrap}>
                  {hits.map((sk) => (
                    <Chip key={sk.id} testID={`${testIDPrefix}-${sk.id}`} label={sk.skill_name} active={selected.has(sk.id)} onPress={() => onToggle(sk.id)} />
                  ))}
                </View>
              ) : viaForm.length === 0 && (
                <Text testID={`${testIDPrefix}-search-none`} style={styles.empty}>{`No skill matches "${search.trim()}".`}</Text>
              )}
            </View>
          );
        })()
      ) : (
        categories.map((cat) => {
          const list = byCategory[cat];
          const count = list.filter((s) => selected.has(s.id)).length;
          const isOpen = open.has(cat);
          return (
            <View key={cat} style={styles.group}>
              <TouchableOpacity
                testID={`${testIDPrefix}-cat-${cat}`}
                onPress={() => toggleOpen(cat)}
                style={styles.groupHead}
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
              >
                <Ionicons name={isOpen ? 'chevron-down' : 'chevron-forward'} size={16} color={Colors.primary} />
                <Text style={styles.groupTitle}>{cat}</Text>
                <Text style={[styles.groupCount, count > 0 && styles.groupCountOn]}>
                  {`${count} of ${list.length} selected`}
                </Text>
              </TouchableOpacity>
              {isOpen && (
                <View style={styles.wrap}>
                  {list.map((sk) => (
                    <Chip key={sk.id} testID={`${testIDPrefix}-${sk.id}`} label={sk.skill_name} active={selected.has(sk.id)} onPress={() => onToggle(sk.id)} />
                  ))}
                </View>
              )}
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: Colors.borderSoft,
    borderRadius: Radius.sm, paddingHorizontal: 12, backgroundColor: Colors.white, marginTop: Spacing.sm,
  },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: FontSize.md, color: Colors.textDark },
  selectedTitle: { fontSize: FontSize.xs, fontWeight: '900', color: Colors.gray, textTransform: 'uppercase', marginTop: Spacing.md, marginBottom: 6 },
  empty: { fontSize: FontSize.sm, color: Colors.gray },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  selectedChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Colors.primary,
    borderRadius: Radius.pill, paddingHorizontal: 12, paddingVertical: 7, marginRight: 6, marginBottom: 6,
  },
  selectedChipText: { color: Colors.white, fontSize: FontSize.sm, fontWeight: '700' },
  section8Chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: Colors.primary, backgroundColor: Colors.white,
    borderRadius: Radius.pill, paddingHorizontal: 12, paddingVertical: 6, marginRight: 6, marginBottom: 6,
  },
  section8ChipText: { color: Colors.primary, fontSize: FontSize.sm, fontWeight: '700' },
  section8ChipNote: { color: Colors.gray, fontSize: FontSize.xs, fontWeight: '700' },
  group: { borderTopWidth: 1, borderTopColor: Colors.borderSoft, marginTop: Spacing.sm, paddingTop: Spacing.xs },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  groupTitle: { flex: 1, fontSize: FontSize.sm, fontWeight: '800', color: Colors.textDark },
  groupCount: { fontSize: FontSize.xs, color: Colors.gray, fontWeight: '700' },
  groupCountOn: { color: Colors.primary },
});
