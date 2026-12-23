import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle2, Circle, ExternalLink, GraduationCap, PlayCircle } from 'lucide-react';
import { Page, CopyButton, Info } from '../components/ui.jsx';
import { tabFromUrl } from '../lib/modules.js';
import { useStore } from '../lib/store.js';
import VideoLessons from '../components/VideoLessons.jsx';
import SprintMode from '../components/SprintMode.jsx';

// Curated open resources. Licences checked Dec 2026: NC licences mean
// link/share with attribution in the free app; do not sell the content
// itself. Videos are linked/embedded from source, never rehosted.
const BOOKS = [
  {
    title: 'The Pathway to Publishing: A Guide to Quantitative Writing in the Health Sciences',
    authors: 'Luby & Southern (eds.), Springer 2022',
    licence: 'Open access (CC BY)',
    why: 'Written for early-career and second-language authors; lessons organised as common errors. Closest match to our users.',
    url: 'https://link.springer.com/book/10.1007/978-3-030-98175-4',
    module: 'Publishing',
  },
  {
    title: 'Writing in the Sciences: Exploring Conventions of Scientific Discourse',
    authors: 'Penrose & Katz, Parlor Press open-access edition 2020',
    licence: 'CC BY-NC-SA 4.0',
    why: '326-page textbook: research reports, proposals, presentations, ethics. Free PDF.',
    url: 'https://parlorpress.com/products/writing-in-the-sciences-exploring-conventions-of-scientific-discourse',
    module: 'Writing studio',
  },
  {
    title: 'An Introduction to Research for Nursing Students',
    authors: 'BCcampus open textbook (Pressbooks)',
    licence: 'CC BY-NC 4.0',
    why: 'Health-research methods with learning outcomes per chapter; literature review chapter is excellent.',
    url: 'https://pressbooks.bccampus.ca/introductiontoresearch/chapter/chapter-4-reviewing-and-synthesizing-the-literature/',
    module: 'Literature',
  },
  {
    title: 'Research Methods (open textbook)',
    authors: 'BCcampus / Saylor-derived (Pressbooks)',
    licence: 'CC BY-NC-SA 3.0',
    why: 'Full methods course in book form: paradigms, ethics, question, measurement, qualitative and quantitative.',
    url: 'https://pressbooks.bccampus.ca/researchmethods/open/download?type=pdf',
    module: 'Proposal',
  },
  {
    title: 'Building Blocks of Academic Writing',
    authors: 'Carellin Brooks, BCcampus 2020',
    licence: 'CC BY-NC 4.0',
    why: 'Paragraphs, research, citation, revising — foundations for writers starting in English.',
    url: 'https://pressbooks.bccampus.ca/',
    module: 'Writing studio',
  },
];

const COURSES = [
  {
    title: 'Writing in the Sciences — Stanford (Kristin Sainani)',
    format: '8 video lessons, self-paced, free',
    licence: 'Free course (certificate optional/paid)',
    why: 'The standard free scientific-writing course: clarity, verbs, manuscript format, peer review, authorship ethics.',
    url: 'https://www.classcentral.com/course/coursera-sciwrite-464?review-id=21377',
    module: 'Writing studio',
  },
  {
    title: 'Rising Scholars (formerly AuthorAID) — research writing pathway',
    format: 'Free online courses + mentoring, INASP',
    licence: 'Free for Global South researchers',
    why: 'Built for researchers in low- and middle-income countries: writing, publishing, proposals, mentoring, resources in Arabic too.',
    url: 'https://risingscholars.net/',
    module: 'Publishing',
  },
  {
    title: 'MIT OpenCourseWare',
    format: 'Full course materials + lecture videos',
    licence: 'CC BY-NC-SA',
    why: 'Statistics, epidemiology and writing courses from MIT, free with attribution.',
    url: 'https://ocw.mit.edu/',
    module: 'Analysis',
  },
  {
    title: 'OpenLearn — The Open University',
    format: 'Free short courses',
    licence: 'CC BY-NC-SA (most)',
    why: 'Research skills, academic writing and statistics short courses with statements of participation.',
    url: 'https://www.open.edu/openlearn/',
    module: 'Proposal',
  },
];

function ResourceCard({ item, done, onToggle, icon: Icon }) {
  return (
    <div className="card">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-700">
          <Icon size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-extrabold leading-snug">{item.title}</p>
          <p className="muted mt-0.5 text-[13px]">{item.authors || item.format}</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">{item.why}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="chip bg-emerald-50 text-emerald-800">{item.licence}</span>
            <span className="chip bg-slate-100 text-slate-600">Pairs with: {item.module}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <a className="btn-primary" href={item.url} target="_blank" rel="noreferrer">
              Open <ExternalLink size={15} />
            </a>
            <button className="btn-ghost" onClick={onToggle}>
              {done ? <CheckCircle2 size={16} className="text-emerald-600" /> : <Circle size={16} />}
              {done ? 'Done' : 'Mark done'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const PATH = [
  { part: 'Part I · Foundations', chapters: 'Research journey · Ethics & integrity · Paradigms', module: 'Learn + Limits', to: '/limits', task: 'Read the ethics chapter; write your integrity rules.' },
  { part: 'Part II · Idea to question', chapters: 'Choosing a topic · Literature search · Problem, question, objectives', module: 'Literature + Proposal', to: '/literature', task: 'Run a search strategy; draft a PICO question.' },
  { part: 'Part III · Designing the study', chapters: 'Design · Sampling & sample size · Instruments · Proposal', module: 'Proposal + Data', to: '/proposal', task: 'Build a proposal; justify the sample size.' },
  { part: 'Part IV · Analysing data', chapters: 'Descriptives · Inferential tests · Regression · Qualitative', module: 'Data + Analysis', to: '/analysis', task: 'Clean a dataset; run the suggested plan.' },
  { part: 'Part V · Writing & publishing', chapters: 'IMRaD · Abstract · References · Submission', module: 'Studio + Publishing + Verify', to: '/publishing', task: 'Readiness scan; verify every reference.' },
];

const SPRINT = [
  { level: 'Easy', color: '#16A34A', tasks: [
    ['Import 50 records and remove duplicates', '/studies?at=screen'],
    ['Screen 20 abstracts with keyword highlighting', '/studies?at=screen'],
    ['Convert one median (IQR) to mean ± SD', '/studies?at=combine&show=meta'],
    ['Extract numbers from one published graph', '/studies?at=combine&show=meta'],
  ] },
  { level: 'Medium', color: '#D97706', tasks: [
    ['Screen 200 records with exclusion reasons', '/studies?at=screen'],
    ['AI-extract 5 studies and check every field', '/studies?at=extract&show=extract'],
    ['Assess RoB 2 for 3 trials', '/studies?at=extract&show=rob'],
    ['Translate your search for Embase and Cochrane', '/literature'],
  ] },
  { level: 'Hard', color: '#DC2626', tasks: [
    ['Full-text screening with claim → source checks', '/evidence'],
    ['Pool a prevalence meta-analysis with subgroups', '/studies?at=combine&show=meta'],
    ['PRISMA flow + GRADE summary of findings', '/studies?at=combine&show=meta'],
    ['Registration fields ready for PROSPERO', '/proposal'],
  ] },
];

const CHECKLISTS = {
  'Proposal checklist': [
    'Research question is one sentence, answerable',
    'Local evidence cited (your country/region)',
    'Design matches the question',
    'Sample size justified with formula and inputs',
    'Variables defined with measurement tools',
    'Ethics: consent, confidentiality, approvals',
    'Timeline and budget realistic',
    'References verified, none invented',
  ],
  'Manuscript submission checklist': [
    'Structured abstract within word limit',
    'Methods reproducible by a stranger',
    'Tables stand alone with titles and footnotes',
    'Every number in text matches tables',
    'References verified and in journal style',
    'Ethics approval and consent stated',
    'Funding, conflicts, contributions declared',
    'AI use disclosed honestly',
    'Cover letter and waiver letter ready',
  ],
  'Systematic review checklist': [
    'Protocol registered (PROSPERO) before screening',
    'Search translated per database, log kept (PRISMA-S)',
    'Duplicates removed and counted',
    'Exclusion reasons recorded at full text',
    'Risk of bias assessed per study',
    'Heterogeneity explored (subgroups)',
    'GRADE certainty rated per outcome',
  ],
};

export default function Learn() {
  const [done, setDone] = useStore('learnDone', {});
  const [checks, setChecks] = useStore('learnChecks', {});
  const [tab, setTab] = useState(() => tabFromUrl(['path', 'videos', 'books', 'sprint', 'checklists', 'cards'], 'path'));
  const [consent, setConsent] = useState({ title: '', researcher: '', institution: '' });
  const toggle = (title) => setDone({ ...done, [title]: !done[title] });
  const total = BOOKS.length + COURSES.length;
  const finished = [...BOOKS, ...COURSES].filter((item) => done[item.title]).length;
  const sprintTotal = SPRINT.flatMap((g) => g.tasks).length;
  const sprintDone = SPRINT.flatMap((g) => g.tasks).filter(([task]) => checks[task]).length;

  const checkRow = (label, to) => (
    <div key={label} className="flex items-center gap-2.5 rounded-2xl bg-slate-50 p-3">
      <button aria-label="Toggle done" onClick={() => setChecks({ ...checks, [label]: !checks[label] })}>
        {checks[label]
          ? <CheckCircle2 size={22} className="text-emerald-600" />
          : <Circle size={22} className="text-slate-300" />}
      </button>
      <p className={`flex-1 text-sm font-semibold ${checks[label] ? 'text-slate-400 line-through' : ''}`}>{label}</p>
      {to && <Link className="btn-soft shrink-0 px-3 text-sm" to={to}>Open</Link>}
    </div>
  );

  return (
    <Page title="Learning module" subtitle="Path, open books, video courses, sprint tasks, checklists">
      <div className="card bg-brand-800 text-white">
        <p className="flex items-center gap-2 font-extrabold">
          <GraduationCap size={20} /> Learn research, then do it here
        </p>
        <p className="mt-1 text-sm text-brand-100">
          {finished} of {total} resources done · {sprintDone} of {sprintTotal} sprint tasks done.
          Structure follows the five-part path of The Researcher's Masterguide
          (Dr Gazy A.A. Ebrahim, Omdurman) — chapter map only; read the book itself
          for the teaching.
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/20">
          <div className="h-full bg-gold-400"
            style={{ width: `${((finished + sprintDone) / (total + sprintTotal)) * 100}%` }} />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[['path', 'Learning path'], ['videos', 'Video lessons'], ['books', 'Books & courses'], ['sprint', 'SR Sprint'],
          ['checklists', 'Checklists & forms'], ['cards', 'Illustration cards']].map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)}
            className={`chip ${tab === id ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'path' && PATH.map((step) => (
        <section key={step.part} className="card space-y-2">
          <h3 className="font-extrabold">{step.part}</h3>
          <p className="muted text-sm">{step.chapters}</p>
          <p className="text-sm font-semibold">In this app: {step.module}</p>
          {checkRow(step.task, step.to)}
        </section>
      ))}

      {tab === 'books' && (
        <>
          <h2 className="px-1 pt-1 text-lg font-extrabold">Open books</h2>
          {BOOKS.map((item) => (
            <ResourceCard key={item.title} item={item} icon={BookOpen}
              done={!!done[item.title]} onToggle={() => toggle(item.title)} />
          ))}
          <h2 className="px-1 pt-1 text-lg font-extrabold">Free video courses</h2>
          {COURSES.map((item) => (
            <ResourceCard key={item.title} item={item} icon={PlayCircle}
              done={!!done[item.title]} onToggle={() => toggle(item.title)} />
          ))}
          <p className="muted px-1 text-[13px] leading-relaxed">
            Licence note: CC BY-NC resources may be shared free with attribution but not sold.
            This library links to the originals and never rehosts their content.
          </p>
        </>
      )}

      {tab === 'videos' && <VideoLessons />}
      {tab === 'sprint' && <SprintMode />}
      {tab === 'sprint' && (
        <>
          <p className="flex items-center gap-1 px-1 text-[13px] font-semibold text-slate-500">
            How the sprint works
            <Info title="Systematic-review sprint">A practical systematic-review sprint: graded tasks done inside this app,
              ending with a portfolio you can show a research team. Tick each task only when the work itself is done.</Info>
          </p>
          {SPRINT.map((group) => (
            <section key={group.level} className="card space-y-2">
              <h3 className="font-extrabold" style={{ color: group.color }}>{group.level}</h3>
              {group.tasks.map(([task, to]) => checkRow(task, to))}
            </section>
          ))}
          <section className="card space-y-2">
            <h3 className="flex items-center gap-1 font-extrabold">Your portfolio<Info title="Your portfolio">When the sprint is done, copy this summary for a team application.</Info></h3>
            <CopyButton label="Copy portfolio summary" text={[
              'Systematic review skills portfolio',
              ...SPRINT.flatMap((g) => g.tasks
                .filter(([task]) => checks[task])
                .map(([task]) => `- [${g.level}] ${task}`)),
              `Completed ${sprintDone} of ${sprintTotal} graded tasks in Easy Research Assistant.`,
            ].join('\n')} />
          </section>
        </>
      )}

      {tab === 'checklists' && (
        <>
          {Object.entries(CHECKLISTS).map(([name, items]) => (
            <section key={name} className="card space-y-2">
              <h3 className="font-extrabold">{name}</h3>
              {items.map((item) => checkRow(item))}
            </section>
          ))}
          <section className="card space-y-3">
            <h3 className="flex items-center gap-1 font-extrabold">Informed consent form (template)<Info title="Informed consent form (template)">Our own wording — adapt to your institution and ethics committee.</Info></h3>
            <input className="input" placeholder="Study title" value={consent.title}
              onChange={(e) => setConsent({ ...consent, title: e.target.value })} />
            <input className="input" placeholder="Researcher name" value={consent.researcher}
              onChange={(e) => setConsent({ ...consent, researcher: e.target.value })} />
            <input className="input" placeholder="Institution" value={consent.institution}
              onChange={(e) => setConsent({ ...consent, institution: e.target.value })} />
            <CopyButton label="Copy consent form" text={[
              `INFORMED CONSENT — ${consent.title || '[study title]'}`,
              `Researcher: ${consent.researcher || '[name]'} · ${consent.institution || '[institution]'}`,
              '',
              'You are invited to take part in a research study. Participation is voluntary.',
              'You may withdraw at any time without giving a reason and without any effect on your care.',
              'Your information will be kept confidential, stored without your name, and reported only in grouped form.',
              'There are no direct benefits promised; findings may help future patients.',
              '',
              'I have read and understood the information above and agree to take part.',
              'Name: __________  Signature: __________  Date: __________',
            ].join('\n')} />
          </section>
        </>
      )}

      {tab === 'cards' && (
        <section className="card space-y-3">
          <h3 className="flex items-center gap-1 font-extrabold">Illustration gallery<Info title="Illustration gallery">Eight original teaching cards — mean vs median, p-values, confidence
            intervals, bias and more. Download and share with attribution.</Info></h3>
          <Link className="btn-primary w-full" to="/gallery">Open the gallery</Link>
          <p className="muted text-sm">
            Tip: turn any card into a one-minute reel or podcast episode from the
            Podcast module, citing the card as your visual.
          </p>
        </section>
      )}
    </Page>
  );
}
