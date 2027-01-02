import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import StartChoices from '../components/StartChoices.jsx';
import { beginningById, beginningOf, pathwayById, routeFor } from '../lib/pathways.js';
import { EMPTY_GUIDE, createProject } from '../lib/projects.js';
import { projectToolUrl } from '../lib/projectscope.js';
import { track, trackStep } from '../lib/analytics.js';
import { useArabic } from '../lib/lang.js';

// Start a project: what you have, and what to call it.
export default function NewProject() {
  const [params] = useSearchParams();
  const arabic = useArabic();
  const navigate = useNavigate();
  const L = (en, ar) => (arabic ? ar : en);
  const [name, setName] = useState('');
  // ?path= is how older links named it.
  const asked = beginningById(params.get('have')) || beginningOf(params.get('path'));
  const [have, setHave] = useState(asked?.id || '');
  // Answered on Home already: show it as one line, not the four choices again.
  const [choosing, setChoosing] = useState(!asked);
  const picked = beginningById(have);

  const create = (e) => {
    e.preventDefault();
    if (!name.trim() || !picked) return;
    const project = createProject(name, picked.pathway, { ...EMPTY_GUIDE, start: picked.start }, picked.study ? { study: picked.study } : {});
    const route = picked.start ? routeFor(pathwayById(picked.pathway), picked.start, picked.study) : [];
    if (route[0]) {
      const where = { pathway: picked.pathway, start: picked.start };
      track('route_chosen', { ...where, steps: route.length });
      trackStep('step_reached', { ...where, step: route[0].id, index: 0, total: route.length });
    }
    navigate(picked.id === 'existing-proposal' ? projectToolUrl('/proposal?import=1', project.id) : `/project/${project.id}`, { replace: true });
  };

  return (
    <Page title={L('New project', 'مشروع جديد')} back="/assistant">
      <form onSubmit={create} className="space-y-5">
        {choosing || !picked ? (
          <div className="space-y-2">
            <p className="text-[15px] font-semibold">{L('What do you have?', 'ماذا لديك؟')}</p>
            <StartChoices L={L} value={have} onPick={setHave} />
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-[16px] border border-line bg-card px-3.5 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="muted block text-[12px] leading-4">{L('You have', 'لديك')}</span>
              <span className="block text-[15px] font-semibold leading-6">{L(picked.en, picked.ar)}</span>
            </span>
            <button type="button" className="min-h-[44px] shrink-0 px-2 text-[14px] font-semibold text-brand-800 underline" onClick={() => setChoosing(true)}>
              {L('Change', 'تغيير')}
            </button>
          </div>
        )}
        <label className="block space-y-1.5">
          <span className="text-[15px] font-semibold">{L('What is the project called?', 'ما اسم المشروع؟')}</span>
          <input
            className="input"
            value={name}
            dir="auto"
            onChange={(e) => setName(e.target.value)}
            placeholder={L('For example: Quality of neonatal care', 'مثال: جودة رعاية حديثي الولادة')}
          />
        </label>
        <button type="submit" disabled={!name.trim() || !picked} className="btn-primary min-h-[52px] w-full text-[16px]">
          {L('Create project', 'أنشئ المشروع')} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" />
        </button>
      </form>
    </Page>
  );
}
