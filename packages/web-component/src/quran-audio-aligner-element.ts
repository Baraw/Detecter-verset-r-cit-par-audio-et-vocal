import beerCss from "beercss/dist/cdn/beer.min.css?inline";
import {
  QuranAligner,
  type AlignmentResult,
  type AnalyzeOptions,
  type BrowserAlignerConfig
} from "@quran-aligner/browser";
import type { AnalysisProgress, QuranAlignerError } from "@quran-aligner/shared";

type DisplayMode = "simple" | "advanced" | "headless";

export class QuranAudioAlignerElement extends HTMLElement {
  static observedAttributes = [
    "display-mode",
    "language",
    "model-base-url",
    "runtime-base-url",
    "ffmpeg-base-url",
    "search-mode",
    "precision",
    "max-duration-seconds",
    "max-file-size-bytes"
  ];

  private root: ShadowRoot;
  private aligner: QuranAligner | null = null;
  private result: AlignmentResult | null = null;
  private configuredOptions: Partial<AnalyzeOptions> = {};

  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
  }

  connectedCallback(): void {
    this.render();
  }

  attributeChangedCallback(): void {
    if (this.isConnected) this.render();
  }

  configure(options: Partial<AnalyzeOptions>): void {
    this.configuredOptions = { ...this.configuredOptions, ...options };
    this.render();
  }

  async analyze(file: File, options?: AnalyzeOptions): Promise<AlignmentResult> {
    const aligner = await this.getAligner();
    const finalOptions = options ?? this.readOptions();
    this.dispatch("quran-alignment-start", { file, options: finalOptions });
    const result = await aligner.analyze(file, finalOptions);
    this.result = result;
    this.renderResult();
    this.dispatch("quran-alignment-complete", result);
    return result;
  }

  cancel(): void {
    this.aligner?.cancel();
  }

  async dispose(): Promise<void> {
    await this.aligner?.dispose();
    this.aligner = null;
  }

  private get displayMode(): DisplayMode {
    const value = this.getAttribute("display-mode");
    return value === "advanced" || value === "headless" ? value : "simple";
  }

  private config(): BrowserAlignerConfig {
    return {
      modelBaseUrl: this.getAttribute("model-base-url") ?? "/models/",
      runtimeBaseUrl: this.getAttribute("runtime-base-url") ?? "/ort/",
      ffmpegBaseUrl: this.getAttribute("ffmpeg-base-url") ?? "/ffmpeg/",
      backend: "auto",
      limits: {
        maxDurationSeconds: Number(this.getAttribute("max-duration-seconds") ?? 900),
        maxFileSizeBytes: Number(this.getAttribute("max-file-size-bytes") ?? 35 * 1024 * 1024)
      }
    };
  }

  private async getAligner(): Promise<QuranAligner> {
    if (this.aligner) return this.aligner;
    this.aligner = await QuranAligner.create(this.config());
    this.aligner.on("progress", (progress: AnalysisProgress) => {
      this.updateProgress(progress as { percent: number; message?: string });
      this.dispatch("quran-aligner-progress", progress);
    });
    this.aligner.on("error", (error: QuranAlignerError) => this.dispatch("quran-alignment-error", error));
    return this.aligner;
  }

  private readOptions(): AnalyzeOptions {
    const mode =
      (this.root.querySelector<HTMLSelectElement>("[data-field=mode]")?.value ??
        this.getAttribute("search-mode") ??
        "automatic") as AnalyzeOptions["searchMode"];
    const surahText = this.root.querySelector<HTMLInputElement>("[data-field=surahs]")?.value ?? "";
    const rangeText = this.root.querySelector<HTMLInputElement>("[data-field=ranges]")?.value ?? "";
    const surahs = surahText
      .split(",")
      .map(Number)
      .filter((value) => Number.isInteger(value) && value >= 1 && value <= 114);
    const ranges = rangeText
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
      .map((value) => {
        const match = value.match(/^(\d+):(\d+)-(\d+)$/);
        return match
          ? { surah: Number(match[1]), fromAyah: Number(match[2]), toAyah: Number(match[3]) }
          : null;
      })
      .filter((value): value is NonNullable<typeof value> => Boolean(value));

    return {
      searchMode: mode,
      surah: mode === "single-surah" ? surahs[0] : undefined,
      surahs,
      ranges,
      precision:
        (this.root.querySelector<HTMLSelectElement>("[data-field=precision]")?.value as AnalyzeOptions["precision"]) ??
        (this.getAttribute("precision") as AnalyzeOptions["precision"]) ??
        "balanced",
      repetitionMode: "merge",
      allowBacktracking: true,
      inference: { enabled: true },
      ...this.configuredOptions
    };
  }

  private render(): void {
    if (this.displayMode === "headless") {
      this.root.innerHTML = "";
      return;
    }

    this.root.innerHTML = `
      <style>${beerCss}
        :host { display:block; }
        .qaa-shell { container-type:inline-size; }
        .qaa-results { max-height: 24rem; overflow:auto; }
        @container (max-width: 520px) { .qaa-row { display:block !important; } }
      </style>
      <article class="qaa-shell large-padding">
        <h5>Analyse audio coranique</h5>
        <p>Le fichier reste sur cet appareil.</p>
        <div class="field border">
          <input type="file" data-field="file" accept=".mp3,.wav,.m4a,.ogg,.webm,.opus,audio/*">
        </div>
        <div class="grid qaa-row">
          <div class="s12 m6">
            <div class="field label border">
              <select data-field="mode">
                ${[
                  ["automatic", "Automatique"],
                  ["single-surah", "Une sourate"],
                  ["restricted-surahs", "Sourates autorisées"],
                  ["restricted-ranges", "Plages de versets"],
                  ["known-sequence", "Séquence attendue"]
                ].map(([value, label]) => `<option value="${value}" ${value === (this.getAttribute("search-mode") ?? "automatic") ? "selected" : ""}>${label}</option>`).join("")}
              </select>
              <label>Mode</label>
            </div>
          </div>
          <div class="s12 m6">
            <div class="field label border">
              <select data-field="precision">
                <option value="fast">Rapide</option>
                <option value="balanced" selected>Équilibré</option>
                <option value="precise">Précis</option>
              </select>
              <label>Précision</label>
            </div>
          </div>
        </div>
        <div class="field label border">
          <input data-field="surahs" placeholder="1,36,55">
          <label>Sourate(s)</label>
        </div>
        <div class="field label border ${this.displayMode === "advanced" ? "" : "hide"}">
          <input data-field="ranges" placeholder="2:255-257,36:1-12">
          <label>Plages attendues</label>
        </div>
        <div class="row">
          <button data-action="analyze"><i>graphic_eq</i><span>Analyser</span></button>
          <button class="border" data-action="cancel"><i>stop</i><span>Annuler</span></button>
        </div>
        <progress value="0" max="100" data-progress></progress>
        <p class="small" data-status>Prêt.</p>
        <div data-result class="qaa-results"></div>
      </article>
    `;

    this.root.querySelector("[data-action=analyze]")?.addEventListener("click", async () => {
      const file = this.root.querySelector<HTMLInputElement>("[data-field=file]")?.files?.[0];
      if (!file) return this.updateProgress({ percent: 0, message: "Sélectionnez un fichier." });
      try {
        await this.analyze(file);
      } catch (error) {
        this.updateProgress({ percent: 0, message: error instanceof Error ? error.message : String(error) });
      }
    });
    this.root.querySelector("[data-action=cancel]")?.addEventListener("click", () => this.cancel());
    if (this.result) this.renderResult();
  }

  private updateProgress(progress: { percent: number; message?: string }): void {
    const bar = this.root.querySelector<HTMLProgressElement>("[data-progress]");
    const status = this.root.querySelector<HTMLElement>("[data-status]");
    if (bar) bar.value = progress.percent;
    if (status) status.textContent = progress.message ?? `${progress.percent}%`;
  }

  private renderResult(): void {
    const host = this.root.querySelector<HTMLElement>("[data-result]");
    if (!host || !this.result) return;
    if (this.displayMode === "advanced") {
      host.innerHTML = `<pre>${escapeHtml(JSON.stringify(this.result, null, 2))}</pre>`;
    } else {
      host.innerHTML = `
        <p><strong>${this.result.summary.detectedAyahCount}</strong> verset(s) détecté(s),
        <strong>${this.result.summary.inferredAyahCount}</strong> déduit(s).</p>
        <button class="border" data-download><i>download</i><span>JSON</span></button>
      `;
      host.querySelector("[data-download]")?.addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(this.result, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "quran-alignment.json";
        link.click();
        URL.revokeObjectURL(url);
      });
    }
  }

  private dispatch(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, {
      detail,
      bubbles: true,
      composed: true
    }));
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[character]!);
}
