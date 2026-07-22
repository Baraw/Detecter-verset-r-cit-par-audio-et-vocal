# Quran Audio Aligner

Version fonctionnelle **0.2.4** d’un moteur local de détection, d’horodatage et de recherche vocale de versets coraniques.

Documentation générale : [`DOCUMENTATION_COMPLETE.md`](DOCUMENTATION_COMPLETE.md)

## Fonctions principales

- analyse MP3, WAV, M4A, OGG, WebM, Opus et AAC ;
- Tilawa FastConformer CTC ONNX dans le navigateur ou l’API locale ;
- WebGPU avec repli WASM ;
- bruit adaptatif, pauses, formules de ṣalāh et secours multi-échelles ;
- verrouillage strict de la sourate par épisode ;
- groupes de versets, répétitions, déductions et alignement CTC ;
- Faster-Whisper Quran facultatif dans l’API locale ;
- transcription seulement des régions inconnues ou ambiguës ;
- timestamps par mot ;
- comparaison Whisper limitée à la sourate verrouillée ;
- recherche vocale distincte pour retrouver un verset complet ou partiel ;
- application BeerCSS, SDK navigateur, Web Component et client d’API locale ;
- benchmark par profils et composants ;
- historique IndexedDB sans stockage de l’audio.

Les iframe et API distantes sont exclues.

## Architecture

```text
packages/shared       types et options publiques
packages/core         résolution, recherche coranique et logique métier
packages/browser      SDK d’analyse navigateur
packages/local-client SDK client de l’API locale + microphone
packages/web-component composant HTML
apps/standalone       application de test et démonstration
apps/local-api        moteur Node + ONNX Runtime Node + Faster-Whisper Python
```

## Prérequis

- Node.js 20.11 ou supérieur ;
- npm ;
- FFmpeg pour l’API locale ;
- Python 3.9 ou supérieur pour Faster-Whisper ;
- connexion Internet lors du premier build des modèles.

## Installation complète

```powershell
npm ci
npm run build
npm test
npm run typecheck
```

Au premier build, le projet :

1. télécharge le modèle Tilawa ;
2. télécharge les modèles optionnels configurés ;
3. télécharge `tarteel-ai/whisper-base-ar-quran` ;
4. crée l’environnement Python local ;
5. convertit Whisper Quran vers CTranslate2 ;
6. prépare CPU INT8 et CUDA float16/int8.

Pour un build sans Faster-Whisper :

```powershell
$env:QAA_SKIP_FASTER_WHISPER="1"
npm run build
```

Pour ignorer tous les modèles optionnels :

```powershell
$env:QAA_SKIP_OPTIONAL_MODELS="1"
npm run build
```

## Application autonome

```powershell
npm run dev
```

L’application contient deux espaces :

- **Analyse d’un fichier audio** ;
- **Recherche vocale**, pour réciter un verset complet ou un fragment.

Build statique :

```text
apps/standalone/dist/
```

## API locale

```powershell
ffmpeg -version
npm run dev:api
```

Adresse par défaut :

```text
http://127.0.0.1:17863
```

Routes principales :

```text
POST /v1/analyze
POST /v1/voice-search
GET  /v1/health
GET  /v1/models
```

## Faster-Whisper Quran

Activation dans une analyse :

```json
{
  "rescue": {
    "whisperFallback": "faster-whisper-local",
    "whisperBeamSize": 5,
    "whisperWordTimestamps": true,
    "whisperVadFilter": true
  }
}
```

Le moteur principal reste Tilawa. Whisper est utilisé uniquement sur les régions ambiguës ou toujours non reconnues. La recherche textuelle est restreinte aux versets de la sourate verrouillée.

Guide : [`docs/faster-whisper.md`](docs/faster-whisper.md)

## Recherche vocale depuis une autre web-application

```ts
import {
  QuranAlignerLocalClient,
  QuranMicrophoneRecorder
} from "@quran-aligner/local-client";

const client = new QuranAlignerLocalClient({
  endpoint: "http://127.0.0.1:17863"
});

const recorder = new QuranMicrophoneRecorder();
await recorder.start({ maxDurationMs: 15_000 });
const audio = await recorder.stop();

const result = await client.voiceSearch(audio, {
  resultCount: 5,
  maxDurationSeconds: 15,
  wordTimestamps: true
});
```

Guide : [`docs/voice-search.md`](docs/voice-search.md)

## SDK navigateur

```ts
import { QuranAligner } from "@quran-aligner/browser";

const aligner = await QuranAligner.create({
  modelBaseUrl: "/models/",
  runtimeBaseUrl: "/ort/",
  ffmpegBaseUrl: "/ffmpeg/",
  backend: "auto"
});

const result = await aligner.analyze(file, {
  searchMode: "automatic",
  precision: "balanced"
});
```

Le SDK navigateur n’exécute pas CTranslate2. Le secours Faster-Whisper utilise le client d’API locale.

## Profil par défaut

**Équilibré — continu** :

- précision équilibrée ;
- verrou strict de sourate ;
- recherche locale ;
- fenêtres de secours 7, 10 et 16 secondes ;
- recherche globale de secours désactivée ;
- alignement CTC des groupes ;
- Whisper désactivé par défaut mais activable.

## Benchmark

Le mode avancé compare cinq profils d’usage et des composants facultatifs :

- VAD adaptatif ;
- verrou strict de sourate ;
- secours multi-échelles ;
- mode ṣalāh ;
- alignement CTC ;
- recherche globale ;
- Recitation Segmenter V2 ;
- Faster-Whisper Quran.

Le bouton **Copier pour analyse** produit un rapport Markdown comprenant paramètres, scores, coûts par module et métriques Whisper.

## Documentation

- [`DOCUMENTATION_COMPLETE.md`](DOCUMENTATION_COMPLETE.md) : installation et usage complet ;
- [`CAHIER_DES_CHARGES.md`](CAHIER_DES_CHARGES.md) : exigences ;
- [`ARCHITECTURE_AI_GUIDE.md`](ARCHITECTURE_AI_GUIDE.md) : cartographie technique ;
- [`docs/faster-whisper.md`](docs/faster-whisper.md) : Faster-Whisper et CTranslate2 ;
- [`docs/voice-search.md`](docs/voice-search.md) : recherche vocale ;
- [`docs/local-api.md`](docs/local-api.md) : service local ;
- [`docs/integration.md`](docs/integration.md) : intégration SDK/API ;
- [`docs/benchmark-history.md`](docs/benchmark-history.md) : benchmark et historique ;
- [`docs/strict-surah-lock.md`](docs/strict-surah-lock.md) : continuité stricte ;
- [`skills/quran-audio-aligner/SKILL.md`](skills/quran-audio-aligner/SKILL.md) : règles de maintenance pour IA.

## Lancement local en un clic sous Windows

Double-cliquez sur :

```text
LANCER_QURAN_AUDIO_ALIGNER.cmd
```

Le lanceur installe les dépendances manquantes, reconstruit le projet seulement lorsque les sources ont changé, démarre l’API et le serveur web, puis ouvre `http://127.0.0.1:4173`.

FFmpeg est désormais téléchargé pendant `npm run build` dans `apps/local-api/bin/ffmpeg.exe`. L’API utilise automatiquement ce binaire, sauf si `QAA_FFMPEG_PATH` est défini. Voir `docs/windows-launcher.md`.

## Réglages validés après le benchmark du 22 juillet 2026

- Profil par défaut : **Équilibré — continu**.
- VAD adaptatif : activé.
- Verrou strict de sourate : activé et obligatoire dans les profils normaux.
- Secours multi-échelles : activé uniquement sur les régions inconnues ou réellement ambiguës.
- Alignement CTC : **désactivé par défaut partout** ; disponible seulement comme test expérimental, car 35 tentatives sur l’audio de référence n’ont produit aucun alignement valide.
- Faster-Whisper dans l’analyse longue : désactivé par défaut. Lorsqu’il est activé, il est limité à 8 régions, 12 secondes par région et 90 secondes cumulées, uniquement dans la sourate verrouillée.
- Machine à états ṣalāh : à activer seulement pour un enregistrement de prière.
- Recitation Segmenter V2 : un benchmark est déclaré invalide si l’adaptateur externe n’est pas réellement disponible.

Le score du benchmark distingue désormais les changements de sourate confirmés par un changement d’épisode des changements non confirmés. Ces derniers, ainsi que les grands sauts et retours anormaux, reçoivent une pénalité forte et ne peuvent plus être compensés par une couverture artificiellement élevée.

