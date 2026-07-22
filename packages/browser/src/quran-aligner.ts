import {
  DEFAULT_LIMITS,
  QuranAlignerError,
  asQuranAlignerError,
  validateAnalyzeOptions,
  validateFileLimits,
  type AlignmentResult,
  type AnalysisLimits,
  type AnalysisProgress,
  type AnalyzeOptions,
  type BrowserAlignerConfig
} from "@quran-aligner/shared";
import { decodeAudioFile } from "./audio/decode.js";
import type { WorkerRequest, WorkerResponse } from "./worker/messages.js";

interface AlignerEventMap {
  ready: Extract<WorkerResponse, { type: "ready" }>;
  progress: AnalysisProgress;
  complete: AlignmentResult;
  cancelled: void;
  error: QuranAlignerError;
}

type EventName = keyof AlignerEventMap;
type Listener<K extends EventName = EventName> = (payload: AlignerEventMap[K]) => void;

const DEFAULT_CONFIG: Required<BrowserAlignerConfig> = {
  modelBaseUrl: "/models/",
  runtimeBaseUrl: "/ort/",
  ffmpegBaseUrl: "/ffmpeg/",
  backend: "auto",
  limits: DEFAULT_LIMITS
};

export class QuranAligner {
  private readonly worker: Worker;
  private readonly config: Required<BrowserAlignerConfig>;
  private readonly listeners = new Map<EventName, Set<Listener<EventName>>>();
  private readonly pending = new Map<
    string,
    { resolve: (value: AlignmentResult | void) => void; reject: (reason: unknown) => void }
  >();
  private currentRequestId: string | null = null;

  private constructor(config: Required<BrowserAlignerConfig>) {
    this.config = config;
    this.worker = new Worker(new URL("./worker/aligner.worker.ts", import.meta.url), {
      type: "module",
      name: "quran-audio-aligner"
    });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.handleWorkerMessage(event.data);
    this.worker.onerror = (event) => this.emit("error", asQuranAlignerError(event.error ?? event.message));
  }

  static async create(config: BrowserAlignerConfig): Promise<QuranAligner> {
    const resolved: Required<BrowserAlignerConfig> = {
      ...DEFAULT_CONFIG,
      ...config,
      limits: {
        ...DEFAULT_LIMITS,
        ...(config.limits ?? {})
      }
    };
    const aligner = new QuranAligner(resolved);
    await aligner.initialize();
    return aligner;
  }

  on<K extends EventName>(event: K, listener: Listener<K>): () => void {
    const set = this.listeners.get(event) ?? new Set<Listener<EventName>>();
    set.add(listener as Listener<EventName>);
    this.listeners.set(event, set);
    return () => set.delete(listener as Listener<EventName>);
  }

  private emit<K extends EventName>(event: K, payload: AlignerEventMap[K]): void {
    for (const listener of this.listeners.get(event) ?? []) {
      (listener as Listener<K>)(payload);
    }
  }

  private requestId(): string {
    return globalThis.crypto?.randomUUID?.() ?? `req_${Date.now()}_${Math.random()}`;
  }

  private send<T extends AlignmentResult | void>(message: WorkerRequest, transfer: Transferable[] = []): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.set(message.requestId, {
        resolve: resolve as (value: AlignmentResult | void) => void,
        reject
      });
      this.worker.postMessage(message, transfer);
    });
  }

  private async initialize(): Promise<void> {
    const requestId = this.requestId();
    await this.send<void>({
      type: "init",
      requestId,
      config: this.config
    });
  }

  async analyze(file: File, options: AnalyzeOptions): Promise<AlignmentResult> {
    if (!(file instanceof File)) {
      throw new QuranAlignerError("FILE_REQUIRED", "Un fichier audio est requis.");
    }
    validateAnalyzeOptions(options);
    validateFileLimits(file, undefined, this.config.limits as AnalysisLimits);

    const reportProgress = (progress: AnalysisProgress) => this.emit("progress", progress);
    reportProgress({ phase: "validating-file", percent: 0, message: "Validation du fichier." });
    const decoded = await decodeAudioFile(file, this.config.ffmpegBaseUrl, reportProgress);
    const duration = decoded.samples.length / 16_000;
    validateFileLimits(file, duration, this.config.limits as AnalysisLimits);

    const requestId = this.requestId();
    this.currentRequestId = requestId;
    try {
      const result = await this.send<AlignmentResult>(
        {
          type: "analyze",
          requestId,
          audio: decoded.samples,
          audioMetadata: {
            name: file.name,
            mimeType: file.type,
            sizeBytes: file.size,
            originalSampleRate: decoded.originalSampleRate
          },
          options
        },
        [decoded.samples.buffer]
      );
      return result;
    } finally {
      if (this.currentRequestId === requestId) this.currentRequestId = null;
    }
  }

  cancel(): void {
    if (!this.currentRequestId) return;
    this.worker.postMessage({ type: "cancel", requestId: this.currentRequestId } satisfies WorkerRequest);
  }

  async dispose(): Promise<void> {
    const requestId = this.requestId();
    await this.send<void>({ type: "dispose", requestId }).catch(() => undefined);
    this.worker.terminate();
    this.pending.clear();
    this.listeners.clear();
  }

  private handleWorkerMessage(message: WorkerResponse): void {
    if (message.type === "progress") {
      this.emit("progress", message.progress);
      return;
    }
    const pending = this.pending.get(message.requestId);

    if (message.type === "ready") {
      this.emit("ready", message);
      pending?.resolve(undefined);
      this.pending.delete(message.requestId);
      return;
    }
    if (message.type === "complete") {
      this.emit("complete", message.result);
      pending?.resolve(message.result);
      this.pending.delete(message.requestId);
      return;
    }
    if (message.type === "cancelled") {
      this.emit("cancelled", undefined);
      pending?.reject(new QuranAlignerError("ANALYSIS_CANCELLED", "Analyse annulée.", { recoverable: true }));
      this.pending.delete(message.requestId);
      return;
    }
    if (message.type === "error") {
      const error = new QuranAlignerError(
        message.error.code as never,
        message.error.message,
        {
          recoverable: message.error.recoverable,
          details: message.error.details
        }
      );
      this.emit("error", error);
      pending?.reject(error);
      this.pending.delete(message.requestId);
    }
  }
}

export async function analyzeQuranAudio(
  file: File,
  options: AnalyzeOptions,
  config: BrowserAlignerConfig
): Promise<AlignmentResult> {
  const aligner = await QuranAligner.create(config);
  try {
    return await aligner.analyze(file, options);
  } catch (error) {
    throw asQuranAlignerError(error);
  } finally {
    await aligner.dispose();
  }
}
