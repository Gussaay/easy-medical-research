import React from 'react';
import {createRoot} from 'react-dom/client';
import {HashRouter,Routes,Route} from 'react-router-dom';
import Literature from '../src/pages/Literature.jsx';
import Evidence from '../src/pages/Evidence.jsx';
import Read from '../src/pages/Read.jsx';
import Data from '../src/pages/Data.jsx';
import Analysis from '../src/pages/Analysis.jsx';
import {getStore,setStore} from '../src/lib/store.js';
import {newDoc} from '../src/lib/tracked.js';
import '../src/index.css';

if(!getStore('projects',[]).length){
 setStore('account',{uid:'qa',role:'user',status:'active'});setStore('dataOwner','qa');
 setStore('projects',[
  {id:'A',name:'Perinatal audit A',pathway:'develop',study:'data',dataId:'form',guide:{start:'topic'},manuscript:{analysis:{facts:{title:'Perinatal audit'},references:[]},name:'audit.txt'}},
  {id:'B',name:'Other project',pathway:'develop',study:'data',guide:{start:'topic'}}
 ]);
 setStore('proposals',[{id:'p',projectId:'A',chain:{f:{search:'perinatal care AND neonates',question:'What is quality of perinatal care?'},papers:[]}}]);
 setStore('library',[{id:'private-B',projectId:'B',title:'Other project private synthetic evidence',doi:'10.1234/other',abstract:'This is a different study with data about neonatal mortality. Many participants were excluded.'}]);
 setStore('datasets',[{id:'form',projectId:'A',name:'Perinatal form',proposalId:'p',fields:[{name:'age',label:'Age',type:'number'},{name:'sex',label:'Sex',type:'choice',options:['Male','Female']},{name:'weight',label:'Weight',type:'number'}],records:[]}]);
 setStore('manuscripts',[{id:'A',doc:newDoc('Introduction\nSynthetic introduction.\nMethods\nSynthetic design.\nResults\nExisting text.\nDiscussion\nDiscuss limitations.',{lines:true})}]);
}
createRoot(document.getElementById('root')).render(<HashRouter><Routes>
 <Route path="/literature" element={<Literature/>}/>
 <Route path="/evidence" element={<Evidence/>}/>
 <Route path="/read" element={<Read/>}/>
 <Route path="/data" element={<Data/>}/>
 <Route path="/analysis" element={<Analysis/>}/>
</Routes></HashRouter>);
