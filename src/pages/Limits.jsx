import { Page } from '../components/ui.jsx';

// "What this cannot see" — the permanent limits page (developer
// spec v1, section 7). Linked from every result screen.
const LIMITS = [
  ['Originality check is a similarity screen, not a plagiarism verdict',
    'It compares your draft against your library, pasted sources, and open text it can legally read. It cannot see publisher paywalled text, student-paper repositories, or offline theses. Your university\'s own check remains the authority.'],
  ['No AI-detection score, on purpose',
    'Detectors are unreliable and biased against writers whose first language is not English; universities have been withdrawing them. This app edits with you and helps you disclose AI use honestly instead.'],
  ['No literature search is complete',
    'Searches run against PubMed, Semantic Scholar, OpenAlex, Europe PMC and DOAJ, and say so with the date. Google Scholar has no API and disallows automated access, so it is never part of the claim.'],
  ['A quote proves provenance, not support',
    'The claim-to-source table proves a passage exists where the app says it does. Whether it supports your claim is your judgement — the app only proposes.'],
  ['Reference verification has honest edges',
    'Reports, strategies and book chapters often have no index record; that is reported neutrally. "Could not check" means the index failed — it is never shown as a pass.'],
  ['Journal finder covers open-access journals',
    'APC and fee-waiver data exists publicly for DOAJ journals. Subscription journals with no APC are not listed; acceptance rates and CiteScore are not public data and are not invented here.'],
  ['Statistics are computed, not guessed — within their assumptions',
    'Tests are verified against published values, but choosing the right test for your design remains your responsibility; the suggested plan explains its routing.'],
  ['Your drafts stay on your device',
    'In this personal version everything is stored on-device. AI features send only the text you submit to your own Gemini key. Uploaded documents are treated as data, never as instructions.'],
];

export default function Limits() {
  return (
    <Page title="What this cannot see" subtitle="The limits, published — so you know what a result does not establish">
      {LIMITS.map(([title, body]) => (
        <section key={title} className="card">
          <h3 className="font-extrabold">{title}</h3>
          <p className="muted mt-1 text-sm leading-relaxed">{body}</p>
        </section>
      ))}
      <p className="card text-sm font-semibold leading-relaxed">
        The rule behind every screen: no reference, number, or quotation comes from a
        language model's memory. If the app cannot find the sentence, it says it could
        not find it.
      </p>
    </Page>
  );
}
