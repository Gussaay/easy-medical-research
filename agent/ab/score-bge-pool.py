#!/usr/bin/env python3
"""Score bge-base-en on the twenty questions over the same 8,000-chunk pool.

bge is the model the live easy-medical-library index actually uses (Xenova/bge-base-en-v1.5,
768 dims, floor 0.74), so this is the "before" the owner asked about. The vectors already
exist: bge-base-en was embedded over the full 26,020-chunk corpus, and the pool is a subset
of it, so the pool rows are selected by chunk id rather than re-embedded.
"""
import json, sys
import numpy as np
sys.path.insert(0, "/tmp/ab")
from embed_guide import load, encode

AB = "/tmp/ab"
OFF_TOPIC = [
    "How do I replace the brake pads on a 2014 Toyota Corolla?",
    "What is the best way to prune a lemon tree in spring?",
    "Which form do I file for freelance income tax in Germany?",
    "How do I set up a mesh Wi-Fi network at home?",
    "What is the offside rule in football?",
    "What is the first-line treatment for adult rheumatoid arthritis?",
    "How do I manage a paediatric patient on dialysis?",
]

qs = json.load(open("/home/sandbox/work/easy-medical-research/agent/ab/questions-guideline-20.json"))["questions"]
pool = [json.loads(l) for l in open(f"{AB}/pool.jsonl")]
Vp = np.load(f"{AB}/gvec/bge-base-en.npy")
assert Vp.shape[0] == len(pool), f"{Vp.shape[0]} vectors for {len(pool)} pool rows"
pid = [r["chunk_id"] for r in pool]
idx = {c: i for i, c in enumerate(pid)}
print(f"pool {len(pool)}, vectors {Vp.shape}")

cfg, tok, sess = load("bge-base-en")
qv = np.array([encode(cfg, tok, sess, [cfg["q_prefix"] + q["question"]])[0] for q in qs], dtype=np.float32)
offv = np.array([encode(cfg, tok, sess, [cfg["q_prefix"] + t])[0] for t in OFF_TOPIC], dtype=np.float32)

print("\nq | target sim | best non-target | rank")
tg = []
for k, q in enumerate(qs):
    t = idx.get(q["chunk_id"])
    if t is None:
        print(f"{q['id']} | target not in pool")
        continue
    s = Vp @ qv[k]
    order = np.argsort(-s)
    rank = int(np.where(order == t)[0][0]) + 1
    best_other = float(max(s[j] for j in range(len(s)) if j != t))
    tg.append(float(s[t]))
    print(f"{q['id']} | {s[t]:.3f} | {best_other:.3f} | {rank}")

off = [float((Vp @ v).max()) for v in offv]
print("\noff-topic bests:", " ".join(f"{b:.3f}" for b in off))

print(f"\ntargets n={len(tg)} min {min(tg):.3f} max {max(tg):.3f} mean {np.mean(tg):.3f}")
print(f"off-topic n={len(off)} min {min(off):.3f} max {max(off):.3f}")
print("\nfloor | targets kept | off-topic admitted")
for f in (0.60, 0.65, 0.70, 0.72, 0.74, 0.76, 0.78, 0.80):
    print(f"{f:.2f} | {sum(1 for x in tg if x >= f)}/{len(tg)} | {sum(1 for x in off if x >= f)}/{len(off)}")
json.dump({"model": "bge-base-en", "targets": tg, "offTopic": off}, open(f"{AB}/bge-pool.json", "w"), indent=1)
