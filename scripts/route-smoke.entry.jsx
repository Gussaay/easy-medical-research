// Renders main pages once on the server with a given device store, to catch
// pages that stop with an error on empty, null or older saved data.
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProjectRouteGate from '../src/components/ProjectRouteGate.jsx';
import Home from '../src/pages/Home.jsx';
import Assistant from '../src/pages/Assistant.jsx';
import Education from '../src/pages/Education.jsx';
import Services from '../src/pages/Services.jsx';
import Projects from '../src/pages/Projects.jsx';
import Comments from '../src/pages/Comments.jsx';
import Studies from '../src/pages/Studies.jsx';
import Read from '../src/pages/Read.jsx';
import Check from '../src/pages/Check.jsx';
import Project from '../src/pages/Project.jsx';
import Library from '../src/pages/Library.jsx';
import Council from '../src/pages/Council.jsx';
import Thesis from '../src/pages/Thesis.jsx';
import Portfolio from '../src/pages/Portfolio.jsx';
import Publishing from '../src/pages/Publishing.jsx';
import Tools from '../src/pages/Tools.jsx';
import NewProject from '../src/pages/NewProject.jsx';
import Literature from '../src/pages/Literature.jsx';
import Proposal from '../src/pages/Proposal.jsx';
import SpecificAims from '../src/pages/SpecificAims.jsx';
import SampleSizePage from '../src/pages/SampleSizePage.jsx';
import Data from '../src/pages/Data.jsx';
import Ask from '../src/pages/Ask.jsx';
import Companion, {CompanionContent} from '../src/pages/Companion.jsx';
import companionFixture from '../functions/companion-content.json';
import Learn from '../src/pages/Learn.jsx';
import Analysis from '../src/pages/Analysis.jsx';
import FullBookCourse, { LessonBlock } from '../src/components/FullBookCourse.jsx';
import InteractiveBook, {BookContent, BookCalculator} from '../src/components/InteractiveBook.jsx';
import BookCourseManagement from '../src/components/BookCourseManagement.jsx';

const pages = { '/book':InteractiveBook, '/companion': Companion, '/learn': Learn, '/learn?tab=path&chapter=5': Learn, '/learn?tab=books':Learn, '/analysis':Analysis, '/': Home, '/assistant': Assistant, '/education': Education, '/services': Services, '/projects': Projects, '/comments': Comments, '/comments?part=word': Comments, '/comments?part=reviewers': Comments, '/studies': Studies, '/studies?at=extract&show=rob': Studies, '/studies?at=combine&show=prisma': Studies, '/studies?at=combine&show=meta': Studies, '/studies?at=combine&show=advanced': Studies, '/read?open=appraise,arabic,ask': Read, '/check': Check, '/library': Library, '/council': Council, '/thesis': Thesis, '/portfolio': Portfolio, '/tools': Tools, '/project/new': NewProject, '/literature': Literature, '/ask': Ask, '/proposal': Proposal, '/proposal?step=gap': Proposal, '/specific-aims': SpecificAims, '/sample-size': SampleSizePage, '/data': Data };

export function renderAll(projectId) {
  const out = [];
  const entries = [...Object.keys(pages).map((p) => [p, p]), ['/project/:id', `/project/${projectId}`], ...['question', 'data', 'write', 'research'].map((x) => ['/project/:id', `/project/${projectId}?stage=${x}`]), ['/check?project', `/check?project=${projectId}`]];
  for (const [path, url] of entries) {
    const El = path === '/project/:id' ? Project : (pages[path] || pages[path.split('?')[0]]);
    try {
      renderToString(<MemoryRouter initialEntries={[url]}><Routes><Route path={path.split('?')[0]} element={<El />} /></Routes></MemoryRouter>);
      out.push([url, null]);
    } catch (e) { out.push([url, String(e && e.message || e)]); }
  }
  return out;
}

// Publishing reads its tab from the address, so the same page must come up for
// a query tab and a path tab. Returns the HTML and which tab is showing.
export function renderPublishing(url) {
  try {
    const html = renderToString(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/publishing" element={<Publishing />} />
          <Route path="/publishing/:tab" element={<Publishing />} />
        </Routes>
      </MemoryRouter>,
    );
    const active = html.match(/chip bg-brand-700 text-white[^>]*>([^<]+)</);
    return { html, active: active ? active[1].trim() : null, error: null };
  } catch (e) {
    return { html: '', active: null, error: String((e && e.message) || e) };
  }
}

// No Firebase effects run during SSR. Only invented content is used to exercise
// the full lesson renderer including its popup shell, public fallback, and manager UI.
export function renderCourseFeatures() {
  const base='test-batch';
  const blocks=[
    {id:'h',type:'heading',text:'Example heading'},
    {id:'p',type:'paragraph',text:'Example text'},
    {id:'l',type:'list',items:['one','two']},
    {id:'t',type:'table',rows:[{cells:['A','B']},{cells:['1','2']}]},
    {id:'i',type:'image',path:'assets/example.png',caption:'Example figure'},
    {id:'c',type:'code',text:'x <- 1'},
    {id:'n',type:'note',label:'From your facilitator',text:'PRIVATE FACILITATOR NOTE'},
    {id:'v',type:'video',script:'EXAMPLE1',url:'',title:'Example placeholder'},
    {id:'q',type:'question',text:'Example question',options:['A','B'],answer:0},
    {id:'r',type:'reveal',text:'Example recall',answer:'Answer'},
    {id:'e',type:'exercise',exerciseId:'example'}
  ];
  const html=renderToString(<MemoryRouter><>{blocks.map(b=><LessonBlock key={b.id} batch={base} block={b} save={async()=>{}}/>)}<BookCourseManagement/><FullBookCourse course={{id:base,title:'Test private course',modules:[{id:'chapter-01',title:'Synthetic test module',sections:[{id:'lesson',title:'Example lesson',activityIds:['q']}]}]}}/></></MemoryRouter>);
  const ebook=renderToString(<MemoryRouter><BookContent section={{id:'sec',chapter:1,startPage:1,blocks:[{id:'h',type:'heading',text:'Original section'},{id:'t',type:'table',rows:[{cells:['A','B','C']},{cells:['1','2','3']}],caption:'Original table'},{id:'p',type:'paragraph',text:'Printed text'}]}} batch={base}/><BookCalculator kind="transfers"/></MemoryRouter>);
  if(!ebook.includes('Original section')||!ebook.includes('Original table')||!ebook.includes('Printed text')||!ebook.includes('sensitivity scenario'))throw Error('Book renderer failed.');
  const publicHtml=renderToString(<MemoryRouter initialEntries={['/companion']}><Companion/></MemoryRouter>);
  const workshopPages = Array.from({length:11},(_,i)=>renderToString(<MemoryRouter initialEntries={['/companion?workshop='+(i+1)]}><CompanionContent content={companionFixture}/></MemoryRouter>));
  const oldChapter=renderToString(<MemoryRouter initialEntries={['/companion?chapter=5']}><CompanionContent content={companionFixture}/></MemoryRouter>);
  const paper=renderToString(<MemoryRouter initialEntries={['/companion?view=paper&section=results']}><CompanionContent content={companionFixture}/></MemoryRouter>);
  const fallback=renderToString(<MemoryRouter initialEntries={['/learn?tab=path']}><Learn/></MemoryRouter>);
  const pausedBook=renderToString(<MemoryRouter initialEntries={['/book?chapter=5']}><InteractiveBook/></MemoryRouter>);
  return {workshopRoutes:workshopPages.every((h,i)=>h.replace(/<!--.*?-->/g,'').includes('Workshop '+(i+1)+' of 11')&&h.includes('View sample paper')&&h.includes('Save my draft'))&&oldChapter.replace(/<!--.*?-->/g,'').includes('Workshop 5 of 11')&&paper.includes('Download sample paper (Word)')&&paper.includes('Adjusted conditional odds ratios'),rendered:html.includes('Example heading')&&html.includes('Example placeholder')&&html.includes('Start exercise')&&html.includes('Private book course management')&&html.includes('Test private course')&&!html.includes('PRIVATE FACILITATOR NOTE'),protectedCompanion:publicHtml.includes('verified book purchasers')&&!publicHtml.includes('One project, 11 workshops, one finished paper')&&!publicHtml.includes('Example heading'),fallback:fallback.includes('temporarily unavailable during the publishing trial')&&fallback.includes('Open the eleven independent workshops')&&!fallback.includes('Book companion practice pathway')&&pausedBook.includes('temporarily unavailable during the publishing trial')&&pausedBook.includes('Open free workshops and sample paper')};
}

// The redesigned shell must retain the owner's three entry points, plus direct
// book/course links and searchable tools. No production Firebase calls run in SSR.
export function renderUxShell(){
  const home=renderToString(<MemoryRouter initialEntries={['/']}><Home/></MemoryRouter>);
  const tools=renderToString(<MemoryRouter initialEntries={['/tools']}><Tools/></MemoryRouter>);
  const gates=['/assistant','/companion','/education','/services'].map(path=>home.indexOf('data-gate="'+path+'"'));
  return {
    homeOrder:gates.every(n=>n>=0)&&gates.every((n,i)=>i===0||gates[i-1]<n),
    fourAccessLabels:home.includes('3-day free trial')&&home.includes('Book owners only')&&home.includes('Coming soon')&&home.includes('Open to all members'),
    standaloneCompanion:home.includes('href="/companion"')&&home.includes('data-gate="/companion"'),
    fourCards:(home.match(/data-gate=/g)||[]).length===4,
    filters:tools.includes('Filter tools')&&tools.includes('Quick jobs')&&tools.includes('By stage'),
    allToolsStillAccessible:tools.includes('Every tool, by where it belongs'),
  };
}

/** Exercise actual writable screens through the same guard used by App. */
export function renderProjectScope(url) {
  const Element = pages[url.split('?')[0]];
  return renderToString(<MemoryRouter initialEntries={[url]}><ProjectRouteGate><Routes><Route path={url.split('?')[0]} element={<Element/>}/></Routes></ProjectRouteGate></MemoryRouter>);
}
