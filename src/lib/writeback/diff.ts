// Word-level comparison of the paragraph as it reads now and as it should read.
//
// Word level, not paragraph level: a one-word correction has to come out of
// Word as one word struck and one word typed, not the whole paragraph. Latin
// numbers and embedded English stay whole tokens, and a replaced word keeps
// whatever prefix and suffix it shares with the old one ("العينة" ->
// "العينتان" strikes only the tail).

export type Op = {
  type: 'equal' | 'del' | 'ins';
  oldStart: number;
  oldEnd: number;
  newStart: number;
  newEnd: number;
};

export class DiffTooLargeError extends Error {}

type Token = { text: string; start: number };

const TOKEN_RE = /[\p{L}\p{M}\p{N}]+|\s+|[^\s\p{L}\p{M}\p{N}]/gu;
const MARK_RE = /^\p{M}$/u;

/** Split text into word, whitespace and single-punctuation tokens. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  TOKEN_RE.lastIndex = 0;
  let m = TOKEN_RE.exec(text);
  while (m) {
    out.push({ text: m[0], start: m.index });
    m = TOKEN_RE.exec(text);
  }
  const joined = out.map((t) => t.text).join('');
  if (joined !== text) {
    // Anything the token pattern did not cover (should not happen) is compared
    // code point by code point rather than silently dropped.
    out.length = 0;
    let start = 0;
    for (const ch of text) {
      out.push({ text: ch, start });
      start += ch.length;
    }
  }
  return out;
}

function isMark(ch: string | undefined): boolean {
  return ch !== undefined && MARK_RE.test(ch);
}

/** Shared prefix and suffix lengths of two strings, in code units, never splitting a combining mark. */
export function commonPrefixSuffix(a: string, b: string): { prefix: number; suffix: number } {
  const ac = Array.from(a);
  const bc = Array.from(b);
  let p = 0;
  while (p < ac.length && p < bc.length && ac[p] === bc[p]) p += 1;
  while (p > 0 && isMark(ac[p])) p -= 1;
  let s = 0;
  while (s < ac.length - p && s < bc.length - p && ac[ac.length - 1 - s] === bc[bc.length - 1 - s]) s += 1;
  while (s > 0 && isMark(ac[ac.length - s])) s -= 1;
  return {
    prefix: ac.slice(0, p).join('').length,
    suffix: ac.slice(ac.length - s).join('').length,
  };
}

type Run = { type: Op['type']; aStart: number; aEnd: number; bStart: number; bEnd: number };

function toCharOps(runs: Run[], a: Token[], b: Token[]): Op[] {
  const endOf = (tokens: Token[]): number => (tokens.length
    ? tokens[tokens.length - 1].start + tokens[tokens.length - 1].text.length
    : 0);
  const charAt = (tokens: Token[], index: number): number => (index >= tokens.length
    ? endOf(tokens)
    : tokens[index].start);
  return runs.map((r): Op => {
    // An insertion consumes no old text and a deletion consumes no new text, so
    // their range on the other side is zero-width at the position they sit in.
    if (r.type === 'ins') {
      const old = charAt(a, r.aStart);
      return {
        type: 'ins', oldStart: old, oldEnd: old, newStart: charAt(b, r.bStart), newEnd: charAt(b, r.bEnd),
      };
    }
    if (r.type === 'del') {
      const next = charAt(b, r.bStart);
      return {
        type: 'del', oldStart: charAt(a, r.aStart), oldEnd: charAt(a, r.aEnd), newStart: next, newEnd: next,
      };
    }
    return {
      type: 'equal', oldStart: charAt(a, r.aStart), oldEnd: charAt(a, r.aEnd), newStart: charAt(b, r.bStart), newEnd: charAt(b, r.bEnd),
    };
  });
}

function pushMerged(out: Op[], op: Op): void {
  if (op.oldStart === op.oldEnd && op.newStart === op.newEnd) return;
  const last = out[out.length - 1];
  if (last && last.type === op.type && last.oldEnd === op.oldStart && last.newEnd === op.newStart) {
    last.oldEnd = op.oldEnd;
    last.newEnd = op.newEnd;
    return;
  }
  out.push(op);
}

/** Refine an adjacent delete+insert pair down to the characters that actually changed. */
function refinePair(oldText: string, newText: string, delOp: Op, insOp: Op): Op[] {
  const delText = oldText.slice(delOp.oldStart, delOp.oldEnd);
  const insText = newText.slice(insOp.newStart, insOp.newEnd);
  const { prefix, suffix } = commonPrefixSuffix(delText, insText);
  const out: Op[] = [];
  if (prefix > 0) {
    out.push({
      type: 'equal', oldStart: delOp.oldStart, oldEnd: delOp.oldStart + prefix, newStart: insOp.newStart, newEnd: insOp.newStart + prefix,
    });
  }
  const delCoreStart = delOp.oldStart + prefix;
  const delCoreEnd = delOp.oldEnd - suffix;
  const insCoreStart = insOp.newStart + prefix;
  const insCoreEnd = insOp.newEnd - suffix;
  if (delCoreEnd > delCoreStart) {
    out.push({ type: 'del', oldStart: delCoreStart, oldEnd: delCoreEnd, newStart: insCoreStart, newEnd: insCoreStart });
  }
  if (insCoreEnd > insCoreStart) {
    out.push({ type: 'ins', oldStart: delCoreEnd, oldEnd: delCoreEnd, newStart: insCoreStart, newEnd: insCoreEnd });
  }
  if (suffix > 0) {
    out.push({
      type: 'equal', oldStart: delOp.oldEnd - suffix, oldEnd: delOp.oldEnd, newStart: insOp.newEnd - suffix, newEnd: insOp.newEnd,
    });
  }
  return out;
}

/**
 * Compare two paragraph texts and return the change as equal/delete/insert
 * spans with character offsets into both strings.
 */
export function diffWords(oldText: string, newText: string, maxCells = 4_000_000): Op[] {
  if (oldText === newText) {
    return oldText.length
      ? [{ type: 'equal', oldStart: 0, oldEnd: oldText.length, newStart: 0, newEnd: newText.length }]
      : [];
  }
  const a = tokenize(oldText);
  const b = tokenize(newText);
  const n = a.length;
  const m = b.length;
  if ((n + 1) * (m + 1) > maxCells) {
    throw new DiffTooLargeError(`paragraphs of ${n} and ${m} tokens exceed the ${maxCells} cell budget`);
  }

  const width = m + 1;
  const dp = new Int32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * width + j] = a[i].text === b[j].text
        ? dp[(i + 1) * width + j + 1] + 1
        : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }

  const runs: Run[] = [];
  let cur: Run | null = null;
  const extend = (type: Op['type'], i: number, j: number): Run => {
    if (!cur || cur.type !== type) {
      cur = {
        type, aStart: i, aEnd: i, bStart: j, bEnd: j,
      };
      runs.push(cur);
    }
    return cur;
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i].text === b[j].text) {
      const run = extend('equal', i, j);
      run.aEnd = i + 1;
      run.bEnd = j + 1;
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      const run = extend('del', i, j);
      run.aEnd = i + 1;
      i += 1;
    } else {
      const run = extend('ins', i, j);
      run.bEnd = j + 1;
      j += 1;
    }
  }
  while (i < n) {
    const run = extend('del', i, j);
    run.aEnd = i + 1;
    i += 1;
  }
  while (j < m) {
    const run = extend('ins', i, j);
    run.bEnd = j + 1;
    j += 1;
  }

  const raw = toCharOps(runs, a, b);
  const out: Op[] = [];
  for (let k = 0; k < raw.length; k += 1) {
    const op = raw[k];
    const next = raw[k + 1];
    const paired = next
      && ((op.type === 'del' && next.type === 'ins') || (op.type === 'ins' && next.type === 'del'));
    if (paired) {
      const delOp = op.type === 'del' ? op : next;
      const insOp = op.type === 'ins' ? op : next;
      for (const refined of refinePair(oldText, newText, delOp, insOp)) pushMerged(out, refined);
      k += 1;
      continue;
    }
    pushMerged(out, op);
  }
  return out;
}
