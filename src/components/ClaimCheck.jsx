import { useMemo, useState } from 'react';
import { Check, CircleAlert, ShieldCheck } from 'lucide-react';
import { ErrorNote } from './ui.jsx';
import Waiting from './Waiting.jsx';
import { useAiReady } from './AiLocked.jsx';
import { usePipelineLive } from '../lib/pipelinerunner.js';
import { claimFlags, citedClaims, sayOfPapers, takeCitationOff, takeSentenceOut, uncheckedClaims, unreadClaims } from '../lib/proposalclaims.js';
import { checkClaims } from '../lib/claimrun.js';

/** Why one sentence is shown, in plain words. */
function reason(flag, L) {
  const names = flag.papers.map((p) => `${p.authors?.[0]?.family || 'Paper'} ${p.year || ''}`.trim()).join('; ');
  if (flag.kind === 'absence') return L(`This says that evidence is missing. ${names} cannot be cited for what it did not study.`, `تقول هذه الجملة إن الأدلة غير موجودة. لا يُستشهد بـ ${names} على ما لم تدرسه.`);
  if (flag.kind === 'numbers') return L(`${flag.detail} is not in the abstract of ${names}. Check it in the paper itself.`, `${flag.detail} غير موجود في ملخص ${names}. تحقق منه في الورقة نفسها.`);
  if (flag.kind === 'bare') return L('This gives a number with no source. Name the paper or the report it came from, as (Author, Year).', 'رقم بلا مصدر. اذكر الورقة أو التقرير هكذا (المؤلف، السنة).');
  if (flag.kind === 'nostudy' && flag.detail) return L('This says that evidence is missing. Only the papers you kept were read, so say it of them.', 'تقول هذه الجملة إن الأدلة غائبة. لم تُقرأ إلا أوراقك، فقلها عنها.');
  if (flag.kind === 'nostudy') return L('This says that nobody has studied it. Only the papers you kept were read, so say it of them.', 'تقول هذه الجملة إن أحدًا لم يدرس هذا. لم تُقرأ إلا الأوراق التي احتفظت بها، فقلها عنها.');
  if (flag.kind === 'many') return L(`${flag.detail} papers are cited for one claim: ${names}. Keep the one or two that say it.`, `${flag.detail} أوراق لادعاء واحد: ${names}. أبقِ ما يقوله منها.`);
  if (flag.kind === 'subject') return L(`This is about ${flag.detail}, and the abstract of ${names} does not name it. Cite a paper that studied it.`, `الجملة عن ${flag.detail} ولا يذكره ملخص ${names}. استشهد بورقة درسته.`);
  const head = flag.verdict === 'opposite' ? L(`${names} says the contrary.`, `${names} تقول العكس.`) : flag.verdict === 'partly' ? L(`${names} backs only part of this.`, `${names} تدعم جزءًا من هذا فقط.`) : L(`${names} does not say this in its abstract.`, `${names} لا تقول هذا في ملخصها.`);
  return `${head}${flag.detail ? ` ${flag.detail}` : ''}`;
}

/**
 * Does each cited paper say what its sentence says? The rules read at once; the AI reads when asked.
 * kept and onKept hold the verdicts with the proposal, so nothing is read twice.
 */
export default function ClaimCheck({ id, text, sources, kept, onKept, onText, L, bare = false }) {
  const ready = useAiReady();
  const live = usePipelineLive(`claims:${id}`);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const flags = useMemo(() => claimFlags(text, sources, kept, { bare }), [text, sources, kept, bare]);
  const cited = useMemo(() => citedClaims(text, sources).length, [text, sources]);
  const left = useMemo(() => uncheckedClaims(text, sources, kept), [text, sources, kept]);
  const unread = useMemo(() => unreadClaims(text, sources, kept), [text, sources, kept]);
  if (!cited && !flags.length) return null;
  const run = async () => {
    setBusy(L('Reading each cited paper against its sentence.', 'أقارن كل ورقة بالجملة التي تذكرها.')); setError('');
    try {
      onKept(await checkClaims({ liveId: `claims:${id}`, text, sources, kept, onStep: (n, all) => setBusy(L(`Reading the cited papers against your sentences: ${n} of ${all}.`, `أقارن الأوراق بجملك: ${n} من ${all}.`)) }));
    } catch (e) { setError(e.message === 'stopped' ? '' : e.message); }
    setBusy('');
  };
  return (
    <div className="space-y-2" data-claim-check={flags.length}>
      {flags.length > 0 ? (
        <div className="rounded-[14px] border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
          <p className="flex items-center gap-2 text-[14px] font-semibold"><CircleAlert size={16} aria-hidden="true" /> {L(`${flags.length} ${flags.length === 1 ? 'sentence needs' : 'sentences need'} a look`, `${flags.length} من الجمل المستشهد لها تحتاج مراجعة`)}</p>
          <ul className="mt-1 divide-y divide-amber-200 dark:divide-amber-800">
            {flags.map((x) => (
              <li key={x.text} className="space-y-1 py-2 text-[13px] leading-5">
                <p className="font-semibold" dir="auto">“{x.text}”</p>
                <p>{reason(x, L)}</p>
                {x.quote && x.kind === 'source' && <p className="opacity-80" dir="auto">{L('Its words: ', 'كلماتها: ')}“{x.quote}”</p>}
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {x.kind === 'nostudy'
                    ? <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => onText(sayOfPapers(text, x.text))}>{L('Say it of my papers', 'قلها عن أوراقي')}</button>
                    : x.kind !== 'bare' && <button type="button" className="btn-soft min-h-[40px] px-3 text-[13px]" onClick={() => onText(takeCitationOff(text, x.text))}>{L('Take the citation off', 'احذف الاستشهاد')}</button>}
                  {x.kind !== 'absence' && <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => onText(takeSentenceOut(text, x.text))}>{L('Take the sentence out', 'احذف الجملة')}</button>}
                  {x.kind !== 'absence' && <button type="button" className="btn-ghost min-h-[40px] px-3 text-[13px]" onClick={() => onKept({ rows: kept?.rows || [], at: kept?.at || 0, ok: [...(kept?.ok || []), x.text] })}>{x.kind === 'bare' ? L('It needs no source', 'لا يحتاج إلى مصدر') : x.kind === 'nostudy' ? L('I searched, it is so', 'بحثت وهو كذلك') : x.kind === 'many' ? L('I read them, they all say this', 'قرأتها وكلها تقول هذا') : L('I read the paper, it says this', 'قرأت الورقة وهي تقول هذا')}</button>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : cited > 0 && left === 0 && !unread && <p className="flex items-center gap-2 text-[13px] font-semibold text-emerald-800 dark:text-emerald-300"><Check size={15} aria-hidden="true" /> {L('Every cited sentence was read against its paper.', 'قورنت كل جملة بورقتها.')}</p>}
      {!busy && left === 0 && unread > 0 && <p className="text-[13px] leading-5" data-unread="true">{L(`${unread} cited ${unread === 1 ? 'sentence' : 'sentences'} could not be compared with ${unread === 1 ? 'its paper' : 'their papers'}: the abstract does not hold the words. Read ${unread === 1 ? 'it' : 'them'} yourself.`, `${unread} من الجمل لم تُقارن بأوراقها. اقرأها بنفسك.`)} <button type="button" className="min-h-[36px] font-semibold underline" disabled={!ready} onClick={run}>{L('Try again', 'حاول مرة أخرى')}</button></p>}
      {busy ? <Waiting what={busy} live={live} L={L} /> : left > 0 && (
        <button type="button" className="btn-soft min-h-[44px] w-full px-3 text-[14px]" disabled={!ready} onClick={run}>
          <ShieldCheck size={16} aria-hidden="true" /> {L(`Check that the papers say this (${left} ${left === 1 ? 'sentence' : 'sentences'})`, `تحقق أن الأوراق تقول هذا (${left})`)}
        </button>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
