// Public companion additions for the currently published, referral-focused
// training case. Keep these independent of private imported editions and
// account state. Chapter IDs remain stable when the printed pagination changes.
import { MODULES, teachingRows } from './bookCourse.js';
export const COMPANION_URL = 'https://easy-medical-research.web.app/companion';
export const COMPANION_CASE_LABEL = 'Current companion teaching case · referral-focused synthetic register';

export function companionChapter(value) {
  const id = typeof value === 'number' ? String(value) : value;
  return MODULES.find(m => String(m.id) === id)?.id ?? null;
}
export function companionPath(chapter) {
  const id = companionChapter(chapter);
  return '/companion' + (id ? '?chapter=' + id : '');
}
export function companionLink(chapter) {
  const id = companionChapter(chapter);
  return COMPANION_URL + (id ? '?chapter=' + id : '');
}

export const CHAPTER_PRACTICE = {
  1: { output:'A one-sentence research question with population, exposure, comparator and outcome.', checks:['Define the admitted population and referral exposure.','Specify when observation begins and ends.','Distinguish association from a causal claim.'], template:'question', insight:'PECO is suited to observed exposures. State exactly what outcome can be observed and what remains unknown.' },
  2: { output:'A reproducible search log and evidence table of three verified papers.', checks:['Record the exact database query and date.','Screen by explicit eligibility criteria and record exclusions.','Extract outcome definitions, denominators and relevant limitations.'], template:'search', insight:'Differences in eligibility, definitions and follow-up can explain different estimates. Do not infer a literature gap from one search.' },
  3: { output:'A retrospective cohort protocol and a justified feasibility/precision note.', checks:['Define the eligible admissions, exposure, comparison and outcome.','Explain selection at admission and severity confounding.','Justify the sample size for the estimand and data available.'], template:'protocol', insight:'A cohort supports direct estimates of observed risks; selecting only deaths would remove the denominators.' },
  4: { output:'A data dictionary, validation record and prespecified analysis plan.', checks:['Preserve all 420 original synthetic rows.','Record the three exit categories separately.','For the resolved-outcome comparison, leave onward transfers unknown.'], template:'analysis', insight:'Incoming referral and onward transfer describe different events; transfer is not proof of death or survival after exit.' },
  5: { output:'A 2×2 table, effect estimates and uncertainty from the resolved-outcome comparison.', checks:['Present the counts and all denominator choices.','Report effect estimates and confidence intervals, not only p-values.','Distinguish adjusted odds ratios from risk ratios.'], template:'analysis', insight:'The 400 resolved cases are a selected subset; show the 20 transfers, too.' },
  6: { output:'A sensitivity table with explicit assumptions and a short interpretation.', checks:['Keep the 20 unresolved outcomes visible.','Compare the extreme scenarios without changing the source data.','Distinguish sensitivity bounds from confidence intervals.'], template:'sensitivity', insight:'Extreme bounds illustrate dependence on outcome assumptions; they cannot address every source of bias.' },
  7: { output:'A results interpretation with plausible alternative explanations.', checks:['Describe the population actually observed.','Distinguish the adjusted odds ratio from a causal effect.','Discuss selection, confounding and incomplete follow-up.'], template:'interpretation', insight:'The observed association in admitted infants is not the effect of a hypothetical transport intervention.' },
  8: { output:'A structured abstract and traceable table with a simulated-data label.', checks:['Use consistent denominators in abstract, methods and results.','Describe all exits and the analysis subset.','Check every numerical claim against source output.'], template:'manuscript', insight:'A reader should be able to reconstruct the analysis and recognise the exercise as entirely synthetic.' },
  9: { output:'A design-specific reporting checklist and an evidence-based reviewer response.', checks:['Verify citations against primary sources.','Use STROBE and applicable routine-data guidance for the cohort.','Declare limitations, authorship, conflicts, funding and actual AI use.'], template:'publication', insight:'Reporting guidance improves transparency; it is not a substitute for a well-designed study.' },
  10: { output:'A reproducibility package, with source data, dictionary, script and output log.', checks:['Record source file and software versions.','Run the original script without changing data.','Compare the regenerated tables with the reported results.'], template:'reproducibility', insight:'Preserve the inputs and code; investigate disagreements before changing the analysis.' },
  11: { output:'A corrected interpretation with a record of AI assistance and source verification.', checks:['Use synthetic or appropriately authorised information.','Check factual and numerical claims against the sources.','Record actual AI assistance and human verification.'], template:'ai', insight:'AI can support reasoning and editing, but its output must not be treated as evidence or an independent clinical decision.' }
};
const csv = rows => rows.map(r => r.map(v => '"' + String(v ?? '').replaceAll('"','""') + '"').join(',')).join('\r\n') + '\r\n';
const markdown = (id, title, fields) => ({id, title, format:'MD', filename:'companion_'+id+'.md', type:'text/markdown;charset=utf-8',
  content:'# '+title+'\n\n'+COMPANION_CASE_LABEL+'\nUse synthetic practice data only. This is a supplementary worksheet, not graded course progress.\n\n'+fields.map(x=>'## '+x+'\n\n________________________________________\n').join('\n')});
const table = (id,title,head,rows) => ({id,title,format:'CSV',filename:'companion_'+id+'.csv',type:'text/csv;charset=utf-8',content:csv([head,...rows])});
export const COMPANION_TEMPLATES = [
  markdown('question','Research question worksheet',['Clinical observation','Problem statement','Evidence gap and justification','Population and eligibility','Exposure or intervention','Comparator','Outcome and timeframe','Final research question','Hypothesis (if appropriate)']),
  table('search','Literature search log',['Database','Exact query','Search date','Filters','Records found','Screening decisions','Notes'],[['','','','','','',''],['','','','','','','']]),
  table('extraction','Evidence extraction sheet',['Verified citation / identifier','Population and setting','Design','Exposure / comparison','Outcome definition and timeframe','Denominator','Effect estimate and interval','Missingness and limitations'],[['','','','','','','',''],['','','','','','','',''],['','','','','','','','']]),
  markdown('protocol','Study protocol skeleton',['Rationale and objectives','Design and setting','Eligibility and recruitment or sampling','Sample size and assumptions','Variables and measurement','Bias and confounding','Ethics and data protection','Analysis and dissemination']),
  markdown('analysis','Statistical analysis plan',['Primary estimand: population, outcome, exposure and timeframe','Denominator and handling of other exits','Primary comparison and effect measure','Covariates and rationale','Assumptions and model diagnostics','Missingness and sensitivity analysis','Secondary analyses and multiplicity','Version, date and prior knowledge of results']),
  table('sensitivity','Sensitivity scenario worksheet',['Scenario','Referred transfer deaths assumed (0–12)','Inborn transfer deaths assumed (0–8)','Referred risk','Inborn risk','Risk difference (percentage points)','Assumption / interpretation'],[['No transfer deaths assumed',0,0,'','','','Scenario only; source data unchanged'],['Minimum difference',0,8,'','','','Scenario only'],['Maximum difference',12,0,'','','','Scenario only'],['Your scenario','','','','','','']]),
  markdown('interpretation','Results interpretation worksheet',['Target population and analysis subset','Main estimate and interval','Clinical relevance','Alternative explanations','Bias and missingness','Generalisability','Cautious conclusion']),
  markdown('manuscript','Structured manuscript and abstract outline',['Title and synthetic-data label','Background and objective','Methods and outcome definitions','Results and denominators','Discussion and limitations','Conclusion','References and declarations']),
  markdown('publication','Publication readiness checklist',['Appropriate design-specific reporting guideline','Reproducible methods and participant flow','Numerical consistency and verified citations','Ethics, authorship, funding and conflicts','Actual AI disclosure if applicable','Reviewer comment and evidence-based response']),
  markdown('reproducibility','Reproducibility log',['Source dataset and version','Data dictionary and transformations','Script and software versions','Output file and run date','Independent rerun and comparison','Discrepancies and resolution']),
  markdown('ai','AI assistance and verification log',['Task and purpose','Tool and version','Data authorisation or synthetic source','AI output / suggestion','Claims checked against evidence and calculations','Human corrections and final author decision','Disclosure wording'])
];
export function companionTemplate(id) { return COMPANION_TEMPLATES.find(t => t.id===id); }
export function chapterWorksheet(chapter) {
  const m = MODULES.find(m => m.id===companionChapter(chapter));
  if (!m) return null;
  const p = CHAPTER_PRACTICE[m.id];
  return { title:'Chapter '+m.id+' worksheet', filename:'companion_chapter_'+m.id+'.md', type:'text/markdown;charset=utf-8',
    content:'# Chapter '+m.id+': '+m.title+'\n\n'+COMPANION_CASE_LABEL+'\n\n'+m.task+'\n\nExpected output: '+p.output+'\n\n'+p.checks.map(s=>'- [ ] '+s).join('\n')+'\n\n## My result / rationale\n\n________________________________________\n\n## Evidence or source output checked\n\n________________________________________\n'};
}
export function companionCounts(rows=teachingRows()) {
  const n = rows.length;
  const statuses = Object.fromEntries(['death','discharged','transferred'].map(s=>[s, rows.filter(r=>r.exit_status===s).length]));
  return {total:n, deaths:statuses.death, discharges:statuses.discharged, transfers:statuses.transferred, resolved:statuses.death+statuses.discharged};
}
