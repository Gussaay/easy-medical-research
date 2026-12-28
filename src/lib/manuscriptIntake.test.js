import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getStore, setStore } from './store.js';
import { prepareManuscript, intakeScope, installManuscript } from './manuscriptIntake.js';
test('all manuscript text, including its tail beyond 400k, is retained',()=>{
 const text='Methods\n'+'Synthetic teaching data. '.repeat(16670)+'\nReferences\nUnique final passage.';
 const p=prepareManuscript(text,'Synthetic.txt');
 assert.ok(text.length>400000);
 assert.equal(p.text,text);
 setStore('account',{uid:'test-owner'});
 setStore('projects',[{id:'test-project'}]);
 const scope=intakeScope('test-project');
 installManuscript(scope,p);
 assert.equal(getStore('manuscriptText:test-project',''),text);
});
test('late file reads cannot change a different account or missing project',()=>{
 setStore('account',{uid:'A'});setStore('projects',[{id:'p'}]);
 const scope=intakeScope('p');
 setStore('account',{uid:'B'});
 assert.throws(()=>installManuscript(scope,{text:'incoming'}),/changed/);
 assert.equal(getStore('manuscriptText:p',''),'');
});
