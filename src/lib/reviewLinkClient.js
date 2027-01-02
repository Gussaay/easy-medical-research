// Separate callable transport: the guest page imports neither cloud.js nor store.js.
import { firebaseApp } from './firebase.js';

let api;
async function reviewFunctions() {
  if (!api) {
    api = (async () => {
      const { getFunctions, httpsCallable, connectFunctionsEmulator } = await import('firebase/functions');
      const functions = getFunctions(firebaseApp(), 'us-central1');
      if (import.meta.env?.VITE_FIREBASE_EMULATOR) connectFunctionsEmulator(functions, '127.0.0.1', 5001);
      return httpsCallable(functions, 'reviewLinks', { timeout: 30000 });
    })();
  }
  return api;
}
export async function reviewRequest(action, params = {}) {
  const call = await reviewFunctions();
  try { return (await call({ action, ...params })).data; }
  catch (e) {
    const code = String(e?.code || '');
    if (['functions/internal','functions/unavailable','functions/deadline-exceeded'].includes(code)) {
      throw Error('Could not reach the review service. Try again; your document is unchanged.');
    }
    throw Error(e?.message || 'Could not complete the review request.');
  }
}

export function isGuestReviewPath(path) { return path === '/review-access'; }
export function tokenFromFragment(fragment) {
  const q = new URLSearchParams(String(fragment || '').replace(/^#/, ''));
  const token = q.get('token');
  return q.size === 1 && /^[a-f0-9]{64}$/.test(token || '') ? token : '';
}
export function reviewUrl(token, origin = 'https://easy-medical-research.web.app') {
  if (!/^[a-f0-9]{64}$/.test(token || '')) throw Error('No review token.');
  return `${origin.replace(/\/$/, '')}/review-access#token=${token}`;
}
export function feedbackId() {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2,'0')).join('');
}

// Word-level diff, no app store dependency; large paragraphs use a bounded
// prefix/suffix comparison rather than allocating a very large LCS table.
export function reviewDiff(before, after) {
  const a = String(before || '').match(/\s+|[^\s]+/g) || [];
  const b = String(after || '').match(/\s+|[^\s]+/g) || [];
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  while (tail < a.length - head && tail < b.length - head && a[a.length-1-tail] === b[b.length-1-tail]) tail += 1;
  const x = a.slice(head, a.length-tail), y = b.slice(head, b.length-tail);
  const ops = [];
  const push = (op, value) => {
    if (!value) return;
    if (ops.at(-1)?.[0] === op) ops.at(-1)[1] += value;
    else ops.push([op, value]);
  };
  push('=', a.slice(0,head).join(''));
  if (x.length*y.length > 400000) {
    push('-', x.join('')); push('+', y.join(''));
  } else {
    const dp = Array.from({length:x.length+1}, () => new Uint16Array(y.length+1));
    for (let i=x.length-1;i>=0;i--) for (let j=y.length-1;j>=0;j--) dp[i][j] = x[i]===y[j] ? dp[i+1][j+1]+1 : Math.max(dp[i+1][j],dp[i][j+1]);
    let i=0,j=0;
    while (i<x.length && j<y.length) {
      if (x[i]===y[j]) { push('=',x[i]);i++;j++; }
      else if (dp[i+1][j]>=dp[i][j+1]) push('-',x[i++]);
      else push('+',y[j++]);
    }
    while (i<x.length) push('-',x[i++]);
    while (j<y.length) push('+',y[j++]);
  }
  if (tail) push('=', a.slice(-tail).join(''));
  return ops;
}
