import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import type { WhisperTranscriptionResult } from "@quran-aligner/shared";

export interface FasterWhisperBridgeConfig {
  enabled: boolean;
  pythonPath?: string;
  workerPath: string;
  modelDir: string;
  device: "auto" | "cpu" | "cuda";
  cpuComputeType: "int8" | "int8_float32";
  cudaComputeType: "float16" | "int8_float16";
  cpuThreads: number;
  defaultBeamSize: number;
  requestTimeoutMs: number;
}

export interface FasterWhisperTranscribeOptions {
  beamSize?: number;
  wordTimestamps?: boolean;
  vadFilter?: boolean;
  vadMinimumSilenceMs?: number;
  fastMode?: boolean;
  hallucinationSilenceThreshold?: number;
  noSpeechThreshold?: number;
  logProbabilityThreshold?: number;
  speechPaddingMs?: number;
}

export interface FasterWhisperStatus {
  enabled: boolean;
  available: boolean;
  loaded: boolean;
  device: "cpu" | "cuda" | "unknown";
  computeType: string;
  model: string;
  requestedDevice?: "auto" | "cpu" | "cuda";
  fallbackReason?: string;
  error?: string;
}

interface PendingRequest {
  resolve: (value: WhisperTranscriptionResult) => void;
  reject: (reason: unknown) => void;
  timer: NodeJS.Timeout;
  abortCleanup?: () => void;
}

interface WorkerResponse {
  type?: "ready";
  id?: string;
  ok?: boolean;
  result?: WhisperTranscriptionResult;
  runtime?: WhisperTranscriptionResult["runtime"];
  error?: { message?: string; type?: string };
}

function defaultPythonPath(): string {
  const apiRoot = resolve(import.meta.dirname, "..");
  return process.platform === "win32"
    ? resolve(apiRoot, ".venv/Scripts/python.exe")
    : resolve(apiRoot, ".venv/bin/python");
}

function pcm16Base64(audio: Float32Array): string {
  const buffer = Buffer.allocUnsafe(audio.length * 2);
  for (let index = 0; index < audio.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, audio[index] ?? 0));
    buffer.writeInt16LE(Math.round(sample < 0 ? sample * 32768 : sample * 32767), index * 2);
  }
  return buffer.toString("base64");
}

export class FasterWhisperBridge {
  private child: ChildProcessWithoutNullStreams | null = null;
  private starting: Promise<void> | null = null;
  private pending = new Map<string, PendingRequest>();
  private runtime: WhisperTranscriptionResult["runtime"] = {
    device: "unknown",
    computeType: "unknown",
    model: "tarteel-ai/whisper-base-ar-quran-ct2"
  };
  private lastError = "";

  constructor(private readonly config: FasterWhisperBridgeConfig) {}

  status(): FasterWhisperStatus {
    const pythonPath = this.config.pythonPath || defaultPythonPath();
    const available = this.config.enabled &&
      existsSync(pythonPath) &&
      existsSync(this.config.workerPath) &&
      existsSync(resolve(this.config.modelDir, "model.bin"));
    return {
      enabled: this.config.enabled,
      available,
      loaded: Boolean(this.child),
      device: this.runtime.device === "browser" ? "unknown" : this.runtime.device,
      computeType: this.runtime.computeType,
      model: this.runtime.model,
      requestedDevice: this.runtime.requestedDevice,
      fallbackReason: this.runtime.fallbackReason,
      error: this.lastError || undefined
    };
  }

  private async start(): Promise<void> {
    if (this.child) return;
    if (this.starting) return this.starting;
    this.starting = this.startProcess();
    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  private async startProcess(): Promise<void> {
    const status = this.status();
    if (!status.enabled) throw new Error("Faster-Whisper est désactivé dans la configuration de l’API locale.");
    if (!status.available) {
      throw new Error("Faster-Whisper n’est pas installé. Relancez npm run build sans QAA_SKIP_FASTER_WHISPER.");
    }

    const pythonPath = this.config.pythonPath || defaultPythonPath();
    const child = spawn(pythonPath, [
      this.config.workerPath,
      "--model", this.config.modelDir,
      "--device", this.config.device,
      "--cpu-compute", this.config.cpuComputeType,
      "--cuda-compute", this.config.cudaComputeType,
      "--cpu-threads", String(this.config.cpuThreads)
    ], {
      cwd: resolve(import.meta.dirname, ".."),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: "1",
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8"
      }
    });

    this.child = child;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      const line = chunk.trim();
      if (line) process.stderr.write(`[faster-whisper] ${line}\n`);
    });
    child.on("exit", (code, signal) => {
      this.child = null;
      const reason = new Error(`Le processus Faster-Whisper s’est arrêté (${code ?? signal ?? "inconnu"}).`);
      this.lastError = reason.message;
      for (const [id, pending] of this.pending) {
        clearTimeout(pending.timer);
        pending.abortCleanup?.();
        pending.reject(reason);
        this.pending.delete(id);
      }
    });

    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => this.handleLine(line));

    await new Promise<void>((resolveReady, reject) => {
      const timeout = setTimeout(() => {
        lines.off("line", check);
        child.kill();
        if (this.child === child) this.child = null;
        reject(new Error("Délai dépassé pendant le chargement de Faster-Whisper."));
      }, this.config.requestTimeoutMs);
      const check = (line: string) => {
        try {
          const response = JSON.parse(line) as WorkerResponse;
          if (response.type !== "ready" || !response.runtime) return;
          clearTimeout(timeout);
          lines.off("line", check);
          this.runtime = response.runtime;
          this.lastError = "";
          resolveReady();
        } catch {
          // La ligne sera traitée par handleLine.
        }
      };
      lines.on("line", check);
      child.once("error", (error) => {
        clearTimeout(timeout);
        lines.off("line", check);
        reject(error);
      });
    });
  }

  private handleLine(line: string): void {
    let response: WorkerResponse;
    try {
      response = JSON.parse(line) as WorkerResponse;
    } catch {
      return;
    }
    if (response.type === "ready" && response.runtime) {
      this.runtime = response.runtime;
      return;
    }
    if (!response.id) return;
    const pending = this.pending.get(response.id);
    if (!pending) return;
    this.pending.delete(response.id);
    clearTimeout(pending.timer);
    pending.abortCleanup?.();
    if (response.ok && response.result) {
      this.runtime = response.result.runtime;
      pending.resolve(response.result);
      return;
    }
    const message = response.error?.message ?? "Échec de la transcription Faster-Whisper.";
    this.lastError = message;
    pending.reject(new Error(message));
  }

  async probe(): Promise<FasterWhisperStatus> {
    if (!this.config.enabled) return this.status();
    try {
      await this.start();
      return this.status();
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      return this.status();
    }
  }

  async transcribe(
    audio: Float32Array,
    options: FasterWhisperTranscribeOptions = {},
    signal?: AbortSignal
  ): Promise<WhisperTranscriptionResult> {
    await this.start();
    if (!this.child) throw new Error("Processus Faster-Whisper indisponible.");
    if (signal?.aborted) throw new Error("Transcription annulée.");
    const id = randomUUID();
    return new Promise<WhisperTranscriptionResult>((resolveRequest, reject) => {
      const timer = setTimeout(() => {
        const request = this.pending.get(id);
        this.pending.delete(id);
        request?.abortCleanup?.();
        this.restartAfterAbort();
        reject(new Error("Délai dépassé pendant la transcription Faster-Whisper."));
      }, this.config.requestTimeoutMs);
      const abort = () => {
        this.pending.delete(id);
        clearTimeout(timer);
        this.restartAfterAbort();
        reject(new Error("Transcription annulée."));
      };
      signal?.addEventListener("abort", abort, { once: true });
      this.pending.set(id, {
        resolve: resolveRequest,
        reject,
        timer,
        abortCleanup: signal ? () => signal.removeEventListener("abort", abort) : undefined
      });
      const payload = `${JSON.stringify({
        id,
        action: "transcribe",
        pcm16Base64: pcm16Base64(audio),
        sampleRate: 16_000,
        options: {
          beamSize: options.fastMode ? 1 : (options.beamSize ?? this.config.defaultBeamSize),
          wordTimestamps: options.fastMode ? false : (options.wordTimestamps ?? true),
          vadFilter: options.vadFilter ?? true,
          vadMinimumSilenceMs: options.vadMinimumSilenceMs ?? 500,
          fastMode: options.fastMode ?? false,
          hallucinationSilenceThreshold: options.hallucinationSilenceThreshold ?? 0.65,
          noSpeechThreshold: options.noSpeechThreshold ?? 0.55,
          logProbabilityThreshold: options.logProbabilityThreshold ?? -0.85,
          speechPaddingMs: options.speechPaddingMs ?? 120
        }
      })}\n`;
      this.child!.stdin.write(payload, (error) => {
        if (!error) return;
        const request = this.pending.get(id);
        if (!request) return;
        this.pending.delete(id);
        clearTimeout(request.timer);
        request.abortCleanup?.();
        request.reject(error);
      });
    });
  }

  private restartAfterAbort(): void {
    this.child?.kill();
    this.child = null;
  }

  async dispose(): Promise<void> {
    if (!this.child) return;
    const child = this.child;
    this.child = null;
    child.kill();
  }
}
