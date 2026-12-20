#!/usr/bin/env python3
"""Fit the EmbeddingGemma floor for the papers corpus.

A floor is fitted on two halves: questions that must find their passage, and questions
that must not match anything. The owner wrote both halves for this corpus in
agent/testset/child-core-v1.json; agent/ab/papers-floor-questions.json carries the
English half of them. What it does not yet carry is the target passage for each in-scope
question: that has to be chosen by reading `passages`, and this script refuses to fit
without it rather than fit on a partial set and report a number that means less than it
looks.

  python3 agent/ab/fit-papers-floor.py \\
      --passages out/library/passages.jsonl.gz \\
      --vectors out/library/gemma.f32 \\
      --questions agent/ab/papers-floor-questions.json

Prints, per in-scope question, the target's similarity and the best non-target's, and per
out-of-scope question the best similarity anywhere in the corpus, then a floor sweep. The
number to read is the band between the highest out-of-scope best and the lowest target,
and how many targets the shipped 0.74 would have hidden.
"""
import argparse, gzip, json, sys
import numpy as np

sys.path.insert(0, "/tmp/ab")
from embed_gemma import load, emb, Q_PREFIX  # noqa: E402

DIMS = 768
FLOORS = [0.30, 0.35, 0.40, 0.45, 0.50, 0.55, 0.60, 0.65, 0.70, 0.74]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--passages", required=True)
    ap.add_argument("--vectors", required=True)
    ap.add_argument("--questions", default="agent/ab/papers-floor-questions.json")
    ap.add_argument("--out", default="agent/ab/out/papers-floor.json")
    args = ap.parse_args()

    rows = []
    opener = gzip.open if args.passages.endswith(".gz") else open
    with opener(args.passages, "rt", encoding="utf-8") as f:
        for line in f:
            if line.strip():
                rows.append(json.loads(line))
    V = np.fromfile(args.vectors, dtype=np.float32).reshape(-1, DIMS)
    if V.shape[0] != len(rows):
        sys.exit(f"{V.shape[0]} vectors for {len(rows)} passages: not the same corpus")
    idx = {r["id"]: i for i, r in enumerate(rows)}

    qs = json.load(open(args.questions))
    missing = [q["id"] for q in qs["in_scope"] if not q.get("target")]
    if missing:
        sys.exit(f"{len(missing)} in-scope questions have no target passage yet ({', '.join(missing[:6])}): "
                 "choose the answering passage for each by reading the corpus, put its id in `target`, and run again")

    tok, sess = load()
    per, off = [], []
    for q in qs["in_scope"]:
        v = emb(tok, sess, Q_PREFIX + q["question"])
        s = V @ v
        t = idx.get(q["target"])
        if t is None:
            sys.exit(f"{q['id']}: target {q['target']} is not in the corpus")
        order = np.argsort(-s)
        rank = int(np.where(order == t)[0][0]) + 1
        best_other = float(max(s[j] for j in range(len(s)) if j != t))
        per.append({"id": q["id"], "target": float(s[t]), "bestOther": best_other, "rank": rank})
        print(f"{q['id']}: target {s[t]:.3f} best-other {best_other:.3f} rank {rank}")

    for q in qs["out_of_scope"]:
        v = emb(tok, sess, Q_PREFIX + q["question"])
        best = float((V @ v).max())
        off.append({"id": q["id"], "best": best})
        print(f"{q['id']} (out): best {best:.3f}")

    tg = [p["target"] for p in per]
    ob = [o["best"] for o in off]
    sweep = [{"floor": f,
              "targetsKept": sum(1 for x in tg if x >= f), "ofTargets": len(tg),
              "offTopicAdmitted": sum(1 for x in ob if x >= f), "ofOffTopic": len(ob)} for f in FLOORS]
    result = {
        "model": "embeddinggemma-300m", "corpus": args.passages, "passages": len(rows),
        "targets": {"n": len(tg), "min": min(tg), "max": max(tg), "mean": float(np.mean(tg))},
        "outOfScope": {"n": len(ob), "min": min(ob), "max": max(ob)},
        "shippedFloorHides": sum(1 for x in tg if x < 0.74),
        "perQuestion": per, "outOfScopeQuestions": off, "sweep": sweep,
    }
    print(f"\ntargets n={len(tg)} min {min(tg):.3f} max {max(tg):.3f} mean {np.mean(tg):.3f}")
    print(f"out-of-scope n={len(ob)} min {min(ob):.3f} max {max(ob):.3f}")
    print(f"targets the shipped 0.74 floor would hide: {result['shippedFloorHides']} of {len(tg)}")
    for s in sweep:
        print(f"floor {s['floor']:.2f}: targets {s['targetsKept']}/{s['ofTargets']}, out-of-scope admitted {s['offTopicAdmitted']}/{s['ofOffTopic']}")
    import os
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    json.dump(result, open(args.out, "w"), indent=1)


if __name__ == "__main__":
    main()
