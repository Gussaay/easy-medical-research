// Offline browser fixture for the actual Project route; no production data.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Routes, Route, Link } from 'react-router-dom';
import Project from '../src/pages/Project.jsx';
import { setStore, getStore } from '../src/lib/store.js';
import { newProposal, setFields } from '../src/lib/proposalchain.js';
import '../src/index.css';
if(!getStore('projects',[]).length){
  const guide={start:'topic',index:0,log:[],help:[]};
  const projects=[{id:'qa-A',name:'Synthetic quality project',pathway:'develop',study:'data',guide},{id:'qa-B',name:'Unrelated project',pathway:'develop',study:'data',guide}];
  setStore('account',{uid:'quality-fixture-account',role:'user',status:'active'});setStore('dataOwner','quality-fixture-account');
  setStore('projects',projects);
  const p=newProposal({id:'quality-proposal-A',projectId:'qa-A',templateId:'thesis'});
  setStore('proposals',[setFields(p,{idea:'Neonatal sepsis mortality',P:'newborns',I:'sepsis',C:'without sepsis',O:'mortality',setting:'Sudan',question:'Is sepsis associated with neonatal mortality?'},[])]);
  setStore('library',[
    {id:'saved-A',projectId:'qa-A',title:'Project A source: neonatal sepsis and mortality',abstract:'Mortality was higher among infants with sepsis. This cohort studied 420 newborns admitted to a hospital.',year:2026,doi:'10.1234/project-a',source:'Synthetic QA',authors:[]},
    {id:'saved-B',projectId:'qa-B',title:'Project B confidential source',year:2026,doi:'10.1234/project-b',source:'Synthetic QA',authors:[]},
  ]);
  setStore('manuscriptText:qa-A','Neonatal Mortality\nAbstract\nStudy description\nIntroduction\nSepsis matters [2].\nMethods\nA cross-sectional study included 70 neonates.\nResults\nThere were 45/70 (80%) deaths.\nDiscussion\nMortality was high.\nReferences\n1. Jones J. Sepsis. Pediatrics. 2024. doi: 10.1234/test');
}
createRoot(document.getElementById('root')).render(<HashRouter><Routes><Route path="/project/:id" element={<Project/>}/><Route path="*" element={<Link to="/project/qa-A?stage=question">Open project</Link>}/></Routes></HashRouter>);
