import { Link } from 'react-router-dom';
import { FolderKanban, Plus } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { useStore } from '../lib/store.js';
import ProjectList from '../components/ProjectList.jsx';
import StudyBlock from '../components/StudyBlock.jsx';

// Projects have a page of their own, opened from the icon at the top of Home.
export default function Projects() {
  const [settings] = useStore('settings', {});
  const [projects] = useStore('projects', []);
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  const n = projects.length;
  return (
    <Page title={L('Your projects', 'مشاريعك')} back="/">
      <div className="space-y-4 px-4 pt-4">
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
