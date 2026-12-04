// ============================================================
// Skill suggestions for the employer job form.
// Finds complete catalog skill names in the posting text, ignoring capitalization. A name only counts
// as a whole word ("Sales" is not found inside "Salesforce"); abbreviations and other wording are not
// recognized. These are suggestions only: nothing is selected until the employer taps it.
// ============================================================
type CatalogSkill = { id: number; skill_name: string };

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function findSkillNamesInText<T extends CatalogSkill>(text: string, skills: T[]): T[] {
  const haystack = String(text || '').toLowerCase();
  if (!haystack.trim()) return [];
  return skills.filter((skill) => {
    const name = String(skill.skill_name || '').trim().toLowerCase();
    if (!name) return false;
    const pattern = escapeRegex(name).replace(/\s+/g, '\\s+');
    return new RegExp(`(^|[^a-z0-9])${pattern}(?=$|[^a-z0-9])`).test(haystack);
  });
}

// Same value as NSRP_SECTION_VIII_CATEGORY in backend/seed-skills.js. Shown first on the skill lists;
// the other categories keep their alphabetical order.
export const NSRP_SKILL_CATEGORY = 'NSRP Section VIII-related skills';

export function orderSkillCategories(categories: string[]): string[] {
  return [...categories].sort((a, b) => {
    if (a === NSRP_SKILL_CATEGORY || b === NSRP_SKILL_CATEGORY) return a === NSRP_SKILL_CATEGORY ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

// NSRP Form 1 Section VIII boxes and the skill in the list each one counts as for job matching
// (final defense revision, Dec 2026). Same table as SECTION8_TO_SKILL in backend/services/section8Skills.js.
// All 17 boxes have a skill in the list (Painter/Artist added 2026-12-01). The "Others" text is free text, so it does not count.
export const SECTION8_TO_SKILL: Record<string, string> = {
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
const SECTION8_ITEMS = [
  'Auto Mechanic', 'Beautician', 'Carpentry Work', 'Computer Literate', 'Domestic Chores', 'Driver',
  'Electrician', 'Embroidery', 'Gardening', 'Masonry', 'Painter/Artist', 'Painting Jobs',
  'Photography', 'Plumbing', 'Sewing Dresses', 'Stenography', 'Tailoring',
];

/** The ticked Section VIII boxes (older profiles: found in the summary text, like the server does). */
export function section8Ticks(full: Record<string, any> | null | undefined): string[] {
  const data = full || {};
  if (Array.isArray(data.other_skills_checked)) {
    const ticked = data.other_skills_checked.map((s: any) => String(s).trim().toLowerCase());
    return SECTION8_ITEMS.filter((item) => ticked.includes(item.toLowerCase()));
  }
  // Whole items of the summary only ("Driver" counts; "Others: screwdriver repair" and other free text do not).
  const items = String(data.other_skills_acquired || '').split(/\n|,|;/)
    .map((s) => s.trim().toLowerCase()).filter((s) => s && !s.startsWith('others:'));
  return SECTION8_ITEMS.filter((item) => items.includes(item.toLowerCase()));
}

/** Skill id -> the Section VIII box it comes from, for the boxes ticked in `full`. */
export function section8SkillIds<T extends CatalogSkill>(full: Record<string, any> | null | undefined, skills: T[]): Map<number, string> {
  const byName = new Map(skills.map((s) => [s.skill_name, s.id]));
  const out = new Map<number, string>();
  for (const item of section8Ticks(full)) {
    const id = byName.get(SECTION8_TO_SKILL[item]);
    if (id != null) out.set(id, item);
  }
  return out;
}
