// Skill categories live in their own table (normalization, Phase 1): skills.category_id -> skill_categories.id.
// Reads join the name back as `category`, so every API answer keeps the same shape as before.

/** The id of a category, adding it (at the end of the list) if it is new. */
async function categoryId(queryable, name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  await queryable.query(
    `INSERT IGNORE INTO skill_categories (name, sort_order)
     SELECT ?, COALESCE(MAX(sort_order), -1) + 1 FROM skill_categories`,
    [clean]
  );
  const [[row]] = await queryable.query('SELECT id FROM skill_categories WHERE name = ?', [clean]);
  return row ? row.id : null;
}

module.exports = { categoryId };
