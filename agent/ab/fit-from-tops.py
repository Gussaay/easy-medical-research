#!/usr/bin/env python3
"""Fit the floor from the tops file alone.

fit-papers-floor.py needs a Python ONNX embedder (embed_gemma) to re-score chosen targets
that are not in the top ten. Almost every target is in the top ten already, and every hit
in the tops file carries its score, so the fit can be computed from that file: the target's
similarity is the score recorded for the chosen passage id, and a target that is missing
from its question's ten hits is reported rather than guessed at.

  python3 agent/ab/fit-from-tops.py --tops floor-tops.json --questions agent/ab/papers-floor-questions.json

The method is the one agreed on 2026-12-21: out_max over the clean out-of-scope questions,
in_min over the in-scope targets, floor a quarter of the way up the band, or out_max + 0.02
when the band is narrower than 0.03, and no floor at all when the band is empty.
"""
import argparse, json, sys

QUARTER = 0.25
NARROW = 0.03
NARROW_LIFT = 0.02
SHIPPED = 0.74


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tops', default='agent/ab/out/floor-tops.json')
    ap.add_argument('--questions', default='agent/ab/papers-floor-questions.json')
    ap.add_argument('--out', default='agent/ab/out/labelled-floor.json')
    args = ap.parse_args()

    spec = json.load(open(args.questions))
    tops = json.load(open(args.tops))
    by_id = {q['id']: q for q in tops.get('questions', [])}
    clean = spec.get('out_of_scope_clean') or []
    if not clean:
        sys.exit('the question file has no out_of_scope_clean list')

    def best_for(question_id, target=None):
        hits = by_id.get(question_id, {}).get('hits') or []
        scored = [h for h in hits if isinstance(h.get('score'), (int, float))]
        if target:
            for h in scored:
                if h['id'] == target:
                    return h['score'], h
            return None, None
        return (max(scored, key=lambda h: h['score'])['score'], None) if scored else (None, None)

    ins, missing_target, not_in_top = [], [], []
    for q in spec['in_scope']:
        target = q.get('target')
        if not target:
            missing_target.append(q['id'])
            continue
        s, hit = best_for(q['id'], target)
        if s is None:
            not_in_top.append((q['id'], target))
            continue
        ins.append((q['id'], s, target, (hit or {}).get('paperId', ''), (hit or {}).get('title', '')))
    outs = []
    for qid in clean:
        s, _ = best_for(qid)
        if s is None:
            print(f'no score for {qid}')
            continue
        outs.append((qid, s))

    if missing_target:
        print(f'{len(missing_target)} in-scope questions have no target yet ({", ".join(missing_target[:6])}): '
              'choose the answering passage for each and run again')
    if not ins or not outs:
        sys.exit('nothing to fit')

    in_min_row = min(ins, key=lambda x: x[1])
    in_min_id, in_min = in_min_row[0], in_min_row[1]
    out_max_row = max(outs, key=lambda x: x[1])
    out_max_id, out_max = out_max_row[0], out_max_row[1]
    band = in_min - out_max
    floor = None
    if band > 0:
        floor = round(out_max + NARROW_LIFT, 3) if band < NARROW else round(out_max + QUARTER * band, 3)
    hidden = [r for r in ins if r[1] < SHIPPED]

    result = {
        'provisional': True,
        'method': 'out_max over the clean out-of-scope questions; in_min over the chosen targets; '
                  'floor = out_max + a quarter of the band, or out_max + 0.02 when the band is under 0.03; '
                  'no floor when the band is empty',
        'counts': {'in_scope_with_target': len(ins), 'out_of_scope_clean': len(outs)},
        'in_min': {'id': in_min_id, 'score': round(in_min, 3)},
        'out_max': {'id': out_max_id, 'score': round(out_max, 3)},
        'band': round(band, 3),
        'floor': floor,
        'shipped_074_would_hide': {'count': len(hidden), 'of': len(ins), 'percent': round(100 * len(hidden) / len(ins), 1)},
        'targets_not_in_top_ten': [{'id': i, 'target': t} for i, t in not_in_top],
        'lowest_targets': [{'id': i, 'score': round(s, 3), 'target': t, 'paperId': p} for i, s, t, p, _ in sorted(ins, key=lambda x: x[1])[:8]],
        'highest_out_of_scope': [{'id': i, 'score': round(s, 3)} for i, s in sorted(outs, key=lambda x: -x[1])[:8]],
    }
    print(json.dumps({k: v for k, v in result.items() if k not in ('lowest_targets', 'highest_out_of_scope')}, indent=1))
    print('lowest targets:', ', '.join(f"{r['id']} {r['score']} ({r['paperId']})" for r in result['lowest_targets']))
    print('highest out-of-scope:', ', '.join(f"{r['id']} {r['score']}" for r in result['highest_out_of_scope']))
    if floor is None:
        print('\nNO FLOOR: the band is empty.')
    import os
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    json.dump(result, open(args.out, 'w'), indent=1)


if __name__ == '__main__':
    main()
