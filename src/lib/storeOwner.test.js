// Synthetic IndexedDB fixture for the actual preload entry point. A large
// value's marker alone is insufficient: the matching owner metadata is required.
import test from 'node:test';
import assert from 'node:assert/strict';

const disk={};
Object.defineProperties(disk,{
  getItem:{value:k=>Object.hasOwn(disk,k)?disk[k]:null},
  setItem:{value:(k,v)=>{disk[k]=String(v);}},
  removeItem:{value:k=>{delete disk[k];}},
});
globalThis.localStorage=disk;
const records=new Map();
globalThis.indexedDB={open(){
  const req={};
  queueMicrotask(()=>{
    req.result={transaction(){
      let pending=0;
      const tx={};
      const request=value=>{
        pending++;
        const q={};
        queueMicrotask(()=>{
          q.result=value;q.onsuccess?.();
          pending--;
          if(!pending)queueMicrotask(()=>{if(!pending)tx.oncomplete?.();});
        });
        return q;
      };
      tx.objectStore=()=>({get:k=>request(records.get(k)),getAllKeys:()=>request([...records.keys()])});
      return tx;
    }};
    req.onsuccess?.();
  });
  return req;
}};
const store=await import('./store.js?owner-check');
test('only matching owner can preload large IDB records; unbound and foreign values stay private',async()=>{
  disk['era:account']=JSON.stringify({uid:'A'});
  disk['era:dataOwner']=JSON.stringify('A');
  for(const k of ['manuscriptText:mine','manuscriptText:foreign','manuscriptText:legacy'])disk['era:@big:'+k]='1';
  records.set('manuscriptText:mine','long owned draft');
  records.set('@m:manuscriptText:mine',{uid:'A',at:10});
  records.set('manuscriptText:foreign','private other account');
  records.set('@m:manuscriptText:foreign',{uid:'B',at:20});
  records.set('manuscriptText:legacy','unbound old data');
  await store.preloadStore();
  assert.equal(store.getStore('manuscriptText:mine',null),'long owned draft');
  assert.equal(store.getStore('manuscriptText:foreign',null),null);
  assert.equal(store.getStore('manuscriptText:legacy',null),null);
  assert.equal(records.get('manuscriptText:foreign'),'private other account'); // never destructive
});
