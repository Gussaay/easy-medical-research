import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, collectEdits, parseEdits } from './editAssist.js';
test('review does not silently truncate, and explicitly reports oversized paragraphs',async()=>{
 const a='The childrens is enrolled.', b='There was a difference in the results.', long='A'.repeat(100);
 const prompts=[];
 const result=await collectEdits(a+'\n\n'+long+'\n\n'+b,{size:60,call:async p=>{prompts.push(p);return p.includes(a)?a+' >>> The children are enrolled. >>> grammar':'NONE';}});
 assert.equal(result.reviewed,2); assert.equal(result.skipped,1); assert.equal(prompts.length,2); assert.ok(prompts[1].includes(b));
 assert.equal(result.ok.length,1);
});
test('only an exact, unique, guarded edit can be applied and reversed',()=>{
 const from='The childrens is enrolled.',to='The children are enrolled.',edit={from,to};
 const source=from+'\nOther text.';
 assert.equal(applyEdit(source,edit),to+'\nOther text.');
 assert.equal(applyEdit(to+'\nOther text.',edit,{undo:true}),source);
 assert.equal(applyEdit(from+'\n'+from,edit),from+'\n'+from);
 assert.equal(applyEdit('This result may be associated.',{from:'This result may be associated.',to:'This result causes death.'}),'This result may be associated.');
 assert.equal(parseEdits(from+' >>> '+to+' >>> grammar',from+'\n'+from).ok.length,0);
});
