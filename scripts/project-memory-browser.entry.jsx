import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {getStore,setStore,useStore} from '../src/lib/store.js';
import ProjectAssistant from '../src/components/ProjectAssistant.jsx';
import '../src/index.css';
if(!getStore('projects',[]).length){
 setStore('account',{uid:'fixture-account',role:'user',status:'active'});
 setStore('dataOwner','fixture-account');
 setStore('projects',[{id:'fixture-p1',name:'Synthetic neonatal project',pathway:'research',guide:{log:[]}},{id:'fixture-p2',name:'Synthetic other project',pathway:'research',guide:{log:[]}}]);
 setStore('library',[{id:'paper1',projectId:'fixture-p1',title:'Synthetic saved paper A',doi:'10.1234/synthetic-a'},{id:'paper2',projectId:'fixture-p2',title:'Synthetic saved paper B'}]);
}
function Demo(){
 const [projects]=useStore('projects',[]);const [id,setId]=useState('fixture-p1');
 const project=projects.find(p=>p.id===id);
 return <div className="p-4"><h1>{project.name}</h1><div id="page-tools"></div><button onClick={()=>setId('fixture-p1')}>Project A</button> <button onClick={()=>setId('fixture-p2')}>Project B</button><ProjectAssistant key={id} project={project} path={{tone:'blue',title:'Research'}} route={[]} index={0} pct={0} log={[]} L={(en)=>en} arabic={false} onOpen={()=>{}} /></div>;
}
createRoot(document.getElementById('root')).render(<Demo/>);
