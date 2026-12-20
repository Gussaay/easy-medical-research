"""Embedding + retrieval scoring for the four-model comparison.

Runs on a GitHub runner or locally. Everything is measured: elapsed seconds per
model, recall@5, recall@10 and MRR, split English / Arabic / combined.

Corpus: the real library artifact (passages.jsonl[.gz]) when it can be found,
otherwise a JSONL passed in with --corpus.
"""
import argparse, glob, gzip, json, os, re, sys, time
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MAXLEN = 384
QMAXLEN = 512

MODELS = {
    "bge-base-en": dict(
        hf="Xenova/bge-base-en-v1.5", dims=768, pool="cls",
        q_prefix="Represent this sentence for searching relevant passages: ", p_prefix="",
        note="English-only control (the model the guideline corpus uses today)",
    ),
    "qwen3-0.6b": dict(
        hf="onnx-community/Qwen3-Embedding-0.6B-ONNX", dims=1024, pool="last",
        q_prefix="Instruct: Given a medical question, retrieve passages that answer it\nQuery: ", p_prefix="",
        left_pad=True, kv_heads=8, head_dim=128,
        note="Qwen3-Embedding-0.6B, multilingual, instruction-tuned",
    ),
    "bge-m3": dict(
        hf="Xenova/bge-m3", dims=1024, pool="cls", q_prefix="", p_prefix="",
        note="BAAI bge-m3, multilingual",
    ),
    "e5-large": dict(
        hf="Xenova/multilingual-e5-large", dims=1024, pool="mean",
        q_prefix="query: ", p_prefix="passage: ",
        note="multilingual-e5-large (non-instruct: the instruct variant has no quantized ONNX export)",
    ),
}
ORDER = ["bge-base-en", "qwen3-0.6b", "bge-m3", "e5-large"]


def model_dir(key, root="models"):
    return os.path.join(root, key)


def download(key, root="models"):
    import urllib.request
    cfg = MODELS[key]
    d = model_dir(key, root)
    os.makedirs(d, exist_ok=True)
    files = {
        "model.onnx": f"https://huggingface.co/{cfg['hf']}/resolve/main/onnx/model_quantized.onnx",
        "tokenizer.json": f"https://huggingface.co/{cfg['hf']}/resolve/main/tokenizer.json",
        "config.json": f"https://huggingface.co/{cfg['hf']}/resolve/main/config.json",
    }
    for name, url in files.items():
        path = os.path.join(d, name)
        if os.path.exists(path) and os.path.getsize(path) > 1024:
            continue
        print(f"  downloading {key}/{name}", flush=True)
        urllib.request.urlretrieve(url, path + ".part")
        os.rename(path + ".part", path)


def load(key, root="models"):
    cfg = MODELS[key]
    d = model_dir(key, root)
    tok = Tokenizer.from_file(os.path.join(d, "tokenizer.json"))
    tok.enable_truncation(max_length=MAXLEN)
    if cfg.get("left_pad"):
        tok.enable_padding(pad_id=0, pad_token="<|endoftext|>", direction="left")
    else:
        tok.enable_padding(pad_id=0, pad_token="[PAD]")
    so = ort.SessionOptions()
    so.intra_op_num_threads = int(os.environ.get("ORT_THREADS", str(min(4, os.cpu_count() or 1))))
    so.log_severity_level = 3
    sess = ort.InferenceSession(os.path.join(d, "model.onnx"), so, providers=["CPUExecutionProvider"])
    return cfg, tok, sess


def encode(cfg, tok, sess, texts):
    encs = tok.encode_batch(texts)
    ids = np.array([e.ids for e in encs], dtype=np.int64)
    mask = np.array([e.attention_mask for e in encs], dtype=np.int64)
    feeds = {"input_ids": ids, "attention_mask": mask}
    names = {i.name for i in sess.get_inputs()}
    if "token_type_ids" in names:
        feeds["token_type_ids"] = np.zeros_like(ids)
    if "position_ids" in names:
        feeds["position_ids"] = np.tile(np.arange(ids.shape[1], dtype=np.int64), (ids.shape[0], 1))
    for n in names:
        if n.startswith("past_key_values"):
            feeds[n] = np.zeros((ids.shape[0], cfg.get("kv_heads", 8), 0, cfg.get("head_dim", 128)), dtype=np.float32)
    h = sess.run(None, feeds)[0]
    if h.ndim == 3:
        if cfg["pool"] == "cls":
            v = h[:, 0, :]
        elif cfg["pool"] == "mean":
            m = mask[..., None].astype(np.float32)
            v = (h * m).sum(axis=1) / np.maximum(m.sum(axis=1), 1e-9)
        else:  # last real token, left padded
            idx = mask.sum(axis=1) - 1
            v = h[np.arange(h.shape[0]), idx, :]
    else:
        v = h
    v = v.astype(np.float32)
    v /= np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-12)
    return v


def embed_corpus(key, texts, batch=16):
    cfg, tok, sess = load(key)
    order = np.argsort(np.array([len(t.split()) for t in texts]), kind="stable")
    out = np.zeros((len(texts), cfg["dims"]), dtype=np.float32)
    t0 = time.time()
    for i in range(0, len(order), batch):
        idx = order[i:i + batch]
        out[idx] = encode(cfg, tok, sess, [cfg["p_prefix"] + texts[j] for j in idx])
        if (i // batch) % 20 == 0:
            done = i + len(idx)
            el = time.time() - t0
            print(f"  {key}: {done}/{len(texts)} ({done/el:.1f}/s)", flush=True)
    el = time.time() - t0
    print(f"{key}: {len(texts)} passages in {el:.0f}s ({len(texts)/el:.1f}/s)", flush=True)
    return out, el


def embed_questions(key, questions):
    cfg, tok, sess = load(key)
    tok.enable_truncation(max_length=QMAXLEN)
    V = np.zeros((len(questions), cfg["dims"]), dtype=np.float32)
    for i in range(0, len(questions), 8):
        V[i:i + 8] = encode(cfg, tok, sess, [cfg["q_prefix"] + q["question"] for q in questions[i:i + 8]])
    return V


# ---------- scoring ----------

STOP = set("""a an the of in on for to with and or is are was were be been being as at by from
that this these those it its if then than there their they we you not no more most less least may
can could should would will up down out over under about into during between within after before
both each other such only also but so because while when where which who whom whose what how all
any some per vs versus e g ie eg""".split())

TOKEN = re.compile(r"[a-z0-9]+(?:[./][0-9]+)?")


def toks(s):
    return {w for w in TOKEN.findall(s.lower()) if w not in STOP and (len(w) > 2 or w.isdigit())}


def coverage(item, passage_tokens):
    it = toks(item)
    if len(it) < 2:
        return 0.0
    return sum(1 for w in it if w in passage_tokens) / len(it)


def relevance(passage_tokens, look_for, threshold=0.5):
    """Passages whose text covers at least one answer element from look_for.

    look_for entries are descriptions of the answer, not verbatim quotes ("50/min
    or more at 2-11 months" against "50 breaths per minute"), so exact matching
    finds almost nothing. Content-token coverage at half the tokens is the
    mechanical compromise; the count of questions that end up with a relevance
    set is reported so the reader can judge it.
    """
    hit = set()
    for i, tt in enumerate(passage_tokens):
        for item in look_for:
            if coverage(item, tt) >= threshold:
                hit.add(i)
                break
    return hit


def rank_one(Vq, Vc):
    return np.argsort(-(Vc @ Vq))


def metrics(order, rel, ks=(5, 10)):
    out = {}
    for k in ks:
        out[f"recall@{k}"] = 1.0 if any(j in rel for j in order[:k]) else 0.0
    rr = 0.0
    for rank, j in enumerate(order, start=1):
        if j in rel:
            rr = 1.0 / rank
            break
    out["mrr"] = rr
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--artifact", default="ab/artifact")
    ap.add_argument("--corpus", default="")
    ap.add_argument("--questions", default="agent/testset/child-core-v1.json")
    ap.add_argument("--out", default="ab/out")
    ap.add_argument("--models", default=",".join(ORDER))
    ap.add_argument("--threshold", type=float, default=0.5)
    ap.add_argument("--limit", type=int, default=0, help="random sample of N passages (0 = all)")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)

    path = args.corpus
    if not path:
        cands = sorted(glob.glob(os.path.join(args.artifact, "**", "passages.jsonl*"), recursive=True))
        if not cands:
            cands = sorted(glob.glob(os.path.join(args.artifact, "**", "*.jsonl*"), recursive=True))
        print("files in the artifact:", flush=True)
        for f in sorted(glob.glob(os.path.join(args.artifact, "**", "*"), recursive=True))[:80]:
            if os.path.isfile(f):
                print("   ", os.path.getsize(f), f, flush=True)
        if not cands:
            print("no passages.jsonl[.gz] found in the artifact", flush=True)
            return 1
        path = cands[0]
    print("corpus:", path, flush=True)
    opener = gzip.open if path.endswith(".gz") else open
    rows = [json.loads(l) for l in opener(path, "rt")]
    print(f"{len(rows)} passages", flush=True)
    if not rows:
        print("the corpus file is empty", flush=True)
        return 1
    print("row keys:", sorted(rows[0].keys()), flush=True)

    def pick(row, names, default=None):
        for n in names:
            if n in row:
                return row[n]
        return default

    if args.limit and args.limit < len(rows):
        import hashlib
        rows.sort(key=lambda r: hashlib.sha1(str(pick(r, ["id", "passageId", "passage_id"], "")).encode()).hexdigest())
        rows = rows[:args.limit]
        print(f"sampled {len(rows)} passages by id hash (deterministic)", flush=True)
    texts = [pick(r, ["text", "body", "chunk", "content"], "") for r in rows]
    papers = [pick(r, ["paperId", "paper_id", "paper"], "") for r in rows]
    print("empty texts:", sum(1 for t in texts if not t), flush=True)

    qs = json.load(open(args.questions))["questions"]
    for q in qs:
        q["lang"] = q.get("lang") or "en"

    # Arabic pairs to English by the id with the language marker removed, so both
    # languages are scored against the same relevance set.
    def pairkey(q):
        return q["id"].replace("-EN-", "-").replace("-AR-", "-")

    by = {}
    for q in qs:
        by.setdefault(pairkey(q), {})[q["lang"]] = q

    ptok = [toks(t) for t in texts]
    pairs, unscored = [], []
    for k, d in sorted(by.items()):
        en = d.get("en")
        if not en or not en.get("look_for"):
            continue
        rel = relevance(ptok, en["look_for"], args.threshold)
        if not rel:
            unscored.append(en["id"])
            continue
        pairs.append(dict(key=k, en=en, ar=d.get("ar"), rel=rel,
                          rel_papers={papers[i] for i in rel}))
    print(f"{len(pairs)} scored pairs, {sum(1 for p in pairs if p['ar'])} with an Arabic twin, "
          f"{len(unscored)} in-scope questions had no answer passage in this corpus", flush=True)

    result = {"corpus": path, "passages": len(rows), "papers": len(set(papers)),
              "pairs": len(pairs), "pairs_with_arabic": sum(1 for p in pairs if p["ar"]),
              "unscored": unscored, "threshold": args.threshold, "models": {}}

    for key in args.models.split(","):
        key = key.strip()
        if key not in MODELS:
            continue
        print(f"\n== {key}", flush=True)
        download(key)
        Vc, elapsed = embed_corpus(key, texts)
        Vq = embed_questions(key, qs)
        qidx = {q["id"]: i for i, q in enumerate(qs)}
        per = {"en": [], "ar": []}
        parity_hit, parity_overlap = [], []
        for p in pairs:
            oe = rank_one(Vq[qidx[p["en"]["id"]]], Vc)
            per["en"].append(metrics(oe, p["rel"]))
            if p["ar"]:
                oa = rank_one(Vq[qidx[p["ar"]["id"]]], Vc)
                per["ar"].append(metrics(oa, p["rel"]))
                top_en = {papers[j] for j in oe[:5]}
                top_ar = {papers[j] for j in oa[:5]}
                parity_hit.append(1.0 if (top_en & top_ar) else 0.0)
                parity_overlap.append(len(top_en & top_ar) / max(len(top_en), 1))
        row = {"note": MODELS[key]["note"], "seconds": round(elapsed, 1),
               "passages_per_s": round(len(texts) / elapsed, 1)}
        for lang in ("en", "ar"):
            for m in ("recall@5", "recall@10", "mrr"):
                vals = [x[m] for x in per[lang]]
                row[f"{lang}_{m}"] = round(float(np.mean(vals)), 4) if vals else None
            row[f"{lang}_n"] = len(per[lang])
        both = per["en"] + per["ar"]
        for m in ("recall@5", "recall@10", "mrr"):
            row[f"all_{m}"] = round(float(np.mean([x[m] for x in both])), 4) if both else None
        row["parity_top5_any"] = round(float(np.mean(parity_hit)), 4) if parity_hit else None
        row["parity_top5_overlap"] = round(float(np.mean(parity_overlap)), 4) if parity_overlap else None
        result["models"][key] = row
        print(json.dumps(row), flush=True)

    json.dump(result, open(os.path.join(args.out, "result.json"), "w"), indent=2)

    def pct(x):
        return "n/a" if x is None else f"{100*x:.1f}%"

    def num(x):
        return "n/a" if x is None else f"{x:.3f}"

    lines = ["| model | English R@5 | English R@10 | English MRR | Arabic R@5 | Arabic R@10 | Arabic MRR | all R@5 | Arabic/English top-5 overlap | passages/s |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    for key in ORDER:
        if key not in result["models"]:
            continue
        r = result["models"][key]
        lines.append(f"| {key} | {pct(r['en_recall@5'])} | {pct(r['en_recall@10'])} | {num(r['en_mrr'])} | "
                     f"{pct(r['ar_recall@5'])} | {pct(r['ar_recall@10'])} | {num(r['ar_mrr'])} | "
                     f"{pct(r['all_recall@5'])} | {pct(r['parity_top5_overlap'])} | {r['passages_per_s']} |")
    table = "\n".join(lines)
    head = (f"corpus: {len(rows)} passages / {len(set(papers))} papers\n"
            f"scored pairs: {len(pairs)} English, {result['pairs_with_arabic']} with an Arabic twin; "
            f"{len(unscored)} in-scope questions had no answer passage here\n")
    open(os.path.join(args.out, "table.md"), "w").write(head + "\n" + table + "\n")
    print("\n" + head + table, flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
