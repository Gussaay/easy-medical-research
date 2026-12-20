#!/usr/bin/env python3
"""Measure Qwen3-Embedding-4B on a free runner: memory, dtype, chunks a second.

Text comes from the research library's own artifact (published abstracts, which
already go to runners legitimately). Nothing is written back, nothing is stored,
and no passage text is printed - only numbers. The guideline corpus is not touched:
its chunks are a little shorter, so its rate will be marginally better than the
figure measured here.
"""
import gzip, io, json, os, resource, time, urllib.request, zipfile

import torch
from transformers import AutoModel, AutoTokenizer

ARTIFACT = os.environ["ARTIFACT_ID"]
REPO = os.environ["GITHUB_REPOSITORY"]
TOKEN = os.environ["GH_TOKEN"]
N = int(os.environ.get("N_CHUNKS", "200"))
MODEL = os.environ.get("MODEL", "Qwen/Qwen3-Embedding-4B")
DTYPE = os.environ.get("DTYPE", "bfloat16")


def fetch_artifact():
    # The API answers with a redirect to signed blob storage, and that target
    # rejects the Authorization header sent to the API: urllib follows the redirect
    # and re-sends it, which is a 401 (run 2). The workflow downloads the zip with
    # curl, which drops the header across hosts, and points us at the file.
    path = os.environ.get("ZIP_PATH")
    if path:
        blob = open(path, "rb").read()
    else:
        req = urllib.request.Request(
            f"https://api.github.com/repos/{REPO}/actions/artifacts/{ARTIFACT}/zip",
            headers={"Accept": "application/vnd.github+json"},
        )
        with urllib.request.urlopen(req, timeout=300) as r:
            blob = r.read()
    z = zipfile.ZipFile(io.BytesIO(blob))
    name = [n for n in z.namelist() if n.endswith("passages.jsonl.gz")][0]
    return [json.loads(l) for l in gzip.decompress(z.read(name)).decode().splitlines() if l.strip()]


def peak_gb():
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024 / 1024


def main():
    rows = fetch_artifact()
    print(f"artifact passages: {len(rows)}", flush=True)
    # deterministic spread, not the first N (the file is ordered by topic)
    step = max(1, len(rows) // N)
    sample = [rows[i]["text"] for i in range(0, len(rows), step)][:N]
    print(f"sampled {len(sample)} passages, mean words {sum(len(s.split()) for s in sample)/len(sample):.0f}", flush=True)

    torch.set_num_threads(os.cpu_count() or 1)
    dtype = {"bfloat16": torch.bfloat16, "float16": torch.float16, "float32": torch.float32}[DTYPE]
    t0 = time.time()
    tok = AutoTokenizer.from_pretrained(MODEL, padding_side="left")
    # transformers renamed this argument: torch_dtype in 4.51 and earlier, dtype
    # after. Passing the wrong one is a TypeError at load, which is what run 1 did.
    try:
        model = AutoModel.from_pretrained(MODEL, torch_dtype=dtype, low_cpu_mem_usage=True)
    except TypeError:
        model = AutoModel.from_pretrained(MODEL, dtype=dtype, low_cpu_mem_usage=True)
    model.eval()
    actual = str(next(model.parameters()).dtype)
    print(f"loaded {MODEL} in {time.time()-t0:.0f}s; asked {DTYPE}, weights are {actual}; "
          f"params {sum(p.numel() for p in model.parameters())/1e9:.2f}B; peak {peak_gb():.1f} GB", flush=True)

    def embed(texts, batch=1):
        out = []
        with torch.no_grad():
            for i in range(0, len(texts), batch):
                enc = tok(texts[i:i + batch], padding=True, truncation=True, max_length=256, return_tensors="pt")
                h = model(**enc).last_hidden_state
                # last real token, left padded
                idx = enc["attention_mask"].sum(1) - 1
                v = h[torch.arange(h.shape[0]), idx]
                v = torch.nn.functional.normalize(v.float(), dim=-1)
                out.append(v)
        return torch.cat(out)

    t0 = time.time()
    _ = embed(sample[:8])  # warm-up, excluded from the rate
    warm = time.time() - t0
    t0 = time.time()
    vecs = embed(sample)
    el = time.time() - t0
    rate = len(sample) / el
    print(f"warm-up {warm:.1f}s; {len(sample)} passages in {el:.0f}s = {rate:.2f} chunks/s; "
          f"peak {peak_gb():.1f} GB; dims {vecs.shape[1]}", flush=True)
    for total, label in ((26065, "guideline corpus"), (26781, "research library")):
        hours = total / rate / 3600
        print(f"{label}: {total} chunks = {hours:.1f} h at this rate", flush=True)

    qs = json.load(open("agent/ab/questions-guideline-20.json"))["questions"]
    t0 = time.time()
    qv = embed(["Instruct: Given a medical question, retrieve passages that answer it\nQuery: " + q["question"] for q in qs])
    print(f"20 questions embedded in {time.time()-t0:.0f}s; peak {peak_gb():.1f} GB", flush=True)
    json.dump({"model": MODEL, "dtype": actual, "rate": rate, "peak_gb": peak_gb(),
               "dims": int(vecs.shape[1]), "n": len(sample)},
              open("ab-4b.json", "w"), indent=2)


if __name__ == "__main__":
    import traceback
    try:
        main()
    except Exception:
        tb = traceback.format_exc()
        print(tb, flush=True)
        json.dump({"error": tb[-2000:]}, open("ab-4b.json", "w"), indent=2)
        raise
