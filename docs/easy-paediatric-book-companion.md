# Easy Paediatric Research Guide companion

Public landing page: https://easy-medical-research.web.app/companion
Direct workshop URLs: /companion?workshop=1 through ?workshop=11.
Existing ?chapter=N and /#/companion QR links still work. The main page lists
all eleven workshops; each gives an actionable task, editable temporary
practice draft, filled example, download and link to its sample-paper section.
The completed IMRaD teaching paper is readable at /companion?view=paper and
downloadable as an editable Word file; /companion?view=downloads offers the
complete practice ZIP (v2 CSV, data dictionary, R script, worksheets, example
outputs and paper). No sign-in or account writes; no personal data.

## Two editions, separate files

The expanded v2 workshop register has the same original 420 independently
invented first admissions, augmented with six simulated fields. It is aligned
with the broader neonatal hospital-outcomes workshop. All 420 first exits are
known (336 living discharges, 64 deaths, 20 onward transfers). In-unit death
64/420 (15.2%; Wilson 95% CI 12.1–19.0%) is not later vital status.
Preterm birth 48/146 vs 16/274; entry sepsis 32/98 vs 32/322; maternal
hypertension 16/70 vs 48/350; referral 30/112 vs 34/308. Four-factor logistic
model uses prematurity, entry sepsis, maternal hypertension and referral.
Adjusted sepsis OR 3.44 (1.86–6.33); not a risk ratio or causal effect.
The simulated case deliberately builds in associations and does not establish
clinical evidence. Later transfer sensitivity bounds are separate.

The signed-in main course and earlier printed edition may still use the original
four-field CSV (400 resolved outcomes, referral focus). Their original file
names, R script, worksheets and templates remain accessible in the legacy
downloads accordion and the existing signed-in course. Do not combine their
estimates with the v2 endpoint. No course data or progress is modified.

## Verification

- Run npm test, npm run test:routes, npm run typecheck and npm run build.
- Test direct workshop links and the old chapter link as a signed-out learner.
- Download the v2 case ZIP and Word manuscript; check both tables and files.
- Open legacy downloads; verify the original CSV and script have not changed.
- Verify the live link after authorised deployment before printing QR codes.
