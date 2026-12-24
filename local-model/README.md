# Local model for writing help, layer (b)

Cloud Run with one NVIDIA L4, scale to zero, serving Gemma 3 12B through Ollama's
OpenAI-compatible API. Idle costs nothing; a running instance is about $1.05 an
hour (owner's figures, 21 Dec 2026: 113 tokens/s on L4 against 8.35 on 4 vCPU).
A paper's worth of work (about 200 calls of 500 tokens) is about $0.25 to $0.50.

It is NOT deployed. Deploying starts billing and needs Dr Qusay's go.

Deploy (from a machine signed in to the easy-medical-research project):

    gcloud run deploy writing-local \
      --source local-model --region europe-west1 \
      --gpu 1 --gpu-type nvidia-l4 --no-gpu-zonal-redundancy \
      --cpu 8 --memory 32Gi --no-cpu-throttling \
      --min-instances 0 --max-instances 1 --concurrency 4 \
      --timeout 600 --no-allow-unauthenticated

Then layer (b) calls `$URL/v1/chat/completions` with an identity token.
It only edits tense, voice, length, hedging and filler; it never writes
unanchored prose and never answers library questions.
