import { useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { PanelPart } from './Panel.jsx';
import Panel from './Panel.jsx';
import { AiStatement, TransparencyPack } from './AiStatement.jsx';
import IntegrityGate, { textPrint, useGate } from './IntegrityGate.jsx';
import JournalAudit from './JournalAudit.jsx';
import PrismaChecklist from './PrismaChecklist.jsx';
import { detectDesign } from '../lib/manuscript.js';
import { framePieces, gateHints } from '../lib/integrityGates.js';
import { useStore } from '../lib/store.js';

/** What goes with a paper when it is sent: the AI-use statement, the transparency pack, a journal's own rules, PRISMA, and the author's own confirmations. */
export default function SubmitPapers({ project = null, body = '', refText = '', title = '', scope, L, startOpen = false }) {
  const [prisma, setPrisma] = useState(false);
  const [trust] = useStore('trust', {});
  const gate = useGate('submit', scope, textPrint(`${body}\n${refText}`));
  const hints = useMemo(() => gateHints({ fullText: body, ...framePieces(body) }), [body]);
  const written = (trust || {})[project?.id || 'all']?.aiUses != null;
  const review = prisma || detectDesign(body)?.id === 'sr';
  return (
    <Panel id="submit-papers" icon={ClipboardCheck} defaultOpen={startOpen} title={L('To send with it', 'ما يُرسل معه')}
      status={written ? L('AI-use statement written', 'بيان الذكاء الاصطناعي مكتوب') : L('The AI-use statement, a journal\'s rules, and your own confirmations', 'بيان الذكاء الاصطناعي، وقواعد المجلة، وتأكيداتك')}>
      <PanelPart title={L('AI-use statement', 'بيان استخدام الذكاء الاصطناعي')}><AiStatement project={project} L={L} /></PanelPart>
      <TransparencyPack project={project} L={L} />
      <JournalAudit text={body} references={refText} />
      {review ? <PrismaChecklist text={body} title={title} scope={scope} />
        : body.trim() && <button type="button" className="btn-soft min-h-[44px] px-4 text-[14px]" onClick={() => setPrisma(true)}>{L('This is a systematic review: show the PRISMA 2020 checklist', 'هذه مراجعة منهجية: اعرض قائمة PRISMA 2020')}</button>}
      {body.trim() && <IntegrityGate stage="submit" gate={gate} hints={hints} />}
    </Panel>
  );
}
