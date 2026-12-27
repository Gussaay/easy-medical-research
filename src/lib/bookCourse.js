// Easy Paediatric Research Guide (illustrated teaching edition). A stable module
// ID, not a page number, is the contract between the printed companion and app.
// This material is entirely synthetic; there are NO patient records here.
export const BOOK_COURSE_ID = 'easy-paediatric-research-v1';
export const BOOK_TITLE = 'Easy Paediatric Research Guide';
export const BOOK_CASE = 'Neonatal Register Training Project';
export const BOOK_QUESTION = 'Among neonates admitted to a teaching neonatal unit, how does death before discharge compare between babies referred from another facility and babies born at the admitting hospital?';
export const MODULES = [
  { id: 1, title: 'Asking the question', tool: 'Research council', to: '/council',
    hook: '420 newborns. 20 unknown outcomes. Can we answer the question fairly?',
    learn: 'Use PECO for an exposure question: admitted population, incoming referral, inborn comparison and death before discharge. Define time zero as admission.',
    task: 'Write a one-sentence PECO question and specify the target population, outcome and timeframe.',
    question: 'Which framework fits the referral comparison?', options: ['PICO: assign referral as a treatment', 'PECO: referral is an exposure', 'A questionnaire with no comparator'], answer: 1,
    feedback: 'Referral is observed, not assigned. PECO distinguishes an exposure from an intervention; the cohort includes only admitted infants.' },
  { id: 2, title: 'Literature review', tool: 'Find papers', to: '/literature',
    hook: 'Three hospital studies report different mortality proportions. Are they estimating the same thing?',
    learn: 'Compare eligibility, referral definitions, denominators, missing outcomes and confounding. A search log makes the review reproducible.',
    task: 'Search PubMed for neonatal referral and hospital mortality. Save and verify three primary papers; record the database, exact search, date and screening decisions.',
    question: 'Why might two mortality estimates differ?', options: ['One journal is more prestigious', 'The lower figure is always correct', 'Their populations, denominators and follow-up differ'], answer: 2,
    feedback: 'Check who was admitted, how referral and outcome were defined, and whether infants with unknown outcomes were included.' },
  { id: 3, title: 'Choosing the design', tool: 'Proposal builder', to: '/proposal',
    hook: 'Should we begin with the babies who died, or all eligible admissions?',
    learn: 'A retrospective cohort preserves the denominators. Admission is the time origin; admission and survival to arrival can create selection bias. This is not a population study or a causal experiment.',
    task: 'Draft a retrospective-cohort protocol, define eligibility and the outcome; justify feasible precision rather than copying a sample size.',
    question: 'Which design preserves the denominator for each referral group?', options: ['Retrospective cohort of eligible admissions', 'Select only deaths', 'Survey only surviving families'], answer: 0,
    feedback: 'The admission log supplies both exposure-group denominators. A case-control sample cannot directly estimate these risks.' },
  { id: 4, title: 'Collecting data and planning the analysis', tool: 'Forms & data entry', to: '/data',
    hook: 'A baby left for another facility. Nobody knows whether she survived. What goes in the register?',
    learn: 'Preserve raw records and validate source data. Record onward transfer as its own status; the binary death outcome is unknown, never a confirmed survival.',
    task: 'Open the teaching register. Confirm unique study IDs, the three exit statuses and every missing derived death outcome. Draft a dictionary and analysis plan.',
    question: 'How should an unresolved transfer be coded for the resolved-outcome analysis?', options: ['Discharged alive', 'Dead', 'Unknown (blank); retain transfer status'], answer: 2,
    feedback: 'Trace the source if permitted; record transfer separately and leave unknown death status missing. Do not guess or impute survival.' },
  { id: 5, title: 'Analysing the data', tool: 'Statistical analysis', to: '/analysis',
    hook: 'Different-sized groups: 30 and 34 deaths. Which group has the greater observed mortality?',
    learn: 'Start with absolute risks and denominators. Then compare the risk difference, risk ratio and odds ratio. Adjust for prespecified low birth weight without claiming causation.',
    task: 'Cross-tabulate referred × death (resolved outcome only); fit logistic regression with referred and low_bw, event 1, reference 0. Report estimates and 95% CIs.',
    question: 'Among babies with known outcomes, which comparison is correct?', options: ['30/100 versus 34/300', '30/112 versus 34/308, assuming all transfers survived', '30 versus 34 without denominators'], answer: 0,
    feedback: 'The resolved-outcome risks are 30.0% and 11.3%: RD 18.7 percentage points, RR 2.65 and crude OR 3.35. The adjusted OR for referral is 2.41.' },
  { id: 6, title: 'Special study designs', tool: 'Statistical analysis', to: '/analysis',
    hook: 'Why did the receiving facilities fail to report the outcome? Could the missing outcomes reverse the result?',
    learn: 'Explore missing-outcome sensitivity with extreme scenarios; separately use qualitative interviews to understand communication barriers. Diagnostic accuracy and evidence synthesis require their own methods.',
    task: 'Compare transfer proportions, calculate the extreme risk-difference bounds, and draft one qualitative interview question; consult Studies for review methods.',
    question: 'What are the extreme risk-difference bounds in this simulated example?', options: ['A 95% confidence interval of 13.1–26.5%', '13.1 to 26.5 percentage points under explicit extreme scenarios', 'Zero because every transfer can be treated as a survivor'], answer: 1,
    feedback: 'These are sensitivity bounds, not confidence intervals. The underlying data remain unchanged; unknown outcomes are assumed only within labeled scenarios.' },
  { id: 7, title: 'Interpreting the results', tool: 'Check my document', to: '/check',
    hook: 'The adjusted odds ratio remains above one. Does referral itself cause deaths?',
    learn: 'An association does not prove causation. Severity before referral, survival to admission, missing outcomes and other selection or measurement biases matter.',
    task: 'Write a cautious interpretation. List three causal limitations and the information a prospective study would need.',
    question: 'What can the cohort establish?', options: ['Referred infants had higher observed mortality; causality is not established', 'Transport caused the difference', 'All neonatal deaths in the population were measured'], answer: 0,
    feedback: 'Interpret the observed hospital association. A different referral practice might not reduce mortality; the data do not estimate its causal effect.' },
  { id: 8, title: 'Writing the paper', tool: 'My document', to: '/thesis',
    hook: 'Your register contains 420 babies. Why does the results table contain 400?',
    learn: 'Write reproducible methods, a participant flow and denominators. Report the 20 transferred outcomes separately; align abstract, tables, results and cautious conclusion.',
    task: 'Write a structured abstract and one results table from verified outputs. Label every result as simulated; include the transfer limitation.',
    question: 'What should the results report?', options: ['Only p-values', '420 identified, 400 resolved, 20 transfers with unknown outcome, effect estimates and intervals', '400 infants with no explanation'], answer: 1,
    feedback: 'The reader must reconstruct the numbers and assess the uncertainty. Never present the teaching dataset as real hospital research.' },
  { id: 9, title: 'Publishing with integrity', tool: 'Check my document', to: '/check',
    hook: 'A reviewer wants a stronger causal conclusion. What can we legitimately say?',
    learn: 'Match reporting guidance to design, verify every citation against the original, and declare limitations, funding, conflicts, authorship and AI use honestly.',
    task: 'Verify references and build a reporting checklist (STROBE and RECORD for the routine-data cohort). Draft an honest reviewer response.',
    question: 'Which conclusion is defensible?', options: ['Referral increases death in every newborn population', 'Referral caused an adjusted 2.41-fold increase in risk', 'Observed mortality differed; the association needs further investigation'], answer: 2,
    feedback: 'An odds ratio is not a risk ratio; the retrospective synthetic cohort does not establish a causal effect. Disclose the simulation.' },
  { id: 10, title: 'Finishing and starting again', tool: 'Statistical analysis', to: '/analysis',
    hook: 'Can someone else recreate the same table from the raw file and script?',
    learn: 'Version the data dictionary, outcomes, filters and analysis code. Keep a source copy and rerun the same analysis independently.',
    task: 'Download the original CSV and R script. Reproduce the record counts, comparison and model; save the output with a data dictionary and methods log.',
    question: 'What demonstrates reproducibility?', options: ['The same conclusion without records', 'A second person can rerun the documented code from the source file and reproduce outputs', 'Only the final PDF'], answer: 1,
    feedback: 'Record filters, coding, software and assumptions. If results differ, investigate event coding and denominator before changing the model.' },
  { id: 11, title: 'Artificial intelligence in medical research', tool: 'Research council', to: '/council',
    hook: 'Can an AI-generated interpretation turn an odds ratio into a causal claim?',
    learn: 'Use synthetic or authorised data only. Verify AI suggestions against source evidence and computed results; disclose actual assistance. Researchers remain responsible.',
    task: 'Critique this flawed AI statement: “Referral increases death risk by 2.41 times in the general population.” Write a corrected statement and an AI-use log. Never upload real patient data to a public AI tool.',
    question: 'Which input is suitable for practising in a public AI tool?', options: ['Patient records with names removed only', 'Hospital IDs and dates', 'Independently invented teaching records, labelled synthetic'], answer: 2,
    feedback: 'Removing direct identifiers does not guarantee anonymity. Use independently invented data or an approved, authorised processing workflow. The result is an adjusted odds ratio, not causal risk.' },
];

// Exact cells from Workshop 5; do not add or infer observations.
const STRATA = [
  [1, 1, 24, 36, 6], [1, 0, 24, 76, 5], [0, 1, 6, 34, 6], [0, 0, 10, 190, 3],
];
export const teachingRows = () => {
  const rows = [];
  for (const [low_bw, referred, ...counts] of STRATA) {
    ['death', 'discharged', 'transferred'].forEach((exit_status, i) => {
      for (let j = 0; j < counts[i]; j++) rows.push({
        study_id: 'N' + String(rows.length + 1).padStart(3, '0'), low_bw, referred, exit_status,
      });
    });
  }
  return rows;
};
export const teachingCsv = () => ['study_id,low_bw,referred,exit_status', ...teachingRows().map(r => [r.study_id,r.low_bw,r.referred,r.exit_status].join(','))].join('\n') + '\n';
export const teachingData = (id) => ({
  id, name: BOOK_CASE + ' (synthetic)', syntheticTeaching: BOOK_COURSE_ID,
  fields: [
    { name:'study_id', label:'Synthetic study ID', type:'text', required:true },
    { name:'low_bw', label:'Low birth weight (<2500 g; 1=yes, 0=no)', type:'choice', options:['0','1'], required:true },
    { name:'referred', label:'Incoming referral (1=referred, 0=inborn)', type:'choice', options:['0','1'], required:true },
    { name:'exit_status', label:'Exit status (transfer = unresolved)', type:'choice', options:['death','discharged','transferred'], required:true },
    { name:'death', label:'Death, resolved outcomes (1=death, 0=alive discharge; blank=transfer)', type:'choice', options:['0','1'], required:false, role:'outcome' },
  ],
  records: teachingRows().map(r => ({ id:r.study_id, values:{...r, low_bw:String(r.low_bw), referred:String(r.referred), death:r.exit_status==='transferred'?null:r.exit_status==='death'?'1':'0'} })),
});
export const teachingR = `# Synthetic teaching data, never real patient records.
# Save neonatal_teaching.csv in the working folder.
d <- read.csv("neonatal_teaching.csv", stringsAsFactors=FALSE)
stopifnot(nrow(d)==420, !anyDuplicated(d$study_id), sum(d$exit_status=="transferred")==20)
print(with(d, table(referred, exit_status)))
a <- subset(d, exit_status!="transferred")
a$death <- as.integer(a$exit_status=="death")
stopifnot(nrow(a)==400, sum(a$death)==64)
p1 <- mean(a$death[a$referred==1]); p0 <- mean(a$death[a$referred==0])
print(c(referred_risk=p1, inborn_risk=p0, RD=p1-p0, RR=p1/p0))
print(exp(coef(glm(death ~ referred, data=a, family=binomial()))))
fit <- glm(death ~ referred + low_bw, data=a, family=binomial())
b <- coef(fit); se <- sqrt(diag(vcov(fit)))
print(exp(cbind(b,b-1.96*se,b+1.96*se)))
# Sensitivity bounds under explicit assumptions, not confidence intervals:
print(c(lower=30/112-42/308, upper=42/112-34/308))
`;
export const teachingDictionary = `NEONATAL REGISTER TRAINING PROJECT — SYNTHETIC DATA ONLY
study_id: unique synthetic ID N001–N420; one first admission per infant.
low_bw: 1 birth weight <2500 g, 0 at least 2500 g.
referred: 1 referred from another facility, 0 born at admitting hospital.
exit_status: death, discharged (alive), transferred (outcome unknown).
The app also derives death = 1 for death, 0 for discharged and blank for transferred.
Population: admitted neonates; time zero = admission. Outcome: death before discharge.
The CSV preserves all 420 rows. For binary analysis, explicitly restrict to 400 resolved outcomes; do not code transferred as alive. There are 64 deaths, 336 live discharges and 20 transfers. Incoming referral and onward transfer are different variables.
Limitations: unknown pre-referral severity, survival to admission and selection, transfer outcomes. An association is not a causal effect. Never use this example as clinical data or a real study.
`;
