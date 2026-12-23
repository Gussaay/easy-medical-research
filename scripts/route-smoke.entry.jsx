// Renders main pages once on the server with a given device store, to catch
// pages that stop with an error on empty, null or older saved data.
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Home from '../src/pages/Home.jsx';
import Projects from '../src/pages/Projects.jsx';
import Supervisor from '../src/pages/Supervisor.jsx';
import SubmitCheck from '../src/pages/SubmitCheck.jsx';
import Project from '../src/pages/Project.jsx';
import Library from '../src/pages/Library.jsx';
import Trust from '../src/pages/Trust.jsx';
import Council from '../src/pages/Council.jsx';
import Thesis from '../src/pages/Thesis.jsx';
import Portfolio from '../src/pages/Portfolio.jsx';
import Publishing from '../src/pages/Publishing.jsx';
import Tools from '../src/pages/Tools.jsx';
import NewProject from '../src/pages/NewProject.jsx';
import Literature from '../src/pages/Literature.jsx';
import Ask from '../src/pages/Ask.jsx';

const pages = { '/': Home, '/projects': Projects, '/supervisor': Supervisor, '/submit-check': SubmitCheck, '/library': Library, '/trust': Trust, '/council': Council, '/thesis': Thesis, '/portfolio': Portfolio, '/tools': Tools, '/project/new': NewProject, '/literature': Literature, '/ask': Ask };

export function renderAll(projectId) {
  const out = [];
  const entries = [...Object.keys(pages).map((p) => [p, p]), ['/project/:id', `/project/${projectId}`], ...['question', 'data', 'write', 'research'].map((x) => ['/project/:id', `/project/${projectId}?stage=${x}`]), ['/submit-check?project', `/submit-check?project=${projectId}`]];
  for (const [path, url] of entries) {
    const El = path === '/project/:id' ? Project : pages[path.split('?')[0]];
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
