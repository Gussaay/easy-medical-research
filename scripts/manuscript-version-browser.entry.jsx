// Local synthetic fixture mounted through the same document button used by the app.
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import DocButton, { DocIcon } from '../src/components/DocButton.jsx';
import { setStore } from '../src/lib/store.js';
import { newDoc, editPara } from '../src/lib/tracked.js';
import { textKey, ensureDoc, keepDraft, saveDoc } from '../src/lib/manudoc.js';
import '../src/index.css';

const p={id:'qa-manuscript',name:'Synthetic neonatal QA',pathway:'enhance',manuscript:{name:'Synthetic.docx',at:1,analysis:{references:[]}}};
const before='Synthetic study\nMethods\nWe included 120 children.\nResults\n12 died.';
setStore('settings',{lang:'en'});
setStore('projects',[p]);
setStore(textKey(p.id),before);
const doc=ensureDoc(p.id,p.manuscript.name);
await keepDraft(p.id,'Before edit',before);
const para=doc.paras.find(x=>x.o==='We included 120 children.');
saveDoc(p.id,editPara(doc,para.id,'We included 125 children.',{by:'You'}),{label:'Synthetic edit'});
createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/project/'+p.id]}><DocIcon/><DocButton/></MemoryRouter>);
