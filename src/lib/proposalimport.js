// Conservative, deterministic import. Unrecognized content is kept, not guessed away.
// Source text is retained verbatim as a version; suggested heading mappings require
// an explicit author action. No network/LLM or automatic scientific confirmation.
import { templateOf, withChain, settle } from './proposalchain.js';
import { TEMPLATES } from './proposal.js';

const str = v => String(v ?? '');
const aliases = {
  title: ['title','research title','study title','عنوان البحث','عنوان الدراسة'],
  background: ['background','introduction','background and rationale','background and justification','problem statement','justification','المقدمة','الخلفية','مشكلة البحث','مبررات الدراسة'],
  gap: ['research gap','gap','knowledge gap','الفجوة البحثية'],
  question: ['research question','research questions','research question and objectives','review question','سؤال البحث','أسئلة البحث'],
  litreview: ['literature review','review of literature','review of the literature','previous studies','مراجعة الأدبيات','الدراسات السابقة'],
  methods: ['methods','methodology','research methodology','study methods','approach','المنهجية','منهجية البحث'],
  ethics: ['ethics','ethical considerations','ethics and safety','الأخلاقيات','الاعتبارات الأخلاقية'],
  significance: ['significance','expected significance','significance of the study','أهمية الدراسة'],
  rationale: ['rationale','background','introduction','justification','المقدمة','مبررات الدراسة'],
  eligibility: ['eligibility criteria','eligibility','inclusion criteria','معايير الأهلية'],
  sources: ['information sources and search','information sources','search strategy','مصادر المعلومات'],
  selection: ['selection and data extraction','study selection','data extraction'],
  rob: ['risk of bias and certainty','risk of bias'],
  synthesis: ['synthesis plan','data synthesis','meta analysis'],
  registration: ['registration and amendments','registration'],
  objectives: ['objectives and outcomes','objectives','research objectives','أهداف البحث','الأهداف'],
  design: ['study design','study design and setting','trial design and setting'],
  participants: ['participants','study participants','population'],
  intervention: ['intervention and comparator','intervention','exposure and comparison'],
  samplesize: ['sample size','حجم العينة'],
  analysis: ['statistical analysis','data analysis','analysis plan','التحليل الإحصائي'],
  summary: ['lay summary','summary','abstract','الملخص'],
  need: ['need and context','background','problem statement'],
  aims: ['aims and work packages','aims','objectives','أهداف البحث'],
  impact: ['impact and dissemination','impact','dissemination'],
  team: ['team and feasibility','team'],
};
// These explicit line labels can be proposed as fields. Text between other
// headings is not mined for arbitrary facts; the researcher decides.
const fields = {
  'research question':'question', 'review question':'question', 'سؤال البحث':'question',
  'population':'P', 'study population':'P','الفئة':'P','participants':'P',
  'intervention':'I', 'exposure':'I', 'comparator':'C','comparison':'C',
  'outcome':'O','primary outcome':'O','main outcome':'O',
  'setting':'setting','place and time':'setting','study setting':'setting',
  'general objective':'general','primary objective':'general','الهدف العام':'general',
  'specific objectives':'aims','الأهداف المحددة':'aims',
  'hypothesis':'hypothesis','فرضية البحث':'hypothesis',
  'research gap':'gap','الفجوة البحثية':'gap',
  'literature review':'known','مراجعة الأدبيات':'known',
  'ethical considerations':'ethics','ethics':'ethics','الأخلاقيات':'ethics',
  'sample size':'sampleSizeText','حجم العينة':'sampleSizeText',
};
const norm = s => str(s).trim().replace(/^#{1,6}\s*/, '').replace(/^\d+(?:\.\d+)*[.)]?\s+/, '').replace(/[:：]+$/, '').toLowerCase().replace(/&/g,' and ').replace(/[()]/g,' ').replace(/\s+/g,' ').trim();
const entry = (source, heading, text, sectionId, fieldId, index) => ({ id: `${source}-${index}`, heading, text, sectionId: sectionId || '', fieldId: fieldId || '' });

/** Original lines and unmatched content survive. Do not split numbered reference entries into fictitious sections. */
export function proposalImportPlan(text, templateId, sourceId = 'import') {
  const template = TEMPLATES.find(x => x.id === templateId) || TEMPLATES[0];
  const exact = new Map(template.sections.map(x => [norm(x.name),x.id]));
  for (const section of template.sections) for (const a of aliases[section.id] || []) if (!exact.has(a)) exact.set(a,section.id);
  const special = new Set(['references','bibliography','appendix','appendices','budget','timeline','acknowledgement','abstract','limitations','المراجع','الملاحق','الميزانية','الجدول الزمني']);
  const rows = [];
  let current = {heading:'Unclassified original text', lines:[], sectionId:'', fieldId:''};
  const flush = () => {
    const body=current.lines.join('\n').trim();
    if(body) rows.push(entry(sourceId,current.heading,body,current.sectionId,current.fieldId,rows.length));
  };
  for (const line of str(text).replace(/\r\n/g,'\n').split('\n')) {
    const trimmed=line.trim(); const n=norm(trimmed);
    const inline=trimmed.match(/^([^:：]{2,70})[:：]\s+(.+)$/);
    if(inline && (exact.has(norm(inline[1])) || fields[norm(inline[1])])) {
      flush(); const h=norm(inline[1]);
      current={heading:inline[1].trim(),lines:[inline[2]],sectionId:exact.get(h)||'',fieldId:fields[h]||''}; continue;
    }
    const heading = exact.has(n) || fields[n] || special.has(n) || (/^#{1,6}\s+\S/.test(trimmed)&&trimmed.length<120) || (/^\d+(?:\.\d+)+[.)]?\s+[^.!?]{2,70}$/.test(trimmed));
    if (heading) {
      flush();
      current={heading:trimmed.replace(/^#{1,6}\s*/,''),lines:[],sectionId:exact.get(n)||'',fieldId:fields[n]||''};
    } else current.lines.push(line);
  }
  flush();
  return rows;
}

/** Apply reviewed import mappings to the same proposal. Existing author's sections and fields
 * win; conflicting/unmapped content remains editable under extra sections rather than vanishing.
 * A heading may suggest a field and section; field confirmation is still separate.
 */
export function applyProposalImport(proposal, { original, rows, project = null }, papers = []) {
  const base = withChain(proposal,project);
  const hasCitation = /\[\d{1,3}[^\]]*\]|\([^()]*,\s*(?:19|20)\d{2}[a-z]?\)|(?:^|\n)\s*(?:references|bibliography|المراجع)\s*[:\n]/i.test(original.text);
  const next = { ...base, importCitationPending: Boolean(base.importCitationPending || hasCitation), importCitationMode: base.importCitationMode || (hasCitation?'manual':''), chain:{...base.chain,f:{...base.chain.f}}, sections:{...base.sections}, guideParts:[...(base.guideParts||[])], importOriginals:[...(base.importOriginals||[]), original] };
  const allowed = new Set(templateOf(next).sections.map(x=>x.id));
  const grouped = new Map();
  for (const row of rows) {
    const body=str(row.text).trim();
    if(!body) continue;
    const k=row.fieldId;
    if (k==='sampleSizeText' && !str(next.sampleSizeText).trim()) next.sampleSizeText=body;
    else if (k && k!=='sampleSizeText' && !str(next.chain.f[k]).trim()) next.chain.f[k] = k==='aims' ? body.split('\n').map(x=>x.replace(/^\s*[-•]|^\s*\d+[.)]\s*/,'').trim()).filter(Boolean) : body;
    if (allowed.has(row.sectionId)) {
      const list = grouped.get(row.sectionId) || [];
      list.push(row);
      grouped.set(row.sectionId,list);
    } else next.guideParts.push({id:row.id,name:row.heading,text:body,source:'proposal-import'});
  }
  for (const [id, group] of grouped) {
    const text=group.map(r=>group.length>1 ? `### ${r.heading}\n\n${r.text}` : r.text).join('\n\n');
    if (id==='title' && !str(next.chain.f.title||next.title).trim()) { next.title=text; next.chain.f.title=text; }
    else if (id!=='title' && !str(next.sections[id]).trim()) next.sections[id]=text;
    else for (const row of group) next.guideParts.push({id:row.id,name:row.heading,text:row.text,source:'proposal-import'});
  }
  // Never imply that imported reference numbers match current project papers. They
  // stay in the original/extra section until the author verifies and links them.
  return settle(next,papers);
}
