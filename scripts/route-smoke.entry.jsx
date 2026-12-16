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

const pages = { '/': Home, '/projects': Projects, '/supervisor': Supervisor, '/submit-check': SubmitCheck, '/library': Library, '/trust': Trust, '/council': Council, '/thesis': Thesis, '/portfolio': Portfolio };

export function renderAll(projectId) {
  const out = [];
  const entries = [...Object.keys(pages).map((p) => [p, p]), ['/project/:id', `/project/${projectId}`], ['/submit-check?project', `/submit-check?project=${projectId}`]];
  for (const [path, url] of entries) {
    const El = path.startsWith('/project') ? Project : pages[path.split('?')[0]];
    try {
      renderToString(<MemoryRouter initialEntries={[url]}><Routes><Route path={path.split('?')[0]} element={<El />} /></Routes></MemoryRouter>);
      out.push([url, null]);
    } catch (e) { out.push([url, String(e && e.message || e)]); }
  }
  return out;
}
