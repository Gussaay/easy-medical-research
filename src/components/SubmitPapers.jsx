import { useMemo } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { PanelPart } from './Panel.jsx';
import Panel from './Panel.jsx';
import { AiStatement, TransparencyPack } from './AiStatement.jsx';
import IntegrityGate, { textPrint, useGate } from './IntegrityGate.jsx';
import JournalAudit from './JournalAudit.jsx';
import ReportingChecklist from './PrismaChecklist.jsx';
import { detectDesign } from '../lib/manuscript.js';
import { framePieces, gateHints } from '../lib/integrityGates.js';
import { useStore } from '../lib/store.js';

/** What goes with a paper when it is sent: the AI-use statement, the transparency pack, a journal's own rules, PRISMA, and the author's own confirmations. */
export default function SubmitPapers({ project = null, body = '', refText = '', reportText = '', title = '', scope, L, startOpen = false }) {
  const [trust] = useStore('trust', {});
  const gate = useGate('submit', scope, textPrint(`${body}\n${refText}`));
  const hints = useMemo(() => gateHints({ fullText: body, ...framePieces(body) }), [body]);
  const written = (trust || {})[project?.id || 'all']?.aiUses != null;
  const guideline = detectDesign(body)?.guideline || '';
  return (
    <Panel id="submit-papers" icon={ClipboardCheck} defaultOpen={startOpen} title={L('To send with it', 'ما يُرسل معه')}
      status={written ? L('AI-use statement written', 'بيان الذكاء الاصطناعي مكتوب') : L('The AI-use statement, a journal\'s rules, and your own confirmations', 'بيان الذكاء الاصطناعي، وقواعد المجلة، وتأكيداتك')}>
      <PanelPart title={L('AI-use statement', 'بيان استخدام الذكاء الاصطناعي')}><AiStatement project={project} L={L} /></PanelPart>
      <TransparencyPack project={project} L={L} />
      <JournalAudit text={body} references={refText} />
      {body.trim() && <ReportingChecklist text={reportText || body} title={title} scope={scope} guideline={guideline} />}
      {body.trim() && <IntegrityGate stage="submit" gate={gate} hints={hints} />}
    </Panel>
  );
}
