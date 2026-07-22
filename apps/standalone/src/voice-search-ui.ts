import {
  normalizeArabicForSearch,
  refineVoiceTranscriptForQuranSearch,
  searchQuranByTranscript,
  type QuranVerseRecord
} from "@quran-aligner/browser";
import {
  QuranAlignerLocalClient,
  QuranMicrophoneRecorder
} from "@quran-aligner/local-client";
import type { LocalApiHealth, VoiceSearchResult } from "@quran-aligner/shared";

interface VoiceSearchUiOptions {
  showSnackbar(message: string, variant?: "success" | "error" | "info"): void;
  getQuranRecords(): QuranVerseRecord[];
}

interface BrowserSpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface BrowserSpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: BrowserSpeechRecognitionAlternativeLike;
}

interface BrowserSpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: BrowserSpeechRecognitionResultLike;
  };
}

interface BrowserSpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
  readonly message?: string;
}

interface BrowserSpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEventLike) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognitionLike;

const $ = <T extends Element>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Élément de recherche vocale introuvable : ${selector}`);
  return element;
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;"
  })[character] ?? character);
}

function parseSurahs(value: string): number[] {
  return [...new Set(value.split(",")
    .map((part) => Number(part.trim()))
    .filter((number) => Number.isInteger(number) && number >= 1 && number <= 114))];
}

function currentEndpoint(): string {
  return ($("#voiceApiEndpoint") as HTMLInputElement).value.trim().replace(/\/$/, "") || "http://127.0.0.1:17863";
}

function currentClient(): QuranAlignerLocalClient {
  return new QuranAlignerLocalClient({ endpoint: currentEndpoint() });
}

function browserRecognitionConstructor(): BrowserSpeechRecognitionConstructor | null {
  const scope = window as typeof window & {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

function browserModeEnabled(): boolean {
  return ($("#voiceUseBrowserRecognition") as HTMLInputElement).checked;
}

function fastModeEnabled(): boolean {
  return ($("#voiceFastMode") as HTMLInputElement).checked;
}

function setBusy(busy: boolean, recording = false): void {
  const browserMode = browserModeEnabled();
  ($("#voiceStartButton") as HTMLButtonElement).disabled = busy;
  ($("#voiceStopButton") as HTMLButtonElement).disabled = !recording;
  ($("#voiceAnalyzeFileButton") as HTMLButtonElement).disabled = browserMode || busy || !(($("#voiceSearchFile") as HTMLInputElement).files?.[0]);
  ($("#voiceCheckApiButton") as HTMLButtonElement).disabled = browserMode || busy;
  ($("#voiceSearchFile") as HTMLInputElement).disabled = browserMode || busy;
}

function syncRecognitionMode(): void {
  const browserMode = browserModeEnabled();
  const fastMode = fastModeEnabled();
  const recognitionAvailable = Boolean(browserRecognitionConstructor());
  for (const selector of [
    "#voiceApiEndpoint",
    "#voiceSearchBeamSize",
    "#voiceWordTimestamps",
    "#voiceTrimBoundarySilence",
    "#voiceAutoStopSilence",
    "#voiceFastMode"
  ]) {
    const input = document.querySelector<HTMLInputElement>(selector);
    if (input) input.disabled = browserMode;
  }
  ($("#voiceSearchBeamSize") as HTMLInputElement).disabled = browserMode || fastMode;
  ($("#voiceWordTimestamps") as HTMLInputElement).disabled = browserMode || fastMode;
  ($("#voiceSearchFile") as HTMLInputElement).disabled = browserMode;
  ($("#voiceAnalyzeFileButton") as HTMLButtonElement).disabled = browserMode || !(($("#voiceSearchFile") as HTMLInputElement).files?.[0]);
  ($("#voiceCheckApiButton") as HTMLButtonElement).disabled = browserMode;

  if (browserMode) {
    $("#voiceApiStatus").innerHTML = recognitionAvailable
      ? "<i>language</i><span>Navigateur arabe prêt</span>"
      : "<i>block</i><span>Reconnaissance navigateur indisponible</span>";
    $("#voiceSearchStatus").textContent = recognitionAvailable
      ? "Mode navigateur natif ar-SA : aucune requête à l’API Quran Audio Aligner."
      : "Ce navigateur ne fournit pas SpeechRecognition/webkitSpeechRecognition.";
    ($("#voiceStartButton") as HTMLButtonElement).disabled = !recognitionAvailable;
  } else {
    ($("#voiceStartButton") as HTMLButtonElement).disabled = false;
    $("#voiceSearchStatus").textContent = fastMode
      ? "Mode rapide : silences de bord coupés, beam 1 et timestamps mot à mot désactivés."
      : "Mode détaillé : beam configurable et timestamps mot à mot facultatifs.";
  }
}

function renderHealth(health: LocalApiHealth): void {
  const chip = $("#voiceApiStatus");
  if (!health.whisper.enabled) {
    chip.innerHTML = "<i>block</i><span>Whisper désactivé</span>";
    return;
  }
  if (!health.whisper.available) {
    chip.innerHTML = `<i>warning</i><span>Whisper non installé${health.whisper.error ? ` — ${escapeHtml(health.whisper.error)}` : ""}</span>`;
    return;
  }
  chip.innerHTML = `<i>offline_pin</i><span>${health.whisper.loaded ? "Whisper chargé" : "Whisper prêt"} — ${escapeHtml(health.whisper.device)}/${escapeHtml(health.whisper.computeType)}</span>`;
}

function renderResult(result: VoiceSearchResult): void {
  $("#voiceSearchResults").classList.remove("hide");
  $("#voiceTranscript").textContent = result.transcript || "Aucun texte reconnu.";
  $("#voiceSearchRuntime").innerHTML = `<i>memory</i><span>${escapeHtml(result.runtime.model)} — ${escapeHtml(result.runtime.device)} / ${escapeHtml(result.runtime.computeType)}</span>`;
  const details = [
    `Total ${(result.elapsedMs / 1000).toFixed(2)} s`,
    `transcription ${(result.transcriptionMs / 1000).toFixed(2)} s`,
    `recherche ${(result.searchMs / 1000).toFixed(3)} s`
  ];
  if (result.words.length) details.push(`${result.words.length} mot(s) horodaté(s)`);
  if (result.trim?.applied) {
    details.push(`silences coupés : ${result.trim.startSeconds.toFixed(2)} s au début, ${result.trim.endSeconds.toFixed(2)} s à la fin`);
  }
  if (result.removedTranscriptTail) details.push(`suffixe écarté : « ${result.removedTranscriptTail} »`);
  $("#voiceSearchTiming").textContent = `${details.join(" — ")}.`;
  $("#voiceSearchTableBody").innerHTML = result.matches.map((match, index) => `
    <tr>
      <td>${index + 1}</td>
      <td><strong>${match.surah}:${match.ayah}</strong></td>
      <td>${Math.round(match.score * 100)} %</td>
      <td class="arabic">${escapeHtml(match.text)}</td>
      <td>${match.startWord ?? "—"}–${match.endWord ?? "—"}</td>
    </tr>`).join("") || `<tr><td colspan="5">Aucun verset suffisamment proche.</td></tr>`;
  $("#voiceSearchJson").textContent = JSON.stringify(result, null, 2);
  $("#voiceSearchProgress").setAttribute("value", "100");
}

export function initVoiceSearchUi(options: VoiceSearchUiOptions): void {
  const recorder = new QuranMicrophoneRecorder();
  let nativeRecognition: BrowserSpeechRecognitionLike | null = null;
  let nativeTimer: number | null = null;
  let nativeTranscript = "";
  let nativeStartedAt = 0;
  let nativeError = "";

  const checkApi = async (): Promise<LocalApiHealth | null> => {
    if (browserModeEnabled()) {
      syncRecognitionMode();
      return null;
    }
    $("#voiceSearchStatus").textContent = "Vérification de l’API locale et de Faster-Whisper…";
    try {
      const health = await currentClient().health();
      renderHealth(health);
      $("#voiceSearchStatus").textContent = health.whisper.available
        ? `API disponible. Faster-Whisper ${health.whisper.loaded ? "chargé" : "prêt à être chargé"}.`
        : "API disponible, mais Faster-Whisper n’est pas prêt.";
      return health;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      $("#voiceApiStatus").innerHTML = "<i>cloud_off</i><span>API indisponible</span>";
      $("#voiceSearchStatus").textContent = message;
      options.showSnackbar(message, "error");
      return null;
    }
  };

  const renderNativeTranscript = (rawTranscript: string): void => {
    const records = options.getQuranRecords();
    if (!records.length) throw new Error("Le texte local du Coran n’est pas encore chargé.");
    const searchOptions = {
      surahs: parseSurahs(($("#voiceSearchSurahs") as HTMLInputElement).value),
      resultCount: Number(($("#voiceSearchResultCount") as HTMLInputElement).value) || 8,
      minimumScore: 0.34
    };
    const refinement = refineVoiceTranscriptForQuranSearch(rawTranscript, records, searchOptions);
    const searchStartedAt = performance.now();
    const matches = searchQuranByTranscript(refinement.transcript, records, searchOptions);
    const searchMs = Math.round(performance.now() - searchStartedAt);
    const result: VoiceSearchResult = {
      transcript: refinement.transcript,
      rawTranscript: rawTranscript !== refinement.transcript ? rawTranscript : undefined,
      normalizedTranscript: normalizeArabicForSearch(refinement.transcript),
      words: [],
      matches,
      elapsedMs: Math.round(performance.now() - nativeStartedAt),
      transcriptionMs: Math.max(0, Math.round(searchStartedAt - nativeStartedAt)),
      searchMs,
      runtime: {
        device: "browser",
        computeType: "native",
        model: "Web Speech API ar-SA"
      },
      engine: "browser-speech-recognition",
      removedTranscriptTail: refinement.removedTail || undefined
    };
    renderResult(result);
    $("#voiceSearchStatus").textContent = matches.length
      ? `${matches.length} correspondance(s) trouvée(s) avec la reconnaissance du navigateur.`
      : "Le navigateur a transcrit la récitation, mais aucun verset assez proche n’a été trouvé.";
    options.showSnackbar("Recherche navigateur terminée.", "success");
  };

  const searchBlob = async (blob: Blob, filename = "voice-search.webm"): Promise<void> => {
    setBusy(true);
    $("#voiceSearchProgress").setAttribute("value", "15");
    $("#voiceSearchStatus").textContent = "Découpe des silences, transcription coranique et recherche…";
    try {
      const file = blob instanceof File ? blob : new File([blob], filename, { type: blob.type || "audio/webm" });
      const fastMode = fastModeEnabled();
      const result = await currentClient().voiceSearch(file, {
        surahs: parseSurahs(($("#voiceSearchSurahs") as HTMLInputElement).value),
        resultCount: Number(($("#voiceSearchResultCount") as HTMLInputElement).value) || 8,
        maxDurationSeconds: Math.max(3, Math.min(60, Number(($("#voiceSearchMaxSeconds") as HTMLInputElement).value) || 15)),
        beamSize: fastMode ? 1 : (Number(($("#voiceSearchBeamSize") as HTMLInputElement).value) || 5),
        wordTimestamps: !fastMode && (($("#voiceWordTimestamps") as HTMLInputElement).checked),
        vadFilter: true,
        vadMinimumSilenceMs: 420,
        trimBoundarySilence: ($("#voiceTrimBoundarySilence") as HTMLInputElement).checked,
        boundaryPaddingMs: 160,
        fastMode,
        filterHallucinatedTail: true,
        minimumScore: 0.34
      });
      renderResult(result);
      $("#voiceSearchStatus").textContent = result.matches.length
        ? `${result.matches.length} correspondance(s) trouvée(s).`
        : "Transcription terminée, mais aucun verset assez proche n’a été trouvé.";
      options.showSnackbar("Recherche vocale terminée.", "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      $("#voiceSearchProgress").setAttribute("value", "0");
      $("#voiceSearchStatus").textContent = message;
      options.showSnackbar(message, "error");
    } finally {
      setBusy(false);
    }
  };

  const stopAndSearch = async (): Promise<void> => {
    if (!recorder.recording) return;
    $("#voiceSearchStatus").textContent = "Fin de l’enregistrement…";
    setBusy(true);
    try {
      const blob = await recorder.stop();
      await searchBlob(blob);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      options.showSnackbar(message, "error");
      setBusy(false);
    }
  };

  const stopNativeRecognition = (): void => {
    if (nativeTimer != null) window.clearTimeout(nativeTimer);
    nativeTimer = null;
    nativeRecognition?.stop();
  };

  const startNativeRecognition = (): void => {
    const Constructor = browserRecognitionConstructor();
    if (!Constructor) {
      options.showSnackbar("La reconnaissance vocale native n’est pas disponible dans ce navigateur.", "error");
      return;
    }
    nativeTranscript = "";
    nativeError = "";
    nativeStartedAt = performance.now();
    nativeRecognition = new Constructor();
    nativeRecognition.lang = "ar-SA";
    nativeRecognition.continuous = false;
    nativeRecognition.interimResults = true;
    nativeRecognition.maxAlternatives = 3;
    nativeRecognition.onresult = (event) => {
      let interim = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const alternative = result?.[0];
        if (!alternative) continue;
        if (result.isFinal) nativeTranscript += ` ${alternative.transcript}`;
        else interim += ` ${alternative.transcript}`;
      }
      $("#voiceSearchStatus").textContent = `Reconnaissance arabe en cours : ${(nativeTranscript + interim).trim() || "…"}`;
    };
    nativeRecognition.onerror = (event) => {
      nativeError = event.message || event.error || "Erreur de reconnaissance navigateur.";
    };
    nativeRecognition.onend = () => {
      if (nativeTimer != null) window.clearTimeout(nativeTimer);
      nativeTimer = null;
      nativeRecognition = null;
      setBusy(false);
      const transcript = nativeTranscript.replace(/\s+/g, " ").trim();
      if (nativeError) {
        $("#voiceSearchStatus").textContent = nativeError;
        options.showSnackbar(nativeError, "error");
        return;
      }
      if (!transcript) {
        $("#voiceSearchStatus").textContent = "Aucune parole arabe n’a été reconnue.";
        return;
      }
      try {
        renderNativeTranscript(transcript);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        $("#voiceSearchStatus").textContent = message;
        options.showSnackbar(message, "error");
      }
    };
    nativeRecognition.start();
    setBusy(true, true);
    $("#voiceSearchProgress").removeAttribute("value");
    const maxSeconds = Math.max(3, Math.min(60, Number(($("#voiceSearchMaxSeconds") as HTMLInputElement).value) || 15));
    $("#voiceSearchStatus").textContent = `Reconnaissance navigateur ar-SA — arrêt automatique dans ${maxSeconds} s.`;
    nativeTimer = window.setTimeout(stopNativeRecognition, maxSeconds * 1000);
  };

  $("#voiceCheckApiButton").addEventListener("click", () => void checkApi());
  $("#voiceStartButton").addEventListener("click", async () => {
    if (browserModeEnabled()) {
      startNativeRecognition();
      return;
    }
    const health = await checkApi();
    if (!health?.whisper.available) return;
    try {
      const maxSeconds = Math.max(3, Math.min(60, Number(($("#voiceSearchMaxSeconds") as HTMLInputElement).value) || 15));
      const autoStop = ($("#voiceAutoStopSilence") as HTMLInputElement).checked;
      await recorder.start({
        maxDurationMs: maxSeconds * 1000,
        autoStopAfterSilenceMs: autoStop ? 1_100 : 0,
        minimumSpeechMs: 180,
        onAutoStop: () => void stopAndSearch()
      });
      setBusy(true, true);
      $("#voiceSearchProgress").removeAttribute("value");
      $("#voiceSearchStatus").textContent = autoStop
        ? `Enregistrement en cours — arrêt après environ 1,1 s de silence ou ${maxSeconds} s maximum.`
        : `Enregistrement en cours — arrêt automatique dans ${maxSeconds} s.`;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      options.showSnackbar(message, "error");
      setBusy(false);
    }
  });
  $("#voiceStopButton").addEventListener("click", () => {
    if (browserModeEnabled()) stopNativeRecognition();
    else void stopAndSearch();
  });
  $("#voiceSearchFile").addEventListener("change", () => setBusy(false));
  $("#voiceAnalyzeFileButton").addEventListener("click", () => {
    const file = ($("#voiceSearchFile") as HTMLInputElement).files?.[0];
    if (file && !browserModeEnabled()) void searchBlob(file, file.name);
  });
  $("#voiceApiEndpoint").addEventListener("change", () => {
    ($("#localApiEndpoint") as HTMLInputElement).value = currentEndpoint();
  });
  $("#voiceUseBrowserRecognition").addEventListener("change", syncRecognitionMode);
  $("#voiceFastMode").addEventListener("change", syncRecognitionMode);
  syncRecognitionMode();
  if (!browserModeEnabled()) void checkApi();
}
