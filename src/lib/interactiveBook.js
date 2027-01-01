import { prevalencePlan } from './sampleplanning.js';
// The ebook is private author-provided content, never bundled with the app.
export const BOOK_FORMAT='easy-medical-research-book';
export const BOOK_ID='easy-paediatric-research-v1';
const text=x=>typeof x==='string'&&!!x.trim(), id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(x)&&!['constructor','prototype','__proto__'].includes(x);
const arr=x=>Array.isArray(x)?x:[];
const bytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
const page=x=>Number.isInteger(x)&&x>0&&x<=10000;
const safeAsset=x=>typeof x==='string'&&/^assets\/[a-zA-Z0-9_.\/-]+\.(png|jpe?g|webp)$/i.test(x)&&!x.split('/').some(p=>!p||p==='.'||p==='..');
const secureUrl=x=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}};
const types=new Set(['heading','paragraph','list','table','image','page','code','note','caption','quote','formula','reference']);
function spanRows(b){return arr(b.rows).map((r,i)=>({...(Array.isArray(r)?{cells:r}:r),...(Array.isArray(b.colSpans?.[i])?{spans:b.colSpans[i]}:{})}));}
export function normalizeBookSection(s){return {...s,blocks:s.blocks.map(b=>{if(b.type!=='table')return b;const {rows,colSpans,...rest}=b;return {...rest,rows:spanRows(b)};})};}
export function noNestedArrays(x,parent=false){if(Array.isArray(x))return !parent&&x.every(v=>noNestedArrays(v,true));if(x&&typeof x==='object')return Object.values(x).every(v=>noNestedArrays(v,false));return true;}
export function inspectBook(book,assets){
  const errors=[],warnings=[],usedAssets=new Set(),sections=new Map(); let numBlocks=0;
  if(book?.format!==BOOK_FORMAT||book.version!==1||book.book?.id!==BOOK_ID||!text(book.book?.title))errors.push('Invalid interactive book identity/version.');
  const list=arr(book?.sections); if(!list.length||list.length>500)errors.push('Book needs 1–500 sections.');
  let order=-Infinity;
  for(const s of list){
    if(!id(s?.id)||!text(s.title)||!Number.isInteger(s.order)||s.order<=order||!page(s.startPage)||!page(s.endPage)||s.endPage<s.startPage)errors.push('Invalid section order, page range, ID or title: '+s?.id);
    order=s?.order;if(sections.has(s?.id))errors.push('Duplicate section '+s?.id);
    const blockIds=new Set();sections.set(s?.id,{s,blockIds});
    if(!arr(s?.blocks).length)errors.push('Empty section '+s?.id);
    for(const b of arr(s?.blocks)){
      numBlocks++;
      if(!id(b?.id)||blockIds.has(b?.id)||!types.has(b?.type)){errors.push('Invalid or duplicate block '+s?.id+'/'+b?.id);continue;}
      blockIds.add(b.id);
      if(b.sourcePage!=null&&!page(b.sourcePage))errors.push('Invalid source page '+b.id);
      if(b.sourcePages!=null&&(!Array.isArray(b.sourcePages)||!b.sourcePages.every(page)))errors.push('Invalid source pages '+b.id);
      if(['heading','paragraph','code','note','caption','quote','formula','reference'].includes(b.type)&&!text(b.text))errors.push('Empty '+b.id);
      if(b.type==='list'&&(!arr(b.items).length||!b.items.every(x=>text(x)||text(x?.text))))errors.push('Invalid list '+b.id);
      if(b.type==='table'){
        const rows=spanRows(b);
        if(!rows.length||rows.some(r=>!Array.isArray(r.cells)||!r.cells.length||r.cells.length>30||r.cells.some(c=>c!==null&&typeof c!=='string'&&typeof c!=='number'&&!text(c?.text))||r.spans!=null&&(!Array.isArray(r.spans)||r.spans.length!==r.cells.length||r.spans.some(x=>!Number.isInteger(x)||x<1||x>30))))errors.push('Invalid table '+b.id);
        if(b.colSpans!=null&&(!Array.isArray(b.colSpans)||b.colSpans.length!==rows.length||!b.colSpans.every(Array.isArray)))errors.push('Invalid column-span map '+b.id);
      }
      if(['image','page'].includes(b.type)){if(!safeAsset(b.path)||!assets[b.path])errors.push('Missing or unsafe image '+b.path);else usedAssets.add(b.path);}
    }
    if(Array.isArray(s.blocks)){const stored=normalizeBookSection(s);if(bytes(stored)>700000||!noNestedArrays(stored))errors.push('Section cannot be stored safely '+s.id);}
  }
  for(const link of arr(book?.toolLinks)){if(!sections.has(link.sectionId)||!text(link.label)||!bookToolPath(link.href))warnings.push('Unrecognised app tool link will not be opened: '+link.label);}
  for(const r of [...arr(book?.references),...arr(book?.glossary)]){
    const t=sections.get(r.sectionId);
    if(!t||!t.blockIds.has(r.blockId)||!page(r.page)||!text(r.label??r.term))errors.push('Unresolved indexed anchor '+(r.label??r.term));
    if(r.url&&!secureUrl(r.url))warnings.push('External reference URL not HTTPS; link disabled: '+(r.label??r.term));
  }
  // The manifest includes only metadata and anchor text, not blocks.
  const manifest=bookManifest(book);
  if(bytes(manifest)>650000||!noNestedArrays(manifest))errors.push('Book index too large or invalid nested arrays.');
  return {valid:!errors.length,errors,warnings,assetPaths:[...usedAssets],counts:{bookSections:list.length,bookBlocks:numBlocks,bookReferences:arr(book?.references).length,bookGlossary:arr(book?.glossary).length}};
}
export function bookManifest(book){return {book:book?.book||{},sections:arr(book?.sections).map(({blocks,...s})=>s),references:arr(book?.references),glossary:arr(book?.glossary),toolLinks:arr(book?.toolLinks)};}
export function blockText(b){return [b.text,b.label,b.caption,b.alt,...arr(b.items).map(x=>typeof x==='object'?x.text:x),...arr(b.rows).flatMap(r=>arr(Array.isArray(r)?r:r.cells).map(c=>typeof c==='object'?c?.text:c))].filter(x=>x!=null).join(' ');}
export const normalizeText=x=>String(x??'').normalize('NFKD').toLowerCase().replace(/[\p{M}_]/gu,'').replace(/[-–—]/g,' ').replace(/\s+/g,' ').trim();
export function searchBook(sections,query,limit=180){
  const needle=normalizeText(query);if(needle.length<2)return [];
  const hits=[];for(const s of sections){
    for(const b of s.blocks||[]){
      const original=blockText(b), hay=normalizeText(original), at=hay.indexOf(needle);
      if(at<0)continue;
      const i=Math.max(0,at-60);
      hits.push({sectionId:s.id,blockId:b.id,chapter:s.chapter,chapterTitle:s.chapterTitle,title:s.title,page:b.sourcePage??s.startPage,snippet:(i?'…':'')+original.slice(i,at+needle.length+110)+(at+needle.length+110<original.length?'…':'')});
      if(hits.length>=limit)return hits;
    }
  }return hits;
}
export function findBookTarget(manifest,{section,anchor,printedPage,chapter}={}){
  const sections=manifest?.sections||[];
  if(section&&sections.some(s=>s.id===section))return {section,anchor:anchor||''};
  if(printedPage){const s=sections.find(s=>s.startPage<=printedPage&&s.endPage>=printedPage);if(s)return {section:s.id,anchor:'',printedPage:Number(printedPage)};}
  if(anchor){const r=[...(manifest.references||[]),...(manifest.glossary||[])].find(r=>r.blockId===anchor||normalizeText(r.label??r.term)===normalizeText(anchor));if(r)return {section:r.sectionId,anchor:r.blockId};}
  if(chapter!=null&&chapter!==''){const s=sections.find(s=>String(s.chapter)===String(chapter));if(s)return {section:s.id,anchor:''};}
  return {section:sections[0]?.id||'',anchor:''};
}
export function sourceLink(r){if(r?.url&&secureUrl(r.url))return r.url;if(r?.doi&&/^10\.\d{4,9}\/\S+$/i.test(r.doi))return 'https://doi.org/'+r.doi;return '';}

// Supplementary calculations, never part of the verbatim printed text.
export function teachingCalculation(kind,values){
  const v=values.map(x=>x===''?NaN:Number(x));if(v.some(x=>!Number.isFinite(x)))return null;
  if(kind==='prevalence'){const [p,margin]=v.map(n=>n/100);const plan=prevalencePlan({p,margin});return plan?{n:plan.n,flag:plan.flag}:null;}
  if(v.some(x=>x<0||!Number.isInteger(x)))return null;
  if(kind==='transfers'){const [r,i]=v;if(r>12||i>8)return null;return {rd:100*((30+r)/112-(34+i)/308)};}
  const [a,b,c,d]=v,safe=(n,m)=>m>0?n/m:null;
  if(kind==='diagnostic')return {sensitivity:safe(a,a+c),specificity:safe(d,b+d),ppv:safe(a,a+b),npv:safe(d,c+d)};
  if(kind==='risk'){
    const r1=safe(a,a+b),r0=safe(c,c+d);
    if(r1===null||r0===null)return null;
    return {r1,r0,rd:r1-r0,rr:safe(r1,r0),or:safe(a*d,b*c)};
  }return null;
}

export function bookToolPath(href){
  if(typeof href!=='string')return '';
  const path=href.replace(/^\/#/,'');
  if(!/^\/(?:council|literature|library|proposal|data|analysis|sample-size|verify|publishing|comments|learn|check|read|tools|project|companion|portfolio|thesis|studies)(?:\?(?:[a-zA-Z0-9_=&%.,+\-]+))?$/.test(path))return '';
  return path;
}

// The reader is edition-scoped, not a research-project workspace. Links to
// general tools must not silently attach to a previously selected project.
export function standaloneBookToolPath(href){
  const path=bookToolPath(href);
  if(!path)return '';
  const [pathname,query='']=path.split('?');
  if(['/learn','/companion','/tools','/portfolio','/project'].includes(pathname))return path;
  const params=new URLSearchParams(query);
  params.delete('project');
  params.set('text','1');
  return pathname+'?'+params.toString();
}
