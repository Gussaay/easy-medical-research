import React from 'react';
import {createRoot} from 'react-dom/client';
import {HashRouter,Routes,Route} from 'react-router-dom';
import Proposal from '../src/pages/Proposal.jsx';
import AiNotice from '../src/components/AiNotice.jsx';
import WorkingSign from '../src/components/WorkingSign.jsx';
import {watchWork} from '../src/lib/working.js';
import {getStore,setStore} from '../src/lib/store.js';
import {newProposal,setFields} from '../src/lib/proposalchain.js';
import '../src/index.css';
const papers=[
 {id:'synthetic-a',title:'Synthetic selected-case audit',abstract:'The audit focused on selected cases and suggested improvements. Reviewers examined records from several selected cases and held meetings with the care team. Recommendations included improving documentation, recording observations accurately, and using a common framework to report findings across the participating units.',authors:[{family:'Tester'}],year:2021,doi:'10.1234/synthetic-a',projectId:'fixture-claims'},
 {id:'synthetic-b',title:'Synthetic rural training comparison',abstract:'Staff participated in a training programme during the study period. The researchers calculated differences in several service measures before and after the programme and presented the data alongside background information about staffing, referral arrangements and access to services. They discussed uncertainty in the estimates.',authors:[{family:'Example'}],year:2022,doi:'10.1234/synthetic-b',projectId:'fixture-claims'},
 {id:'synthetic-c',title:'Synthetic third study',abstract:'An observational study described care across several clinics. The team collected structured information from participating facilities and examined service availability using a questionnaire. The researchers compared groups using descriptive statistics and discussed the limitations of the sampling frame and uncertainty of the estimates.',authors:[{family:'Fixture'}],year:2023,doi:'10.1234/synthetic-c',projectId:'fixture-claims'}
];
if(!getStore('projects',[]).length){
 const uid='synthetic-claims-account';
 setStore('account',{uid,role:'super_user',status:'active'});setStore('dataOwner',uid);
 setStore('settings',{aiProvider:'gemini',geminiKey:'SYNTHETIC_TEST_KEY_NOT_REAL',lang:'en'});
 setStore('projects',[{id:'fixture-claims',name:'Synthetic citation QA',pathway:'develop',study:'data',guide:{start:'topic',index:0,log:[],help:[]}}]);
 setStore('library',papers);
 const p=newProposal({id:'qa-citation-proposal',projectId:'fixture-claims',templateId:'thesis'});
 const sentence='The audit focused on selected cases and suggested improvements, but it does not provide systematic adherence data [1]. The training improved every outcome in every clinic [2].';
 setStore('proposals',[setFields(p,{idea:'Care quality',P:'Clinic staff',O:'Care quality',question:'How is care quality assessed?',search:'audit AND quality',known:sentence},papers)]);
}
watchWork();
createRoot(document.getElementById('root')).render(<HashRouter><Routes><Route path="/proposal" element={<><Proposal/><AiNotice/><WorkingSign/></>}/></Routes></HashRouter>);
