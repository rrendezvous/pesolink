# PESO-Link MisOr: report counting rules (temporary format)

Status: **temporary**, until PESO Misamis Oriental confirms its own report format (visit planned for December 7, 2026).
Panel comment answered: report generation with an option to export as PDF (Mr. Babia, Mr. Tanguamos).

## Format followed

The report follows the **"Public Employment Services through PESO"** section of DOLE's **PESO Statistical
Performance Reporting System (SPRS)** form, the monthly report a PESO submits to DOLE. The layout is the same as
the form: *Period covered*, *PESO*, and one table **Program/Indicators | Actual Accomplishments (Total, Female) |
Remarks**, with *Prepared by* and *Certified correct by* at the end.

Reference used (public copy of the SPRS form filled in by an LGU PESO):
https://cabarroguis.gov.ph/wp-content/uploads/2022/07/JUNE-2022.pdf

Only rows that PESO-Link records are reported. The other SPRS programs (SPES, GIP, JobStart, LMI, Job Fairs,
PEAs, Career Guidance, DILEEP, TUPAD) are handled by PESO outside PESO-Link; the report says so in one line instead
of showing empty rows. Job fairs and PESO targets are not part of the system for now (Recommendations).

## Period

- A month, or a start date and an end date. Both days count in full, in **Philippine time** (12:00 AM of the start
  date to 11:59 PM of the end date). Dates in the database are compared in Philippine time, whatever the server's
  time zone is.
- Only PESO Admin can see or download the report. It shows totals only, never names.

## Public Employment Services through PESO

| Row (SPRS wording) | What is counted | "In the period" means | Female |
|---|---|---|---|
| Number of Job vacancies solicited | The vacancies of each job post added up (1 post with 3 vacancies = 3). Drafts are left out; closed posts still count (they were solicited). | the post's posting date | not applicable |
| Number of Job applicants registered | Job seekers (people) who created an account. Deactivated accounts still count (they did register). Remarks also say how many have not given their Sex yet (a new account has only a name until the NSRP form is filled in, so the Female count can be low). | the sign-up date | job seekers whose NSRP Sex is Female |
| Number of Job applicants referred | Job seekers (people) with at least one PESO-referred entry in the application status history. Remarks: the number of referral entries (one person applying to 3 jobs = 1 applicant, 3 referrals). | the date of the referral entry | yes |
| - Job applicants referred for placement | Same as above (every PESO-Link referral is for placement). | | yes |
| - Job applicants referred for training | Not recorded in PESO-Link. | | |
| Number of Job applicants placed | Job seekers (people) with at least one application that is **still Hired** and whose latest Hired change is in the period. Hired and later changed to another status does not count. | the date of the latest Hired change | yes |
| - Private / Government / Overseas sector | Not recorded in PESO-Link (employers have no sector field). | | |
| Placement rate | placed / referred x 100. Shown as "-" with "No referrals in this period" when referred is 0. Note: placed and referred in the same period may be different people (someone referred last month can be placed this month), so the rate can be above 100%. | | |

Why people and not referrals: every SPRS row says "Number of Job **applicants**", and in the reference report
"referred" equals "referred for placement" plus "referred for training" and equals "registered", which only works
if each person is counted once.

Why referrals come from the status history: every referral writes its own dated entry. The application row's
`applied_at` can be overwritten when an old record is reused for a new application (`routes/applications.js`),
which today only happens for requests from the older referral flow (before mid-October 2026).

## PESO-Link activity (not an SPRS row)

| Row | What is counted |
|---|---|
| NSRP profiles verified | Profiles currently PESO-verified whose latest verification date is in the period. Limit: the app keeps only the latest verification date, so a profile verified again later moves to the later period. |
| NSRP form pages scanned | Scanned pages (OCR Assistant uploads) in the period, and how many of them the job seeker confirmed. |
| Active employers | Approved employers with an active account, **as of the day the report is made** (not a period count). |
| Active job posts | Job posts still accepting applications, **as of the day the report is made** (same rule as the Admin Home, so both always agree; it uses the server's date, so on a UTC server a post closing "today" still counts as active until 8:00 AM Philippine time). |

## PESO's own reports (Excel and PDF, added 2026-12-07)
From the three October 2025 files PESO shared (Registered and Referred, Placed, LMI analysis). Same period and counting rules as above.
- **Registered and Referred list:** everyone registered OR referred in the period, one row per person, sorted by name.
  Name = SURNAME, FIRST MIDDLE SUFFIX. Address = city, province. Skills = Preferred Occupation. Age = on the last day of
  the period. Any blank or N/A cell shows "-" (PESO said so); Years of Experience 0 also shows "-". Referred As / To = every PESO-Referred job in the period
  (job title / company), one per line. Summary: people by sex (NOT GIVEN appears only when someone has no sex yet).
- **Placed list:** one row per application still Hired whose latest Hired change is in the period; Date = that day
  (mm/dd/yyyy, Philippine time). Last Referred As / To is filled when the application was PESO-Referred. Summary counts people.
- **LMI:** registered by sex (% of all registered), by age group (15-24, 25-34, 35-44, 45-54, 55-64, 65 and above,
  Not given; "Below 15" only if any), vacancies solicited, referred, placed, placed out of referred (%).
- **Not recorded (left out):** Local / Overseas / Government split, TUPAD and other programs, the written analysis and
  activities (blank boxes for PESO). The Province seal is in the header (PESO approved it).
- **To ask PESO:** is the PSA occupation name OK in the "Skills" column, or do they prefer short titles.

## Questions for PESO (visit)

1. Do you use the DOLE SPRS form? Can we get a blank copy of the current version?
2. We count each job seeker once (people); the number of referrals is in Remarks. Is that how you count?
3. When is a job seeker "registered": at sign-up, at NSRP submission, or after PESO verifies the profile?
4. Do you need placements split into Private / Government / Overseas? (Employers would need a sector field.)
5. Do you want job fair records or targets in the app, or kept in your own records?
