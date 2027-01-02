// Minimal deterministic Firestore Admin contract used only by review link tests.
// Transactions serialize the writes; no network, emulator, or production data.
export function fakeReviewDb(initial={}) {
  const map = new Map(Object.entries(initial).map(([k,v])=>[k,structuredClone(v)]));
  const snap = path => ({id:path.split('/').at(-1),exists:map.has(path),data:()=>map.has(path)?structuredClone(map.get(path)):undefined});
  const ref = path => ({ path,id:path.split('/').at(-1),get:async()=>snap(path),collection:name=>query(path+'/'+name) });
  const query = (path, where=null, limit=Infinity) => ({
    doc:id=>ref(path+'/'+id),where:(field,_op,value)=>query(path,[field,value],limit),limit:n=>query(path,where,n),select:()=>query(path,where,limit),
    get:async()=>({docs:[...map.keys()].filter(key=>key.startsWith(path+'/')&&key.split('/').length===path.split('/').length+1&&(!where||map.get(key)[where[0]]===where[1])).slice(0,limit).map(snap)}),
  });
  let serial=Promise.resolve();
  return {
    map,doc:ref,collection:query,
    async recursiveDelete(r){for(const k of [...map.keys()])if(k===r.path||k.startsWith(r.path+'/'))map.delete(k);},
    runTransaction(fn) {
      const next=serial.then(async()=>{
        const writes=[];
        const result=await fn({
          get:async r=>snap(r.path),
          set:(r,v)=>writes.push(()=>map.set(r.path,structuredClone(v))),
          update:(r,v)=>writes.push(()=>map.set(r.path,{...map.get(r.path),...structuredClone(v)})),
        });
        writes.forEach(f=>f());return result;
      });
      serial=next.catch(()=>{});
      return next;
    },
  };
}
