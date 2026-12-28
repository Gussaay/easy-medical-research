import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync,strFromU8 } from 'fflate';
import { markdownToDocx } from './docx.js';
import { REGISTER,WORKSHOPS,PAPER,FACTORS,MODEL,WORKSHOP_R,workshopId,workshopPath,workshopLink,workshopExample,paperText,paperMarkdown } from './workshopJourney.js';
import {teachingRows} from './bookCourse.js';
test('expanded register preserves original first exits and adds verified baseline fields only',()=>{
 assert.equal(REGISTER.length,420);
 assert.equal(new Set(REGISTER.map(r=>r.study_id)).size,420);
 assert.deepEqual(REGISTER.map(({study_id,low_bw,referred,exit_status})=>({study_id,low_bw,referred,exit_status})),teachingRows());
 for(const r of REGISTER){
  assert.equal(Object.keys(r).length,10); assert.ok(Object.values(r).every(v=>v!==''&&v!==null&&v!==undefined));
  assert.equal(r.preterm,Number(r.gest_age_weeks<37));
  assert.equal(r.low_bw,Number(r.birth_weight_g<2500));
  assert.equal(r.in_unit_death,Number(r.exit_status==='death'));
  for(const key of ['maternal_hypertension','sepsis_at_admission','referred'])assert.ok([0,1].includes(r[key]));
 }
 assert.equal(REGISTER.reduce((n,r)=>n+r.in_unit_death,0),64);
 assert.deepEqual(FACTORS.map(x=>[x.d,x.a,x.e,x.b]),[[48,146,16,274],[32,98,32,322],[16,70,48,350],[30,112,34,308],[48,171,16,249]]);
 assert.equal(MODEL[1][1],'3.44');
 assert.match(WORKSHOP_R,/glm\(in_unit_death ~ preterm \+ sepsis_at_admission \+ maternal_hypertension \+ referred/);
});
test('eleven stable workshop links, completed deliverables and shared paper sections',()=>{
 assert.equal(WORKSHOPS.length,11);
 for(const w of WORKSHOPS){
  assert.ok(w.output&&w.example&&w.steps.length>=3&&PAPER.some(s=>s.id===w.section));
  assert.equal(workshopId(String(w.id)),w.id);
  assert.equal(workshopPath(w.id),'/companion?workshop='+w.id);
  assert.equal(workshopLink(w.id),'https://easy-medical-research.web.app/companion?workshop='+w.id);
  assert.match(workshopExample(w),/SIMULATED TEACHING PROJECT/);
  assert.ok(workshopExample(w).includes('?view=paper&section='+w.section));
 }
 for(const v of [null,0,12,'05','__proto__','5&view=private']){assert.equal(workshopId(v),null);assert.equal(workshopPath(v),'/companion');}
});
test('paper text and editable Word file include same results and declarations',async()=>{
 const text=paperText();
 for(const s of PAPER) assert.ok(text.includes(s.text));
 const doc=markdownToDocx(paperMarkdown(),'Sample teaching paper');
 const xml=strFromU8(unzipSync(new Uint8Array(await doc.arrayBuffer()))['word/document.xml']);
 assert.equal((xml.match(/<w:tbl>/g)||[]).length,2);
 for(const value of ['SIMULATED TEACHING EXAMPLE','64 in-unit deaths','32/98','3.44','1.86–6.33','Declarations and reproducibility','References'])assert.ok(xml.includes(value),value);
});
