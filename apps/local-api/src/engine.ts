import { cpus } from "node:os";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import * as ort from "onnxruntime-node";
import { createTilawaSession, type QuranCandidate, type TilawaSession } from "@tilawa/core";
import {
  analyzePcm,
  detectSpecialPhrase,
  estimateAyahPosition,
  forceAlignCtc,
  normalizeArabicForSearch,
  refineVoiceTranscriptForQuranSearch,
  refsForLockedSurah,
  searchQuranByTranscript,
  type PredictionHint,
  type WindowPredictor
} from "@quran-aligner/core";
import {
  clamp,
  QuranAlignerError,
  resolveAnalyzeOptions,
  validateFileLimits,
  type AlignmentResult,
  type AnalysisLimits,
  type AnalyzeOptions,
  type AyahCandidate,
  type AyahReference,
  type ModelManifest,
  type QuranVerseRecord,
  type VoiceSearchOptions,
  type VoiceSearchResult
} from "@quran-aligner/shared";
import { decodeWithFfmpeg, trimBoundarySilence } from "./audio.js";
import { FasterWhisperBridge } from "./faster-whisper.js";

function refKey(surah: number, ayah: number): string { return `${surah}:${ayah}`; }

function candidateAllowed(candidate: QuranCandidate, allowed: Set<string>): boolean {
  const end = candidate.ayah_end ?? candidate.ayah;
  for (let ayah = candidate.ayah; ayah <= end; ayah += 1) {
    if (!allowed.has(refKey(candidate.surah, ayah))) return false;
  }
  return true;
}

function publicCandidate(candidate: QuranCandidate): AyahCandidate {
  return {
    surah: candidate.surah,
    ayah: candidate.ayah,
    ayahEnd: candidate.ayah_end ?? null,
    confidence: clamp(candidate.stage_a_score),
    rawTextScore: clamp(candidate.raw_score)
  };
}

function calibrated(top: number, second: number, local: boolean): number {
  return clamp(Math.min(0.975, 0.36 + top * 0.52 + Math.min(0.09, Math.max(0, top - second) * 0.45) + (local ? 0.025 : 0)));
}

export class NodeQuranAlignerEngine {
  private session: TilawaSession | null = null;
  private ortSession: ort.InferenceSession | null = null;
  private quran: QuranVerseRecord[] = [];
  private quranByRef = new Map<string, QuranVerseRecord>();
  private quranCtcTokens: Record<string, number[]> = {};
  private manifest: ModelManifest | null = null;

  constructor(
    private readonly modelDir: string,
    private readonly ffmpegPath: string,
    private readonly limits: AnalysisLimits,
    private readonly executionProvider = "cpu",
    private readonly requestedCpuThreads = 0,
    private readonly whisper?: FasterWhisperBridge,
    private readonly voiceSearchMaxDurationSeconds = 60
  ) {}

  get loaded(): boolean { return Boolean(this.session); }
  get modelInfo(): ModelManifest | null { return this.manifest; }

  async load(): Promise<void> {
    if (this.session) return;
    const manifestPath = existsSync(resolve(this.modelDir, "manifest.resolved.json"))
      ? resolve(this.modelDir, "manifest.resolved.json")
      : resolve(this.modelDir, "manifest.json");
    if (!existsSync(manifestPath)) {
      throw new QuranAlignerError("MODEL_ASSETS_MISSING", `Assets absents dans ${this.modelDir}. Exécutez npm run assets:model.`);
    }

    const [manifest, vocab, quranCtcTokens, quran] = await Promise.all([
      readJson<ModelManifest>(manifestPath),
      readJson<Record<string, string>>(resolve(this.modelDir, "vocab.json")),
      readJson<Record<string, number[]>>(resolve(this.modelDir, "quran_ctc_tokens.json")),
      readJson<QuranVerseRecord[]>(resolve(this.modelDir, "quran.json"))
    ]);
    const modelPath = resolve(this.modelDir, "fastconformer_full_mixed.onnx");
    if (!existsSync(modelPath)) throw new QuranAlignerError("MODEL_DOWNLOAD_FAILED", `Modèle absent : ${modelPath}`);

    const availableThreads = Math.max(1, cpus().length - 1);
    const cpuThreads = this.requestedCpuThreads > 0 ? this.requestedCpuThreads : availableThreads;
    this.ortSession = await ort.InferenceSession.create(modelPath, {
      executionProviders: [this.executionProvider],
      graphOptimizationLevel: "all",
      intraOpNumThreads: cpuThreads,
      interOpNumThreads: Math.max(1, Math.min(4, Math.floor(cpuThreads / 2)))
    });

    const ortSession = this.ortSession;
    this.session = createTilawaSession(
      {
        async run(audio) {
          const input = new ort.Tensor("float32", audio, [1, audio.length]);
          const length = new ort.Tensor("int64", BigInt64Array.from([BigInt(audio.length)]), [1]);
          const results = await ortSession.run({ audio_signal: input, length });
          const output = results[ortSession.outputNames[0]!]!;
          const timeSteps = Number(output.dims[1]);
          const vocabSize = Number(output.dims[2]);
          if (!Number.isFinite(timeSteps) || !Number.isFinite(vocabSize)) throw new Error("Dimensions ONNX invalides.");
          return { logprobs: output.data as Float32Array, timeSteps, vocabSize };
        }
      },
      { vocab, quranCtcTokens, quran, blankId: manifest.blankId ?? 1024 }
    );
    this.quran = quran;
    this.quranByRef = new Map(quran.map((record) => [refKey(record.surah, record.ayah), record]));
    this.quranCtcTokens = quranCtcTokens;
    this.manifest = manifest;
  }

  private predictor(): WindowPredictor {
    return {
      predict: async (audio, hint?: PredictionHint) => {
        const raw = await this.session!.transcribeRaw(audio);
        const transcript = raw.text ?? "";
        const allowed = new Set((hint?.allowedRefs ?? []).map((ref) => refKey(ref.surah, ref.ayah)));
        const retrieval = this.session!.db.retrieveCandidates(transcript, {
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
        const deduped = new Map<string, QuranCandidate>();
        for (const candidate of ranked) {
          const key = `${candidate.surah}:${candidate.ayah}:${candidate.ayah_end ?? candidate.ayah}`;
          const current = deduped.get(key);
          if (!current || candidate.stage_a_score > current.stage_a_score) deduped.set(key, candidate);
        }
        const top = [...deduped.values()].sort((a, b) => b.stage_a_score - a.stage_a_score).slice(0, hint?.topK ?? 8);
        const best = top[0];
        const score = best ? calibrated(best.stage_a_score, top[1]?.stage_a_score ?? 0, Boolean(hint?.localOnly)) : 0;
        const special = detectSpecialPhrase(transcript, audio.length / 16_000, best?.stage_a_score ?? 0);
        const candidates = top.map(publicCandidate);
        const position = best && !best.ayah_end
          ? estimateAyahPosition(transcript, this.quranByRef.get(refKey(best.surah, best.ayah)))
          : undefined;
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
      align: async (audio, refs: AyahReference[]) => {
        const raw = await this.session!.transcribeRaw(audio);
        return raw.acoustic ? forceAlignCtc(raw.acoustic, refs, this.quranCtcTokens) : [];
      }
    };
  }

  private whisperPredictor(options: AnalyzeOptions, signal?: AbortSignal): WindowPredictor | undefined {
    if (!this.whisper?.status().available) return undefined;
    const resolved = resolveAnalyzeOptions(options);
    return {
      predict: async (audio, hint = {}) => {
        const allowedRefs = refsForLockedSurah(hint, this.quran, resolved.sequence.localSearchRadius);
        if (!allowedRefs.length) {
          return { surah: 0, ayah: 0, ayahEnd: null, score: 0, transcript: "", candidates: [] };
        }
        const transcription = await this.whisper!.transcribe(audio, {
          beamSize: resolved.rescue.whisperBeamSize,
          wordTimestamps: resolved.rescue.whisperWordTimestamps,
          vadFilter: resolved.rescue.whisperVadFilter,
          vadMinimumSilenceMs: resolved.rescue.whisperVadMinimumSilenceMs
        }, signal);
        const matches = searchQuranByTranscript(transcription.text, this.quran, {
          allowedRefs,
          resultCount: hint.topK ?? resolved.sequence.topKCandidates,
          minimumScore: 0.28
        });
        const best = matches[0];
        const second = matches[1];
        const margin = Math.max(0, (best?.score ?? 0) - (second?.score ?? 0));
        const score = best ? clamp(best.score * 0.9 + Math.min(0.1, margin * 0.5)) : 0;
        const record = best ? this.quranByRef.get(refKey(best.surah, best.ayah)) : undefined;
        const position = best ? estimateAyahPosition(transcription.text, record) : undefined;
        const special = detectSpecialPhrase(transcription.text, audio.length / 16_000, best?.score ?? 0);
        return {
          surah: best?.surah ?? 0,
          ayah: best?.ayah ?? 0,
          ayahEnd: null,
          score,
          transcript: transcription.text,
          candidates: matches.map((match) => ({
            surah: match.surah,
            ayah: match.ayah,
            confidence: match.score,
            rawTextScore: match.score,
            position: {
              startRatio: Math.max(0, ((match.startWord ?? 1) - 1) / Math.max(1, match.verseTokenCount)),
              endRatio: Math.min(1, (match.endWord ?? match.verseTokenCount) / Math.max(1, match.verseTokenCount)),
              matchedWords: match.matchedTokenCount,
              transcriptWords: match.queryTokenCount
            }
          })),
          position,
          tokenCount: transcription.words.length,
          wordTimestamps: transcription.words,
          transcriptionElapsedMs: transcription.elapsedMs,
          whisperRuntime: transcription.runtime,
          specialLabel: special?.label,
          specialConfidence: special?.confidence
        };
      }
    };
  }

  async analyze(params: {
    buffer: Buffer;
    name: string;
    mimeType?: string;
    options: AnalyzeOptions;
    signal?: AbortSignal;
  }): Promise<AlignmentResult> {
    validateFileLimits({ size: params.buffer.length, name: params.name }, undefined, this.limits);
    await this.load();
    const samples = await decodeWithFfmpeg(params.buffer, this.ffmpegPath, params.signal);
    const duration = samples.length / 16_000;
    validateFileLimits({ size: params.buffer.length, name: params.name }, duration, this.limits);

    return await analyzePcm(
      samples,
      { name: params.name, mimeType: params.mimeType, sizeBytes: params.buffer.length, originalSampleRate: 16_000 },
      params.options,
      this.quran,
      {
        predictor: this.predictor(),
        fallbackPredictor: this.whisperPredictor(params.options, params.signal),
        modelVersion: this.manifest?.modelVersion ?? "unknown",
        backend: "node",
        signal: params.signal,
        optionalEngines: {
          recitationSegmenterAvailable: false,
          whisperQuranAvailable: this.whisper?.status().available ?? false
        }
      }
    );
  }

  async voiceSearch(params: {
    buffer: Buffer;
    name: string;
    mimeType?: string;
    options?: VoiceSearchOptions;
    signal?: AbortSignal;
  }): Promise<VoiceSearchResult> {
    validateFileLimits({ size: params.buffer.length, name: params.name }, undefined, this.limits);
    await this.load();
    if (!this.whisper?.status().available) {
      throw new QuranAlignerError(
        "MODEL_ASSETS_MISSING",
        "Faster-Whisper n’est pas installé ou est désactivé. Relancez npm run build puis l’API locale."
      );
    }
    const decodedSamples = await decodeWithFfmpeg(params.buffer, this.ffmpegPath, params.signal);
    const originalDuration = decodedSamples.length / 16_000;
    const options = params.options ?? {};
    validateFileLimits(
      { size: params.buffer.length, name: params.name },
      originalDuration,
      {
        ...this.limits,
        maxDurationSeconds: Math.min(
          this.limits.maxDurationSeconds,
          this.voiceSearchMaxDurationSeconds,
          Math.max(1, options.maxDurationSeconds ?? this.voiceSearchMaxDurationSeconds)
        )
      }
    );

    const trim = options.trimBoundarySilence === false
      ? {
          samples: decodedSamples,
          applied: false,
          startSeconds: 0,
          endSeconds: 0,
          originalDurationSeconds: originalDuration,
          analyzedDurationSeconds: originalDuration,
          thresholdRms: 0
        }
      : trimBoundarySilence(decodedSamples, {
          paddingMs: Math.max(80, Math.min(500, options.boundaryPaddingMs ?? 160))
        });

    const fastMode = options.fastMode ?? !((options.wordTimestamps ?? false) || (options.beamSize ?? 1) > 1);
    const startedAt = performance.now();
    const transcription = await this.whisper.transcribe(trim.samples, {
      beamSize: fastMode ? 1 : (options.beamSize ?? 5),
      wordTimestamps: fastMode ? false : (options.wordTimestamps ?? true),
      vadFilter: options.vadFilter ?? true,
      vadMinimumSilenceMs: options.vadMinimumSilenceMs ?? 420,
      fastMode,
      hallucinationSilenceThreshold: 0.55,
      noSpeechThreshold: 0.5,
      logProbabilityThreshold: -0.8,
      speechPaddingMs: 100
    }, params.signal);

    const rawTranscript = transcription.text.trim();
    const refinement = options.filterHallucinatedTail === false
      ? {
          transcript: rawTranscript,
          normalizedTranscript: normalizeArabicForSearch(rawTranscript),
          removedTail: "",
          originalBestScore: 0,
          refinedBestScore: 0
        }
      : refineVoiceTranscriptForQuranSearch(rawTranscript, this.quran, options);

    const searchStartedAt = performance.now();
    const matches = searchQuranByTranscript(refinement.transcript, this.quran, options);
    const searchMs = Math.round(performance.now() - searchStartedAt);
    const shiftedWords = transcription.words.map((word) => ({
      ...word,
      start: word.start + trim.startSeconds,
      end: word.end + trim.startSeconds
    }));

    return {
      transcript: refinement.transcript,
      rawTranscript: rawTranscript !== refinement.transcript ? rawTranscript : undefined,
      normalizedTranscript: refinement.normalizedTranscript,
      words: shiftedWords,
      matches,
      elapsedMs: Math.round(performance.now() - startedAt),
      transcriptionMs: transcription.elapsedMs,
      searchMs,
      runtime: transcription.runtime,
      engine: "faster-whisper-local",
      trim: {
        applied: trim.applied,
        startSeconds: trim.startSeconds,
        endSeconds: trim.endSeconds,
        originalDurationSeconds: trim.originalDurationSeconds,
        analyzedDurationSeconds: trim.analyzedDurationSeconds,
        thresholdRms: trim.thresholdRms
      },
      removedTranscriptTail: refinement.removedTail || undefined
    };
  }

  whisperStatus() {
    return this.whisper?.status() ?? {
      enabled: false,
      available: false,
      loaded: false,
      device: "unknown" as const,
      computeType: "unknown",
      model: "tarteel-ai/whisper-base-ar-quran-ct2"
    };
  }
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}
