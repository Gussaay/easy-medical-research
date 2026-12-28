import test from 'node:test';
import assert from 'node:assert/strict';
import { stageLogical, unstageLogical, buildResearchBackup, inspectResearchBackup, previewRestore, verifyRestorePreview } from './researchRecovery.js';

const allowed=k=>['projects','library','manuscriptText:p','refChecks','thesisReferences:p','deviceFiles'].includes(k);
const ownerId='synthetic-owner';
const data={
  projects:[{id:'p',name:'Neonatal cohort',status:'draft'},{id:2,name:'Numeric ID preserved'}],
  library:[{id:'paper-A',title:'Article',projectId:'p'},{id:'paper-B',title:'Article two'}],
  'manuscriptText:p':'مرحبا 👶 neonatal research\n'.repeat(35000),
  refChecks:{'DOI:xyz':{verdict:'found',updatedAt:123}},
  'thesisReferences:p':['non-identified reference one','another'],
  deviceFiles:{'sample.csv':{mime:'text/csv',base64:'YSxiCjEsMg=='}},
};
const projectIdFor=k=>k.includes(':')?k.split(':')[1]:null;
test('canonical logical records preserve every byte, ID type, order, field and an atomic thesis list',async()=>{
  const stage=stageLogical(data,allowed);
  assert.equal(stage.groups.find(g=>g.key==='library').mode,'list');
  assert.equal(stage.groups.find(g=>g.key==='refChecks').mode,'map');
  assert.equal(stage.groups.find(g=>g.key==='thesisReferences:p').mode,'value');
  assert.equal(stage.records.find(r=>r.key==='projects'&&r.recordId==='2').value.id,2);
  assert.equal(JSON.stringify(unstageLogical(stage,allowed)),JSON.stringify(data));
  const backup=await buildResearchBackup({ownerId,data,allowed});
  const verified=await inspectResearchBackup(JSON.parse(JSON.stringify(backup)),ownerId,allowed);
  assert.equal(JSON.stringify(verified.data),JSON.stringify(data));
  assert.equal(backup.sha256.length,64);
});
test('wrong owner, corruption, metadata injection and duplicate IDs fail before preview',async()=>{
  const backup=await buildResearchBackup({ownerId,data,allowed});
  await assert.rejects(inspectResearchBackup(backup,'other-owner',allowed),/different account/);
  const malformed=structuredClone(backup);
  malformed.records[0].value.name='altered';
  await assert.rejects(inspectResearchBackup(malformed,ownerId,allowed),/integrity check failed/);
  await assert.rejects(buildResearchBackup({ownerId,data:{account:{role:'super_user'}},allowed}),/Unsupported research store/);
  await assert.rejects(buildResearchBackup({ownerId,data:{projects:[{id:'1'},{id:1}]},allowed}),/Duplicate record IDs/);
  assert.throws(()=>stageLogical({refChecks:JSON.parse('{"__proto__":{"pollute":true}}')},allowed),/unsafe field/);
});
test('legacy owned backup stages recognised data only and cannot import control-state or settings',async()=>{
  const old={app:'easy-research',at:10,data:{dataOwner:ownerId,library:data.library,settings:{geminiKey:'not-exported'},syncGone:{},account:{role:'super_user'}}};
  const result=await inspectResearchBackup(old,ownerId,allowed);
  assert.equal(result.legacy,true);
  assert.deepEqual(result.data.library,data.library);
  assert.deepEqual(result.skipped,['dataOwner','settings','syncGone','account']);
  await assert.rejects(inspectResearchBackup({...old,data:{library:data.library}},ownerId,allowed),/no matching account owner/);
});
test('restore dry-run is nonmutating, merges missing IDs, protects current data and skips deleted items',()=>{
  const current={projects:[{id:'p',name:'Current project'},{id:'q',name:'Unrelated'}],library:[{id:'paper-A',title:'Edited article'},{id:'paper-C',title:'Keep'}],'manuscriptText:p':'Current text'};
  const source={...data,projects:[data.projects[0],{id:'deleted',name:'Old deleted project'}],library:[data.library[0],data.library[1],{id:'gone',title:'Old deleted paper'}]};
  const original=JSON.stringify(current);
  const gone={projects:{deleted:100},library:{gone:200}};
  const preview=previewRestore({data:source,current,gone,projectIdFor});
  assert.equal(JSON.stringify(current),original);
  assert.ok(preview.conflicts.some(c=>c.key==='manuscriptText:p'));
  assert.ok(!preview.changes.find(c=>c.key==='manuscriptText:p'));
  assert.deepEqual(preview.changes.find(c=>c.key==='library').after.map(p=>p.id),['paper-A','paper-C','paper-B']);
  assert.ok(preview.blocked.some(c=>c.id==='deleted'));
  assert.ok(preview.blocked.some(c=>c.id==='gone'));
  const reviewed=previewRestore({data:source,current,gone,projectIdFor,replace:[JSON.stringify(['manuscriptText:p','document'])]});
  assert.equal(reviewed.changes.find(c=>c.key==='manuscriptText:p').after,data['manuscriptText:p']);
  assert.equal(verifyRestorePreview(reviewed,k=>current[k]),true);
  current.library.push({id:'new-after-review'});
  assert.equal(verifyRestorePreview(reviewed,k=>current[k]),false);
});
test('rollback staging restores selected old values without deleting unrelated or newly added records',async()=>{
  const current={projects:[{id:'p',name:'Current'}],library:[{id:'old',title:'Original'}]};
  const checkpoint=await buildResearchBackup({ownerId,data:current,allowed});
  const imported={projects:[{id:'p',name:'Prior'}],library:[{id:'old',title:'Earlier'},{id:'new',title:'New record'}]};
  const preview=previewRestore({data:imported,current,replace:true,projectIdFor});
  const after={...current,...Object.fromEntries(preview.changes.map(c=>[c.key,c.after]))};
  const original=(await inspectResearchBackup(checkpoint,ownerId,allowed)).data;
  const rollback=previewRestore({data:original,current:after,replace:true,projectIdFor});
  const restored={...after,...Object.fromEntries(rollback.changes.map(c=>[c.key,c.after]))};
  assert.equal(restored.projects[0].name,'Current');
  assert.equal(restored.library[0].title,'Original');
  assert.equal(restored.library[1].id,'new');
});

test('a damaged list cannot drop existing identified items or stage orphan project data',()=>{
  const current={projects:[{id:'q'},null],library:[{id:'keep'},null]};
  const source={projects:[{id:'p'}],library:[{id:'new'},null],'manuscriptText:p':'orphan'};
  const review=previewRestore({data:source,current,replace:true,projectIdFor});
  assert.ok(!review.changes.some(c=>['projects','library','manuscriptText:p'].includes(c.key)));
  assert.ok(review.blocked.some(c=>c.key==='manuscriptText:p'));
});
