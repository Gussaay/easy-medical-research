import { useEffect } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { Page } from '../components/ui.jsx';
import { MODULES, moduleById } from '../lib/modules.js';
import { useArabic } from '../lib/lang.js';
// The pastel circles of the Easy Science of MCH modules list; text on them is always dark.
import { PASTELS } from '../lib/pastel.js';
import StudyBlock from '../components/StudyBlock.jsx';

// One research module: a short intro, then each of its components as a row.
export default function Module() {
  const { id } = useParams();
  const mod = moduleById(id);
  const arabic = useArabic();

  useEffect(() => {
    if (mod) {
      try { sessionStorage.setItem('era:module', mod.id); sessionStorage.removeItem('era:from'); } catch { /* storage blocked */ }
    }
  }, [mod]);

  if (!mod) return <Navigate to="/tools" replace />;
  const Icon = mod.icon;
  const next = MODULES.find((m) => m.step === mod.step + 1 && m.id !== 'learning');
  const L = (en, ar) => (arabic ? ar : en);
  const count = mod.components.length;

  return (
    <div className={`mod-${mod.id}`}>
      <Page title={L(mod.title, mod.ar)} back="/tools">
        {/* The deep blue hero of the Easy Science of MCH lectures, with the module's own icon. */}
        <section className="hero flex items-center gap-4 rounded-[24px] p-4">
          <span className="mod-soft grid h-14 w-14 shrink-0 place-items-center rounded-[16px]">
            <Icon size={28} aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="st-tag">
              {mod.id === 'learning'
                ? L('Alongside every step', 'مع كل خطوة')
                : L(`Step ${mod.step} of 6`, `الخطوة ${mod.step} من 6`)}
            </span>
            <span className="font-display mt-1.5 block text-[19px] font-semibold leading-7">{L(mod.tag, mod.tagAr)}</span>
            <span className="st-sub block text-[13px] leading-5">
              {L(`${count} tools`, `${count} أدوات`)}
            </span>
          </span>
        </section>

        <StudyBlock id={`module-${mod.id}`} icon={Icon} title={L('Tools in this step', 'أدوات هذه الخطوة')} sub={L(`${count} tools, in the order you use them`, `${count} أدوات، بترتيب استخدامها`)} bodyClassName="" className="shadow-card">
        <ul>
          {mod.components.map(({ to, icon: CIcon, title, ar, tag, tagAr }, i) => (
            <li key={title} className="border-t border-line">
              <Link
                to={to}
                className="flex min-h-[72px] items-center gap-3 px-4 py-3 transition-colors duration-quick ease-standard hover:bg-surface-wash"
              >
                <span className="st-num" style={{ background: PASTELS[i % PASTELS.length] }}>
                  <CIcon size={20} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-semibold leading-6">{L(title, ar)}</span>
                  <span className="muted block text-[13px] leading-5">{L(tag, tagAr)}</span>
                </span>
                <ChevronRight size={20} className="flip-rtl shrink-0 text-slate-400" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
        </StudyBlock>

        {next && (
          <Link
            to={`/module/${next.id}`}
            className={`mod-${next.id} flex items-center gap-3 rounded-[20px] border border-line bg-card p-4 transition-colors duration-quick ease-standard hover:border-line-strong`}
          >
            <span className="min-w-0 flex-1">
              <span className="muted block text-[13px] leading-5">{L('Next step', 'الخطوة التالية')}</span>
              <span className="mod-ink block text-[16px] font-semibold leading-6">{L(next.title, next.ar)}</span>
            </span>
            <ArrowRight size={20} className="flip-rtl mod-ink shrink-0" aria-hidden="true" />
          </Link>
        )}
      </Page>
    </div>
  );
}
