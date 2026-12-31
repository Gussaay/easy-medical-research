import {useEffect,useState} from 'react';
import {companionCall} from '../lib/cloud.js';
export default function CompanionAccessAdmin(){
 const [items,setItems]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[proofs,setProofs]=useState({});
 const load=async()=>{setBusy(true);setError('');try{setItems((await companionCall('admin-list')).requests||[]);setProofs({});}catch(e){setError(e.message);}finally{setBusy(false);}};
 useEffect(()=>{load()},[]);
 const decide=async(r,decision)=>{
  if(!window.confirm(decision==='approve'?'Approve this verified purchase and activate this device?':'Reject this purchase request?'))return;
  setBusy(true);setError('');try{await companionCall('admin-review',{uid:r.uid,version:r.version,decision});await load();}catch(e){setError(e.message);setBusy(false);}
 };
 return <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="font-display text-xl font-bold">Book purchase verification</h2><button className="btn-soft" disabled={busy} onClick={load}>Refresh</button></div>
  <p className="muted text-sm">Review the redacted proof and matching order reference. Approving a transfer replaces the previously active device; receipts are removed after a decision. Never request payment card or address details.</p>
  {error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}
  {!busy&&!items.length&&<p className="card text-sm">No pending requests.</p>}
  {items.map(r=><article key={r.uid} className="card space-y-3"><h3 className="font-semibold">{r.buyerName||r.email||'Registered reader'}</h3><p className="muted text-sm break-all">{r.email} · {r.transfer?'Device transfer':'New purchase'} · {r.orderReference}</p>{proofs[r.uid]?<img src={proofs[r.uid]} alt="Redacted purchase proof" className="max-w-full rounded-lg border border-line"/>:<button className="btn-soft" disabled={busy} onClick={async()=>{try{const p=await companionCall('admin-proof',{uid:r.uid,version:r.version});setProofs(old=>({...old,[r.uid]:p.proof}));}catch(e){setError(e.message);}}}>View redacted proof</button>}<div className="flex gap-2 flex-wrap"><button className="btn-primary" disabled={busy||!proofs[r.uid]} onClick={()=>decide(r,'approve')}>Approve access</button><button className="btn-soft" disabled={busy} onClick={()=>decide(r,'reject')}>Reject</button></div></article>)}
 </section>;
}
