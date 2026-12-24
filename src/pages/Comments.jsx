import { useSearchParams } from 'react-router-dom';
import { Page } from '../components/ui.jsx';
import SupervisorReview from '../components/comments/SupervisorReview.jsx';
import WordComments from '../components/comments/WordComments.jsx';
import ReviewerReply from '../components/comments/ReviewerReply.jsx';
import { useArabic } from '../lib/lang.js';

export const COMMENT_PARTS = [
  ['supervisor', 'My supervisor', 'مشرفي', 'Send your work, then read the comments and the sign-off', 'أرسل عملك ثم اقرأ الملاحظات والاعتماد'],
  ['word', 'Comments in Word', 'ملاحظات في Word', 'Answer each comment in the file, and take back tracked changes and the letter', 'أجب عن كل ملاحظة في الملف واستلم التعديلات والخطاب'],
  ['reviewers', 'Journal reviewers', 'مراجعو المجلة', 'Answer every point, as one letter. Also for thesis examiners', 'أجب عن كل نقطة في رسالة واحدة. ولممتحني الرسالة أيضًا'],
];

/** Every comment on your work, whoever wrote it, on one page (step 4 of the simpler flow). */
export default function Comments() {
  const arabic = useArabic();
  const L = (en, ar) => (arabic ? ar : en);
  const [params, setParams] = useSearchParams();
  const part = COMMENT_PARTS.some(([id]) => id === params.get('part')) ? params.get('part') : 'supervisor';
  const now = COMMENT_PARTS.find(([id]) => id === part);
  return (
    <Page title={L('Comments', 'الملاحظات')} subtitle={L('Comments from your supervisor, inside a Word file, or from journal reviewers, and your answers to them.', 'ملاحظات المشرف أو داخل ملف Word أو من مراجعي المجلة، وردودك عليها.')}>
      <nav className="grid grid-cols-3 gap-1 rounded-[18px] bg-brand-100 p-1" aria-label={L('Whose comments', 'ملاحظات من')}>
        {COMMENT_PARTS.map(([id, en, ar]) => (
          <button key={id} type="button" aria-current={part === id ? 'page' : undefined} onClick={() => setParams({ part: id }, { replace: true })}
            className={`min-h-[48px] rounded-[14px] px-1 text-[13px] font-semibold leading-4 text-brand-800 ${part === id ? 'bg-card shadow-card' : ''}`}>{L(en, ar)}</button>
        ))}
      </nav>
      <p className="muted px-1 text-[13px] leading-5">{L(now[3], now[4])}.</p>
      {part === 'supervisor' && <SupervisorReview />}
      {part === 'word' && <WordComments />}
      {part === 'reviewers' && <ReviewerReply />}
    </Page>
  );
}
