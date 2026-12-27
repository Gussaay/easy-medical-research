import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { BookMarked, CheckCircle2, FolderKanban, ListChecks, Plus, X } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { setStore, useStore } from '../lib/store.js';
import ProjectList from '../components/ProjectList.jsx';
import StudyBlock from '../components/StudyBlock.jsx';
import { homeKpis } from '../lib/homefacts.js';

const GONE_MS = 12000;

// Every project, with the figures that used to sit on Home. Opened from Home.
export default function Projects() {
  const [settings] = useStore('settings', {});
  const [projects] = useStore('projects', []);
  // A project deleted a moment ago, so the page says it is gone instead of just dropping the row.
  // The words clear by themselves after a while, and an old message is never shown again.
  const [lastGone] = useStore('projectGone', null);
  const goneFor = lastGone ? Date.now() - (Number(lastGone.at) || 0) : 0;
  const stays = lastGone?.elsewhere ? 86_400_000 : GONE_MS;
  const gone = lastGone && goneFor < stays ? lastGone : null;
  useEffect(() => {
    if (!lastGone) return undefined;
    const t = setTimeout(() => setStore('projectGone', null), Math.max(0, stays - (Date.now() - (Number(lastGone.at) || 0))));
    return () => clearTimeout(t);
  }, [lastGone?.id, lastGone?.at]);
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  const [library] = useStore('library', []);
  const [progress] = useStore('projectProgress', {});
  const n = projects.length;
  const kpis = homeKpis({ projects, library, progress });
  return (
    <Page title={L('Your projects', 'مشاريعك')} back="/assistant">
      <div className="space-y-4 px-4 pt-4">
        {gone?.name && (
          <div role="status" data-project-gone="true" className="flex items-start gap-2 rounded-[14px] border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[14px] leading-6 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-100">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {gone.elsewhere ? L(`“${gone.name}” was deleted on another device, so it is gone here too.`, `حُذف «${gone.name}» على جهاز آخر، فاختفى من هنا أيضًا.`) : L(`“${gone.name}” is deleted, and everything kept for it is gone.`, `حُذف «${gone.name}»، ومعه كل ما حُفظ له.`)}
            </span>
            <button type="button" onClick={() => setStore('projectGone', null)} aria-label={L('Dismiss', 'إغلاق')}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-emerald-100 dark:hover:bg-emerald-800/40">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {n > 0 && (
          <div className="hero st-stats rounded-[20px] p-3" aria-label={L('Your work in figures', 'عملك بالأرقام')}>
            {[[kpis.projects, FolderKanban], [kpis.papers, BookMarked], [kpis.steps, ListChecks]].map(([k, Icon]) => (
              <div key={k.en}>
                <Icon size={16} className="st-stat-icon" aria-hidden="true" />
                <b className="tabular">{k.n}</b>
                <span>{L(k.en, k.ar)}</span>
                <small>{L(k.subEn, k.subAr)}</small>
              </div>
            ))}
          </div>
        )}
        <StudyBlock id="projects-page" n={n || null} icon={n ? null : FolderKanban} title={n ? L(`${n === 1 ? 'project' : 'projects'}, the most recent first`, 'مشروع، الأحدث أولًا') : L('Start your first project', 'ابدأ مشروعك الأول')}
          bodyClassName="st-bb space-y-3">
          {n > 0 && (
            <Link to="/project/new" className="btn-primary min-h-[44px] w-full px-4 text-[15px]">
              <Plus size={18} aria-hidden="true" /> {L('New project', 'مشروع جديد')}
            </Link>
          )}
          <ProjectList L={L} />
        </StudyBlock>
      </div>
    </Page>
  );
}
