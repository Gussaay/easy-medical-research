import { Link } from 'react-router-dom';
import { CheckCircle2, FolderKanban, Plus, X } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { setStore, useStore } from '../lib/store.js';
import ProjectList from '../components/ProjectList.jsx';
import StudyBlock from '../components/StudyBlock.jsx';

// Projects have a page of their own, opened from the icon at the top of Home.
export default function Projects() {
  const [settings] = useStore('settings', {});
  const [projects] = useStore('projects', []);
  // A project deleted a moment ago, so the page says it is gone instead of just dropping the row.
  const [gone] = useStore('projectGone', null);
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  const n = projects.length;
  return (
    <Page title={L('Your projects', 'مشاريعك')} back="/">
      <div className="space-y-4 px-4 pt-4">
        {gone?.name && (
          <div role="status" data-project-gone="true" className="flex items-start gap-2 rounded-[14px] border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[14px] leading-6 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-100">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {L(`“${gone.name}” is deleted, and everything kept for it is gone.`, `حُذف «${gone.name}»، ومعه كل ما حُفظ له.`)}
            </span>
            <button type="button" onClick={() => setStore('projectGone', null)} aria-label={L('Dismiss', 'إغلاق')}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-emerald-100 dark:hover:bg-emerald-800/40">
              <X size={16} aria-hidden="true" />
            </button>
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
