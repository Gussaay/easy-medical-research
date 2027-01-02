import React from 'react';
import {createRoot} from 'react-dom/client';
import {HashRouter,Routes,Route} from 'react-router-dom';
import Proposal from '../src/pages/Proposal.jsx';
import ProjectFiles from '../src/components/ProjectFiles.jsx';
import {getStore,setStore} from '../src/lib/store.js';
import {newProposal,setFields} from '../src/lib/proposalchain.js';
import '../src/index.css';
if(!getStore('projects',[]).length) {
  setStore('account',{uid:'synthetic-document-account',role:'super_user',status:'active'});setStore('dataOwner','synthetic-document-account');
  setStore('settings',{lang:'en'});
  setStore('projects',[{id:'doc-fixture',name:'Synthetic proposal QA',pathway:'develop',study:'data',guide:{start:'topic',index:0,log:[],help:[]}}]);
  const p=setFields(newProposal({id:'p-fixture',projectId:'doc-fixture',templateId:'thesis'}),{idea:'Care quality',P:'Clinic staff',O:'Care quality',question:'How is care quality assessed?',title:'Synthetic research proposal'},[]);
  setStore('proposals',[{...p,sections:{...p.sections,background:'Original background wording. Preserve this sentence.'},guideParts:[{id:'import-extra',name:'Imported additional section',text:'Original extra content.'}]}]);
}
createRoot(document.getElementById('root')).render(<HashRouter><Routes><Route path="/proposal" element={<Proposal/>}/><Route path="/files" element={<ProjectFiles project={getStore('projects',[])[0]} L={en=>en}/>}/></Routes></HashRouter>);
