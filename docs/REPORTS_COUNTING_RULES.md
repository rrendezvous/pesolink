# PESO-Link MisOr: report counting rules

The Reports screen (PESO Admin, phone and website) makes **PESO Misamis Oriental's own three monthly reports**,
copied from the October 2025 files PESO shared: *Job Applicants Registered and Referred*, *Job Applicants Placed*
and *Labor Market Information (LMI)*. One **Download Excel** (one sheet per report, editable before printing) and
one **Download PDF** (the three reports one after another). Panel comment answered: report generation with an option
to export as PDF (Mr. Babia, Mr. Tanguamos); PESO asked for the Excel option.

The files show only what is in PESO's format: no extra notes, footers or page numbers. A blank or N/A cell shows
"-" (PESO said so); a month with no one listed shows one row of "-". The DOLE SPRS summary made earlier as a temporary format was removed on 2026-12-08 (PESO uses
its own three reports).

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
| Job vacancies solicited | The vacancies of each job post added up (1 post with 3 vacancies = 3). Drafts are left out; closed posts still count. | the post's posting date |

Why referrals come from the status history: every referral writes its own dated entry. The application row's
`applied_at` can be overwritten when an old record is reused for a new application (`routes/applications.js`).

## The three reports

- **Registered and Referred list:** PESO-Verified job seekers referred in the period, one row per person, sorted by
  name. REGISTERED in the summary counts the people; REFERRED counts the referrals. Name = SURNAME, FIRST MIDDLE SUFFIX. Address = city, province. Skills = the first Preferred Occupation.
  Age = on the last day of the period. Years of Experience 0 shows "-". Referred As / To = every PESO-Referred job in
  the period (job title / company); each job and its company start on the same line. Summary: Registered and Referred by sex (NOT GIVEN appears only
  when someone has not given their sex yet). PESO's Local / Overseas / Government columns are left out (the app
  does not record them).
- **Placed list:** one row per placed application; Date = the Hired day (mm/dd/yyyy, Philippine time). Last
  Referred As / To is filled when the application was PESO-Referred. Summary: people by sex.
- **LMI:** registered (the people on the Registered and Referred list) by sex (% of all registered), by age group (15-24, 25-34, 35-44, 45-54, 55-64, 65 and above,
  Not given; "Below 15" only if any), job vacancies solicited, referred (referrals), placed, placed out of referred (%). The
  Analysis A-D boxes and the activities table are left blank for PESO to write.
- Header: the Province seal (PESO approved it). Prepared by / Noted by: the names typed on the Reports screen
  (remembered on that device only), or blank lines for signing.

## To ask PESO

1. Is the PSA occupation name OK in the "Skills" column, or do they prefer short titles?
2. (Answered 2026-12-08: "registered" = verified by PESO; the list is people both registered and referred, and a
   person can be referred more than once.)
