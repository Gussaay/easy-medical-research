// Only called by signed-in UI actions. No service credentials, no automatic
// imports, and no use of existing research projects or library collections.
import { COURSE_ID, inspectCoursePackage, firestoreLesson, lessonActivities, isFacilitator, imageType, validateExercise } from './fullBookCourse.js';
import { bookManifest, normalizeBookSection } from './interactiveBook.js';
import { firebaseApp } from './firebase.js';
import { BOOK_DISTRIBUTION_PAUSED } from './bookDistribution.js';
const CATALOG='bookCourseCatalog', BATCHES='bookCourseBatches';
const uidFor = async () => {
  const {getAuth}=await import('firebase/auth');
  const uid=getAuth(firebaseApp()).currentUser?.uid;
  if(!uid)throw Error('Sign in to continue.');
  return uid;
};
const dbFor = async()=>{
  const F=await import('firebase/firestore');
  return {F,db:F.getFirestore(firebaseApp())};
};
const storageFor=async()=>{
  const S=await import('firebase/storage');
  return {S,storage:S.getStorage(firebaseApp())};
};
const batchId=()=> 'book-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
const assertId = id => {if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(id||''))throw Error('Invalid import or lesson ID.');return id;};
const catalogRef=(F,db)=>F.doc(db,CATALOG,COURSE_ID);
const batchRef=(F,db,batch)=>F.doc(db,BATCHES,assertId(batch));
const itemRef=(F,db,batch,kind,id)=>F.doc(db,BATCHES,assertId(batch),kind,assertId(id));
const storagePath=(batch,path)=>'bookCourses/'+assertId(batch)+'/'+path;
function summaryOf(pkg,report,importBatch,importedBy){
  return {
    courseId:COURSE_ID,title:pkg.course.title,description:pkg.course.description||'',
    importBatch,importedBy,createdAt:Date.now(),status:'staging',
    counts:report.counts,assetPaths:report.assetPaths,
    modules:pkg.modules.map(m=>({id:m.id,title:m.title,order:m.order,sections:m.sections.map(l=>({id:l.id,title:l.title,order:l.order,activityIds:lessonActivities(l).map(b=>b.id)}))})),
    exerciseIds:pkg.exercises.map(e=>e.id),facilitatorIds:pkg.modules.flatMap(m=>m.sections.filter(l=>l.read.some(isFacilitator)).map(l=>l.id)),
  };
}
export async function listCourseImports(){
  await uidFor();const {F,db}=await dbFor();
  const snap=await F.getDocs(F.collection(db,BATCHES));
  const pointer=await F.getDoc(catalogRef(F,db));
  return {imports:snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>b.createdAt-a.createdAt),active: pointer.data()?.publishedBatch||null};
}
export async function publishedCourse(){
  if(BOOK_DISTRIBUTION_PAUSED)return null;
  await uidFor();const {F,db}=await dbFor();
  const pointer=await F.getDoc(catalogRef(F,db));
  const id=pointer.data()?.publishedBatch;
  if(!id)return null;
  const snap=await F.getDoc(batchRef(F,db,id));
  if(!snap.exists() || snap.data().status!=='published')throw Error('Course edition is not available. Please contact course management.');
  return {id,...snap.data()};
}
export async function loadCourseLesson(batch,id){
  await uidFor();const {F,db}=await dbFor();const snap=await F.getDoc(itemRef(F,db,batch,'lessons',id));
  if(!snap.exists())throw Error('Lesson missing. Please contact course management.');return snap.data();
}
export async function loadCourseExercise(batch,id){
  await uidFor();const {F,db}=await dbFor();const snap=await F.getDoc(itemRef(F,db,batch,'exercises',id));
  if(!snap.exists())throw Error('Exercise missing. Please contact course management.');return snap.data();
}
export async function loadFacilitatorNotes(batch,id){
  await uidFor();const {F,db}=await dbFor();const snap=await F.getDoc(itemRef(F,db,batch,'facilitator',id));
  return snap.data()?.notes||[];
}
export async function readCourseAsset(batch,path){
  await uidFor();
  if(!/^assets\/[a-zA-Z0-9_.\/-]+\.(png|jpe?g|webp)$/i.test(path||'')||path.split('/').includes('..'))throw Error('Unsafe asset path.');
  const {S,storage}=await storageFor();
  // Authenticated byte retrieval. Never create or expose bearer download URLs.
  const bytes=await S.getBytes(S.ref(storage,storagePath(batch,path)),10*1024*1024);
  return new Blob([bytes],{type:imageType(path)});
}
export async function importCourseDraft({pkg,book,assets},confirmation,onProgress=()=>{}){
  if(confirmation!=='IMPORT DRAFT')throw Error('Preview the private ZIP and type IMPORT DRAFT to confirm staging.');
  const report=inspectCoursePackage(pkg,assets,book);
  if(!report.valid)throw Error('Import validation failed: '+report.errors.slice(0,5).join('; '));
  const importedBy=await uidFor(), {F,db}=await dbFor(), {S,storage}=await storageFor();
  const id=batchId(), manifest=summaryOf(pkg,report,id,importedBy);
  if(book){manifest.hasBook=true;manifest.bookSectionIds=book.sections.map(s=>s.id);}
  const ref=batchRef(F,db,id);
  // Create only; never overwrite a prior batch or publication pointer.
  await F.runTransaction(db,async tx=>{
    if((await tx.get(ref)).exists())throw Error('Import ID already exists.');
    tx.set(ref,manifest);
  });
  let n=0,total=report.counts.lessons+report.counts.exercises+report.assetPaths.length+manifest.facilitatorIds.length+(book?book.sections.length+1:0);
  const tick=()=>onProgress({done:++n,total,importBatch:id});
  try{
    for(const path of report.assetPaths){
      await S.uploadBytes(S.ref(storage,storagePath(id,path)),assets[path],{contentType:imageType(path),customMetadata:{importBatch:id}});
      tick();
    }
    for(const m of pkg.modules)for(const lesson of m.sections){
      const publicPart=firestoreLesson(lesson);
      await F.setDoc(itemRef(F,db,id,'lessons',lesson.id),{...publicPart,importBatch:id,moduleId:m.id});
      tick();
      const notes=lesson.read.filter(isFacilitator);
      if(notes.length){await F.setDoc(itemRef(F,db,id,'facilitator',lesson.id),{importBatch:id,notes});tick();}
    }
    for(const e of pkg.exercises){
      const assessment=e.assessment||(/pre-?test/i.test(e.id)?'pre':/post-?test/i.test(e.id)?'post':'practice');
      await F.setDoc(itemRef(F,db,id,'exercises',e.id),{...e,assessment,importBatch:id});tick();
    }
    if(book){
      await F.setDoc(itemRef(F,db,id,'bookIndex','index'),{...bookManifest(book),importBatch:id});tick();
      for(const s of book.sections){await F.setDoc(itemRef(F,db,id,'bookSections',s.id),{...normalizeBookSection(s),importBatch:id});tick();}
    }
    await F.updateDoc(ref,{status:'draft',finishedAt:Date.now()});
    return id;
  }catch(e){
    // Manifest records exact import membership even when upload stops halfway.
    throw Error('Import stopped; no publication changed. Undo the incomplete batch '+id+' in Course Management. '+e.message);
  }
}
export async function editDraftExercise(batch,id,exercise,confirmation){
  if(confirmation!=='SAVE EXERCISE')throw Error('Confirm draft exercise edit.');
  if(exercise.id!==id)throw Error('Exercise ID cannot change; stable IDs preserve progress.');
  let errors=validateExercise(exercise);if(errors.length)throw Error(errors.join('; '));
  await uidFor();const {F,db}=await dbFor();
  await F.runTransaction(db,async tx=>{
    const b=await tx.get(batchRef(F,db,batch));
    const current=await tx.get(itemRef(F,db,batch,'exercises',id));
    if(b.data()?.status!=='draft'||!current.exists())throw Error('Only an existing unpublished draft exercise may be changed.');
    const assessment=current.data().assessment;
    if(assessment!==exercise.assessment && exercise.assessment!=null)throw Error('Pre/post test role cannot change.');
    tx.set(itemRef(F,db,batch,'exercises',id),{...exercise,assessment,importBatch:batch,editedAt:Date.now()});
  });
}
export async function activateCourseBatch(batch,confirmation){
  if(confirmation!=='PUBLISH COURSE')throw Error('Confirm activation separately from draft import.');
  await uidFor();const {F,db}=await dbFor();
  await F.runTransaction(db,async tx=>{
    const br=batchRef(F,db,batch), pointer=catalogRef(F,db);
    const b=await tx.get(br), old=await tx.get(pointer);
    if(b.data()?.status!=='draft')throw Error('Only a completed, unpublished draft may be activated.');
    tx.update(br,{status:'published',publishedAt:Date.now(),previousBatch:old.data()?.publishedBatch||null});
    tx.set(pointer,{courseId:COURSE_ID,publishedBatch:batch,updatedAt:Date.now()});
  });
}
export async function revertCourseBatch(batch,confirmation){
  if(confirmation!=='REVERT PUBLICATION')throw Error('Confirm publication reversal.');
  await uidFor();const {F,db}=await dbFor();
  await F.runTransaction(db,async tx=>{
    const br=batchRef(F,db,batch), pointer=catalogRef(F,db), b=await tx.get(br), p=await tx.get(pointer);
    if(p.data()?.publishedBatch!==batch||b.data()?.status!=='published')throw Error('Only the active publication can be reverted.');
    const previous=b.data()?.previousBatch;
    const prev=previous?await tx.get(batchRef(F,db,previous)):null;
    if(previous&&prev?.data()?.status!=='published')throw Error('Previous edition is not available for safe rollback.');
    if(previous)tx.set(pointer,{courseId:COURSE_ID,publishedBatch:previous,updatedAt:Date.now()});
    else tx.delete(pointer);
    tx.update(br,{status:'draft',revertedAt:Date.now()});
  });
}
export async function undoCourseBatch(batch,confirmation,onProgress=()=>{}){
  if(confirmation!=='UNDO IMPORT')throw Error('Confirm exact batch undo.');
  await uidFor();const {F,db}=await dbFor(),{S,storage}=await storageFor();
  const br=batchRef(F,db,batch);
  const manifest=await F.runTransaction(db,async tx=>{
    const b=await tx.get(br), p=await tx.get(catalogRef(F,db));
    if(!b.exists()||p.data()?.publishedBatch===batch||!['staging','draft','undoing'].includes(b.data().status))throw Error('Revert the active publication before undo. Previously published editions are retained.');
    tx.update(br,{status:'undoing'});
    return b.data();
  });
  // Only exact objects from this import manifest. No recursive collection
  // deletes, no learner progress, no unrelated course or research records.
  let n=0;const ids=manifest.modules.flatMap(m=>m.sections.map(l=>l.id));
  const members=[...ids.map(id=>['lessons',id]),...manifest.exerciseIds.map(id=>['exercises',id]),...manifest.facilitatorIds.map(id=>['facilitator',id]),...(manifest.bookSectionIds||[]).map(id=>['bookSections',id]),...(manifest.hasBook?[['bookIndex','index']]:[])];
  const total=members.length+manifest.assetPaths.length;
  for(const path of manifest.assetPaths){
    try {await S.deleteObject(S.ref(storage,storagePath(batch,path)));}
    catch(e){if(e.code!=='storage/object-not-found')throw e;}
    onProgress({done:++n,total,importBatch:batch});
  }
  for(const [kind,id] of members){
    const item=itemRef(F,db,batch,kind,id);
    const prior=await F.getDoc(item);
    if(prior.exists()){
      if(prior.data().importBatch!==batch)throw Error('Refusing to delete a document outside this batch.');
      await F.deleteDoc(item);
    }
    onProgress({done:++n,total,importBatch:batch});
  }
  await F.deleteDoc(br);
}
const progressPath=(F,db,uid)=>F.collection(db,'users',uid,'bookProgress',COURSE_ID,'activities');
export async function loadCourseProgress(){
  const uid=await uidFor(), {F,db}=await dbFor();
  const snapshot=await F.getDocs(progressPath(F,db,uid));
  return Object.fromEntries(snapshot.docs.map(d=>[d.id,d.data()]));
}
export async function recordCourseActivity(key,attempt){
  if(typeof key!=='string'||key.length>242||!/^[-a-zA-Z0-9_.]+$/.test(key))throw Error('Invalid activity key.');
  const uid=await uidFor(),{F,db}=await dbFor(),ref=F.doc(progressPath(F,db,uid),key);
  return F.runTransaction(db,async tx=>{
    const snap=await tx.get(ref), prior=snap.data()||{};
    const value={done:prior.done===true||attempt.done===true,attempts:(prior.attempts||0)+1,
      firstTry:prior.firstTry??(attempt.correct===true),score:Number.isFinite(attempt.score)?Math.max(0,Math.min(100,attempt.score)):0,updatedAt:Date.now()};
    tx.set(ref,value);return value;
  });
}

export async function loadInteractiveBook(batch){
  await uidFor();const {F,db}=await dbFor();const snap=await F.getDoc(itemRef(F,db,batch,'bookIndex','index'));
  if(!snap.exists())throw Error('Interactive book is not published in this edition.');return snap.data();
}
export async function loadInteractiveSection(batch,id){
  await uidFor();const {F,db}=await dbFor();const snap=await F.getDoc(itemRef(F,db,batch,'bookSections',id));
  if(!snap.exists())throw Error('Book section unavailable.');return snap.data();
}
export async function loadInteractiveSections(batch){
  await uidFor();const {F,db}=await dbFor();const snapshot=await F.getDocs(F.collection(db,BATCHES,assertId(batch),'bookSections'));
  return snapshot.docs.map(d=>d.data()).sort((a,b)=>a.order-b.order);
}
