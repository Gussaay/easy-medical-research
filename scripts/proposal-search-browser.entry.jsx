import React from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Routes, Route } from 'react-router-dom';
import Proposal from '../src/pages/Proposal.jsx';
import { getStore,setStore } from '../src/lib/store.js';
import { newProposal,setFields } from '../src/lib/proposalchain.js';
import '../src/index.css';
if(!getStore('projects',[]).length){
 const id='proposal-search-fixture',uid='research-qa-fixture';
 setStore('account',{uid,role:'user',status:'active'});setStore('dataOwner',uid);
 setStore('projects',[{id,name:'Synthetic proposal search',pathway:'develop',study:'data',guide:{start:'topic',index:0,log:[],help:[]}},{id:'other',name:'Other project'}]);
 const p=newProposal({id:'qa-proposal-search',projectId:id,templateId:'thesis'});
 setStore('proposals',[setFields(p,{idea:'Perinatal care',P:'Newborns',O:'Perinatal care',question:'What is the quality of perinatal care for neonates in EmONC facilities in Sudan?',search:'perinatal care AND Neonates delivered'},[])]);
 setStore('library',[{id:'unrelated-paper',projectId:'other',title:'Unrelated other project private paper',source:'Synthetic fixture'}]);
}
createRoot(document.getElementById('root')).render(<HashRouter><Routes><Route path="/proposal" element={<Proposal/>}/></Routes></HashRouter>);
