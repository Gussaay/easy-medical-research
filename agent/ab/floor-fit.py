#!/usr/bin/env python3
"""Fit the display floor for EmbeddingGemma-300M vectors.

Two questions, both needed before the corpus can be switched:
  1. How long does one question take to embed, including loading the model?
  2. Where does a floor sit that keeps the twenty known targets and refuses off-topic questions?

The floor today is 0.74, fitted on gemini-embedding-001 similarities. This prints the
distributions rather than assuming the number carries over.
"""
import json, time, sys
import numpy as np
sys.path.insert(0, "/tmp/ab")
from embed_gemma import load, emb, Q_PREFIX

AB = "/tmp/ab"
OFF_TOPIC = [
    "How do I replace the brake pads on a 2014 Toyota Corolla?",
    "What is the best way to prune a lemon tree in spring?",
    "Which form do I file for freelance income tax in Germany?",
    "How do I set up a mesh Wi-Fi network at home?",
    "What is the offside rule in football?",
    # a clinical question that is real but outside this library's scope
    "What is the first-line treatment for adult rheumatoid arthritis?",
    "How do I manage a paediatric patient on dialysis?",  # near-domain, not in the 81 sources
]

t0 = time.time()
tok, sess = load()
load_s = time.time() - t0

qs = json.load(open("/home/sandbox/work/easy-medical-research/agent/ab/questions-guideline-20.json"))["questions"]
rows = [json.loads(l) for l in open(f"{AB}/pool.jsonl")]
Vc = np.load(f"{AB}/gvec/embeddinggemma-300m.npy")
idx = {(r.get("chunk_id") or r.get("id")): i for i, r in enumerate(rows)}

# 1. one question, timed
q0 = Q_PREFIX + qs[0]["question"]
t0 = time.time(); emb(tok, sess, q0); warm = time.time() - t0

qv = np.load(f"{AB}/gvec/embeddinggemma-300m.q.npy")
print(f"model load {load_s:.2f}s, one question {warm*1000:.0f} ms, pool {Vc.shape}")

# 2. targets: their own similarity, and the best wrong chunk's
print("\nq | target sim | best non-target sim | rank | margin")
tg, wt = [], []
for k, q in enumerate(qs):
    t = idx.get(q["chunk_id"])
    if t is None:
        continue
    s = Vc @ qv[k]
    order = np.argsort(-s)
    rank = int(np.where(order == t)[0][0]) + 1
    best_other = float(max(s[j] for j in range(len(s)) if j != t))
    ts = float(s[t])
    tg.append(ts); wt.append(best_other)
    print(f"{q['id']} | {ts:.3f} | {best_other:.3f} | {rank} | {ts-best_other:+.3f}")

# 3. off-topic: their best similarity anywhere in the pool
print("\noff-topic | best sim in pool")
off = []
for text in OFF_TOPIC:
    v = emb(tok, sess, Q_PREFIX + text)
    b = float((Vc @ v).max())
    off.append(b)
    print(f"{b:.3f}  {text[:60]}")

print(f"\ntarget sims: min {min(tg):.3f} max {max(tg):.3f} mean {np.mean(tg):.3f}")
print(f"off-topic bests: min {min(off):.3f} max {max(off):.3f}")
lo = max(off); hi = min(tg)
print(f"separation: highest off-topic {lo:.3f} vs lowest target {hi:.3f} -> {'GAP' if lo < hi else 'OVERLAP'}")
for f in (0.55, 0.60, 0.62, 0.65, 0.68, 0.70, 0.72, 0.74):
    kept = sum(1 for x in tg if x >= f)
    admit = sum(1 for x in off if x >= f)
    print(f"  floor {f:.2f}: targets kept {kept}/{len(tg)}, off-topic admitted {admit}/{len(off)}")
