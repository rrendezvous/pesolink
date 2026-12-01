# Post-defense changes (final defense panel revisions)

Branch: `postdef` (from `main` `a8823e7`). For the manuscript (Chapters 3-4, figures, new screenshots).
**None of these changes were part of the October 26 - November 2, 2026 testing.** The tested build stays v1.0.0
(October 23, 2026); results in Chapter 4 do not cover anything below.

Unchanged on purpose: the skill matching rule, the skill minimum setting (`MIN_SKILL_MATCHES`), the status
names, the PESO-Referred flow, and the database tables (no table or column was added or changed).
Tested only on a local test copy of the database with fictional data.

| # | Date | Change | Files |
|---|---|---|---|
| 1 | 2026-12-01 | **NSRP Form 1 as PDF.** Job seeker (Profile) and PESO Admin (job seeker window) can download the official NSRP Form 1 (January 2017) PDF with the saved answers typed on it. The official file is kept unchanged; the answers are added on top (no new library). Signature, its Date and the "For use of PESO only" part stay blank. The download link lasts 2 minutes and works only for the job seeker's own form (or PESO Admin). Commit `80af007`. | `backend/services/nsrpPdf.js`, `backend/routes/nsrpPdf.js`, `backend/assets/nsrp-form-1-january-2017.pdf`, `backend/server.js`, `frontend/src/utils/nsrpPdf.ts`, `frontend/app/(seeker)/profile.tsx`, `frontend/app/(admin)/manage-job-seekers.tsx`, `frontend/src/api/client.ts`, `backend/tests/e2e_nsrp_pdf.mjs` |
| 2 | 2026-12-01 | **Required items stop Save and Submit.** The same 19 required items as before. If any is blank, Save and Submit both stop, list what is missing, and mark each blank required item in amber ("Check: This is required.", or what to enter for the address and contact number). Required items now have `*` in their labels. (Before: Save was allowed and only Submit was blocked.) The server rule is unchanged. | `frontend/src/components/NsrpForm.tsx`, `frontend/app/(seeker)/profile.tsx` |
| 3 | 2026-12-01 | **Education order.** Secondary needs Elementary, Tertiary needs Secondary, Graduate Studies needs Tertiary. An empty later level stays closed ("Fill in Elementary first.") until the level before has an answer. A level that already has answers (typed earlier or read by OCR) stays open with a note, and Save stops until the order is fixed. | `frontend/src/components/NsrpForm.tsx`, `frontend/app/(seeker)/profile.tsx` |
| 4 | 2026-12-01 | **Local / Overseas lists.** The Local list shows only when Local is ticked, the Overseas list only when Overseas is ticked, both when both. Unticking a box that has answers asks first and then clears that list. If an OCR scan read cities/countries but missed the tick, the list still shows with a note to tick the box. | `frontend/src/components/NsrpForm.tsx` |
| 5 | 2026-12-01 | **Countries dropdown.** The 3 overseas boxes are now a searchable country list (192 UN member states except the Philippines, plus Hong Kong, Macau, Taiwan, Palestine, Vatican City). A saved answer not in the list is kept and marked "not in the country list". | `frontend/src/constants/countries.ts`, `frontend/src/components/NsrpForm.tsx` |
| 6 | 2026-12-01 | **Double-scan warning.** A job seeker who already confirmed a scanned NSRP form sees a note on the scan screen, and before a new scan starts (before the photo is uploaded) a warning: scanning the same form again may be a double entry. Cancel saves nothing. Page 2 of the same review is not asked again. New read-only API: `GET /api/nsrp/scan-history`. | `backend/routes/nsrp.js`, `frontend/app/(seeker)/upload-nsrp.tsx` |
| 7 | 2026-12-01 | **Sort by preferred location.** Job seeker Jobs list: Sort "My locations" puts jobs in the job seeker's NSRP Section II locations first. Employer applicant list: Sort "Newest" (the usual order, newest application first) or "Preferred location". Preferred location shows a Place box filled with the job's city, which the employer can change (e.g. Opol) or clear; applicants whose preferred locations include that place come first, with a "Prefers this location" tag. A line under the box says when no applicant lists the place. Tapping "Newest" undoes the sort. Nothing is hidden; the rest keep the usual order. The employer receives only the applicants' preferred location lists (not the NSRP form). | `backend/services/preferredLocations.js`, `backend/routes/employer.js`, `frontend/src/utils/locations.ts`, `frontend/app/(seeker)/jobs.tsx`, `frontend/app/(employer)/applicants.tsx` |
| 8 | 2026-12-01 | **Sort jobs by skill matches** (Sir Tanguamos; to be confirmed with the transcription). Job seeker Jobs list: Sort "Skill matches" puts jobs with more matched skills first; same count keeps newest first; jobs with 0 matches stay in the list, lower. The count uses the same rule as the job details screen (required skills the job seeker also selected); each job shows "N/M skills matched" in this sort. The server list order stays newest first; Newest stays the default. | `backend/routes/jobs.js`, `frontend/app/(seeker)/jobs.tsx` |
| 9 | 2026-12-01 | **Scanned NSRP count on the admin Home.** New section "Scanned NSRP Forms (OCR Assistant)": scanned pages (each page is one upload), pages confirmed by the job seeker, and how many job seekers used the OCR Assistant. | `backend/routes/admin.js`, `frontend/app/(admin)/dashboard.tsx` |
| 10 | 2026-12-01 | **Skills box organized** (Sir Babia, easy version). The same 67 skills and categories: a search box, a "Selected (N)" row (tap a skill to remove it), and each field opens and closes; NSRP Section VIII-related skills come first and start open, the other fields start closed and show how many are selected. The required hint now names every way to pass the item (a skill, or NSRP Section V, VI, VII or VIII). No new skill, no data change, matching rule unchanged. | `frontend/src/components/SkillPicker.tsx`, `frontend/app/(seeker)/profile.tsx` |
| 11 | 2026-12-01 | **NSRP Section VIII ticks count for skill matching.** A job seeker's skills for matching are now the skills picked in the Skills box **plus** the skill of each ticked Section VIII box (e.g. DRIVER = Driving). Nothing new is saved: the ticks are read from the NSRP data each time. Used everywhere skills are compared: job details (matched/missing), the job list "Skill matches" sort, Apply with PESO referral (minimum check), the employer's applicant list and the admin views. The "Others" text still does not count. The Skills box no longer shows the "NSRP Section VIII-related skills" field to job seekers (no more ticking the same skill twice); Section VIII skills appear in its Selected row marked "Section VIII". Employers still see all skills on the job form. The matching rule itself (a required skill counts when the job seeker has it) and the minimum are unchanged. | `backend/services/section8Skills.js` (new), `backend/services/referral.js`, `backend/routes/jobs.js`, `backend/routes/employer.js`, `backend/routes/admin.js`, `frontend/src/utils/skills.ts`, `frontend/src/components/SkillPicker.tsx`, `frontend/app/(seeker)/profile.tsx`, `frontend/src/components/NsrpForm.tsx` |
| 12 | 2026-12-01 | **New skill "Painter/Artist"** in the NSRP Section VIII-related field, so all 17 Section VIII boxes have a skill and employers can require it. The list is now **68 skills** (67 confirmed by PESO on 2026-10-26; Painter/Artist not yet confirmed). Added by the existing skill sync when the server starts (one new row in `skills`); no other data changes. | `backend/seed-skills.js` |
| 13 | 2026-12-01 | **Wording.** Required marks say "Required." or what to enter (no "Check:", which is kept for OCR hints); required labels have `*` and the form says "Items marked * are required."; Skills box renamed "Skills for Job Matching *" with one helper line; employer applicant sort "Newest" / "Preferred location" with a Place box. | `frontend/src/components/ui.tsx`, `frontend/src/components/NsrpForm.tsx`, `frontend/app/(seeker)/profile.tsx`, `frontend/app/(employer)/applicants.tsx`, `frontend/app/(seeker)/jobs.tsx` |
| - | - | Login (one screen for all three roles, role-based access): **no change needed**. | - |

## Tests (2026-12-01, local test copy `peso_link_test`)
- e2e 359/359: 69 + 84 + 39 + 29 + 64 + 32 (NSRP PDF, new) + 42 (panel revisions, new: `backend/tests/e2e_panel_revisions.mjs`).
- pytest 61 passed, 1 skipped (the usual conditional test). OCR sample check 95/95. Type check OK; lint 0 errors.
- Emulator (Expo Go): items 1-9 checked on screen with demo accounts and one fictional new account.

## Manuscript sections to revise (from these changes)
| Change | Manuscript part | What to write |
|---|---|---|
| 11 Section VIII counts | **Process 2.0** (Level 1 DFD text) | Replace "The Section VIII checklist answers… are not converted into selected skills. Only the catalog skills that the job seeker selects separately are used for matching." with: the skills used for matching are the catalog skills the job seeker selects plus the skill that corresponds to each ticked Section VIII box; the "Others" text is not used for matching. |
| 11 | **Figure 3.7 (Level 1 DFD), Process 7.0 Compare Skills** | Add a flow from **D2 job_seekers** (Section VIII answers) to 7.0, next to D7 job_seeker_skills |
| 11 | Scope / Limitations, Definition of Terms ("Skills List"), skill matching paragraphs in Ch. 2–3 | Same idea as Process 2.0 |
| 12 Painter/Artist | Every "67 skills / 13 categories" mention; Definition of Terms; skills list note | 68 skills (13 categories); Painter/Artist added after the defense, not yet confirmed by PESO; all 17 Section VIII boxes now have a skill |
| 8 Skill-match sort | Scope / "does not produce… ranking" sentences | The job seeker may choose to sort jobs by matched-skill count; no score, nothing hidden, applicants not ranked |
| 2–5, 10, 13 Form and skills screens | Ch. 3 UI description, Ch. 4 screenshots (Figure 4.19 skills, profile figures) | New screenshots (list below) |
| 1 NSRP PDF, 6 double-scan, 7 location sort, 9 scanned count | Ch. 3 module descriptions, Process 3.0 (scan warning), admin dashboard text | One or two sentences each |
| All | Ch. 4 testing | These changes came after the October 26 – November 2 testing; results describe build v1.0.0 |

## For the manuscript / to confirm
- Item 8 orders jobs for the job seeker by matched-skill count. The manuscript says the system "does not produce a
  compatibility score, applicant ranking, hiring recommendation...". Suggested wording: the job seeker may choose to
  sort the job list by the number of matched skills; no score is computed, no job is hidden, and the matching rule
  and the minimum are unchanged. Applicants are not ranked.
- Item 7 shows employers a "Prefers this location" tag (from the applicant's preferred work locations). Add to the
  PESO question about which applicant details employers may see.
- Item 2 means a new job seeker can no longer save a half-filled profile; the unsaved-changes warning still protects
  typed answers when leaving the screen.
- Item 1: the PDF Date stays blank for now (PESO may later ask for the in-app certification date).
- Item 9 counts pages, not forms (page 1 and page 2 are separate uploads).
- New screenshots needed: Profile (required marks, education lock, Local/Overseas, country list, Download NSRP PDF),
  scan screen (double-scan note and warning), Jobs (Sort row), Applicants (Sort row), admin Home (scanned counts),
  admin job seeker window (Download NSRP Form 1).
