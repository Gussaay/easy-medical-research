import { Suspense, lazy, useEffect, useRef } from 'react';
import DocButton from './components/DocButton.jsx';
import NewVersionBar from './components/NewVersionBar.jsx';
import ErrorPopup from './components/ErrorPopup.jsx';
import WorkingSign from './components/WorkingSign.jsx';
import AppUpdate from './components/AppUpdate.jsx';
import { getStore, setStore, useStore } from './lib/store.js';
import Logo from './components/Logo.jsx';
import PageError from './components/PageError.jsx';
import AiNotice from './components/AiNotice.jsx';
import SavedFile from './components/SavedFile.jsx';
import { watchNumerals } from './lib/numerals.js';
import AppRouter, { useNextPage } from './components/AppRouter.jsx';
import ProjectRouteGate from './components/ProjectRouteGate.jsx';
import AssistantAccessGate from './components/AssistantAccessGate.jsx';
import { serviceForPath } from './lib/serviceAccess.js';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { studiesUrl } from './lib/studies.js';
import { PUBLISHING_ROUTE_PATHS, publishingRoute } from './lib/routes.js';
import { explicitScope } from './lib/projectscope.js';
import { oldModuleTo, placeForPath } from './lib/modules.js';
import { BookOpen, FlaskConical, House, LayoutGrid, LogOut, PauseCircle } from 'lucide-react';
const Home = lazy(() => import('./pages/Home.jsx'));
const Assistant = lazy(() => import('./pages/Assistant.jsx'));
const Education = lazy(() => import('./pages/Education.jsx'));
const Companion = lazy(() => import('./pages/Companion.jsx'));
const Services = lazy(() => import('./pages/Services.jsx'));
const ServiceRequest = lazy(() => import('./pages/ServiceRequest.jsx'));
const ServiceChat = lazy(() => import('./pages/ServiceChat.jsx'));
const Literature = lazy(() => import('./pages/Literature.jsx'));
const Library = lazy(() => import('./pages/Library.jsx'));
const Citation = lazy(() => import('./pages/Citation.jsx'));
const Studio = lazy(() => import('./pages/Studio.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const Podcast = lazy(() => import('./pages/Podcast.jsx'));
const Proposal = lazy(() => import('./pages/Proposal.jsx'));
const Data = lazy(() => import('./pages/Data.jsx'));
const Questionnaire = lazy(() => import('./pages/Questionnaire.jsx'));
const Analysis = lazy(() => import('./pages/Analysis.jsx'));
const Publishing = lazy(() => import('./pages/Publishing.jsx'));
const CaseReport = lazy(() => import('./pages/CaseReport.jsx'));
const Thesis = lazy(() => import('./pages/Thesis.jsx'));
const SampleSizePage = lazy(() => import('./pages/SampleSizePage.jsx'));
const ChildHealth = lazy(() => import('./pages/ChildHealth.jsx'));
const Verify = lazy(() => import('./pages/Verify.jsx'));
const WritingTest = lazy(() => import('./pages/WritingTest.jsx'));
const Evidence = lazy(() => import('./pages/Evidence.jsx'));
const Read = lazy(() => import('./pages/Read.jsx'));
const Studies = lazy(() => import('./pages/Studies.jsx'));
const Limits = lazy(() => import('./pages/Limits.jsx'));
const Snowball = lazy(() => import('./pages/Snowball.jsx'));
const InteractiveBook = lazy(() => import('./components/InteractiveBook.jsx'));
const Learn = lazy(() => import('./pages/Learn.jsx'));
const Gallery = lazy(() => import('./pages/Gallery.jsx'));
const Council = lazy(() => import('./pages/Council.jsx'));
const Portfolio = lazy(() => import('./pages/Portfolio.jsx'));
const Projects = lazy(() => import('./pages/Projects.jsx'));
const Project = lazy(() => import('./pages/Project.jsx'));
const NewProject = lazy(() => import('./pages/NewProject.jsx'));
const Figures = lazy(() => import('./pages/Figures.jsx'));
const Comments = lazy(() => import('./pages/Comments.jsx'));
const ArabicWriting = lazy(() => import('./pages/ArabicWriting.jsx'));
const Plans = lazy(() => import('./pages/Plans.jsx'));
const Check = lazy(() => import('./pages/Check.jsx'));
const Tools = lazy(() => import('./pages/Tools.jsx'));
const Ask = lazy(() => import('./pages/Ask.jsx'));
const SignIn = lazy(() => import('./pages/SignIn.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));
const Welcome = lazy(() => import('./pages/Welcome.jsx'));
const SpecificAims = lazy(() => import('./pages/SpecificAims.jsx'));
const Alerts = lazy(() => import('./pages/Alerts.jsx'));
const Hub = lazy(() => import('./pages/Hub.jsx'));
const McpConnect = lazy(() => import('./pages/McpConnect.jsx'));

// Until Firebase says who is here, the app does not know whether to show the
// sign-in page; an account kept on the device from last time lets them straight in.
setStore('cloud', { ...getStore('cloud', {}), authChecked: false });

// The pages of the bottom bar and the project page are read ahead once the app is still, so the first tap on each does not wait for its file.
const AHEAD = [() => import('./pages/Home.jsx'), () => import('./pages/Assistant.jsx'), () => import('./pages/Project.jsx'), () => import('./pages/Library.jsx'), () => import('./pages/Tools.jsx'), () => import('./pages/Check.jsx')];
const whenStill = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 8000 }) : setTimeout(fn, 1500));
function readAhead() {
  const next = (i) => { if (i < AHEAD.length) whenStill(() => { AHEAD[i]().catch(() => {}).then(() => next(i + 1)); }); };
  setTimeout(() => next(0), 2500);
}

const Splash = () => <div className="grid min-h-[60vh] place-items-center"><Logo size={56} animate /></div>;

function Paused() {
  const [settings] = useStore('settings', {});
  const [account] = useStore('account', null);
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  return (
    <main className="pt-safe mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <PauseCircle size={48} className="text-amber-600" aria-hidden="true" />
      <h1 className="text-[22px] font-bold">{L('This account is paused', 'هذا الحساب موقوف')}</h1>
      <p className="muted text-[15px] leading-6">
        {L('An administrator has paused it. Contact the person who runs the app to switch it back on.', 'أوقفه أحد المديرين. تواصل مع المسؤول عن التطبيق لإعادة تفعيله.')}
      </p>
      <p className="muted text-sm" dir="ltr">{account?.email}</p>
      <button type="button" className="btn-soft justify-center" onClick={() => import('./lib/cloud.js').then((m) => m.signOutHere())}>
        <LogOut size={17} aria-hidden="true" /> {L('Sign out', 'خروج')}
      </button>
    </main>
  );
}

/** Registration is required for every service, including printed companion QR routes. */
function AuthGate({ children }) {
  const [account] = useStore('account', null);
  const [cloud] = useStore('cloud', {});
  const { pathname } = useLocation();
  const started = useRef(false);
  // Every destination now uses the account lifecycle, including QR links.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    import('./lib/cloud.js').then(m => m.resumeCloud());
    import('./lib/reviewrunner.js').then(m => m.resumeReviews());
    import('./lib/panelrunner.js').then(m => m.resumePanels());
    import('./lib/readingrunner.js').then(m => m.resumeReading());
    import('./lib/pipelinerunner.js').then(m => m.resumePipelines());
    import('./lib/analysisrunner.js').then(m => m.resumeAnalyses());
    import('./lib/progresskeeper.js').then(m => m.startProgress());
    import('./lib/reminders.js').then(m => m.listenForReminderTaps());
    readAhead();
  }, [pathname]);
  if (!cloud?.authChecked) return <Splash />;
  if (account?.uid) return account.status === 'blocked' ? <Paused /> : children;
  return <SignIn />;
}

// Four main destinations: home, practical workspace, learning and standalone tools.
// `also` names the other pages that belong to a tab, so the bar always shows where you are.
const ITEMS = [
  { to: '/', icon: House, label: 'Home', ar: 'الرئيسية', also: /^\/services(\/|$)/ },
  { to: '/assistant', icon: FlaskConical, label: 'Workspace', ar: 'مساحة البحث', also: /^\/(project|projects)(\/|$)/ },
  { to: '/education', icon: BookOpen, label: 'Learn', ar: 'التعلم', also: /^\/(learn|book|gallery)(\/|$)/ },
  { to: '/tools', icon: LayoutGrid, label: 'Tools', ar: 'الأدوات', also: /^\/(literature|library|ask|clinical|snowball|alerts|read|pdf|podcast)(\/|$)/ },
];

// Publishing answers to several addresses: the old ones are replaced by the
// canonical one instead of falling through to another page.
function PublishingRedirect() {
  const { pathname, search } = useLocation();
  const { redirect } = publishingRoute(pathname, search);
  return <Navigate to={scopedRedirect(redirect || '/publishing?tab=journals',search)} replace />;
}

// Old guide links (/path/develop) now start a project on that pathway.
function PathRedirect() {
  const { id } = useParams();
  return <Navigate to={`/project/new?path=${id}`} replace />;
}

// The pipeline, the screening page and the meta-analysis page are one workspace now.
function StudiesRedirect() {
  const { pathname, search } = useLocation();
  return <Navigate to={scopedRedirect(studiesUrl(pathname, search),search)} replace />;
}

// Preserve explicit project context when a bookmarked older tool changes address.
function scopedRedirect(to, search) {
  const [pathname, query=''] = to.split('?');
  const next = new URLSearchParams(query);
  const old = new URLSearchParams(search);
  for (const key of ['project','text','fromStage']) if(old.has(key)) next.set(key,old.get(key));
  return pathname+(next.size?'?'+next:'');
}
function LegacyToolRedirect({ to }) {
  const { search }=useLocation();
  return <Navigate to={scopedRedirect(to,search)} replace/>;
}

// Critical appraisal is read beside the paper now, on the reading page.
function StudioOrAppraisal() {
  const {search}=useLocation();
  return new URLSearchParams(search).get('tab') === 'analysis' ? <Navigate to={scopedRedirect('/read?open=appraise',search)} replace /> : <Studio />;
}

// Three pages for comments are one page with three parts.
function CommentsRedirect({ part }) {
  const q = new URLSearchParams(useLocation().search);
  q.set('part', part);
  return <Navigate to={`/comments?${q}`} replace />;
}

// "Before you submit" and the Trust report are lines of Check my document now.
function CheckRedirect({ open = '' }) {
  const q = new URLSearchParams(useLocation().search);
  if (open) q.set('open', open);
  return <Navigate to={`/check${q.toString() ? `?${q}` : ''}`} replace />;
}

// The module pages (/module/writing) gave way to the project's stages and the Tools tab.
function ModuleRedirect() {
  const { id } = useParams();
  const {search}=useLocation();
  const projectId=explicitScope('',search)?.id;
  const stage={proposal:'proposal',literature:'literature',data:'data',analysis:'data',writing:'write',publishing:'publish'}[id];
  return <Navigate to={projectId && stage ? `/project/${encodeURIComponent(projectId)}?stage=${stage}` : oldModuleTo(id)} replace />;
}

export function BottomNav() {
  const [settings] = useStore('settings', {});
  const arabic = settings.lang === 'ar';
  const location = useLocation();
  const now = location.pathname;
  const pathname = useNextPage() || now; // the tab lights at the tap, not when its page is ready
  // Shown on project pages too (Malaz thesis test, 2026-12-16: the bar vanished there); the
  // Assistant and Document buttons sit in a strip just above it.
  if (serviceForPath(pathname) !== 'assistant') return null;
  const selected=explicitScope(now,location.search);
  const scoped=selected?.id && !['/project/new'].includes(pathname);
  const matching=ITEMS.find(item=>pathname===item.to || item.also?.test(pathname))?.to;
  const activeTab=scoped ? '/assistant' : matching || (placeForPath(pathname,location.search)?'/tools':null);
  // Nile and Nubia bottom bar: full width, a soft pill behind the current section.
  return (
    <nav className="ux-tabbar pb-safe fixed inset-x-0 bottom-0 z-30" aria-label="Main">
      <div className="mx-auto grid max-w-2xl grid-cols-4 gap-1 px-3 py-1.5">
        {ITEMS.map(({ to, icon: Icon, label, ar, also }) => {
          const here = activeTab===to;
          return (
            <Link
              key={to}
              to={to}
              aria-current={here ? 'page' : undefined}
              className="ux-tab flex flex-col items-center justify-center gap-0.5 rounded-[14px] text-[11px] leading-[17px]"
            >
              <span className="ux-tab-icon">
                <Icon size={22} strokeWidth={here ? 2.2 : 1.8} />
              </span>
              <span className="max-w-full truncate">{arabic ? ar : label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

// Light, dark or follow the phone. Kept in settings.theme; the design tokens read <html data-theme>.
function useTheme() {
  const [settings] = useStore('settings', {});
  const theme = settings.theme || 'system';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const dark = theme === 'dark' || (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0D1724' : '#173B61');
  }, [theme]);
}

// English is the main language; Arabic turns the whole interface right to left.
function useLanguage() {
  const [settings] = useStore('settings', {});
  const arabic = settings.lang === 'ar';
  useEffect(() => {
    document.documentElement.dir = arabic ? 'rtl' : 'ltr';
    document.documentElement.lang = arabic ? 'ar' : 'en';
  }, [arabic]);
}

// Each page opened is one page view in the usage analytics (Settings can turn it off).
function PageViews() {
  const { pathname } = useLocation();
  useEffect(() => { import('./lib/analytics.js').then((m) => m.trackPage(pathname)).catch(() => {}); }, [pathname]);
  return null;
}

export default function App() {
  useTheme();
  useLanguage();
  // Numerals: Arabic-Indic in Arabic prose, Latin in tables, references and
  // technical values (owner, 18 Dec 2026). One pass over the screen, then
  // again for whatever the app renders next.
  useEffect(() => watchNumerals(), []);
  return (
    <AppRouter>
      <Suspense fallback={<Splash />}>
      <AuthGate>
      <PageError>
      <AssistantAccessGate>
      <ProjectRouteGate>
      <Routes>
        <Route path="/" element={<Home />} />
        {/* The three gates of the main page (27 Dec 2026). */}
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/education" element={<Education />} />
        <Route path="/companion" element={<Companion />} />
        <Route path="/services" element={<Services />} />
        <Route path="/services/:id" element={<ServiceRequest />} />
        <Route path="/services/chat/:id" element={<ServiceChat />} />
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/literature" element={<Literature />} />
        <Route path="/library" element={<Library />} />
        <Route path="/citation" element={<Citation />} />
        <Route path="/studio" element={<StudioOrAppraisal />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/screening" element={<StudiesRedirect />} />
        <Route path="/podcast" element={<Podcast />} />
        <Route path="/proposal" element={<Proposal />} />
        <Route path="/data" element={<Data />} />
        <Route path="/analysis" element={<Analysis />} />
        {PUBLISHING_ROUTE_PATHS.map((path) => (
          <Route key={path} path={path} element={path.startsWith('/module') ? <PublishingRedirect /> : <Publishing />} />
        ))}
        <Route path="/journal-fit" element={<LegacyToolRedirect to="/publishing?tab=journals" />} />
        <Route path="/meta" element={<StudiesRedirect />} />
        <Route path="/studies" element={<Studies />} />
        {/* The home page's voice button opens this. A redirect here drew a blank page (live check, 2026-12-16), so it opens the page itself. */}
        <Route path="/clinical" element={<Ask start="clinical" />} />
        <Route path="/ask" element={<Ask />} />
        <Route path="/signin" element={<SignIn />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/case-report" element={<CaseReport />} />
        <Route path="/pdf" element={<LegacyToolRedirect to="/read?open=papers,ask" />} />
        <Route path="/thesis" element={<Thesis />} />
        {/* "Start my research" is the one question on Home now. */}
        <Route path="/wizard" element={<Navigate to="/project/new" replace />} />
        <Route path="/questionnaire" element={<Questionnaire />} />
        <Route path="/sample-size" element={<SampleSizePage />} />
        <Route path="/child-health" element={<ChildHealth />} />
        <Route path="/verify" element={<Verify />} />
        <Route path="/writing-test" element={<WritingTest />} />
        <Route path="/evidence" element={<Evidence />} />
        <Route path="/read" element={<Read />} />
        <Route path="/pipeline" element={<StudiesRedirect />} />
        <Route path="/limits" element={<Limits />} />
        <Route path="/snowball" element={<Snowball />} />
        <Route path="/learn" element={<Education />} />
        <Route path="/book" element={<Education />} />
        <Route path="/gallery" element={<Education />} />
        <Route path="/council" element={<Council />} />
        <Route path="/portfolio" element={<Portfolio />} />
        <Route path="/figures" element={<Figures />} />
        <Route path="/comments" element={<Comments />} />
        <Route path="/supervisor" element={<CommentsRedirect part="supervisor" />} />
        <Route path="/arabic-writing" element={<ArabicWriting />} />
        <Route path="/plans" element={<Plans />} />
        <Route path="/check" element={<Check />} />
        {/* One check of a document (step 3 of the simpler flow): the older reports open it. */}
        <Route path="/trust" element={<CheckRedirect open="send" />} />
        <Route path="/submit-check" element={<CheckRedirect />} />
        <Route path="/specific-aims" element={<SpecificAims />} />
        <Route path="/response-builder" element={<CommentsRedirect part="reviewers" />} />
        <Route path="/comment-round" element={<CommentsRedirect part="word" />} />
        <Route path="/alerts" element={<Alerts />} />
        <Route path="/hub" element={<Hub />} />
        <Route path="/mcp-connect" element={<McpConnect />} />
        <Route path="/tools" element={<Tools />} />
        <Route path="/module/:id" element={<ModuleRedirect />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/project/new" element={<NewProject />} />
        <Route path="/project/:id" element={<Project />} />
        <Route path="/path/:id" element={<PathRedirect />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <DocButton />
      </ProjectRouteGate>
      </AssistantAccessGate>
      </PageError>
      <NewVersionBar />
      <ErrorPopup />
      <WorkingSign />
      <AiNotice />
      <SavedFile />
      <AppUpdate />
      <BottomNav />
      <PageViews />
      </AuthGate>
      </Suspense>
    </AppRouter>
  );
}
