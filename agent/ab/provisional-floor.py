#!/usr/bin/env python3
"""The provisional papers floor, from ids and scores alone.

Choosing the answering passage for each in-scope question needs the corpus. Nothing else
does: `out_max` is the highest score any out-of-scope question reaches, `in_min` is the
lowest top-1 score among the in-scope ones, and the exclusion list is a judgement about
the questions, not about the passages. So the floor can be computed today from the tops
file and nothing else, and the only thing left for tomorrow is the labelled fit that
replaces it.

  python3 agent/ab/provisional-floor.py --tops agent/ab/out/floor-tops.json

Prints both out_max figures - all sixty out-of-scope questions, and the forty-three that
are genuinely outside this library - so the inflation from the excluded ones is visible
rather than argued about. Writes agent/ab/out/provisional-floor.json.
"""
import argparse, json, os, sys

QUARTER = 0.25
NARROW = 0.03
NARROW_LIFT = 0.02


def top1(entry):
    hits = entry.get("hits") or []
    scored = [h for h in hits if isinstance(h.get("score"), (int, float))]
    if not scored:
        return None
    return max(h["score"] for h in scored)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tops", default="agent/ab/out/floor-tops.json")
    ap.add_argument("--questions", default="agent/ab/papers-floor-questions.json")
    ap.add_argument("--out", default="agent/ab/out/provisional-floor.json")
    args = ap.parse_args()

    spec = json.load(open(args.questions))
    clean = set(spec.get("out_of_scope_clean") or [])
    if not clean:
        sys.exit("the question file has no out_of_scope_clean list: refusing to guess which questions are outside the library")
    tops = json.load(open(args.tops))
    by_id = {q["id"]: q for q in tops.get("questions", [])}

    ins, outs_all, outs_clean, missing = [], [], [], []
    for q in spec["in_scope"]:
        t = top1(by_id.get(q["id"], {}))
        if t is None:
            missing.append(q["id"])
        else:
            ins.append((q["id"], t))
    for q in spec["out_of_scope"]:
        t = top1(by_id.get(q["id"], {}))
        if t is None:
            missing.append(q["id"])
            continue
        outs_all.append((q["id"], t))
        if q["id"] in clean:
            outs_clean.append((q["id"], t))

    if missing:
        sys.exit(f"no score came back for {len(missing)} questions ({', '.join(missing[:8])}): "
                 "the collection may not carry the vectors yet, or the search failed")
    if not ins or not outs_clean:
        sys.exit("nothing to fit: an empty in-scope or out-of-scope set")

    in_min_id, in_min = min(ins, key=lambda x: x[1])
    all_max_id, all_max = max(outs_all, key=lambda x: x[1])
    clean_max_id, clean_max = max(outs_clean, key=lambda x: x[1])
    band = in_min - clean_max
    if band <= 0:
        floor = None
    elif band < NARROW:
        floor = round(clean_max + NARROW_LIFT, 3)
    else:
        floor = round(clean_max + QUARTER * band, 3)

    below = sorted([(i, t) for i, t in ins if t < 0.74], key=lambda x: x[1])
    result = {
        "provisional": True,
        "method": "out_max over the clean out-of-scope set; floor = out_max + a quarter of the band, "
                  "or out_max + 0.02 when the band is narrower than 0.03; no floor when the band is empty",
        "counts": {"in_scope": len(ins), "out_of_scope_all": len(outs_all), "out_of_scope_clean": len(outs_clean)},
        "in_min": {"id": in_min_id, "score": round(in_min, 3)},
        "out_max_all": {"id": all_max_id, "score": round(all_max, 3)},
        "out_max_clean": {"id": clean_max_id, "score": round(clean_max, 3)},
        "inflation": round(all_max - clean_max, 3),
        "band": round(band, 3),
        "floor": floor,
        "shipped_074_would_hide": {"count": len(below), "of": len(ins), "percent": round(100 * len(below) / len(ins), 1)},
        "lowest_in_scope": [{"id": i, "score": round(t, 3)} for i, t in sorted(ins, key=lambda x: x[1])[:8]],
        "highest_out_of_scope": [{"id": i, "score": round(t, 3), "clean": i in clean} for i, t in sorted(outs_all, key=lambda x: -x[1])[:8]],
    }
    print(json.dumps({k: v for k, v in result.items() if k not in ("lowest_in_scope", "highest_out_of_scope")}, indent=1))
    print("lowest in-scope top-1:", ", ".join(f"{r['id']} {r['score']}" for r in result["lowest_in_scope"]))
    print("highest out-of-scope top-1:", ", ".join(f"{r['id']} {r['score']}{'' if r['clean'] else ' (excluded)'}" for r in result["highest_out_of_scope"]))
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    json.dump(result, open(args.out, "w"), indent=1)
    if floor is None:
        print("\nNO FLOOR: the band is empty, so no floor separates the two sets. Do not flip on this.")


if __name__ == "__main__":
    main()
