import type {
  AlignmentResult,
  AnalyzeOptions,
  LocalApiConfig,
  LocalApiHealth,
  VoiceSearchOptions,
  VoiceSearchResult
} from "@quran-aligner/shared";

export * from "./microphone-recorder.js";

export interface LocalJob {
  jobId: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  result?: AlignmentResult;
  error?: { code: string; message: string };
}

export class QuranAlignerLocalClient {
  constructor(private readonly config: LocalApiConfig = { endpoint: "http://127.0.0.1:17863" }) {}

  private headers(): Record<string, string> {
    return this.config.token ? { Authorization: `Bearer ${this.config.token}` } : {};
  }

  async health(signal?: AbortSignal): Promise<LocalApiHealth> {
    const response = await fetch(`${this.config.endpoint}/v1/health`, { headers: this.headers(), signal });
    if (!response.ok) throw new Error(`API locale indisponible (${response.status}).`);
    return await response.json();
  }

  async voiceSearch(file: File | Blob, options: VoiceSearchOptions = {}, signal?: AbortSignal): Promise<VoiceSearchResult> {
    const form = new FormData();
    form.append("audio", file, file instanceof File ? file.name : "voice-search.webm");
    form.append("options", JSON.stringify(options));
    const response = await fetch(`${this.config.endpoint}/v1/voice-search`, {
      method: "POST",
      headers: this.headers(),
      body: form,
      signal
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message ?? `Erreur ${response.status}`);
    return body as VoiceSearchResult;
  }

  async analyze(file: File | Blob, options: AnalyzeOptions, signal?: AbortSignal): Promise<AlignmentResult> {
    const form = new FormData();
    form.append("audio", file, file instanceof File ? file.name : "audio.bin");
    form.append("options", JSON.stringify(options));
    const response = await fetch(`${this.config.endpoint}/v1/analyze`, {
      method: "POST",
      headers: this.headers(),
      body: form,
      signal
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message ?? `Erreur ${response.status}`);
    return body as AlignmentResult;
  }

  async createJob(file: File | Blob, options: AnalyzeOptions): Promise<LocalJob> {
    const form = new FormData();
    form.append("audio", file, file instanceof File ? file.name : "audio.bin");
    form.append("options", JSON.stringify(options));
    const response = await fetch(`${this.config.endpoint}/v1/analyze?async=true`, {
      method: "POST",
      headers: this.headers(),
      body: form
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message ?? `Erreur ${response.status}`);
    return body as LocalJob;
  }

  async getJob(jobId: string): Promise<LocalJob> {
    const response = await fetch(`${this.config.endpoint}/v1/jobs/${encodeURIComponent(jobId)}`, {
      headers: this.headers()
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message ?? `Erreur ${response.status}`);
    return body as LocalJob;
  }

  async cancelJob(jobId: string): Promise<void> {
    const response = await fetch(`${this.config.endpoint}/v1/jobs/${encodeURIComponent(jobId)}`, {
      method: "DELETE",
      headers: this.headers()
    });
    if (!response.ok) throw new Error(`Annulation impossible (${response.status}).`);
  }
}
