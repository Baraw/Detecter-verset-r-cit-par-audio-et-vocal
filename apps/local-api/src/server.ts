import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { asQuranAlignerError, type AnalyzeOptions, type VoiceSearchOptions } from "@quran-aligner/shared";
import { config, originAllowed } from "./config.js";
import { NodeQuranAlignerEngine } from "./engine.js";
import { FasterWhisperBridge } from "./faster-whisper.js";
import { JobStore } from "./jobs.js";

const app = Fastify({ logger: true, bodyLimit: config.limits.maxFileSizeBytes + 1024 * 1024 });
const whisper = new FasterWhisperBridge({
  enabled: config.whisper.enabled,
  pythonPath: config.whisper.pythonPath,
  workerPath: config.whisper.workerPath,
  modelDir: config.whisper.modelDir,
  device: config.whisper.device,
  cpuComputeType: config.whisper.cpuComputeType,
  cudaComputeType: config.whisper.cudaComputeType,
  cpuThreads: config.cpuThreads,
  defaultBeamSize: config.whisper.beamSize,
  requestTimeoutMs: config.whisper.requestTimeoutMs
});
const engine = new NodeQuranAlignerEngine(
  config.modelDir,
  config.ffmpegPath,
  config.limits,
  config.executionProvider,
  config.cpuThreads,
  whisper,
  config.voiceSearchMaxDurationSeconds
);
const jobs = new JobStore();

await app.register(cors, {
  origin(origin, callback) {
    callback(null, originAllowed(origin));
  },
  methods: ["GET", "POST", "DELETE", "OPTIONS"]
});

await app.register(multipart, {
  limits: {
    fileSize: config.limits.maxFileSizeBytes,
    files: 1,
    fields: 5
  }
});

app.addHook("onRequest", async (request, reply) => {
  if (request.method === "OPTIONS" || !config.token) return;
  const authorization = request.headers.authorization;
  if (authorization !== `Bearer ${config.token}`) {
    return reply.code(401).send({ code: "UNAUTHORIZED", message: "Jeton local invalide." });
  }
});

app.get("/v1/health", async () => ({
  status: "ok",
  modelLoaded: engine.loaded,
  host: config.host,
  port: config.port,
  ffmpegPath: config.ffmpegPath,
  whisper: engine.whisperStatus()
}));

app.get("/v1/config", async () => ({
  limits: config.limits,
  allowedOrigins: config.allowedOrigins,
  tokenRequired: Boolean(config.token),
  ffmpegPath: config.ffmpegPath
}));

app.get("/v1/models", async (_request, reply) => {
  try {
    await engine.load();
    const whisperStatus = await whisper.probe();
    return { loaded: true, model: engine.modelInfo, whisper: whisperStatus };
  } catch (error) {
    const normalized = asQuranAlignerError(error);
    return reply.code(503).send(normalized.toJSON());
  }
});

app.post("/v1/voice-search", async (request, reply) => {
  try {
    const { buffer, filename, mimeType, options } = await readVoiceMultipart(request);
    return await engine.voiceSearch({ buffer, name: filename, mimeType, options });
  } catch (error) {
    const normalized = asQuranAlignerError(error);
    return reply.code(normalized.recoverable ? 400 : 500).send(normalized.toJSON());
  }
});

app.post("/v1/analyze", async (request, reply) => {
  try {
    const { buffer, filename, mimeType, options } = await readMultipart(request);
    const asyncMode = (request.query as { async?: string }).async === "true";

    if (!asyncMode) {
      return await engine.analyze({ buffer, name: filename, mimeType, options });
    }

    const job = jobs.create();
    void (async () => {
      jobs.update(job, { status: "running" });
      try {
        const result = await engine.analyze({
          buffer,
          name: filename,
          mimeType,
          options,
          signal: job.controller.signal
        });
        if (job.status !== "cancelled") jobs.update(job, { status: "completed", result });
      } catch (error) {
        const normalized = asQuranAlignerError(error);
        if (normalized.code === "ANALYSIS_CANCELLED") {
          jobs.update(job, { status: "cancelled" });
        } else {
          jobs.update(job, {
            status: "failed",
            error: { code: normalized.code, message: normalized.message }
          });
        }
      }
    })();

    return reply.code(202).send(jobs.publicView(job));
  } catch (error) {
    const normalized = asQuranAlignerError(error);
    return reply.code(normalized.recoverable ? 400 : 500).send(normalized.toJSON());
  }
});

app.get("/v1/jobs/:jobId", async (request, reply) => {
  const job = jobs.get((request.params as { jobId: string }).jobId);
  if (!job) return reply.code(404).send({ code: "JOB_NOT_FOUND", message: "Tâche inconnue." });
  return jobs.publicView(job);
});

app.delete("/v1/jobs/:jobId", async (request, reply) => {
  const cancelled = jobs.cancel((request.params as { jobId: string }).jobId);
  if (!cancelled) return reply.code(404).send({ code: "JOB_NOT_FOUND", message: "Tâche inconnue." });
  return reply.code(204).send();
});

app.addHook("onClose", async () => {
  await whisper.dispose();
});

async function readMultipart(request: Parameters<typeof app.post>[1] extends never ? never : any): Promise<{
  buffer: Buffer;
  filename: string;
  mimeType?: string;
  options: AnalyzeOptions;
}> {
  let buffer: Buffer | null = null;
  let filename = "audio.bin";
  let mimeType: string | undefined;
  let options: AnalyzeOptions = { searchMode: "automatic" };

  for await (const part of request.parts()) {
    if (part.type === "file") {
      buffer = await part.toBuffer();
      filename = part.filename || filename;
      mimeType = part.mimetype;
    } else if (part.fieldname === "options") {
      options = JSON.parse(String(part.value)) as AnalyzeOptions;
    }
  }

  if (!buffer) throw new Error("Aucun fichier audio reçu.");
  return { buffer, filename, mimeType, options };
}

async function readVoiceMultipart(request: Parameters<typeof app.post>[1] extends never ? never : any): Promise<{
  buffer: Buffer;
  filename: string;
  mimeType?: string;
  options: VoiceSearchOptions;
}> {
  let buffer: Buffer | null = null;
  let filename = "voice-search.webm";
  let mimeType: string | undefined;
  let options: VoiceSearchOptions = {};
  for await (const part of request.parts()) {
    if (part.type === "file") {
      buffer = await part.toBuffer();
      filename = part.filename || filename;
      mimeType = part.mimetype;
    } else if (part.fieldname === "options") {
      options = JSON.parse(String(part.value)) as VoiceSearchOptions;
    }
  }
  if (!buffer) throw new Error("Aucun enregistrement vocal reçu.");
  return { buffer, filename, mimeType, options };
}

try {
  await app.listen({ host: config.host, port: config.port });
  app.log.info(`Quran Audio Aligner local API: http://${config.host}:${config.port}`);
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
