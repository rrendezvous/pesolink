# PESO-Link MisOr: report counting rules

The Reports screen (PESO Admin, phone and website) makes **PESO Misamis Oriental's own four monthly reports**,
copied from the 2025 files PESO shared: *Job Applicants Registered and Referred*, *Job Applicants Placed*,
*Job Vacancies Solicited* (added 2026-12-09) and *Labor Market Information (LMI)*. One **Download Excel** (one sheet
per report, editable before printing) and one **Download PDF** (the reports one after another). Under **Reports to download**, PESO Admin
ticks which reports go in the file (all four at the start; at least one): one report alone is named, for example
`PESO-Placed-2026-12-01-to-2026-12-31.xlsx`; two or more keep the name `PESO-Reports-...`. Panel comment answered: report generation with an option
to export as PDF (Mr. Babia, Mr. Tanguamos); PESO asked for the Excel option.

The files show only what is in PESO's format: no extra notes, footers or page numbers. A blank or N/A cell shows
"-" (PESO said so); a month with no one listed shows one row of "-". The DOLE SPRS summary made earlier as a temporary format was removed on 2026-12-08 (PESO uses
its own reports).

## Period

- A month, or a start date and an end date (at most 366 days). Both days count in full, in **Philippine time**
  (12:00 AM of the start date to 11:59 PM of the end date), whatever the server's time zone is.
- Title: "For the Month of March 2001" for a whole month, otherwise "For the Period March 5-20, 2001".
- Only PESO Admin can see or download the reports. Opening or downloading a report changes nothing in the database.

## What is counted (people are counted once)

| Number | What is counted | "In the period" means |
|---|---|---|
| Registered | Job seekers (people) PESO has verified who were referred in the period (PESO, 2026-12-08: "registered" = verified by PESO; the list shows people who are both registered and referred). Only PESO-Verified job seekers can be referred, so every referred person is registered. A new account that is not verified or not referred is not counted. | the date of the referral |
| Referred | Referrals: each PESO-Referred entry in the application status history (one per job). A person referred to two jobs counts 2. | the date of that entry |
| Placed | Applications **still Hired** whose latest Hired change is in the period (placed = Hired by the employer in PESO-Link). Hired and later changed to another status does not count. | the latest Hired change |
| Job vacancies solicited | The vacancies of each job post added up (1 post with 3 vacancies = 3). Drafts are left out; closed posts still count. The Job Vacancies Solicited list and the LMI use the same posts, so their totals always agree. | the post's posting date |
| Local / Overseas vacancy | Read from the job post's work location (job posts have one free-text Location; there is no Local/Overseas choice). See the rule below. | - |

## Local or overseas (services/workLocation.js)

1. The location names a Philippine **province, city or Region X municipality** (PSA PSGC list in
   `services/nsrpPlaceNames.json`) -> **local**. So "El Salvador City", "Mexico, Pampanga" and "Jordan, Guimaras" stay
   local, and so does plain "El Salvador" (Salvador is a municipality in Lanao del Norte).
2. Otherwise, it names a **foreign country** (the NSRP overseas country list, copied in `services/countryNames.json`),
   a **short form** (UAE, KSA, USA, UK, Hong Kong, Korea ...), a **region abroad** (Middle East, GCC, Europe, Africa
   ...) or a **city abroad** where Filipinos often work (Dubai, Riyadh, Doha, London, Taipei ...), or the words
   "overseas" / "abroad" -> **overseas**. "Asia", "International" and "Gulf" are not in the list ("SM Mall of Asia",
   "... International Airport" and "Davao Gulf" are in the Philippines).
3. Otherwise -> **local** (for example "Northern Mindanao", "SM Uptown", "CdO", or a blank location).

Words are matched whole, ignoring capitals, accents and punctuation ("U.S.A." = "USA"). Barangay names are not used
in step 1, because common ones ("San Jose", "Santa Ana") also name places abroad. Checked on PESO's own file: all 192
work-location cells of its January-April 2025 sheets (177 in its LOCAL part, 15 in its OVERSEAS part) come out in the
same part as PESO put them. Known limits: a location naming a
Philippine place and a place abroad (e.g. "Manila office, deployed to Qatar") counts as local; a city abroad that is
not in the list and has no country name (e.g. "Al Khobar" is listed, a small town may not be) counts as local.

Why referrals come from the status history: every referral writes its own dated entry. The application row's
`applied_at` can be overwritten when an old record is reused for a new application (`routes/applications.js`).

## The four reports

- **Registered and Referred list:** PESO-Verified job seekers referred in the period, one row per person, sorted by
  name. REGISTERED in the summary counts the people; REFERRED counts the referrals. Name = SURNAME, FIRST MIDDLE SUFFIX. Address = city, province. Skills = the first Preferred Occupation.
  Age = on the last day of the period. Years of Experience 0 shows "-". Referred As / To = every PESO-Referred job in
  the period (job title / company); each job and its company start on the same line. Summary: Registered and Referred by sex (NOT GIVEN appears only
  when someone has not given their sex yet). PESO's Local / Overseas / Government columns are left out (the app
  does not record them).
- **Placed list:** one row per placed application; Date = the Hired day (mm/dd/yyyy, Philippine time). Last
  Referred As / To is filled when the application was PESO-Referred. Summary: people by sex.
- **Job Vacancies Solicited:** PESO's January-April 2025 layout: **LOCAL JOB VACANCIES UPDATES** then **OVERSEAS JOB
  VACANCIES UPDATES**, each with NO., NAME OF COMPANY/ESTABLISHMENT, VACANT POSITION/S, NUMBER OF VACANCIES, TOTAL NO.
  OF VACANCIES (per company) and WORK LOCATION, and a TOTAL VACANCIES row. One row per job post posted in the period;
  companies in the order of their first post in that part (a company with local and overseas posts is in both parts).
  Blank location = "-"; a part with no posts = one row of "-". Prepared by / Noted by as on the other reports. PESO's
  May-October layout (age, sex, civil status, education, experience, salary per day, reason for vacancy, industry
  code) is not used: job posts do not record those, and age or sex preferences in job ads are restricted by law.
- **LMI:** registered (the people on the Registered and Referred list) by sex (% of all registered), by age group (15-24, 25-34, 35-44, 45-54, 55-64, 65 and above,
  Not given; "Below 15" only if any), job vacancies solicited (local, overseas, total, with percent), referred (referrals), placed, placed out of referred (%). The
  Analysis A-D boxes and the activities table are left blank for PESO to write.
- Header: the Province seal (PESO approved it). Prepared by / Noted by: the names typed on the Reports screen
  (remembered on that device only), or blank lines for signing.

## To ask PESO

- Job Vacancies Solicited: is the simple layout (company, position, number of vacancies, total, work location) OK?
  Is reading Local / Overseas from the job's location OK? Should licensed agencies post overseas jobs in PESO-Link?

1. Is the PSA occupation name OK in the "Skills" column, or do they prefer short titles?
2. (Answered 2026-12-08: "registered" = verified by PESO; the list is people both registered and referred, and a
   person can be referred more than once.)
