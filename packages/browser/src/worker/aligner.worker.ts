/// <reference lib="webworker" />

import { createTilawaSession, type QuranCandidate, type TilawaSession } from "@tilawa/core";
import {
  analyzePcm,
  detectSpecialPhrase,
  estimateAyahPosition,
  type PredictionHint,
  type WindowPredictor
} from "@quran-aligner/core";
import {
  asQuranAlignerError,
  clamp,
  QuranAlignerError,
  type AyahCandidate,
  type AyahReference,
  type BrowserAlignerConfig,
  type ModelManifest,
  type QuranVerseRecord
} from "@quran-aligner/shared";
import { fetchBuffer, fetchJson } from "./cache.js";
import { forceAlignCtc } from "@quran-aligner/core";
import { createOrtRunner, type OrtRunnerResult } from "./ort-runner.js";
import type { WorkerRequest, WorkerResponse } from "./messages.js";

let config: Required<BrowserAlignerConfig> | null = null;
let tilawa: TilawaSession | null = null;
let quran: QuranVerseRecord[] = [];
let quranByRef = new Map<string, QuranVerseRecord>();
let quranCtcTokens: Record<string, number[]> = {};
let modelVersion = "unknown";
let ortRunner: OrtRunnerResult | null = null;
let activeAbort: AbortController | null = null;

function post(message: WorkerResponse): void {
  self.postMessage(message);
}

function refKey(surah: number, ayah: number): string {
  return `${surah}:${ayah}`;
}

function candidateAllowed(candidate: QuranCandidate, allowed: Set<string>): boolean {
  const end = candidate.ayah_end ?? candidate.ayah;
  for (let ayah = candidate.ayah; ayah <= end; ayah += 1) {
    if (!allowed.has(refKey(candidate.surah, ayah))) return false;
  }
  return true;
}

function candidateToPublic(candidate: QuranCandidate): AyahCandidate {
  return {
    surah: candidate.surah,
    ayah: candidate.ayah,
    ayahEnd: candidate.ayah_end ?? null,
    confidence: clamp(candidate.stage_a_score),
    rawTextScore: clamp(candidate.raw_score)
  };
}

function calibratedConfidence(top: number, second: number, local: boolean): number {
  const margin = Math.max(0, top - second);
  const value = 0.36 + top * 0.52 + Math.min(0.09, margin * 0.45) + (local ? 0.025 : 0);
  return clamp(Math.min(0.975, value));
}

async function initialize(requestId: string, nextConfig: Required<BrowserAlignerConfig>): Promise<void> {
  if (tilawa && config?.modelBaseUrl === nextConfig.modelBaseUrl) {
    post({ type: "ready", requestId, backend: ortRunner?.backend ?? "unknown" });
    return;
  }

  await ortRunner?.dispose();
  config = nextConfig;
  const base = nextConfig.modelBaseUrl.endsWith("/") ? nextConfig.modelBaseUrl : `${nextConfig.modelBaseUrl}/`;

  post({ type: "progress", requestId, progress: { phase: "loading-model", percent: 1, message: "Chargement du manifeste." } });
  const manifest = await fetchJson<ModelManifest>(`${base}manifest.resolved.json`).catch(
    async () => await fetchJson<ModelManifest>(`${base}manifest.json`)
  );
  const required = new Set(["fastconformer_full_mixed.onnx", "vocab.json", "quran_ctc_tokens.json", "quran.json"]);
  for (const name of required) {
    if (!manifest.files.some((file) => file.name === name)) {
      throw new QuranAlignerError("MODEL_MANIFEST_FAILED", `Asset absent du manifeste : ${name}`);
    }
  }

  const [modelBuffer, vocab, tokenTable, quranData] = await Promise.all([
    fetchBuffer(`${base}fastconformer_full_mixed.onnx`),
    fetchJson<Record<string, string>>(`${base}vocab.json`),
    fetchJson<Record<string, number[]>>(`${base}quran_ctc_tokens.json`),
    fetchJson<QuranVerseRecord[]>(`${base}quran.json`)
  ]);

  post({ type: "progress", requestId, progress: { phase: "loading-model", percent: 65, message: "Initialisation d’ONNX Runtime." } });
  ortRunner = await createOrtRunner({
    modelBuffer,
    runtimeBaseUrl: nextConfig.runtimeBaseUrl,
    preferredBackend: nextConfig.backend
  });

  tilawa = createTilawaSession(ortRunner.runner, {
    vocab,
    quranCtcTokens: tokenTable,
    quran: quranData,
    blankId: manifest.blankId ?? 1024
  });
  quran = quranData;
  quranByRef = new Map(quranData.map((record) => [refKey(record.surah, record.ayah), record]));
  quranCtcTokens = tokenTable;
  modelVersion = manifest.modelVersion || manifest.version;
  post({ type: "ready", requestId, backend: ortRunner.backend });
}

function makePredictor(): WindowPredictor {
  return {
    async predict(audio, hint?: PredictionHint) {
      const raw = await tilawa!.transcribeRaw(audio);
      const transcript = raw.text ?? "";
      const allowed = new Set((hint?.allowedRefs ?? []).map((ref) => refKey(ref.surah, ref.ayah)));
      const retrieval = tilawa!.db.retrieveCandidates(transcript, {
        maxSpan: 4,
        hint: hint?.previous ? [hint.previous.surah, hint.previous.ayah] : null,
        singleLimit: Math.max(24, (hint?.topK ?? 8) * 5),
        topSurahs: hint?.localOnly ? 6 : 20,
        spanLimit: Math.max(20, (hint?.topK ?? 8) * 3)
      });

      let ranked = retrieval.combined
        .filter((candidate) => !hint?.localOnly || !allowed.size || candidateAllowed(candidate, allowed))
        .sort((a, b) => b.stage_a_score - a.stage_a_score);
      if (!ranked.length && !hint?.localOnly) ranked = retrieval.combined.sort((a, b) => b.stage_a_score - a.stage_a_score);

      const champion = raw.championMatch;
      if (champion && (!hint?.localOnly || !allowed.size || candidateAllowed({
        surah: champion.surah,
        ayah: champion.ayah,
        ayah_end: champion.ayah_end,
        text: champion.text,
        phonemes_joined: champion.phonemes_joined,
        phoneme_token_ids: [],
        stage_a_score: champion.score,
        raw_score: champion.raw_score,
        bonus: champion.bonus,
        kind: champion.ayah_end ? "span" : "single"
      }, allowed))) {
        ranked.unshift({
          surah: champion.surah,
          ayah: champion.ayah,
          ayah_end: champion.ayah_end,
          text: champion.text,
          phonemes_joined: champion.phonemes_joined,
          phoneme_token_ids: [],
          stage_a_score: champion.score,
          raw_score: champion.raw_score,
          bonus: champion.bonus,
          kind: champion.ayah_end ? "span" : "single"
        });
      }

      const deduped = new Map<string, QuranCandidate>();
      for (const candidate of ranked) {
        const key = `${candidate.surah}:${candidate.ayah}:${candidate.ayah_end ?? candidate.ayah}`;
        const current = deduped.get(key);
        if (!current || candidate.stage_a_score > current.stage_a_score) deduped.set(key, candidate);
      }
      const top = [...deduped.values()]
        .sort((a, b) => b.stage_a_score - a.stage_a_score)
        .slice(0, hint?.topK ?? 8);
      const best = top[0];
      const second = top[1];
      const rawScore = best?.stage_a_score ?? 0;
      const special = detectSpecialPhrase(transcript, audio.length / 16_000, rawScore);
      const candidates = top.map(candidateToPublic);
      const score = best ? calibratedConfidence(rawScore, second?.stage_a_score ?? 0, Boolean(hint?.localOnly)) : 0;
      const record = best ? quranByRef.get(refKey(best.surah, best.ayah)) : undefined;
      const position = best && !best.ayah_end ? estimateAyahPosition(transcript, record) : undefined;
      if (position && candidates[0]) candidates[0].position = position;

      return {
        surah: best?.surah ?? 0,
        ayah: best?.ayah ?? 0,
        ayahEnd: best?.ayah_end ?? null,
        score,
        transcript,
        candidates,
        position,
        tokenCount: raw.tokenIds?.length ?? 0,
        timeSteps: raw.acoustic?.timeSteps,
        specialLabel: special?.label,
        specialConfidence: special?.confidence
      };
    },

    async align(audio, refs: AyahReference[]) {
      const raw = await tilawa!.transcribeRaw(audio);
      if (!raw.acoustic) return [];
      return forceAlignCtc(raw.acoustic, refs, quranCtcTokens);
    }
  };
}

async function analyze(request: Extract<WorkerRequest, { type: "analyze" }>): Promise<void> {
  if (!tilawa || !ortRunner) throw new QuranAlignerError("MODEL_INCOMPATIBLE", "Le moteur n'est pas initialisé.");
  activeAbort?.abort();
  activeAbort = new AbortController();

  const result = await analyzePcm(request.audio, request.audioMetadata, request.options, quran, {
    predictor: makePredictor(),
    modelVersion,
    backend: ortRunner.backend,
    signal: activeAbort.signal,
    optionalEngines: {
      recitationSegmenterAvailable: false,
      whisperQuranAvailable: false
    },
    onProgress: (progress) => post({ type: "progress", requestId: request.requestId, progress })
  });
  post({ type: "complete", requestId: request.requestId, result });
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    switch (request.type) {
      case "init": await initialize(request.requestId, request.config); break;
      case "analyze": await analyze(request); break;
      case "cancel":
        activeAbort?.abort();
        post({ type: "cancelled", requestId: request.requestId });
        break;
      case "dispose":
        activeAbort?.abort();
        await ortRunner?.dispose();
        ortRunner = null;
        tilawa = null;
        quran = [];
        quranByRef.clear();
        quranCtcTokens = {};
        post({ type: "cancelled", requestId: request.requestId });
        self.close();
        break;
    }
  } catch (error) {
    const normalized = asQuranAlignerError(error);
    post({ type: "error", requestId: request.requestId, error: normalized.toJSON() });
  }
};
