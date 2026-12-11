import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { PathwayChoice } from './Project.jsx';
import { pathwayById } from '../lib/pathways.js';
import { createProject } from '../lib/projects.js';
import { useArabic } from '../lib/lang.js';

// Start a project: give it a name and the pathway it follows.
export default function NewProject() {
  const [params] = useSearchParams();
  const arabic = useArabic();
  const navigate = useNavigate();
  const L = (en, ar) => (arabic ? ar : en);
  const [name, setName] = useState('');
  const [pathway, setPathway] = useState(pathwayById(params.get('path'))?.id || '');
  // Picked on Home already: show it as one line, not the three choices again.
  const [choosing, setChoosing] = useState(!pathwayById(params.get('path')));
  const picked = pathwayById(pathway);

  const create = (e) => {
    e.preventDefault();
    if (!name.trim() || !pathway) return;
    const project = createProject(name, pathway);
    navigate(`/project/${project.id}`, { replace: true });
  };

  return (
    <Page title={L('New project', 'مشروع جديد')} back="/">
      <form onSubmit={create} className="space-y-5">
        <label className="block space-y-1.5">
          <span className="text-[15px] font-semibold">{L('What is the project called?', 'ما اسم المشروع؟')}</span>
          <input
            className="input"
            value={name}
            dir="auto"
            autoFocus
            onChange={(e) => setName(e.target.value)}
            placeholder={L('For example: Zinc in childhood diarrhoea', 'مثال: الزنك في إسهال الأطفال')}
          />
        </label>
        {choosing || !picked ? (
          <div className="space-y-2">
            <p className="text-[15px] font-semibold">{L('Which pathway does it follow?', 'أي مسار يتبع؟')}</p>
            <PathwayChoice L={L} value={pathway} onPick={setPathway} />
          </div>
        ) : (
          <div className={`mod-${picked.tone} flex items-center gap-3 rounded-[16px] border border-line bg-card px-3.5 py-2.5`}>
            <span className="mod-solid grid h-9 w-9 shrink-0 place-items-center rounded-[11px]"><picked.icon size={18} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1 text-[15px] font-semibold">{L(picked.title, picked.ar)}</span>
            <button type="button" className="shrink-0 text-[14px] font-semibold text-brand-800 underline" onClick={() => setChoosing(true)}>
              {L('Change', 'تغيير')}
            </button>
          </div>
        )}
        <button type="submit" disabled={!name.trim() || !pathway} className="btn-primary min-h-[52px] w-full text-[16px]">
          {L('Create project', 'أنشئ المشروع')} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" />
        </button>
      </form>
    </Page>
  );
}
