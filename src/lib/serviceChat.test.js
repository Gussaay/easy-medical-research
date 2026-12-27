import test from 'node:test';
import assert from 'node:assert/strict';
import {canMessage,validMessage,messageText,messageRole,isUnread,filterThreads,mergeMessages,threadPreview} from './serviceChat.js';
import {CONSULTATION,buildRequest,missingIn,serviceById} from './services.js';
const r={id:'r',uid:'student',status:'new',service:'consult',answers:{topic:'Study question'},at:1};
test('general inquiry needs a question, not an external phone number',()=>{
 assert.equal(serviceById('consult'),CONSULTATION);
 assert.deepEqual(missingIn(CONSULTATION,{answers:{topic:'Help'},by:'app'}),{});
 const req=buildRequest(CONSULTATION,{answers:{topic:'Help'},by:'app',phone:'+24912345678'},{uid:'u',email:'u@example.test'});
 assert.equal(req.by,'app');assert.equal(req.phone,'');
});
test('messages are bounded, closed threads read-only, role belongs to requesting account',()=>{
 assert.ok(!validMessage('  '));assert.ok(!validMessage('x'.repeat(2001)));assert.ok(validMessage('hi'));assert.equal(messageText(' hi '),'hi');
 assert.equal(messageRole(r,'student'),'requester');assert.equal(messageRole(r,'manager'),'team');
 for(const status of ['new','talking','working'])assert.ok(canMessage({...r,status}));
 for(const status of ['done','cancelled','declined'])assert.ok(!canMessage({...r,status}));
});
test('each account has its own unread marker; never flag the sender',()=>{
 const x={...r,lastMessage:{id:'m1',role:'team',at:10,text:'Reply'}};
 assert.ok(isUnread(x,null,'student'));assert.ok(!isUnread(x,null,'manager'));
 assert.ok(!isUnread(x,{lastMessageId:'m1'},'student'));assert.ok(isUnread(x,{lastMessageId:'older'},'student'));
 assert.equal(threadPreview(x),'Reply');assert.equal(threadPreview(r),'Study question');
});
test('inbox can find, order and filter conversations',()=>{
 const a={...r,id:'a',lastMessage:{id:'m2',role:'team',text:'Analysis plan',at:20}};
 const b={...r,id:'b',status:'done',updatedAt:40};
 assert.deepEqual(filterThreads([b,a],{uid:'student',scope:'unread'}).map(x=>x.id),['a']);
 assert.deepEqual(filterThreads([b,a],{uid:'student',scope:'closed'}).map(x=>x.id),['b']);
 assert.deepEqual(filterThreads([b,a],{uid:'student',query:'analysis'}).map(x=>x.id),['a']);
 assert.deepEqual(filterThreads([b,a],{uid:'student'}).map(x=>x.id),['a','b']);
});
test('pagination and live snapshots merge by stable message identity',()=>{
 const old={id:'a',createdAt:1,text:'hello'},newer={id:'b',createdAt:3,text:'hi'};
 assert.deepEqual(mergeMessages([newer,old],[newer]).map(m=>m.id),['a','b']);
});
