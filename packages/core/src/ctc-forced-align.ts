import type { AyahReference } from "@quran-aligner/shared";

export interface CtcAcousticInput {
  logprobs: Float32Array;
  timeSteps: number;
  vocabSize: number;
  blankId: number;
}

export interface CtcAlignedBoundary {
  ref: AyahReference;
  startRatio: number;
  endRatio: number;
  confidence: number;
}

function tokenKey(ref: AyahReference): string[] {
  return [`${ref.surah}:${ref.ayah}`, `${ref.surah}_${ref.ayah}`, `${ref.surah}-${ref.ayah}`];
}

export function tokensForRefs(
  refs: AyahReference[],
  tokenTable: Record<string, number[]>
): { ids: number[]; boundaries: Array<{ ref: AyahReference; from: number; to: number }> } | null {
  const ids: number[] = [];
  const boundaries: Array<{ ref: AyahReference; from: number; to: number }> = [];
  for (const ref of refs) {
    const row = tokenKey(ref).map((key) => tokenTable[key]).find((value) => Array.isArray(value));
    if (!row?.length) return null;
    const from = ids.length;
    ids.push(...row);
    boundaries.push({ ref, from, to: ids.length });
  }
  return { ids, boundaries };
}

/** Alignement CTC Viterbi monotone. Retourne les limites temporelles relatives. */
export function forceAlignCtc(
  acoustic: CtcAcousticInput,
  refs: AyahReference[],
  tokenTable: Record<string, number[]>
): CtcAlignedBoundary[] {
  const target = tokensForRefs(refs, tokenTable);
  if (!target || !target.ids.length) return [];
  const { timeSteps, vocabSize, blankId, logprobs } = acoustic;
  const stateCount = target.ids.length * 2 + 1;
  if (timeSteps <= 0 || stateCount > timeSteps * 2 + 1) return [];

  const states = new Int32Array(stateCount);
  for (let state = 0; state < stateCount; state += 1) {
    states[state] = state % 2 === 0 ? blankId : target.ids[(state - 1) >> 1]!;
  }

  const negativeInfinity = Number.NEGATIVE_INFINITY;
  let previous = new Float64Array(stateCount);
  let current = new Float64Array(stateCount);
  previous.fill(negativeInfinity);
  current.fill(negativeInfinity);
  const back = new Uint8Array(timeSteps * stateCount);
  previous[0] = logprobs[blankId] ?? negativeInfinity;
  if (stateCount > 1) previous[1] = logprobs[states[1]!] ?? negativeInfinity;

  for (let time = 1; time < timeSteps; time += 1) {
    current.fill(negativeInfinity);
    const frameOffset = time * vocabSize;
    for (let state = 0; state < stateCount; state += 1) {
      let best = previous[state]!;
      let direction = 0;
      if (state > 0 && previous[state - 1]! > best) {
        best = previous[state - 1]!;
        direction = 1;
      }
      if (
        state > 1 &&
        states[state] !== blankId &&
        states[state] !== states[state - 2] &&
        previous[state - 2]! > best
      ) {
        best = previous[state - 2]!;
        direction = 2;
      }
      if (Number.isFinite(best)) {
        current[state] = best + (logprobs[frameOffset + states[state]!] ?? negativeInfinity);
        back[time * stateCount + state] = direction;
      }
    }
    const swap = previous;
    previous = current;
    current = swap;
  }

  let state = stateCount - 1;
  if (state > 0 && previous[state - 1]! > previous[state]!) state -= 1;
  if (!Number.isFinite(previous[state]!)) return [];
  const tokenFrames: number[][] = Array.from({ length: target.ids.length }, () => []);
  for (let time = timeSteps - 1; time >= 0; time -= 1) {
    if (state % 2 === 1) tokenFrames[(state - 1) >> 1]!.push(time);
    if (time === 0) break;
    const direction = back[time * stateCount + state]!;
    state = Math.max(0, state - direction);
  }

  return target.boundaries.map(({ ref, from, to }) => {
    const frames = tokenFrames.slice(from, to).flat();
    if (!frames.length) return { ref, startRatio: 0, endRatio: 1, confidence: 0.35 };
    const first = Math.min(...frames);
    const last = Math.max(...frames);
    const coverage = frames.length / Math.max(1, to - from);
    return {
      ref,
      startRatio: Math.max(0, Math.min(1, first / timeSteps)),
      endRatio: Math.max(0, Math.min(1, (last + 1) / timeSteps)),
      confidence: Math.max(0.4, Math.min(0.96, 0.55 + Math.log1p(coverage) * 0.16))
    };
  });
}
