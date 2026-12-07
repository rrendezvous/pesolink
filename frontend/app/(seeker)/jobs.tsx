// ============================================================
// Job Browse + Search/Filter (combined)
// ============================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, RefreshControl, FlatList, ScrollView,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Input, EmptyState, Chip } from '../../src/components/ui';
import { api, getApiError } from '../../src/api/client';
import { preferredPlacesFromNsrp, sortByPreferred, matchesPreferred } from '../../src/utils/locations';
import { Colors, Spacing, FontSize, Radius, Shadow } from '../../src/constants/theme';

const JOB_TYPES = ['full-time', 'part-time', 'contract', 'temporary'];

// "full-time" -> "Full-Time", the same casing the job cards use.
const typeLabel = (t: string) => t.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('-');

// Cities and municipalities of Misamis Oriental (plus Cagayan de Oro) for quick location filtering.
const MISOR_LOCATIONS = [
  'Cagayan de Oro', 'Gingoog', 'El Salvador', 'Opol', 'Tagoloan', 'Villanueva', 'Jasaan',
  'Balingasag', 'Claveria', 'Laguindingan', 'Alubijid', 'Initao', 'Manticao', 'Naawan',
  'Lugait', 'Libertad', 'Gitagum', 'Balingoan', 'Talisayan', 'Medina', 'Magsaysay',
  'Kinoguitan', 'Sugbongcogon', 'Binuangan', 'Lagonglong', 'Salay',
];

export default function JobBrowse() {
  const router = useRouter();
  const [jobs, setJobs] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [refreshing, setRefreshing] = useState(false);
  // Typed text is sent only after the user pauses, so the list doesn't reload on every letter.
  const [query, setQuery] = useState({ search: '', location: '' });
  const requestId = useRef(0);
  // Sort choices (panel revisions, Dec 2026). The server list is newest first; nothing is hidden.
  //  - skills: more matched skills first (same matched count as the job details screen); ties stay newest first
  //  - location: jobs in the job seeker's preferred work locations (NSRP Section II) first
  //  - both on: preferred locations first, then more matched skills, then newest (a fixed order; no score is computed)
  // "Skill matches" and "My locations" switch on and off; "Newest" switches both off.
  const [sortBySkills, setSortBySkills] = useState(false);
  const [sortByLocation, setSortByLocation] = useState(false);
  const sortNewest = !sortBySkills && !sortByLocation;
  const [preferredPlaces, setPreferredPlaces] = useState<string[]>([]);

  useEffect(() => {
    const t = setTimeout(() => {
      const next = { search: search.trim(), location: locationFilter.trim() };
      setQuery((q) => (q.search === next.search && q.location === next.location ? q : next));
    }, 350);
    return () => clearTimeout(t);
  }, [search, locationFilter]);

  // Chip taps apply at once; only typing waits for a pause.
  const pickLocation = (loc: string) => {
    setLocationFilter(loc);
    setQuery((q) => (q.location === loc ? q : { ...q, location: loc }));
  };

  const load = async () => {
    // Only the newest request may update the list; an older, slower reply is ignored.
    const id = ++requestId.current;
    try {
      const params: any = {};
      if (query.search) params.search = query.search;
      if (typeFilter) params.job_type = typeFilter;
      if (query.location) params.location = query.location;
      const res = await api.get('/jobs', { params });
      if (id === requestId.current) setJobs(res.data.jobs || []);
    } catch (err) {
      console.warn(getApiError(err));
    }
  };

  useFocusEffect(useCallback(() => { load(); }, [query, typeFilter]));
  // The preferred locations may change in Profile, so they are read again each time this tab opens.
  useFocusEffect(useCallback(() => {
    api.get('/job-seeker/profile')
      .then((res) => setPreferredPlaces(preferredPlacesFromNsrp(res.data?.profile?.nsrp_full_data)))
      .catch(() => setPreferredPlaces([]));
  }, []));
  // Array.prototype.sort is stable, so jobs with the same count keep the newest-first order; the location step then
  // keeps that order inside each group (preferred locations first).
  const bySkills = sortBySkills
    ? [...jobs].sort((a: any, b: any) => (Number(b.matched_count) || 0) - (Number(a.matched_count) || 0))
    : jobs;
  const shownJobs = sortByLocation ? sortByPreferred(bySkills, (j: any) => [j.location || ''], preferredPlaces) : bySkills;
  const locationSortWorks = sortByLocation && preferredPlaces.length > 0;

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <View style={styles.container} testID="job-browse">
      <View style={styles.header}>
        <Text style={styles.kicker}>PESO-Link MisOr</Text>
        <Text style={styles.headerTitle}>Jobs</Text>
      </View>

      <FlatList
        data={shownJobs}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
        ListHeaderComponent={
          <View style={styles.filterCard}>
            <Input
              testID="job-search"
              value={search}
              onChangeText={setSearch}
              placeholder="Search job title, company, or keyword"
            />
            <Text style={styles.filterLabel}>Job Type</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Chip testID="filter-all" label="All Types" active={!typeFilter} onPress={() => setTypeFilter('')} />
              {JOB_TYPES.map((t) => (
                <Chip key={t} testID={`filter-${t}`} label={typeLabel(t)} active={typeFilter === t} onPress={() => setTypeFilter(t)} />
              ))}
            </ScrollView>
            <Text style={styles.filterLabel}>Location</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Chip testID="loc-any" label="Any Location" active={!locationFilter} onPress={() => pickLocation('')} />
              {MISOR_LOCATIONS.map((loc) => (
                <Chip
                  key={loc}
                  testID={`loc-${loc}`}
                  label={loc}
                  active={locationFilter === loc}
                  onPress={() => pickLocation(locationFilter === loc ? '' : loc)}
                />
              ))}
            </ScrollView>
            <Input
              testID="location-filter"
              value={locationFilter}
              onChangeText={setLocationFilter}
              placeholder="Or type a location / barangay"
            />
            <Text style={styles.filterLabel}>Sort</Text>
            {/* One scrolling row, like Job Type and Location above. */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Chip testID="sort-newest" label="Newest" active={sortNewest} onPress={() => { setSortBySkills(false); setSortByLocation(false); }} />
              <Chip testID="sort-preferred-location" label="My locations" active={sortByLocation} onPress={() => setSortByLocation((v) => !v)} />
              <Chip testID="sort-skills" label="Skill matches" active={sortBySkills} onPress={() => setSortBySkills((v) => !v)} />
            </ScrollView>
            {sortBySkills && !locationSortWorks && (
              <Text testID="sort-skills-hint" style={styles.sortHint}>Jobs where more of the required skills match your profile skills are shown first.</Text>
            )}
            {locationSortWorks && !sortBySkills && (
              <Text testID="sort-location-hint" style={styles.sortHint}>Jobs in your preferred work locations are shown first.</Text>
            )}
            {locationSortWorks && sortBySkills && (
              <Text testID="sort-both-hint" style={styles.sortHint}>Jobs in your preferred work locations first, then by matched skills. No job is hidden.</Text>
            )}
            {sortByLocation && preferredPlaces.length === 0 && (
              <Text testID="sort-no-preferred" style={styles.sortNote}>Add your preferred work locations in Profile (NSRP Section II) to sort by My locations.</Text>
            )}
            <Text style={styles.resultCount}>
              {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'} found
            </Text>
          </View>
        }
        ListEmptyComponent={<EmptyState message="No jobs found. Try a different search or filter." />}
        renderItem={({ item }) => (
          <TouchableOpacity onPress={() => router.push(`/(seeker)/job/${item.id}?from=jobs`)} testID={`job-${item.id}`} activeOpacity={0.85} style={styles.jobCard}>
            <View style={styles.companyMark}>
              <Text style={styles.companyMarkText}>{(item.company_name || 'P').charAt(0).toUpperCase()}</Text>
            </View>
            <View style={styles.jobBody}>
              <Text style={styles.jobTitle}>{item.job_title}</Text>
              <Text style={styles.jobCompany}>{item.company_name}</Text>
              <View style={styles.metaRow}>
                <MetaPill label={item.job_type} />
                {item.location && <MetaPill label={item.location} />}
                {sortByLocation && !!item.location && matchesPreferred(item.location, preferredPlaces) && <MetaPill label="Preferred location" />}
                {sortBySkills && Number(item.total_required_skills) > 0 && (
                  <MetaPill label={`${Number(item.matched_count) || 0}/${item.total_required_skills} skills matched`} />
                )}
              </View>
              <Text style={styles.jobDesc} numberOfLines={2}>{item.job_description}</Text>
            </View>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

function MetaPill({ label }: { label: string }) {
  return (
    <View style={styles.metaPill}>
      <Text style={styles.metaPillText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sortHint: { fontSize: FontSize.xs, color: Colors.gray, marginTop: 4 },
  sortNote: { fontSize: FontSize.xs, color: '#92400E', fontWeight: '700', marginTop: 4 },
  container: { flex: 1, backgroundColor: Colors.lightBg },
  header: {
    backgroundColor: Colors.primaryDark,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  kicker: { color: Colors.cardHighlight, fontSize: FontSize.xs, fontWeight: '900' },
  headerTitle: { color: Colors.white, fontSize: FontSize.xl, fontWeight: '900', marginTop: 4 },
  filterCard: {
    backgroundColor: Colors.white,
    borderColor: Colors.borderSoft,
    borderWidth: 1,
    borderRadius: Radius.lg,
    marginBottom: Spacing.md,
    padding: Spacing.md,
    ...Shadow.card,
  },
  filterLabel: { fontSize: FontSize.xs, fontWeight: '900', color: Colors.primary, textTransform: 'uppercase', marginBottom: 6, marginTop: 4 },
  resultCount: { fontSize: FontSize.xs, fontWeight: '800', color: Colors.gray },
  listContent: { padding: Spacing.md, paddingBottom: Spacing.xl },
  jobCard: {
    flexDirection: 'row',
    backgroundColor: Colors.white,
    borderColor: Colors.borderSoft,
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    ...Shadow.card,
  },
  companyMark: {
    width: 60, height: 60, borderRadius: Radius.md,
    backgroundColor: Colors.cardHighlight,
    alignItems: 'center', justifyContent: 'center',
    marginRight: Spacing.md,
  },
  companyMarkText: { color: Colors.primary, fontSize: FontSize.xl, fontWeight: '900' },
  jobBody: { flex: 1 },
  jobTitle: { fontSize: FontSize.lg, fontWeight: '900', color: Colors.textDark },
  jobCompany: { fontSize: FontSize.sm, color: Colors.gray, fontWeight: '700', marginTop: 2 },
  metaRow: { flexDirection: 'row', marginTop: 10, flexWrap: 'wrap', gap: 6 },
  metaPill: {
    backgroundColor: Colors.muted,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  metaPillText: { color: Colors.textDark, fontSize: FontSize.xs, textTransform: 'capitalize', fontWeight: '700' },
  jobDesc: { color: Colors.gray, fontSize: FontSize.sm, marginTop: 10, lineHeight: 18 },
});
