import { Suspense, lazy } from 'react';
import { HashRouter, NavLink, Route, Routes } from 'react-router-dom';
import { BookMarked, Home as HomeIcon, Quote, ScanSearch, Wand2 } from 'lucide-react';
const Home = lazy(() => import('./pages/Home.jsx'));
const Literature = lazy(() => import('./pages/Literature.jsx'));
const Library = lazy(() => import('./pages/Library.jsx'));
const Citation = lazy(() => import('./pages/Citation.jsx'));
const Studio = lazy(() => import('./pages/Studio.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const Screening = lazy(() => import('./pages/Screening.jsx'));
const Podcast = lazy(() => import('./pages/Podcast.jsx'));
const Proposal = lazy(() => import('./pages/Proposal.jsx'));
const Data = lazy(() => import('./pages/Data.jsx'));
const Analysis = lazy(() => import('./pages/Analysis.jsx'));
const Publishing = lazy(() => import('./pages/Publishing.jsx'));
const Meta = lazy(() => import('./pages/Meta.jsx'));
const Clinical = lazy(() => import('./pages/Clinical.jsx'));
const CaseReport = lazy(() => import('./pages/CaseReport.jsx'));
const PdfChat = lazy(() => import('./pages/PdfChat.jsx'));
const Thesis = lazy(() => import('./pages/Thesis.jsx'));
const Wizard = lazy(() => import('./pages/Wizard.jsx'));
const ChildHealth = lazy(() => import('./pages/ChildHealth.jsx'));
const Verify = lazy(() => import('./pages/Verify.jsx'));
const Evidence = lazy(() => import('./pages/Evidence.jsx'));
const Limits = lazy(() => import('./pages/Limits.jsx'));
const Learn = lazy(() => import('./pages/Learn.jsx'));
const Gallery = lazy(() => import('./pages/Gallery.jsx'));
const Council = lazy(() => import('./pages/Council.jsx'));
const Portfolio = lazy(() => import('./pages/Portfolio.jsx'));

const ITEMS = [
  { to: '/', icon: HomeIcon, label: 'Home', end: true },
  { to: '/literature', icon: ScanSearch, label: 'Literature' },
  { to: '/library', icon: BookMarked, label: 'Library' },
  { to: '/citation', icon: Quote, label: 'Citation' },
  { to: '/studio', icon: Wand2, label: 'Studio' },
];

function BottomNav() {
  return (
    <nav className="pb-safe pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4">
      <div className="pointer-events-auto mx-auto mb-3 grid max-w-md grid-cols-5 gap-1 rounded-full border border-brand-900/10 bg-white/95 p-1.5 shadow-[0_16px_40px_-14px_rgba(18,41,74,0.45)] backdrop-blur">
        {ITEMS.map(({ to, icon: Icon, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-full px-0.5 text-[11px] font-bold transition ${
                isActive ? 'bg-brand-800 text-white shadow-md' : 'text-slate-500 hover:text-brand-800'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon size={20} strokeWidth={isActive ? 2.4 : 2} />
                <span className="max-w-full truncate">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export default function App() {
  return (
    <HashRouter>
      <Suspense fallback={<p className="p-8 text-center text-sm font-semibold text-slate-500">Loading…</p>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/literature" element={<Literature />} />
        <Route path="/library" element={<Library />} />
        <Route path="/citation" element={<Citation />} />
        <Route path="/studio" element={<Studio />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/screening" element={<Screening />} />
        <Route path="/podcast" element={<Podcast />} />
        <Route path="/proposal" element={<Proposal />} />
        <Route path="/data" element={<Data />} />
        <Route path="/analysis" element={<Analysis />} />
        <Route path="/publishing" element={<Publishing />} />
        <Route path="/meta" element={<Meta />} />
        <Route path="/clinical" element={<Clinical />} />
        <Route path="/case-report" element={<CaseReport />} />
        <Route path="/pdf" element={<PdfChat />} />
        <Route path="/thesis" element={<Thesis />} />
        <Route path="/wizard" element={<Wizard />} />
        <Route path="/child-health" element={<ChildHealth />} />
        <Route path="/verify" element={<Verify />} />
        <Route path="/evidence" element={<Evidence />} />
        <Route path="/limits" element={<Limits />} />
        <Route path="/learn" element={<Learn />} />
        <Route path="/gallery" element={<Gallery />} />
        <Route path="/council" element={<Council />} />
        <Route path="/portfolio" element={<Portfolio />} />
        <Route path="*" element={<Home />} />
      </Routes>
      </Suspense>
      <BottomNav />
    </HashRouter>
  );
}
