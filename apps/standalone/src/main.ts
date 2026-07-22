import "beercss/dist/cdn/beer.min.css";
import "beercss";
import "./app.css";
import {
  QuranAligner,
  formatTimestamp,
  type AlignmentResult,
  type AlignmentSegment,
  type AnalyzeOptions,
  type AyahReference,
  type QuranVerseRecord
} from "@quran-aligner/browser";
import { QuranAlignerLocalClient } from "@quran-aligner/local-client";
import {
  calculateBenchmarkMetrics,
  calculateMetricDelta,
  createBenchmarkSuite,
  formatBenchmarkForAssistant,
  rankCompletedRuns,
  resolvedOptionsSummary,
  type BenchmarkMetricDelta,
  type BenchmarkModuleId,
  type BenchmarkRun,
  type BenchmarkSelection,
  type BenchmarkSession,
  type ProcedureLogEntry
} from "./benchmark.js";
import {
  clearHistory,
  deleteHistoryEntry,
  getHistoryEntry,
  listHistoryEntries,
  saveHistoryEntry,
  type AnalysisHistoryEntry,
  type HistoryEntry
} from "./history.js";
import { initVoiceSearchUi } from "./voice-search-ui.js";

const $ = <T extends Element>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Élément introuvable : ${selector}`);
  return element;
};

let uiMode: "simple" | "advanced" = "simple";
let featureMode: "alignment" | "voice-search" = "alignment";
let aligner: QuranAligner | null = null;
let localAnalysisAbort: AbortController | null = null;
let result: AlignmentResult | null = null;
let selectedFile: File | null = null;
let audioUrl: string | null = null;
let selectedFileDuration: number | null = null;
let analysisRunning = false;
let benchmarkRunning = false;
let benchmarkCancellationRequested = false;
let currentBenchmark: BenchmarkSession | null = null;
let currentBenchmarkProgress: { index: number; total: number; label: string } | null = null;
let currentProcedureLogs: ProcedureLogEntry[] = [];
let lastActiveSegmentKey: string | null = null;
let activeVerseRenderVersion = 0;
let snackbarTimer: number | null = null;
const MAX_FILE_SIZE_BYTES = 35 * 1024 * 1024;
const MAX_DURATION_SECONDS = 15 * 60;
const ACCEPTED_AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "ogg", "webm", "opus", "aac"]);
const quran = new Map<string, QuranVerseRecord>();

const base = new URL("./", window.location.href);
const assetUrl = (path: string) => new URL(path, base).toString();

function localApiEndpoint(): string {
  return ((document.querySelector<HTMLInputElement>("#localApiEndpoint")?.value ?? "http://127.0.0.1:17863")
    .trim()
    .replace(/\/$/, "")) || "http://127.0.0.1:17863";
}

function localClient(): QuranAlignerLocalClient {
  return new QuranAlignerLocalClient({ endpoint: localApiEndpoint() });
}

function requiresLocalApi(options: AnalyzeOptions): boolean {
  return options.rescue?.whisperFallback === "faster-whisper-local";
}

async function checkLocalApiStatus(showToast = true): Promise<boolean> {
  try {
    const health = await localClient().health();
    const detail = health.whisper.available
      ? `Faster-Whisper ${health.whisper.loaded ? "chargé" : "prêt"} (${health.whisper.device}/${health.whisper.computeType})`
      : "Faster-Whisper non installé";
    if (showToast) showSnackbar(`API locale disponible — ${detail}.`, health.whisper.available ? "success" : "info");
    const voiceEndpoint = document.querySelector<HTMLInputElement>("#voiceApiEndpoint");
    if (voiceEndpoint) voiceEndpoint.value = localApiEndpoint();
    return true;
  } catch (error) {
    if (showToast) showSnackbar(error instanceof Error ? error.message : String(error), "error");
    return false;
  }
}

async function analyzeWithSelectedBackend(file: File, options: AnalyzeOptions): Promise<AlignmentResult> {
  const selectedBackend = (document.querySelector<HTMLSelectElement>("#analysisBackend")?.value ?? "browser") as "browser" | "local-api";
  const useLocal = selectedBackend === "local-api" || requiresLocalApi(options);
  if (!useLocal) return await (await getAligner()).analyze(file, options);

  appendProcedureLog("local-api", `Envoi à l’API locale ${localApiEndpoint()}.`, 5);
  ($("#progressBar") as HTMLProgressElement).value = 10;
  $("#progressText").textContent = "Analyse par l’API locale…";
  const client = localClient();
  const health = await client.health();
  if (requiresLocalApi(options) && !health.whisper.available) {
    throw new Error("Faster-Whisper est demandé mais n’est pas installé dans l’API locale. Relance npm run build.");
  }
  localAnalysisAbort = new AbortController();
  try {
    const localResult = await client.analyze(file, options, localAnalysisAbort.signal);
    ($("#progressBar") as HTMLProgressElement).value = 100;
    $("#progressText").textContent = "Analyse locale terminée.";
    appendProcedureLog(
      "local-api",
      `Analyse terminée par l’API locale — ${localResult.processing.whisperInferenceCount ?? 0} appel(s) Faster-Whisper.`,
      100
    );
    return localResult;
  } finally {
    localAnalysisAbort = null;
  }
}

const PHASE_LABELS: Record<string, string> = {
  "validating-file": "Validation",
  "loading-model": "Modèle",
  "decoding-audio": "Décodage",
  "resampling-audio": "Rééchantillonnage",
  "detecting-activity": "Activité sonore",
  recognition: "Reconnaissance",
  matching: "Correspondance",
  "rescue-analysis": "Secours multi-échelles",
  "special-phrases": "Formules spéciales",
  "boundary-refinement": "Frontières",
  "forced-alignment": "Alignement CTC",
  "sequence-inference": "Déduction",
  finalizing: "Finalisation",
  completed: "Terminé",
  benchmark: "Benchmark",
  error: "Erreur"
};

function renderProcedureLogLine(entry: ProcedureLogEntry): void {
  const host = document.querySelector<HTMLElement>("#procedureLog");
  if (!host) return;
  const line = document.createElement("p");
  const progress = entry.percent == null ? "" : ` — ${entry.percent} %`;
  line.innerHTML = `<span class="time">${entry.timestamp}</span> <span class="phase">[${PHASE_LABELS[entry.phase] ?? entry.phase}${progress}]</span> ${entry.message}`;
  host.append(line);
  host.scrollTop = host.scrollHeight;
}

function appendProcedureLog(phase: string, message: string, percent?: number): void {
  const entry: ProcedureLogEntry = {
    timestamp: new Date().toLocaleTimeString("fr-FR", { hour12: false }),
    phase,
    message,
    percent
  };
  currentProcedureLogs.push(entry);
  renderProcedureLogLine(entry);
}

function setProcedureLog(entries: ProcedureLogEntry[]): void {
  currentProcedureLogs = structuredClone(entries);
  const host = document.querySelector<HTMLElement>("#procedureLog");
  if (host) host.innerHTML = "";
  for (const entry of currentProcedureLogs) renderProcedureLogLine(entry);
}

function clearProcedureLog(): void {
  currentProcedureLogs = [];
  const host = document.querySelector<HTMLElement>("#procedureLog");
  if (host) host.innerHTML = "";
}


function formatFileSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(2)} Mo`
    : `${Math.ceil(bytes / 1024)} Ko`;
}

function formatDurationShort(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.round(seconds % 60);
  return `${minutes} min ${String(remaining).padStart(2, "0")} s`;
}

function showSnackbar(message: string, variant: "success" | "error" | "info" = "success"): void {
  const snackbar = $("#fileSnackbar");
  const text = $("#fileSnackbarText");
  text.textContent = message;
  snackbar.classList.toggle("error", variant === "error");
  snackbar.classList.toggle("primary", variant === "info");
  snackbar.classList.add("active");
  if (snackbarTimer != null) window.clearTimeout(snackbarTimer);
  snackbarTimer = window.setTimeout(() => snackbar.classList.remove("active"), 3800);
}

function setActionState(): void {
  const busy = analysisRunning || benchmarkRunning;
  const validFileReady = Boolean(selectedFile) && !busy;
  ($("#analyzeButton") as HTMLButtonElement).disabled = !validFileReady;
  const benchmarkButton = document.querySelector<HTMLButtonElement>("#benchmarkButton");
  if (benchmarkButton) benchmarkButton.disabled = !validFileReady || uiMode !== "advanced";
  ($("#cancelButton") as HTMLButtonElement).disabled = !busy;
}

function isAcceptedAudioFile(file: File): boolean {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return file.type.startsWith("audio/") || ACCEPTED_AUDIO_EXTENSIONS.has(extension);
}

async function readAudioDuration(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<number | null>((resolve) => {
      const audio = document.createElement("audio");
      const finish = (value: number | null) => {
        audio.removeAttribute("src");
        audio.load();
        resolve(value);
      };
      audio.preload = "metadata";
      audio.addEventListener("loadedmetadata", () => {
        finish(Number.isFinite(audio.duration) ? audio.duration : null);
      }, { once: true });
      audio.addEventListener("error", () => finish(null), { once: true });
      audio.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function clearSelectedFile(message?: string): void {
  selectedFile = null;
  selectedFileDuration = null;
  const input = $("#audioFile") as HTMLInputElement;
  input.value = "";
  $("#audioFileDetails").classList.add("hide");
  $("#audioFileDetails").innerHTML = "";
  $("#audioFilePrompt").textContent = "Cliquez ici pour ajouter votre fichier audio";
  $("#audioDropZone").classList.remove("audio-upload-ready", "audio-upload-error");
  setActionState();
  if (message) showSnackbar(message, "error");
}

async function selectAudioFile(file: File | undefined): Promise<void> {
  if (!file) {
    clearSelectedFile();
    return;
  }
  if (!isAcceptedAudioFile(file)) {
    clearSelectedFile("Format audio non pris en charge.");
    return;
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    clearSelectedFile(`Le fichier dépasse la limite de ${Math.round(MAX_FILE_SIZE_BYTES / 1024 / 1024)} Mo.`);
    return;
  }

  const details = $("#audioFileDetails");
  details.classList.remove("hide");
  details.innerHTML = `<span class="row"><i>hourglass_top</i><span>Vérification du fichier…</span></span>`;
  const duration = await readAudioDuration(file);
  if (duration != null && duration > MAX_DURATION_SECONDS) {
    clearSelectedFile(`L’audio dépasse la durée maximale de ${Math.round(MAX_DURATION_SECONDS / 60)} minutes.`);
    return;
  }

  selectedFile = file;
  selectedFileDuration = duration;
  result = null;
  currentBenchmark = null;
  lastActiveSegmentKey = null;
  activeVerseRenderVersion += 1;
  $("#resultSection").classList.add("hide");
  ($("#exportButton") as HTMLButtonElement).disabled = true;
  $("#audioFilePrompt").textContent = "Fichier audio prêt à être analysé";
  $("#audioDropZone").classList.remove("audio-upload-error");
  $("#audioDropZone").classList.add("audio-upload-ready");
  const type = file.type || `audio/${file.name.split(".").pop()?.toLowerCase() ?? "inconnu"}`;
  details.innerHTML = `
    <span class="row wrap">
      <span class="chip"><i>audio_file</i>${file.name}</span>
      <span class="chip"><i>data_usage</i>${formatFileSize(file.size)}</span>
      <span class="chip"><i>schedule</i>${duration == null ? "Durée vérifiée au décodage" : formatDurationShort(duration)}</span>
      <span class="chip"><i>description</i>${type}</span>
    </span>`;
  setActionState();
  showSnackbar(`Fichier ajouté : ${file.name}`);
}

function parseNumbers(value: string): number[] {
  return [...new Set(
    value.split(",").map((item) => Number(item.trim())).filter((item) => Number.isInteger(item) && item >= 1 && item <= 114)
  )];
}


function parsePositiveNumbers(value: string): number[] {
  return [...new Set(
    value.split(",").map((item) => Number(item.trim())).filter((item) => Number.isFinite(item) && item >= 2 && item <= 60)
  )].sort((a, b) => a - b);
}

function parseRanges(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const match = item.match(/^(\d+):(\d+)-(\d+)$/);
      if (!match) return null;
      return { surah: Number(match[1]), fromAyah: Number(match[2]), toAyah: Number(match[3]) };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
}

function currentOptions(): AnalyzeOptions {
  const mode = ($("#searchMode") as HTMLSelectElement).value as AnalyzeOptions["searchMode"];
  const surahs = parseNumbers(($("#surahs") as HTMLInputElement).value);
  const expectedCount = Number(($("#expectedSurahCount") as HTMLInputElement).value);
  const engineMode = ($("#engineMode") as HTMLSelectElement).value as "tilawa" | "tilawa-segmented" | "hybrid" | "maximum-local";
  const sequenceStrategy = ($("#sequenceStrategy") as HTMLSelectElement).value as "free" | "continuous" | "salah";
  return {
    searchMode: mode,
    surah: mode === "single-surah" ? surahs[0] : undefined,
    surahs,
    ranges: parseRanges(($("#ranges") as HTMLInputElement).value),
    expectedSurahCount: Number.isInteger(expectedCount) && expectedCount > 0 ? expectedCount : undefined,
    precision: ($("#precision") as HTMLSelectElement).value as AnalyzeOptions["precision"],
    repetitionMode: "merge",
    allowBacktracking: ($("#allowBacktracking") as HTMLInputElement).checked,
    maxAyahsPerSharedInterval: 4,
    confidence: {
      minimumAccepted: Number(($("#minimumConfidence") as HTMLInputElement).value),
      automaticInference: Number(($("#inferenceConfidence") as HTMLInputElement).value),
      rescueMinimum: Math.min(0.48, Number(($("#minimumConfidence") as HTMLInputElement).value))
    },
    inference: {
      enabled: ($("#enableInference") as HTMLInputElement).checked,
      minimumInferredConfidence: Number(($("#inferenceConfidence") as HTMLInputElement).value),
      sameAyahBridgeEnabled: ($("#sameAyahBridge") as HTMLInputElement).checked,
      boundaryBridgeEnabled: true
    },
    includeCandidates: true,
    includeRawEvidence: ($("#includeRawEvidence") as HTMLInputElement).checked,
    trimSilence: ($("#trimSilence") as HTMLInputElement).checked,
    silenceRmsThreshold: Number(( $("#silenceThreshold") as HTMLInputElement).value),
    minimumSilenceSeconds: Number(( $("#minimumSilenceSeconds") as HTMLInputElement).value),
    activityPaddingSeconds: Number(( $("#activityPaddingSeconds") as HTMLInputElement).value),
    adaptiveActivity: {
      enabled: ($("#adaptiveActivity") as HTMLInputElement).checked,
      marginDb: Number(($("#noiseMarginDb") as HTMLInputElement).value),
      noisePercentile: Number(($("#noisePercentile") as HTMLInputElement).value)
    },
    rescue: {
      enabled: ($("#enableRescue") as HTMLInputElement).checked,
      engineMode,
      multiScaleWindowSeconds: parsePositiveNumbers(($("#rescueScales") as HTMLInputElement).value),
      specialPhraseDetection: ($("#specialPhrases") as HTMLInputElement).checked,
      recitationSegmenter: ($("#recitationSegmenter") as HTMLSelectElement).value as "off" | "heuristic" | "external",
      whisperFallback: ($("#whisperFallback") as HTMLSelectElement).value as "off" | "optional-adapter" | "faster-whisper-local",
      whisperBeamSize: Number(( $("#whisperBeamSize") as HTMLInputElement).value) || 5,
      whisperWordTimestamps: ($("#whisperWordTimestamps") as HTMLInputElement).checked,
      whisperVadFilter: ($("#whisperVadFilter") as HTMLInputElement).checked,
      whisperVadMinimumSilenceMs: 500,
      whisperMaximumRegionSeconds: 12,
      whisperMaximumRegions: 8,
      whisperMaximumTotalSeconds: 90,
      forcedAlignment: ($("#forcedAlignment") as HTMLSelectElement).value as "off" | "groups" | "all"
    },
    performance: {
      useAllCpuThreads: true,
      warmupModel: true,
      reuseInferenceBuffers: true
    },
    sequence: {
      strategy: sequenceStrategy,
      topKCandidates: engineMode === "tilawa" ? 5 : 8,
      continuityWeight: sequenceStrategy === "free" ? 0 : sequenceStrategy === "salah" ? 1.35 : 1.2
    }
  };
}

async function getAligner(): Promise<QuranAligner> {
  if (aligner) return aligner;
  aligner = await QuranAligner.create({
    modelBaseUrl: assetUrl("models/"),
    runtimeBaseUrl: assetUrl("ort/"),
    ffmpegBaseUrl: assetUrl("ffmpeg/"),
    backend: "auto",
    limits: {
      maxDurationSeconds: 15 * 60,
      maxFileSizeBytes: 35 * 1024 * 1024
    }
  });
  aligner.on("progress", (payload) => {
    const progress = payload as { phase?: string; percent: number; message?: string };
    ($("#progressBar") as HTMLProgressElement).value = progress.percent;
    const message = progress.message ?? `${progress.percent} %`;
    $("#progressText").textContent = message;
    appendProcedureLog(progress.phase ?? "progress", message, progress.percent);
    if (currentBenchmarkProgress) {
      const overall = ((currentBenchmarkProgress.index + progress.percent / 100) / currentBenchmarkProgress.total) * 100;
      const bar = document.querySelector<HTMLProgressElement>("#benchmarkProgressBar");
      if (bar) bar.value = overall;
      const text = document.querySelector<HTMLElement>("#benchmarkProgressText");
      if (text) text.textContent = `${currentBenchmarkProgress.label} — ${Math.round(overall)} % du benchmark`;
    }
  });
  return aligner;
}

async function loadQuran(): Promise<void> {
  try {
    const response = await fetch(assetUrl("models/quran.json"));
    if (!response.ok) return;
    const records = await response.json() as QuranVerseRecord[];
    for (const record of records) quran.set(`${record.surah}:${record.ayah}`, record);
  } catch {
    // The engine will display references even when local text is unavailable.
  }
}

async function checkAssets(): Promise<void> {
  const chip = $("#modelStatus");
  try {
    const [core, optional] = await Promise.all([
      fetch(assetUrl("models/manifest.resolved.json"), { cache: "no-store" }),
      fetch(assetUrl("models/optional/manifest.resolved.json"), { cache: "no-store" })
    ]);
    if (!core.ok) throw new Error();
    chip.innerHTML = optional.ok
      ? "<i>offline_pin</i><span>Modèles installés</span>"
      : "<i>warning</i><span>Modèle principal installé — secours absents</span>";
  } catch {
    chip.innerHTML = "<i>warning</i><span>Exécuter npm run assets</span>";
  }
}

function setMode(mode: "simple" | "advanced"): void {
  uiMode = mode;
  document.querySelectorAll<HTMLElement>("[data-mode-tab]").forEach((tab) => {
    const selected = tab.dataset.modeTab === mode;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  document.querySelectorAll<HTMLElement>(".advanced-only").forEach((element) => {
    element.classList.toggle("hide", mode !== "advanced");
  });
  setActionState();
}

function setFeatureMode(mode: "alignment" | "voice-search"): void {
  featureMode = mode;
  document.querySelectorAll<HTMLElement>("[data-feature-tab]").forEach((tab) => {
    const selected = tab.dataset.featureTab === mode;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  $("#alignmentWorkspace").classList.toggle("hide", mode !== "alignment");
  $("#voiceSearchWorkspace").classList.toggle("hide", mode !== "voice-search");
  if (mode === "voice-search") {
    $("#resultSection").classList.add("hide");
    const voiceEndpoint = $("#voiceApiEndpoint") as HTMLInputElement;
    voiceEndpoint.value = localApiEndpoint();
  } else if (result) {
    $("#resultSection").classList.remove("hide");
  }
}

function segmentRefs(segment: AlignmentSegment): AyahReference[] {
  if (segment.type === "ayah") return [{ surah: segment.surah, ayah: segment.ayah }];
  if (segment.type === "ayah-group") return segment.ayahs;
  return [];
}

async function verseText(ref: AyahReference): Promise<string> {
  const key = `${ref.surah}:${ref.ayah}`;
  const local = quran.get(key);
  const localText = local?.text_uthmani ?? local?.text ?? local?.text_clean;
  if (!($("#useQuranCom") as HTMLInputElement).checked) return localText ?? key;

  const template = ($("#quranApiTemplate") as HTMLInputElement).value;
  const token = ($("#quranApiToken") as HTMLInputElement).value;
  try {
    const response = await fetch(template.replace("{key}", encodeURIComponent(key)), {
      headers: token ? { "x-auth-token": token, "x-client-id": token } : undefined
    });
    if (!response.ok) throw new Error();
    const body = await response.json() as Record<string, unknown>;
    const verses = body.verses as Array<Record<string, unknown>> | undefined;
    const text = verses?.[0]?.text_uthmani ?? (body.verse as Record<string, unknown> | undefined)?.text_uthmani;
    return typeof text === "string" ? text : localText ?? key;
  } catch {
    return localText ?? key;
  }
}

async function renderActiveVerse(segment: AlignmentSegment | undefined, renderVersion: number): Promise<void> {
  const host = $("#activeVerse");
  if (!segment) {
    if (renderVersion !== activeVerseRenderVersion) return;
    host.innerHTML = "<p>Aucun verset associé à cet instant.</p>";
    return;
  }
  if (segment.type === "special") {
    if (renderVersion !== activeVerseRenderVersion) return;
    host.innerHTML = `<h6>Segment spécial : ${segment.label}</h6>`;
    return;
  }
  if (segment.type === "unmatched") {
    if (renderVersion !== activeVerseRenderVersion) return;
    host.innerHTML = `<h6>Portion non reconnue</h6><p>${segment.reason}</p>`;
    return;
  }
  const refs = segmentRefs(segment);
  const texts = await Promise.all(refs.map(verseText));
  if (renderVersion !== activeVerseRenderVersion) return;
  host.innerHTML = `
    <p>${refs.map((ref) => `${ref.surah}:${ref.ayah}`).join(" — ")}</p>
    <div class="arabic">${texts.join(" ﴿ ﴾ ")}</div>
    <p class="small">Confiance : ${Math.round((segment.confidence ?? 0) * 100)} % — ${segment.source}</p>
  `;
}

function renderResult(): void {
  if (!result) return;
  resetActiveVerseTracking();
  $("#resultSection").classList.remove("hide");
  $("#detectedCount").textContent = String(result.summary.detectedAyahCount);
  $("#inferredCount").textContent = String(result.summary.inferredAyahCount);
  $("#confidenceValue").textContent = `${Math.round(result.summary.averageConfidence * 100)} %`;
  $("#processingTime").textContent = `${(result.processing.elapsedMs / 1000).toFixed(1)} s`;
  $("#backendValue").textContent = result.processing.backend;
  ($("#exportButton") as HTMLButtonElement).disabled = false;
  $("#jsonOutput").textContent = JSON.stringify(result, null, 2);

  const body = $("#resultTableBody");
  body.innerHTML = result.segments.map((segment, index) => {
    const refs = segmentRefs(segment);
    const surah = refs.length ? [...new Set(refs.map((ref) => ref.surah))].join(", ") : "—";
    const ayahs = refs.length ? refs.map((ref) => ref.ayah).join(", ") : segment.type === "special" ? segment.label : "—";
    const confidence = "confidence" in segment && segment.confidence != null ? `${Math.round(segment.confidence * 100)} %` : "—";
    const source = "source" in segment ? segment.source ?? "—" : "—";
    const boundary = "boundaryStatus" in segment ? segment.boundaryStatus ?? "—" : "—";
    return `
      <tr data-segment-id="${segment.id}">
        <td>${index + 1}</td><td>${segment.type}</td><td>${surah}</td><td>${ayahs}</td>
        <td>${formatTimestamp(segment.start)}</td><td>${formatTimestamp(segment.end)}</td>
        <td>${(segment.end - segment.start).toFixed(3)} s</td><td>${confidence}</td>
        <td>${source}</td><td>${boundary}</td>
        <td class="nowrap">
          <button class="circle small transparent" data-action="listen" title="Écouter"><i>play_arrow</i></button>
          <button class="circle small transparent" data-action="edit" title="Modifier"><i>edit</i></button>
          <button class="circle small transparent" data-action="confirm" title="Confirmer"><i>check</i></button>
          <button class="circle small transparent" data-action="delete" title="Supprimer"><i>delete</i></button>
        </td>
      </tr>
    `;
  }).join("");

  body.querySelectorAll("tr").forEach((row) => {
    const id = (row as HTMLElement).dataset.segmentId!;
    row.querySelector("[data-action=listen]")?.addEventListener("click", () => {
      const segment = result?.segments.find((item) => item.id === id);
      if (!segment) return;
      const player = $("#audioPlayer") as HTMLAudioElement;
      player.currentTime = segment.start;
      void player.play();
    });
    row.querySelector("[data-action=edit]")?.addEventListener("click", () => openEdit(id));
    row.querySelector("[data-action=confirm]")?.addEventListener("click", () => {
      const segment = result?.segments.find((item) => item.id === id);
      if (!segment || segment.type === "unmatched") return;
      segment.source = "manually-confirmed";
      if ("confidence" in segment) segment.confidence = 1;
      renderResult();
    });
    row.querySelector("[data-action=delete]")?.addEventListener("click", () => {
      if (!result) return;
      result.segments = result.segments.filter((item) => item.id !== id);
      renderResult();
    });
  });

  const player = $("#audioPlayer") as HTMLAudioElement;
  if (player.currentSrc) {
    const active = result.segments.find((item) => player.currentTime >= item.start && player.currentTime < item.end);
    lastActiveSegmentKey = active?.id ?? "none";
    activeVerseRenderVersion += 1;
    void renderActiveVerse(active, activeVerseRenderVersion);
  }
}


function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  }[character] ?? character));
}

function percentage(value: number): string {
  return `${Math.round(value * 100)} %`;
}

function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function resetActiveVerseTracking(): void {
  lastActiveSegmentKey = null;
  activeVerseRenderVersion += 1;
}

function attachAudioFileToPlayer(file: File): void {
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(file);
  ($("#audioPlayer") as HTMLAudioElement).src = audioUrl;
  resetActiveVerseTracking();
}

function benchmarkRunStatus(run: BenchmarkRun): string {
  if (run.status === "completed") return "Terminé";
  if (run.status === "running") return "En cours";
  if (run.status === "failed") return "Échec";
  if (run.status === "cancelled") return "Annulé";
  return "En attente";
}

function benchmarkCategoryLabel(run: BenchmarkRun): string {
  return run.category === "module-ablation" ? "Composant" : "Profil";
}

function formatSigned(value: number, suffix = "", digits = 1): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}${suffix}`;
}

function formatMemory(bytes: number | undefined): string {
  if (bytes == null) return "Non disponible";
  return formatFileSize(bytes);
}

function benchmarkSelectionFromUi(): BenchmarkSelection {
  const includeUsageProfiles = (document.querySelector<HTMLInputElement>("#benchmarkUsageProfiles")?.checked ?? true);
  const includeModuleAblation = (document.querySelector<HTMLInputElement>("#benchmarkComponents")?.checked ?? false);
  const modules = [...document.querySelectorAll<HTMLInputElement>("[data-benchmark-module]")]
    .filter((input) => input.checked)
    .map((input) => input.dataset.benchmarkModule as BenchmarkModuleId);
  return { includeUsageProfiles, includeModuleAblation, modules };
}

function deltaSummary(delta: BenchmarkMetricDelta | undefined): string {
  if (!delta) return "";
  return `<div class="benchmark-delta-grid">
    <span><strong>Δ score</strong> ${formatSigned(delta.score)}</span>
    <span><strong>Δ qualité</strong> ${formatSigned(delta.quality)}</span>
    <span><strong>Δ vitesse</strong> ${formatSigned(delta.speed)}</span>
    <span><strong>Δ couverture</strong> ${formatSigned(delta.coverage * 100, " pt")}</span>
    <span><strong>Δ temps</strong> ${formatSigned(delta.processingSeconds, " s")}</span>
    <span><strong>Δ ONNX</strong> ${formatSigned(delta.onnxInferences, "", 0)}</span>
    <span><strong>Δ sauts</strong> ${formatSigned(delta.jumps, "", 0)}</span>
    <span><strong>Δ secourus</strong> ${formatSigned(delta.rescued, "", 0)}</span>
    <span><strong>Δ appels Whisper</strong> ${formatSigned(delta.whisperInferences, "", 0)}</span>
    <span><strong>Δ audio Whisper</strong> ${formatSigned(delta.whisperAudioSeconds, " s")}</span>
    <span><strong>Δ récupérés / raffinés / rejetés</strong> ${formatSigned(delta.whisperRecovered, "", 0)} / ${formatSigned(delta.whisperRefined, "", 0)} / ${formatSigned(delta.whisperRejected, "", 0)}</span>
  </div>`;
}

function moduleTimingRows(timings: NonNullable<BenchmarkRun["metrics"]>["moduleTimingsMs"]): string {
  const labels: Array<[keyof typeof timings, string]> = [
    ["activityMs", "Activité / bruit"],
    ["primaryInferenceMs", "Inférence principale"],
    ["timelineMs", "Construction chronologie"],
    ["rescueMs", "Secours multi-échelles"],
    ["whisperMs", "Faster-Whisper"],
    ["sequenceMs", "Résolution séquentielle"],
    ["forcedAlignmentMs", "Alignement CTC"],
    ["finalizationMs", "Finalisation"]
  ];
  return labels.map(([key, label]) => `<tr><td>${label}</td><td>${((timings[key] ?? 0) / 1000).toFixed(3)} s</td></tr>`).join("");
}

function renderBenchmark(): void {
  const section = document.querySelector<HTMLElement>("#benchmarkResults");
  const body = document.querySelector<HTMLElement>("#benchmarkTableBody");
  if (!section || !body || !currentBenchmark) return;
  section.classList.remove("hide");
  const ranked = rankCompletedRuns(currentBenchmark.runs);
  const rankById = new Map(ranked.map((run, index) => [run.id, index + 1]));
  const ordered = [...ranked, ...currentBenchmark.runs.filter((run) => !rankById.has(run.id))];

  body.innerHTML = ordered.map((run) => {
    const metrics = run.metrics;
    const rank = rankById.get(run.id);
    const baseline = run.comparisonBaseProfileId
      ? currentBenchmark?.runs.find((item) => item.profileId === run.comparisonBaseProfileId)?.metrics
      : undefined;
    const delta = metrics && baseline ? calculateMetricDelta(metrics, baseline) : undefined;
    const parameterSummary = escapeHtml(JSON.stringify(resolvedOptionsSummary(run.options), null, 2));
    const logs = escapeHtml(run.logs.map((line) => `${line.timestamp} [${line.phase}${line.percent == null ? "" : ` ${line.percent}%`}] ${line.message}`).join("\n"));
    const reused = run.reusedFromRunId ? `<span class="chip small"><i>recycling</i><span>Résultat réutilisé</span></span>` : "";
    return `
      <tr data-benchmark-run-id="${run.id}">
        <td>${rank ?? "—"}</td>
        <td><span class="chip small">${benchmarkCategoryLabel(run)}</span></td>
        <td><strong>${escapeHtml(run.profileLabel)}</strong><br><span class="small">${escapeHtml(run.expectedCost)}</span>${delta ? `<br><span class="small">Δ temps ${formatSigned(delta.processingSeconds, " s")} · Δ couverture ${formatSigned(delta.coverage * 100, " pt")}</span>` : ""}</td>
        <td>${benchmarkRunStatus(run)}</td>
        <td>${metrics?.heuristicScore.toFixed(1) ?? "—"}</td>
        <td>${metrics?.qualityScore.toFixed(1) ?? "—"}</td>
        <td>${metrics?.speedScore.toFixed(1) ?? "—"}</td>
        <td>${metrics ? percentage(metrics.coverageRatio) : "—"}</td>
        <td>${metrics ? percentage(metrics.averageConfidence) : "—"}</td>
        <td>${metrics?.detectedAyahCount ?? "—"}</td>
        <td>${metrics?.inferredAyahCount ?? "—"}</td>
        <td>${metrics?.suspiciousJumpCount ?? "—"}</td>
        <td>${metrics ? `${metrics.processingSeconds.toFixed(1)} s` : "—"}</td>
        <td>${metrics ? `× ${metrics.realtimeFactor.toFixed(2)}` : "—"}</td>
        <td>
          <details class="border vertical-margin padding small-blur benchmark-details">
            <summary title="Afficher les détails"><i>analytics</i><span class="max">Détails et mesures</span><i class="details-arrow">expand_more</i></summary>
            <p>${escapeHtml(run.description)}</p>
            ${reused}
            ${run.error ? `<p class="error-text">${escapeHtml(run.error)}</p>` : ""}
            ${deltaSummary(delta)}
            ${metrics ? `
              <h6>Mesures du moteur</h6>
              <div class="benchmark-metrics-grid">
                <span><strong>Fenêtres principales</strong>${metrics.primaryWindowCount}</span>
                <span><strong>Fenêtres de secours</strong>${metrics.rescueWindowCount}</span>
                <span><strong>Inférences ONNX</strong>${metrics.onnxInferenceCount}</span>
                <span><strong>Régions réanalysées</strong>${metrics.reanalyzedRegionCount}</span>
                <span><strong>Recherches locales</strong>${metrics.localSearchInferenceCount}</span>
                <span><strong>Recherches globales</strong>${metrics.globalSearchInferenceCount}</span>
                <span><strong>Whisper</strong>${metrics.whisperInferenceCount}</span>
                <span><strong>Audio Whisper</strong>${metrics.whisperAudioSeconds.toFixed(1)} s</span>
                <span><strong>Whisper inconnues / ambiguës / raffinées / rejetées</strong>${metrics.whisperRecoveredRegionCount} / ${metrics.whisperAmbiguousRegionCount} / ${metrics.whisperRefinedRegionCount} / ${metrics.whisperRejectedRegionCount}</span>
                <span><strong>Runtime Whisper</strong>${metrics.whisperRuntime ? `${metrics.whisperRuntime.device}/${metrics.whisperRuntime.computeType}` : "non utilisé"}</span>
                <span><strong>CTC tentés / réussis</strong>${metrics.forcedAlignmentAttemptCount} / ${metrics.forcedAlignmentCount}</span>
                <span><strong>Couverture avant secours</strong>${percentage(metrics.coverageBeforeRescueRatio)}</span>
                <span><strong>Couverture après secours</strong>${percentage(metrics.coverageAfterRescueRatio)}</span>
                <span><strong>Gain du secours</strong>${formatSigned(metrics.rescueCoverageGainRatio * 100, " pt")}</span>
                <span><strong>Versets secourus</strong>${metrics.rescuedAyahCount}</span>
                <span><strong>Changements bloqués</strong>${metrics.blockedSurahChangeCount}</span>
                <span><strong>Non résolus</strong>${metrics.unresolvedSegmentCount}</span>
                <span><strong>Retours / répétitions</strong>${metrics.backtrackCount} / ${metrics.repeatCount}</span>
                <span><strong>Mémoire estimée</strong>${formatMemory(metrics.estimatedPeakMemoryBytes)}</span>
              </div>
              <h6>Temps par composant</h6>
              <table class="border compact"><tbody>${moduleTimingRows(metrics.moduleTimingsMs)}</tbody></table>` : ""}
            <div class="row wrap top-margin">
              <button type="button" class="small border" data-benchmark-action="use" ${run.result ? "" : "disabled"}><i>visibility</i><span>Voir ce résultat</span></button>
              <button type="button" class="small border" data-benchmark-action="export" ${run.result ? "" : "disabled"}><i>download</i><span>Exporter</span></button>
            </div>
            <h6>Paramètres</h6>
            <pre>${parameterSummary}</pre>
            <h6>Journal</h6>
            <pre>${logs || "Aucun journal."}</pre>
          </details>
        </td>
      </tr>`;
  }).join("");

  const best = ranked[0];
  const bestHost = document.querySelector<HTMLElement>("#benchmarkBestResult");
  if (bestHost) {
    bestHost.innerHTML = best?.metrics
      ? `<i>emoji_events</i><span>Meilleur compromis : <strong>${escapeHtml(best.profileLabel)}</strong> — ${best.metrics.heuristicScore.toFixed(1)}/100</span>`
      : `<i>hourglass_top</i><span>Le classement apparaîtra après les premières analyses.</span>`;
  }

  const copyButton = document.querySelector<HTMLButtonElement>("#copyBenchmarkButton");
  if (copyButton) copyButton.disabled = !ranked.length;

  body.querySelectorAll<HTMLElement>("[data-benchmark-run-id]").forEach((row) => {
    const runId = row.dataset.benchmarkRunId!;
    row.querySelector("[data-benchmark-action=use]")?.addEventListener("click", () => {
      const run = currentBenchmark?.runs.find((item) => item.id === runId);
      if (!run?.result) return;
      result = structuredClone(run.result);
      setProcedureLog(run.logs);
      renderResult();
      showSnackbar(`Résultat chargé : ${run.profileLabel}`, "info");
    });
    row.querySelector("[data-benchmark-action=export]")?.addEventListener("click", () => {
      const run = currentBenchmark?.runs.find((item) => item.id === runId);
      if (!run?.result) return;
      downloadJson(run.result, `${run.profileId}.alignment.json`);
    });
  });
}

async function copyBenchmarkResults(): Promise<void> {
  if (!currentBenchmark) return;
  const text = formatBenchmarkForAssistant(currentBenchmark);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
  showSnackbar("Résultats du benchmark copiés dans un format prêt à coller ici.", "success");
}

async function persistBenchmark(): Promise<void> {
  if (!currentBenchmark) return;
  try {
    await saveHistoryEntry(currentBenchmark);
    await refreshHistoryCount();
  } catch (error) {
    console.warn("Historique benchmark non enregistré", error);
  }
}

async function runBenchmark(): Promise<void> {
  const file = selectedFile;
  if (!file || benchmarkRunning || analysisRunning) return;
  setMode("advanced");
  const baseOptions = currentOptions();
  const selection = benchmarkSelectionFromUi();
  const profiles = createBenchmarkSuite(baseOptions, selection);
  if (!profiles.length) {
    showSnackbar("Sélectionne au moins les profils d’usage ou un composant à comparer.", "error");
    return;
  }
  const createdAt = new Date().toISOString();
  currentBenchmark = {
    id: crypto.randomUUID(),
    type: "benchmark",
    createdAt,
    file: { name: file.name, size: file.size, type: file.type, duration: selectedFileDuration },
    baseOptions,
    selection,
    runs: profiles.map((profile) => ({
      id: crypto.randomUUID(),
      profileId: profile.id,
      profileLabel: profile.label,
      description: profile.description,
      expectedCost: profile.expectedCost,
      category: profile.category,
      moduleId: profile.moduleId,
      comparisonBaseProfileId: profile.comparisonBaseProfileId,
      reuseFromProfileId: profile.reuseFromProfileId,
      startedAt: "",
      status: "pending",
      options: profile.options,
      logs: []
    })),
    status: "running"
  };
  benchmarkRunning = true;
  benchmarkCancellationRequested = false;
  setActionState();
  $("#benchmarkResults").classList.remove("hide");
  ($("#benchmarkProgressBar") as HTMLProgressElement).value = 0;
  $("#benchmarkProgressText").textContent = `0/${profiles.length} analyse sélectionnée.`;
  renderBenchmark();

  try {
    attachAudioFileToPlayer(file);
    for (let index = 0; index < currentBenchmark.runs.length; index += 1) {
      if (benchmarkCancellationRequested) break;
      const run = currentBenchmark.runs[index]!;
      run.status = "running";
      run.startedAt = new Date().toISOString();
      currentBenchmarkProgress = { index, total: profiles.length, label: run.profileLabel };
      clearProcedureLog();
      appendProcedureLog("benchmark", `Début ${index + 1}/${profiles.length} : ${run.profileLabel}.`, 0);
      renderBenchmark();
      try {
        const reusable = run.reuseFromProfileId
          ? currentBenchmark.runs.find((candidate) => candidate.profileId === run.reuseFromProfileId && candidate.status === "completed" && candidate.result && candidate.metrics)
          : undefined;
        if (reusable?.result && reusable.metrics) {
          run.result = structuredClone(reusable.result);
          run.metrics = structuredClone(reusable.metrics);
          run.reusedFromRunId = reusable.id;
          appendProcedureLog("benchmark", `Résultat réutilisé depuis « ${reusable.profileLabel} » : aucun nouveau calcul ONNX.`, 100);
        } else {
          const runResult = await analyzeWithSelectedBackend(file, run.options);
          run.result = runResult;
          run.metrics = calculateBenchmarkMetrics(runResult);
          appendProcedureLog(
            "benchmark",
            `Terminé — score ${run.metrics.heuristicScore.toFixed(1)}, qualité ${run.metrics.qualityScore.toFixed(1)}, vitesse ${run.metrics.speedScore.toFixed(1)}, ${run.metrics.onnxInferenceCount} inférence(s) ONNX.`,
            100
          );
        }
        run.status = "completed";
        run.completedAt = new Date().toISOString();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (benchmarkCancellationRequested || /annul/i.test(message)) {
          run.status = "cancelled";
        } else {
          run.status = "failed";
          run.error = message;
        }
        run.completedAt = new Date().toISOString();
        appendProcedureLog("error", message);
      }
      run.logs = structuredClone(currentProcedureLogs);
      renderBenchmark();
      await persistBenchmark();
    }

    const completed = rankCompletedRuns(currentBenchmark.runs);
    currentBenchmark.completedAt = new Date().toISOString();
    currentBenchmark.status = benchmarkCancellationRequested ? "cancelled" : completed.length ? "completed" : "failed";
    currentBenchmark.bestRunId = completed[0]?.id;
    if (completed[0]?.result) {
      result = structuredClone(completed[0].result);
      setProcedureLog(completed[0].logs);
      renderResult();
    }
    ($("#benchmarkProgressBar") as HTMLProgressElement).value = 100;
    $("#benchmarkProgressText").textContent = benchmarkCancellationRequested
      ? "Benchmark interrompu. Les résultats terminés ont été conservés."
      : `Benchmark terminé : ${completed.length}/${profiles.length} analyses exploitables.`;
    renderBenchmark();
    await persistBenchmark();
    showSnackbar(benchmarkCancellationRequested ? "Benchmark interrompu et sauvegardé." : "Benchmark terminé et classé.", "info");
  } finally {
    currentBenchmarkProgress = null;
    benchmarkRunning = false;
    benchmarkCancellationRequested = false;
    setActionState();
  }
}

async function saveCurrentAnalysisToHistory(options: AnalyzeOptions): Promise<void> {
  if (!result || !selectedFile) return;
  const entry: AnalysisHistoryEntry = {
    id: crypto.randomUUID(),
    type: "analysis",
    createdAt: new Date().toISOString(),
    file: {
      name: selectedFile.name,
      size: selectedFile.size,
      type: selectedFile.type,
      duration: selectedFileDuration
    },
    options,
    result: structuredClone(result),
    logs: structuredClone(currentProcedureLogs)
  };
  try {
    await saveHistoryEntry(entry);
    await refreshHistoryCount();
  } catch (error) {
    console.warn("Historique analyse non enregistré", error);
  }
}

function historyEntryLabel(entry: HistoryEntry): string {
  return entry.type === "benchmark" ? "Benchmark" : "Analyse";
}

async function renderHistory(): Promise<void> {
  const host = $("#historyList");
  const entries = await listHistoryEntries();
  if (!entries.length) {
    host.innerHTML = `<div class="center-align large-padding"><i class="extra">history</i><p>Aucun historique enregistré.</p></div>`;
    return;
  }
  host.innerHTML = entries.map((entry) => {
    const completedRuns = entry.type === "benchmark" ? rankCompletedRuns(entry.runs) : [];
    const stats = entry.type === "analysis"
      ? `${entry.result.summary.detectedAyahCount} détecté(s), ${entry.result.summary.inferredAyahCount} déduit(s), ${(entry.result.processing.elapsedMs / 1000).toFixed(1)} s`
      : `${completedRuns.length} profil(s) terminé(s)${completedRuns[0]?.metrics ? `, meilleur score ${completedRuns[0].metrics.heuristicScore.toFixed(1)}` : ""}`;
    return `
      <details class="border vertical-margin padding small-blur" data-history-id="${entry.id}">
        <summary><i>${entry.type === "benchmark" ? "experiment" : "graphic_eq"}</i><span class="max"><strong>${historyEntryLabel(entry)}</strong> — ${escapeHtml(entry.file.name)}<br><span class="small">${new Date(entry.createdAt).toLocaleString("fr-FR")} — ${stats}</span></span><i class="details-arrow">expand_more</i></summary>
        <div class="row wrap top-margin">
          <button type="button" class="small" data-history-action="open"><i>visibility</i><span>Revisualiser</span></button>
          <button type="button" class="small border" data-history-action="export"><i>download</i><span>Exporter</span></button>
          <button type="button" class="small border" data-history-action="delete"><i>delete</i><span>Supprimer</span></button>
        </div>
      </details>`;
  }).join("");

  host.querySelectorAll<HTMLElement>("[data-history-id]").forEach((element) => {
    const id = element.dataset.historyId!;
    element.querySelector("[data-history-action=open]")?.addEventListener("click", async () => {
      const entry = await getHistoryEntry(id);
      if (!entry) return;
      if (entry.type === "analysis") {
        result = structuredClone(entry.result);
        setProcedureLog(entry.logs);
        renderResult();
      } else {
        currentBenchmark = structuredClone(entry);
        setMode("advanced");
        renderBenchmark();
        const best = rankCompletedRuns(entry.runs)[0];
        if (best?.result) {
          result = structuredClone(best.result);
          setProcedureLog(best.logs);
          renderResult();
        }
      }
      const matchingAudio = selectedFile && selectedFile.name === entry.file.name && selectedFile.size === entry.file.size;
      if (!matchingAudio) {
        const player = $("#audioPlayer") as HTMLAudioElement;
        player.removeAttribute("src");
        player.load();
        resetActiveVerseTracking();
        showSnackbar("Résultat restauré. Resélectionnez le même audio pour la lecture synchronisée.", "info");
      }
      ($("#historyDialog") as HTMLDialogElement).close();
    });
    element.querySelector("[data-history-action=export]")?.addEventListener("click", async () => {
      const entry = await getHistoryEntry(id);
      if (entry) downloadJson(entry, `${entry.type}-${entry.file.name.replace(/\.[^.]+$/, "")}.json`);
    });
    element.querySelector("[data-history-action=delete]")?.addEventListener("click", async () => {
      await deleteHistoryEntry(id);
      await renderHistory();
      await refreshHistoryCount();
    });
  });
}

async function refreshHistoryCount(): Promise<void> {
  try {
    const count = (await listHistoryEntries()).length;
    const badge = document.querySelector<HTMLElement>("#historyCount");
    if (badge) {
      badge.textContent = String(count);
      badge.classList.toggle("hide", count === 0);
    }
  } catch {
    // IndexedDB may be disabled in private or restricted browser modes.
  }
}

function openEdit(id: string): void {
  const segment = result?.segments.find((item) => item.id === id);
  if (!segment) return;
  ($("#editSegmentId") as HTMLInputElement).value = id;
  ($("#editStart") as HTMLInputElement).value = String(segment.start);
  ($("#editEnd") as HTMLInputElement).value = String(segment.end);
  const refs = segmentRefs(segment);
  ($("#editReference") as HTMLInputElement).value =
    refs.length === 1
      ? `${refs[0]!.surah}:${refs[0]!.ayah}`
      : refs.length
        ? `${refs[0]!.surah}:${refs[0]!.ayah}-${refs.at(-1)!.ayah}`
        : "";
  ($("#editDialog") as HTMLDialogElement).showModal();
}

function saveEdit(): void {
  if (!result) return;
  const id = ($("#editSegmentId") as HTMLInputElement).value;
  const segment = result.segments.find((item) => item.id === id);
  if (!segment) return;
  const start = Number(($("#editStart") as HTMLInputElement).value);
  const end = Number(($("#editEnd") as HTMLInputElement).value);
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    segment.start = start;
    segment.end = end;
  }
  const reference = ($("#editReference") as HTMLInputElement).value.trim();
  const match = reference.match(/^(\d+):(\d+)(?:-(\d+))?$/);
  if (match) {
    const surah = Number(match[1]);
    const from = Number(match[2]);
    const to = Number(match[3] ?? match[2]);
    const refs = Array.from({ length: to - from + 1 }, (_, index) => ({ surah, ayah: from + index }));
    const base = {
      id: segment.id, start: segment.start, end: segment.end,
      confidence: 1, confidenceLevel: "high" as const,
      source: "manually-edited" as const
    };
    const replacement: AlignmentSegment = refs.length === 1
      ? { ...base, type: "ayah", ...refs[0]!, boundaryStatus: "estimated" }
      : { ...base, type: "ayah-group", ayahs: refs, boundaryStatus: "shared" };
    result.segments[result.segments.indexOf(segment)] = replacement;
  }
  ($("#editDialog") as HTMLDialogElement).close();
  renderResult();
}

async function analyze(): Promise<void> {
  const file = selectedFile;
  if (!file) {
    $("#progressText").textContent = "Sélectionnez un fichier audio valide.";
    setActionState();
    return;
  }
  const options = currentOptions();
  clearProcedureLog();
  appendProcedureLog("validating-file", `${file.name} — ${formatFileSize(file.size)}${selectedFileDuration == null ? "" : ` — ${formatDurationShort(selectedFileDuration)}`}.`, 0);
  analysisRunning = true;
  setActionState();
  try {
    result = await analyzeWithSelectedBackend(file, options);
    attachAudioFileToPlayer(file);
    renderResult();
    await saveCurrentAnalysisToHistory(options);
    showSnackbar("Analyse terminée et ajoutée à l’historique.");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    $("#progressText").textContent = message;
    appendProcedureLog("error", message);
    showSnackbar(message, "error");
  } finally {
    analysisRunning = false;
    setActionState();
  }
}

function exportJson(): void {
  if (!result) return;
  downloadJson(result, `${selectedFile?.name.replace(/\.[^.]+$/, "") ?? "audio"}.alignment.json`);
}

document.querySelectorAll<HTMLElement>("[data-feature-tab]").forEach((tab) => {
  tab.addEventListener("click", (event) => {
    event.preventDefault();
    setFeatureMode(tab.dataset.featureTab as "alignment" | "voice-search");
  });
  tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setFeatureMode(featureMode === "alignment" ? "voice-search" : "alignment");
    document.querySelector<HTMLElement>(`[data-feature-tab="${featureMode}"]`)?.focus();
  });
});

document.querySelectorAll<HTMLElement>("[data-mode-tab]").forEach((tab) => {
  tab.addEventListener("click", (event) => {
    event.preventDefault();
    setMode(tab.dataset.modeTab as "simple" | "advanced");
  });
  tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setMode(uiMode === "simple" ? "advanced" : "simple");
    document.querySelector<HTMLElement>(`[data-mode-tab="${uiMode}"]`)?.focus();
  });
});
const audioInput = $("#audioFile") as HTMLInputElement;
const audioDropZone = $("#audioDropZone");
audioInput.addEventListener("click", (event) => event.stopPropagation());
audioInput.addEventListener("change", () => void selectAudioFile(audioInput.files?.[0]));
audioDropZone.addEventListener("click", () => audioInput.click());
audioDropZone.addEventListener("keydown", (event) => {
  const keyboardEvent = event as KeyboardEvent;
  if (keyboardEvent.key !== "Enter" && keyboardEvent.key !== " ") return;
  event.preventDefault();
  audioInput.click();
});
for (const eventName of ["dragenter", "dragover"]) {
  audioDropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    audioDropZone.classList.add("audio-upload-dragging");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  audioDropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    audioDropZone.classList.remove("audio-upload-dragging");
  });
}
audioDropZone.addEventListener("drop", (event) => {
  const dragEvent = event as DragEvent;
  const file = dragEvent.dataTransfer?.files?.[0];
  void selectAudioFile(file);
});
$("#analyzeButton").addEventListener("click", () => void analyze());
$("#benchmarkButton").addEventListener("click", () => void runBenchmark());
$("#copyBenchmarkButton").addEventListener("click", () => void copyBenchmarkResults());
$("#benchmarkComponents").addEventListener("change", () => {
  const enabled = ($("#benchmarkComponents") as HTMLInputElement).checked;
  const details = $("#benchmarkModuleOptions") as HTMLDetailsElement;
  details.classList.toggle("hide", !enabled);
  details.open = enabled;
});
$("#cancelButton").addEventListener("click", () => {
  if (!analysisRunning && !benchmarkRunning) return;
  if (benchmarkRunning) benchmarkCancellationRequested = true;
  aligner?.cancel();
  localAnalysisAbort?.abort();
  ($("#cancelButton") as HTMLButtonElement).disabled = true;
  showSnackbar(benchmarkRunning ? "Arrêt du benchmark demandé…" : "Annulation demandée…", "info");
});
$("#exportButton").addEventListener("click", exportJson);
$("#saveEditButton").addEventListener("click", saveEdit);
$("#clearProcedureLog").addEventListener("click", clearProcedureLog);
$("#historyButton").addEventListener("click", async () => {
  await renderHistory();
  ($("#historyDialog") as HTMLDialogElement).showModal();
});
$("#clearHistoryButton").addEventListener("click", async () => {
  await clearHistory();
  await renderHistory();
  await refreshHistoryCount();
  showSnackbar("Historique effacé.", "info");
});
document.querySelectorAll("[data-dialog-close]").forEach((button) => {
  button.addEventListener("click", () => {
    const dialog = button.closest("dialog") as HTMLDialogElement | null;
    dialog?.close();
  });
});
$("#themeButton").addEventListener("click", () => {
  document.body.classList.toggle("dark");
});
$("#checkLocalApiButton").addEventListener("click", () => void checkLocalApiStatus());
$("#localApiEndpoint").addEventListener("change", () => {
  const voiceEndpoint = $("#voiceApiEndpoint") as HTMLInputElement;
  voiceEndpoint.value = localApiEndpoint();
});
$("#whisperFallback").addEventListener("change", () => {
  const whisperEnabled = ($("#whisperFallback") as HTMLSelectElement).value !== "off";
  if (whisperEnabled) {
    ($("#analysisBackend") as HTMLSelectElement).value = "local-api";
    void checkLocalApiStatus(false);
  }
});
$("#audioPlayer").addEventListener("timeupdate", () => {
  if (!result) return;
  const time = ($("#audioPlayer") as HTMLAudioElement).currentTime;
  const segment = result.segments.find((item) => time >= item.start && time < item.end);
  const nextKey = segment?.id ?? "none";
  if (nextKey === lastActiveSegmentKey) return;
  lastActiveSegmentKey = nextKey;
  activeVerseRenderVersion += 1;
  const version = activeVerseRenderVersion;
  void renderActiveVerse(segment, version);
});

setMode(uiMode);
setFeatureMode(featureMode);
setActionState();
initVoiceSearchUi({
  showSnackbar,
  getQuranRecords: () => [...quran.values()]
});
void checkAssets();
void loadQuran();
void refreshHistoryCount();
