'use strict';

// ============================================================
// NSRP Form 1 Section VIII ticks count for skill matching (final defense revision, Dec 2026)
// A job seeker's skills for matching = the skills picked from the skills list (job_seeker_skills)
// + the skills that correspond to the boxes ticked in NSRP Section VIII "Other Skills Acquired Without
// Formal Training". Nothing new is saved: the Section VIII answers are read from the NSRP data each time.
// The matching rule itself is unchanged (a required skill counts as matched when the job seeker has it).
// All 17 boxes have a skill in the list (Painter/Artist added 2026-12-01). The "Others" text is free text, so it does not count.
// Same table in the app: frontend/src/utils/skills.ts (SECTION8_TO_SKILL).
// ============================================================
const { loadNsrpFullMany } = require('./nsrpStore');

const SECTION8_TO_SKILL = {
  'Auto Mechanic': 'Automotive Servicing',
  Beautician: 'Beauty Care',
  'Carpentry Work': 'Carpentry',
  'Computer Literate': 'Computer Literacy',
  'Domestic Chores': 'Domestic Work',
  Driver: 'Driving',
  Electrician: 'Electrical Wiring',
  Embroidery: 'Embroidery',
  Gardening: 'Gardening',
  Masonry: 'Masonry',
  'Painter/Artist': 'Painter/Artist',
  'Painting Jobs': 'Painting',
  Photography: 'Photography',
  Plumbing: 'Plumbing',
  'Sewing Dresses': 'Dressmaking',
  Stenography: 'Stenography',
  Tailoring: 'Tailoring',
};
// The 17 boxes on the form.
const SECTION8_ITEMS = [
  'Auto Mechanic', 'Beautician', 'Carpentry Work', 'Computer Literate', 'Domestic Chores', 'Driver',
  'Electrician', 'Embroidery', 'Gardening', 'Masonry', 'Painter/Artist', 'Painting Jobs',
  'Photography', 'Plumbing', 'Sewing Dresses', 'Stenography', 'Tailoring',
];

const parseFull = (v) => {
  if (!v) return {};
  if (typeof v === 'string') { try { return JSON.parse(v) || {}; } catch { return {}; } }
  return v;
};

// The ticked Section VIII boxes. Profiles saved before the checklist existed only have the summary text
// (other_skills_acquired); the box names are found in it the same way the app's form does.
function section8Ticks(nsrpFullData) {
  const full = parseFull(nsrpFullData);
  if (Array.isArray(full.other_skills_checked)) {
    const ticked = full.other_skills_checked.map((s) => String(s).trim().toLowerCase());
    return SECTION8_ITEMS.filter((item) => ticked.includes(item.toLowerCase()));
  }
  // Whole items of the summary only ("Driver" counts; "Others: screwdriver repair" and other free text do not).
  const items = String(full.other_skills_acquired || '').split(/\n|,|;/)
    .map((s) => s.trim().toLowerCase()).filter((s) => s && !s.startsWith('others:'));
  return SECTION8_ITEMS.filter((item) => items.includes(item.toLowerCase()));
}

/**
 * Skills used for matching, for each job seeker id: [{ id, skill_name, category, proficiency_level,
 * from_section8 }]. `from_section8` is true when the skill comes from a ticked Section VIII box.
 */
async function seekerSkillsForMatching(queryable, jobSeekerIds) {
  const ids = [...new Set((jobSeekerIds || []).filter(Boolean))];
  const result = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return result;

  const [picked] = await queryable.query(
    `SELECT jss.job_seeker_id, s.id, s.skill_name, sc.name AS category, jss.proficiency_level
     FROM job_seeker_skills jss JOIN skills s ON s.id = jss.skill_id LEFT JOIN skill_categories sc ON sc.id = s.category_id
     WHERE jss.job_seeker_id IN (?)`,
    [ids],
  );
  for (const row of picked) {
    result.get(row.job_seeker_id).push({
      id: row.id, skill_name: row.skill_name, category: row.category, proficiency_level: row.proficiency_level, from_section8: false,
    });
  }

  const fulls = await loadNsrpFullMany(queryable, ids);
  const ticksBySeeker = new Map([...fulls].map(([id, full]) => [id, section8Ticks(full)]));
  const wanted = [...new Set([...ticksBySeeker.values()].flat().map((item) => SECTION8_TO_SKILL[item]).filter(Boolean))];
  if (!wanted.length) return result;
  const [catalog] = await queryable.query(`SELECT s.id, s.skill_name, sc.name AS category FROM skills s
     LEFT JOIN skill_categories sc ON sc.id = s.category_id WHERE s.skill_name IN (?)`, [wanted]);
  const byName = new Map(catalog.map((s) => [s.skill_name, s]));

  for (const [seekerId, ticks] of ticksBySeeker) {
    const list = result.get(seekerId);
    for (const item of ticks) {
      const skill = byName.get(SECTION8_TO_SKILL[item]);
      if (!skill) continue;
      const already = list.find((s) => s.id === skill.id);
      if (already) already.from_section8 = true;
      else list.push({ id: skill.id, skill_name: skill.skill_name, category: skill.category, proficiency_level: null, from_section8: true });
    }
  }
  for (const list of result.values()) list.sort((a, b) => a.skill_name.localeCompare(b.skill_name));
  return result;
}

module.exports = { SECTION8_TO_SKILL, SECTION8_ITEMS, section8Ticks, seekerSkillsForMatching };
