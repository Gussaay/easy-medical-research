import {readFileSync} from 'node:fs';
import {createHash, randomBytes, createCipheriv, publicEncrypt, constants} from 'node:crypto';
import {parseCourseZip, COURSE_ID, firestoreLesson, lessonActivities, isFacilitator, imageType} from '../../src/lib/fullBookCourse.js';
import {bookManifest,normalizeBookSection,noNestedArrays} from '../../src/lib/interactiveBook.js';
const dir=new URL('./',import.meta.url);
const read=n=>readFileSync(new URL(n,dir),'utf8');
const mode=process.argv[2]||'dry';
const project='easy-medical-research', bucketName='easy-medical-research.firebasestorage.app';
const id='book-direct-20261227-v1-783c45b9';
const batchPath='bookCourseBatches/'+id;
const prefix='bookCourses/'+id+'/';
const stage='privateBookImportStaging/'+id+'/package.zip';
const hash=b=>createHash('sha256').update(b).digest('hex');
const fail=msg=>{throw Error(msg)};
const sha=x=>hash(Buffer.from(JSON.stringify(x)));
function build(bytes){
  const {pkg,book,assets,report}=parseCourseZip(bytes);
  if(!report.valid||report.warnings.length||!book)fail('Package rejected by existing course/book validator');
  const docs={};
  for(const m of pkg.modules)for(const l of m.sections){
    docs['lessons/'+l.id]={...firestoreLesson(l),importBatch:id,moduleId:m.id};
    const notes=l.read.filter(isFacilitator);
    if(notes.length)docs['facilitator/'+l.id]={importBatch:id,notes};
  }
  for(const e of pkg.exercises)docs['exercises/'+e.id]={...e,assessment:e.assessment||(/pre-?test/i.test(e.id)?'pre':/post-?test/i.test(e.id)?'post':'practice'),importBatch:id};
  docs['bookIndex/index']={...bookManifest(book),importBatch:id};
  for(const s of book.sections)docs['bookSections/'+s.id]={...normalizeBookSection(s),importBatch:id};
  const manifest={courseId:COURSE_ID,title:pkg.course.title,description:pkg.course.description||'',importBatch:id,importedBy:'github-actions-direct-upload',createdAt:0,status:'staging',counts:report.counts,assetPaths:report.assetPaths,
    modules:pkg.modules.map(m=>({id:m.id,title:m.title,order:m.order,sections:m.sections.map(l=>({id:l.id,title:l.title,order:l.order,activityIds:lessonActivities(l).map(b=>b.id)}))})),
    exerciseIds:pkg.exercises.map(e=>e.id),facilitatorIds:pkg.modules.flatMap(m=>m.sections.filter(l=>l.read.some(isFacilitator)).map(l=>l.id)),hasBook:true,bookSectionIds:book.sections.map(s=>s.id)};
  for(const doc of [manifest,...Object.values(docs)])if(!noNestedArrays(doc)||Buffer.byteLength(JSON.stringify(doc))>700000)fail('Unsafe Firestore document');
  const plan={project,courseId:COURSE_ID,batchId:id,zipSha256:hash(bytes),zipBytes:bytes.length,counts:report.counts,
    documents:Object.entries(docs).map(([path,doc])=>({path,sha256:sha(doc),bytes:Buffer.byteLength(JSON.stringify(doc))})).sort((a,b)=>a.path.localeCompare(b.path)),
    assets:report.assetPaths.map(path=>({path,bytes:assets[path].length,sha256:hash(assets[path])})).sort((a,b)=>a.path.localeCompare(b.path)),manifestBytes:Buffer.byteLength(JSON.stringify(manifest))};
  return {plan,docs,manifest,assets};
}
if(mode==='plan'){
  console.log(JSON.stringify(build(readFileSync(process.argv[3])).plan,null,2));process.exit(0);
}
if(!['dry','commit','undo','activate'].includes(mode))fail('Invalid mode');
const plan=JSON.parse(read('plan.json'));
if(plan.project!==project||plan.courseId!==COURSE_ID||plan.batchId!==id)fail('Wrong plan target');
if(!process.env.KEY_FILE)fail('Missing authorized CI credentials');
const {initializeApp,cert}=await import('firebase-admin/app'), {getFirestore}=await import('firebase-admin/firestore'),{getStorage}=await import('firebase-admin/storage');
const credentials=JSON.parse(readFileSync(process.env.KEY_FILE,'utf8'));
if(credentials.project_id!==project)fail('Wrong project identity');
const app=initializeApp({credential:cert(credentials),projectId:project,storageBucket:bucketName});
const db=getFirestore(app),bucket=getStorage(app).bucket(bucketName),br=db.doc(batchPath),ptr=db.doc('bookCourseCatalog/'+COURSE_ID);
const targetDocs=plan.documents.map(d=>db.doc(batchPath+'/'+d.path));
const pointer=(await ptr.get()).data()?.publishedBatch||null;
const prior=await br.get();
const existingDocs=(await db.getAll(...targetDocs)).filter(d=>d.exists);
const [existingFiles]=await bucket.getFiles({prefix});
const [stageExists]=await bucket.file(stage).exists();
console.log(JSON.stringify({mode,batch:id,activeEditionExists:Boolean(pointer),activeIsThisBatch:pointer===id,existingManifest:prior.exists,existingPlannedDocs:existingDocs.length,existingBatchFiles:existingFiles.length,privateStagingExists:stageExists,plannedDocs:plan.documents.length+1,plannedImages:plan.assets.length,counts:plan.counts,undoTag:id}));
if(mode==='dry'){
  if(prior.exists||existingDocs.length||existingFiles.length){
    if(prior.data()?.importBatch===id&&((prior.data()?.status==='draft'&&pointer!==id)||(prior.data()?.status==='published'&&pointer===id))&&existingDocs.length===plan.documents.length&&existingFiles.length===plan.assets.length){
      console.log('Existing verified '+prior.data().status+'; no writes requested.');process.exit(0);
    }
    fail('Target is not empty; inspect or undo this exact batch before retrying');
  }
  if(stageExists){
    const [bytes]=await bucket.file(stage).download();const actual=build(bytes);
    if(JSON.stringify(actual.plan)!==JSON.stringify(plan))fail('Staged package differs from pinned dry-run plan');
    console.log('Staged ZIP matches exact plan; no writes performed.');
  }else{
    // Signed upload URL is encrypted exclusively to the initiating operator.
    // The publicly visible GitHub log contains no readable capability or book.
    const [url]=await bucket.file(stage).getSignedUrl({version:'v4',action:'write',expires:Date.now()+60*60*1000,contentType:'application/zip',extensionHeaders:{'x-goog-if-generation-match':'0'}});
    const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
    const ciphertext=Buffer.concat([cipher.update(url,'utf8'),cipher.final()]);
    const wrapped=publicEncrypt({key:read('recipient.pub'),padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
    console.log('SEALED_UPLOAD='+JSON.stringify({key:wrapped.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')}));
    console.log('Read-only dry run complete. Package transfer is private and requires approval.');
  }
  process.exit(0);
}
if(mode==='activate'){
  if(pointer!==null)fail('An active edition already exists; refusing unexpected replacement');
  const manifest=prior.data();
  if(!prior.exists||manifest?.importBatch!==id||manifest.courseId!==COURSE_ID||manifest.status!=='draft'||manifest.hasBook!==true||stageExists)fail('Completed, verified private draft required');
  if(existingDocs.length!==plan.documents.length||existingDocs.some(d=>d.data().importBatch!==id)||existingFiles.length!==plan.assets.length)fail('Draft membership mismatch');
  if(Object.keys(plan.counts).some(k=>manifest.counts?.[k]!==plan.counts[k]))fail('Draft counts mismatch');
  const assetPlan=new Map(plan.assets.map(a=>[prefix+a.path,a]));
  for(const file of existingFiles){
    const a=assetPlan.get(file.name);if(!a)fail('Unexpected asset in draft');
    const [metadata]=await file.getMetadata();if(metadata.metadata?.importBatch!==id||Number(metadata.size)!==a.bytes)fail('Draft asset metadata mismatch');
  }
  await db.runTransaction(async tx=>{
    const p=await tx.get(ptr);const b=await tx.get(br);
    if(p.data()?.publishedBatch||b.data()?.status!=='draft'||b.data()?.importBatch!==id)fail('Publication state changed; stop');
    const now=Date.now();
    tx.update(br,{status:'published',publishedAt:now,previousBatch:null});
    tx.set(ptr,{courseId:COURSE_ID,publishedBatch:id,updatedAt:now});
  });
  const verifiedManifest=(await br.get()).data();const verifiedPointer=(await ptr.get()).data();
  if(verifiedManifest?.status!=='published'||verifiedPointer?.publishedBatch!==id||verifiedPointer?.courseId!==COURSE_ID)fail('Publication pointer readback mismatch');
  console.log('PUBLICATION_VERIFIED '+JSON.stringify({batch:id,status:verifiedManifest.status,publishedBatch:verifiedPointer.publishedBatch,documents:plan.documents.length+1,images:plan.assets.length,bookSections:plan.counts.bookSections,lessons:plan.counts.lessons}));
  process.exit(0);
}
if(pointer===id)fail('Refusing to modify active publication');
if(mode==='commit'){
  if(prior.exists||existingDocs.length||existingFiles.length||!stageExists)fail('Target must be empty and package staged');
  const [bytes]=await bucket.file(stage).download();
  const actual=build(bytes);
  if(JSON.stringify(actual.plan)!==JSON.stringify(plan))fail('Staged package differs from pinned source/plan');
  const {manifest,docs,assets}=actual;
  await db.runTransaction(async tx=>{if((await tx.get(br)).exists)fail('Batch exists');tx.create(br,{...manifest,createdAt:Date.now()});});
  for(const a of plan.assets){
    await bucket.file(prefix+a.path).save(Buffer.from(assets[a.path]),{resumable:false,validation:'crc32c',preconditionOpts:{ifGenerationMatch:0},metadata:{contentType:imageType(a.path),metadata:{importBatch:id}}});
  }
  for(let i=0;i<plan.documents.length;i+=100){
    const w=db.batch();
    for(const d of plan.documents.slice(i,i+100))w.create(db.doc(batchPath+'/'+d.path),docs[d.path]);
    await w.commit();
  }
  const uploaded=await db.getAll(...targetDocs);
  if(uploaded.some(d=>!d.exists||sha(d.data())!==sha(docs[d.ref.path.slice(batchPath.length+1)]))){
    // Firestore can reorder map keys; verify semantic equality via stable canonicalization.
    const canonical=o=>Array.isArray(o)?o.map(canonical):o&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,canonical(o[k])])):o;
    if(uploaded.some(d=>!d.exists||sha(canonical(d.data()))!==sha(canonical(docs[d.ref.path.slice(batchPath.length+1)]))))fail('Firestore readback mismatch');
  }
  for(const a of plan.assets){const [content]=await bucket.file(prefix+a.path).download();if(hash(content)!==a.sha256)fail('Image readback mismatch');}
  await db.runTransaction(async tx=>{const p=await tx.get(ptr);const v=await tx.get(br);if(p.data()?.publishedBatch===id||v.data()?.status!=='staging')fail('Draft state changed');tx.update(br,{status:'draft',finishedAt:Date.now()});});
  await bucket.file(stage).delete({ignoreNotFound:true});
  console.log('DRAFT_VERIFIED '+JSON.stringify({batch:id,documents:plan.documents.length+1,images:plan.assets.length,activePointerUnchanged:true,stageRemoved:true}));
  process.exit(0);
}
if(mode==='undo'){
  if(prior.exists&&(!['draft','staging','undoing'].includes(prior.data().status)||prior.data().importBatch!==id))fail('Unsafe undo manifest');
  if(existingDocs.some(d=>d.data().importBatch!==id))fail('Foreign document in batch');
  const paths=new Set(plan.assets.map(a=>prefix+a.path));
  for(const f of existingFiles){const [m]=await f.getMetadata();if(!paths.has(f.name)||m.metadata?.importBatch!==id)fail('Foreign object in batch');}
  if(prior.exists)await br.update({status:'undoing'});
  for(const f of existingFiles)await f.delete({ignoreNotFound:true});
  for(let i=0;i<existingDocs.length;i+=100){const w=db.batch();for(const d of existingDocs.slice(i,i+100))w.delete(d.ref,{lastUpdateTime:d.updateTime});await w.commit();}
  if(prior.exists)await br.delete();
  if(stageExists)await bucket.file(stage).delete();
  console.log('UNDO_VERIFIED '+id);
  process.exit(0);
}
