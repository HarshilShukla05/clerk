FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates ffmpeg python3-venv \
    && rm -rf /var/lib/apt/lists/*
ENV PATH="/opt/venv/bin:/usr/local/bin:/usr/bin:/bin" WHISPER_DEVICE=cpu WHISPER_COMPUTE_TYPE=int8
RUN python3 -m venv /opt/venv && pip install --no-cache-dir faster-whisper==1.2.1 "av<16" yt-dlp==2026.12.12
WORKDIR /opt/clerk
RUN python3 -c "from huggingface_hub import snapshot_download; snapshot_download('Systran/faster-whisper-small', revision='536b0662742c02347bc0e980a01041f333bce120', local_dir='/opt/clerk/small', allow_patterns=['model.bin','config.json','tokenizer.json','vocabulary.txt'])" \
    && rm -rf /root/.cache
ENV HF_HUB_OFFLINE=1
RUN python3 -c "from faster_whisper import WhisperModel; WhisperModel('/opt/clerk/small', device='cpu', compute_type='int8', local_files_only=True)"
COPY --from=build /src/dist/job.js /src/dist/config.js /src/dist/run.js /src/dist/ytdlp.js /src/dist/vtt.js ./
COPY scripts/local_whisper.py ./
RUN chmod 755 job.js && ln -s /opt/clerk/job.js /usr/local/bin/clerk-job
ENTRYPOINT ["/usr/local/bin/clerk-job"]
