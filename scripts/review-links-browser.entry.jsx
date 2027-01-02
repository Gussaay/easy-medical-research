import React from 'react';
import { createRoot } from 'react-dom/client';
import { setStore } from '../src/lib/store.js';
import { DeleteProjectRow } from '../src/components/DeleteProject.jsx';
import ReviewLinkSettings from '../src/components/review/ReviewLinkSettings.jsx';
import { ManuscriptReviewLinks } from '../src/components/review/ReviewLinks.jsx';
import '../src/index.css';

const project={id:'review-test',name:'Synthetic study',manuscript:{name:'Synthetic study'}};
setStore('account',{uid:'owner',name:'Synthetic author',status:'active'});
setStore('projects',[project]);
setStore('manuscripts',[{id:project.id,doc:{v:1,paras:[{id:'p1',o:'We included 120 children.'},{id:'p2',o:'Do not share this excluded paragraph.'}],at:1}}]);
createRoot(document.getElementById('root')).render(<main className="p-4 space-y-3"><ManuscriptReviewLinks project={project} L={en=>en}/><DeleteProjectRow project={project} L={en=>en}/><ReviewLinkSettings L={en=>en}/></main>);
