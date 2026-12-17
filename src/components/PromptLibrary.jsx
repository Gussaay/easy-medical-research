import { useState } from 'react';
import { BookText } from 'lucide-react';
import { useArabic } from '../lib/lang.js';
import { CopyButton } from './ui.jsx';
import { PROMPT_SECTIONS, promptFor } from '../lib/promptLibrary.js';

// Ready prompts per thesis section, in Arabic or English, with the same rules
// in each: peer-reviewed sources, a DOI each, APA 7, and "not enough sources"
// instead of inventing. Whatever comes back still goes through the reference check.
export default function PromptLibrary({ topic = '' }) {
  const arabicUi = useArabic();
  const L = (en, ar) => (arabicUi ? ar : en);
  const [section, setSection] = useState('introduction');
  const [arabic, setArabic] = useState(arabicUi);
  const [setting, setSetting] = useState('');
  const [subject, setSubject] = useState(topic);
  const text = promptFor(section, { topic: subject || topic, setting, arabic });
  return (
    <details className="card">
      <summary className="flex cursor-pointer items-center gap-1.5 font-extrabold"><BookText size={18} aria-hidden="true" /> {L('Prompt library for each section', 'مكتبة الأوامر لكل قسم')}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {PROMPT_SECTIONS.map((s) => (
            <button key={s.id} type="button" className={`chip ${section === s.id ? 'chip-on' : ''}`} onClick={() => setSection(s.id)}>{L(s.en, s.ar)}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input className="input" dir="auto" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={L('Research topic', 'موضوع البحث')} />
          <input className="input" dir="auto" value={setting} onChange={(e) => setSetting(e.target.value)} placeholder={L('Setting (default: Sudan)', 'المكان (الافتراضي: السودان)')} />
        </div>
        <div className="flex gap-2">
          <button type="button" className={`chip ${!arabic ? 'chip-on' : ''}`} onClick={() => setArabic(false)}>English</button>
          <button type="button" className={`chip ${arabic ? 'chip-on' : ''}`} onClick={() => setArabic(true)}>العربية</button>
        </div>
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-2.5 text-[13px]" dir="auto">{text}</pre>
        <CopyButton text={text} label={L('Copy the prompt', 'انسخ الأمر')} />
        <p className="muted text-[12px]">{L('A prompt lowers the risk of made-up references but cannot prevent it. Check every reference that comes back in Verify references before you use it.', 'الأمر يقلل خطر المراجع المختلقة لكنه لا يمنعه. افحص كل مرجع يعود إليك في «تحقق من المراجع» قبل استخدامه.')}</p>
      </div>
    </details>
  );
}
