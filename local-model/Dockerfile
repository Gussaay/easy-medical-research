# Gemma 3 12B on Ollama, weights baked into the image so a cold start does not download them.
FROM ollama/ollama:latest
ENV OLLAMA_HOST=0.0.0.0:8080 OLLAMA_MODELS=/models OLLAMA_KEEP_ALIVE=-1 OLLAMA_NUM_PARALLEL=4
RUN ollama serve & sleep 5 && ollama pull gemma3:12b && pkill ollama
ENTRYPOINT ["ollama", "serve"]
