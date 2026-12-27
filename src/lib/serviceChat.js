// The requester and authorised research-team managers share a conversation.
// Never derive author identity from the user's typed text or a display name.
export const CHAT_OPEN=['new','talking','working'];
export const MAX_MESSAGE=2000;
export const canMessage=r=>CHAT_OPEN.includes(r?.status);
export const messageText=v=>String(v??'').trim();
export const validMessage=v=>{const t=messageText(v);return t.length>0&&t.length<=MAX_MESSAGE;};
export const messageRole=(r,uid)=>r?.uid===uid?'requester':'team';
export const millis=v=>typeof v==='number'?v:v?.toMillis?.()??(v?.seconds?1000*v.seconds:0);
export const threadTime=r=>millis(r?.lastMessage?.at)||r?.updatedAt||r?.at||0;
export const threadPreview=r=>r?.lastMessage?.text||r?.reply||r?.answers?.topic||'';
export function isUnread(r,receipt,uid){
  return Boolean(r?.lastMessage?.id&&r.lastMessage.role!==messageRole(r,uid)&&receipt?.lastMessageId!==r.lastMessage.id);
}
export function filterThreads(rows,{scope='all',query='',receipts={},uid='',team=false}={}){
  const q=String(query).trim().toLowerCase();
  return (rows||[]).filter(r=>r?.id&&(
    scope==='all'||(scope==='unread'&&isUnread(r,receipts[r.id],uid))||(scope==='open'&&canMessage(r))||(scope==='closed'&&!canMessage(r))
  )&&(!q||[r.service,r.title,r.answers?.topic,r.lastMessage?.text,r.reply,...(team?[r.name,r.email]:[])].some(v=>String(v??'').toLowerCase().includes(q))))
  .sort((a,b)=>Number(isUnread(b,receipts[b.id],uid))-Number(isUnread(a,receipts[a.id],uid))||threadTime(b)-threadTime(a));
}
export function mergeMessages(...lists){
  const map=new Map();
  for(const list of lists)for(const m of list||[])if(m?.id)map.set(m.id,m);
  return [...map.values()].sort((a,b)=>millis(a.createdAt)-millis(b.createdAt)||(a.id<b.id?-1:a.id>b.id?1:0));
}
