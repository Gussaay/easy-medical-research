import { useMemo, useState } from 'react';
import { BookMarked, Loader2, Network, Search } from 'lucide-react';
import { Page, saveToLibrary } from '../components/ui.jsx';
import { getStore, useStore } from '../lib/store.js';
import { bareDoi, markInLibrary, snowballHop, snowballSeed, BACKWARD_BIAS, DIRECTIONS } from '../lib/snowball.js';

/**
 * Citation snowballing, from one paper the person trusts: what it cites, what cites it,
 * and the author's later work when the forward list is thin because the paper is recent.
 * Metadata only, from OpenAlex and Europe PMC, with each source's own count on every row.
 * No AI call is made anywhere on this page, so it works with every AI switched off.
 */
export default function Snowball() {
    const [settings] = useStore('settings', {});
    const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
    const [doi, setDoi] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('doi') || '');
    const [seed, setSeed] = useState(null);
    const [hop, setHop] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [saved, setSaved] = useState([]);
    const [seen, setSeen] = useState(() => new Set());

    const library = getStore('library', []) || [];
    const mailto = getStore('account', {})?.email || '';
    const inLibrary = useMemo(() => markInLibrary([], library), [library]);

    const run = async (raw, fromSeen = seen) => {
        const clean = bareDoi(raw);
        if (!clean) { setError(L('Paste a DOI, for example 10.1542/pir.2020-001883.', 'ألصق معرفًا رقميًا (DOI)، مثل 10.1542/pir.2020-001883.')); return; }
        setBusy(true); setError('');
        try {
            const s = await snowballSeed(clean, { mailto });
            const h = await snowballHop(s, { mailto });
            const nextSeen = new Set(fromSeen);
            for (const row of [...h.backward, ...h.forward, ...h.later]) nextSeen.add(row.doi || row.openAlexId || row.pmid || row.title);
            setSeen(nextSeen);
            setSeed(s); setHop(h);
        } catch (e) {
            setError(String(e.message || e));
        } finally { setBusy(false); }
    };

    const pull = (row) => {
        const id = row.doi || row.openAlexId || row.pmid || row.title;
        const paper = { id, doi: row.doi, title: row.title, year: row.year, journal: row.journal, citations: row.citedBy, source: row.source };
        const ok = saveToLibrary(paper);
        if (ok) setSaved((list) => [...list, id]);
    };

    const Row = ({ row }) => {
        const id = row.doi || row.openAlexId || row.pmid || row.title;
        const there = row.inLibrary || saved.includes(id) || library.some((p) => bareDoi(p.doi) === row.doi);
        return (
            <li className="card">
                <p className="font-semibold leading-snug" dir="auto">{row.title || L('Untitled record', 'سجل بلا عنوان')}</p>
                <p className="muted mt-1 text-xs" dir="auto">
                    {[row.year, row.journal].filter(Boolean).join(' · ')}
                    {/* The count and its source are one unit: without isolation the number
                        takes the line's Arabic direction and lands on the wrong side of
                        the words it belongs to. <bdi> lets the unit keep its own order. */}
                    {row.citedBy !== null && <> · <bdi>{L(`${row.citedBy} citations`, `${row.citedBy} استشهادًا`)} ({row.source})</bdi></>}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                    {!there && (
                        <button type="button" onClick={() => pull(row)} className="btn-soft inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[13px]">
                            <BookMarked size={14} aria-hidden="true" /> {L('Add to my library', 'أضف إلى مكتبتي')}
                        </button>
                    )}
                    {there && <span className="muted text-[12px] font-semibold">{L('In your library', 'في مكتبتك')}</span>}
                    {row.doi && (
                        <button type="button" onClick={() => run(row.doi)} className="btn-ghost inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[13px]" disabled={busy}>
                            <Network size={14} aria-hidden="true" /> {L('Snowball from this paper', 'توسّع من هذه الورقة')}
                        </button>
                    )}
                </div>
            </li>
        );
    };

    return (
        <Page title={L('Citation snowballing', 'التوسّع من الاستشهادات')} subtitle={L('From one paper you trust: what it cites, what cites it, and what to read next', 'من ورقة تثق بها: ما تستشهد به، وما يستشهد بها، وما تقرأه بعدها')}>
            <section className="card">
                <label className="text-sm font-semibold" htmlFor="snowball-doi">{L('A DOI to start from', 'معرف رقمي (DOI) للبدء منه')}</label>
                <div className="mt-2 flex gap-2">
                    <input id="snowball-doi" value={doi} onChange={(e) => setDoi(e.target.value)} placeholder="10.1542/pir.2020-001883" className="input flex-1" dir="ltr" inputMode="url" />
                    <button type="button" onClick={() => run(doi)} disabled={busy} className="mod-solid inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold">
                        {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />} {L('Start', 'ابدأ')}
                    </button>
                </div>
                {error && <p role="alert" className="mt-2 text-[13px] font-semibold text-amber-800">{error}</p>}
            </section>

            {seed && hop && (
                <>
                    <section className="card">
                        <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{L('Starting paper', 'الورقة التي بدأنا منها')}</p>
                        <h2 className="mt-1 font-extrabold leading-snug" dir="auto">{seed.title}</h2>
                        <p className="muted mt-1 text-sm" dir="auto">
                            {seed.year || '—'} · <bdi>{L('OpenAlex says', 'يقول OpenAlex')} {seed.citedBy ?? '—'}</bdi>
                            {hop.sources.europepmc?.ok === false
                                ? <> · <bdi>{L(`Europe PMC did not answer just now (${hop.sources.europepmc.status || hop.sources.europepmc.why})`, `لم يُجب Europe PMC الآن (${hop.sources.europepmc.status || hop.sources.europepmc.why})`)}</bdi></>
                                : hop.sources.europepmc?.pmid
                                    ? <> · <bdi>{L('Europe PMC says', 'يقول Europe PMC')} {hop.sources.europepmc.citedBy ?? 0}</bdi></>
                                    : <> · <bdi>{L('Europe PMC has no record for this DOI', 'لا سجل لـ Europe PMC لهذا المعرف')}</bdi></>}
                        </p>
                    </section>

                    <section className="card">
                        <h2 className="font-extrabold">{DIRECTIONS.backward.ar}</h2>
                        <p className="muted mt-1 text-[13px] leading-relaxed" dir="auto">{BACKWARD_BIAS.ar}</p>
                        <ul className="mt-3 space-y-2">{hop.backward.slice(0, 50).map((row, i) => <Row key={`b${i}`} row={row} />)}</ul>
                    </section>

                    <section className="card">
                        <h2 className="font-extrabold">{DIRECTIONS.forward.ar}</h2>
                        {hop.forward.length === 0 && (
                            <p className="mt-1 text-[13px] font-semibold leading-relaxed text-amber-800" dir="auto">
                                {hop.forwardVerdict?.reason === 'recent'
                                    ? L('No paper cites this one yet because it is recent, not because it is unimportant.', 'لا يستشهد بها أحد بعد لأنها حديثة، لا لأنها غير مهمة.')
                                    : L('Neither source returned a paper that cites this one.', 'لم يُرجع أي من المصدرين ورقة تستشهد بها.')}
                            </p>
                        )}
                        {hop.forward.length > 0 && hop.forwardVerdict?.thin && (
                            <p className="muted mt-1 text-[13px]" dir="auto">{L('Only a few papers cite this one yet; a recent paper has not had time to be cited.', 'قليل من الأوراق تستشهد بها بعد؛ الورقة الحديثة لم يأتِ وقتها لتُستشهد.')}</p>
                        )}
                        <ul className="mt-3 space-y-2">{hop.forward.slice(0, 50).map((row, i) => <Row key={`f${i}`} row={row} />)}</ul>
                    </section>

                    {(hop.later.length > 0 && (hop.forwardVerdict?.thin || hop.forward.length === 0)) && (
                        <section className="card">
                            <h2 className="font-extrabold">{DIRECTIONS.later.ar}</h2>
                            <p className="muted mt-1 text-[13px]" dir="auto">{L('The same authors, later: the honest substitute when a paper is too recent to have been cited.', 'المؤلفون أنفسهم لاحقًا: البديل الصادق حين تكون الورقة أحدث من أن تُستشهد.')}</p>
                            <ul className="mt-3 space-y-2">{hop.later.slice(0, 25).map((row, i) => <Row key={`l${i}`} row={row} />)}</ul>
                        </section>
                    )}

                    {(hop.sources.openalex?.ok === false || hop.sources.europepmc?.ok === false) && (
                        <p role="status" className="card text-[13px] font-semibold leading-relaxed text-amber-800" dir="auto">
                            {[
                                hop.sources.openalex?.ok === false ? L(`OpenAlex did not answer just now (${hop.sources.openalex.why}), so these lists may be shorter than they should be.`, `لم يُجب OpenAlex الآن (${hop.sources.openalex.why})، فقد تكون هذه القوائم أقصر مما ينبغي.`) : '',
                                hop.sources.europepmc?.ok === false ? L(`Europe PMC did not answer just now (${hop.sources.europepmc.why}), so the second opinion is missing from these lists.`, `لم يُجب Europe PMC الآن (${hop.sources.europepmc.why})، فالرأي الثاني غائب عن هذه القوائم.`) : '',
                            ].filter(Boolean).join(' ')}
                        </p>
                    )}
                    <p className="card muted text-[12px] leading-relaxed" dir="auto">
                        {L('Counts come from OpenAlex and Europe PMC separately and are never averaged: the two disagree, and each number stays with the source that gave it.', 'الأرقام تأتي من OpenAlex و Europe PMC كل على حدة ولا تُجمع: المصدران يختلفان، ويبقى كل رقم مع مصدره.')}
                        {' '}{L('Nothing on this page uses an AI model.', 'لا شيء في هذه الصفحة يستخدم نموذج ذكاء اصطناعي.')}
                    </p>
                </>
            )}
        </Page>
    );
}
