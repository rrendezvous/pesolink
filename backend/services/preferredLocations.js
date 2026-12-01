'use strict';

// Preferred work locations from a job seeker's NSRP data (Section II), for sorting lists by location.
// Only these lists are given to other users (an employer's applicant list); never the whole NSRP form.
const text = (v) => String(v ?? '').trim();
const parse = (full) => {
  if (!full) return {};
  if (typeof full === 'string') { try { return JSON.parse(full) || {}; } catch { return {}; } }
  return full;
};
const listOf = (arr, legacy) => (Array.isArray(arr) && arr.some((v) => text(v))
  ? arr.map(text).filter(Boolean)
  : text(legacy).split('\n').map(text).filter(Boolean));

function preferredLocations(nsrpFullData) {
  const full = parse(nsrpFullData);
  return {
    preferred_work_location: text(full.preferred_work_location),
    preferred_local_locations: listOf(full.local_location_list, full.preferred_local_locations),
    preferred_overseas_locations: listOf(full.overseas_location_list, full.preferred_overseas_locations),
  };
}

module.exports = { preferredLocations };
