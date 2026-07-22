# Intégration

## Trois contrats principaux

### Analyse longue dans le navigateur

Entrée : `File` + `AnalyzeOptions`.

Sortie : `AlignmentResult`.

```ts
import { QuranAligner } from "@quran-aligner/browser";
```

### Analyse locale avec Faster-Whisper facultatif

```ts
import { QuranAlignerLocalClient } from "@quran-aligner/local-client";

const client = new QuranAlignerLocalClient({
  endpoint: "http://127.0.0.1:17863"
});

const result = await client.analyze(file, {
  searchMode: "automatic",
  rescue: {
    whisperFallback: "faster-whisper-local",
    whisperBeamSize: 5,
    whisperWordTimestamps: true
  }
});
```

L’analyse principale reste Tilawa. Faster-Whisper ne reçoit que les régions inconnues ou ambiguës et compare la transcription aux références de la sourate verrouillée.

### Recherche vocale courte

```ts
const result = await client.voiceSearch(blob, {
  resultCount: 8,
  maxDurationSeconds: 15,
  wordTimestamps: true
});
```

Voir `docs/voice-search.md`.

## Synchronisation d’un lecteur existant

```ts
let previousSegmentId = "";

audio.addEventListener("timeupdate", () => {
  const segment = result.segments.find(
    (item) => audio.currentTime >= item.start && audio.currentTime < item.end
  );
  if (!segment || segment.id === previousSegmentId) return;
  previousSegmentId = segment.id;

  if (segment.type === "ayah") highlightAyah(segment.surah, segment.ayah);
  if (segment.type === "ayah-group") highlightAyahs(segment.ayahs);
});
```

## Choix du mode de recherche

- `automatic` : recherche globale au début des épisodes ;
- `single-surah` : une sourate connue ;
- `restricted-surahs` : liste autorisée ;
- `known-sequence` : ordre probable ;
- `restricted-ranges` : plages de versets.

## Assets du SDK navigateur

```text
models/fastconformer_full_mixed.onnx
models/vocab.json
models/quran_ctc_tokens.json
models/quran.json
models/manifest.resolved.json
ort/*.wasm
ffmpeg/ffmpeg-core.js
ffmpeg/ffmpeg-core.wasm
```

Faster-Whisper et CTranslate2 ne sont pas servis comme assets web : ils restent dans l’API locale Python.
