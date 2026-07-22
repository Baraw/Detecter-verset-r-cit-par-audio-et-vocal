# API locale

## Sécurité

- écoute sur `127.0.0.1` par défaut ;
- CORS limité à localhost et aux origines configurées ;
- jeton Bearer facultatif ;
- aucun stockage permanent du fichier audio ;
- le Worker Faster-Whisper reste local et persistant pendant la session.

## Installation

```powershell
npm ci
npm run build
```

Le premier build installe les ressources Tilawa et, sauf désactivation, Faster-Whisper Quran. Voir `docs/faster-whisper.md`.

FFmpeg doit être accessible :

```powershell
ffmpeg -version
```

Lancement :

```powershell
npm run dev:api
```

ou après compilation :

```powershell
node apps/local-api/dist/server.js
```

## Variables

Voir `apps/local-api/.env.example`.

Variables Faster-Whisper principales :

```text
QAA_WHISPER_ENABLED=1
QAA_WHISPER_DEVICE=cpu
QAA_WHISPER_CPU_COMPUTE=int8
QAA_WHISPER_CUDA_COMPUTE=float16
QAA_WHISPER_BEAM_SIZE=5
QAA_VOICE_SEARCH_MAX_DURATION_SECONDS=60
```

## Routes

```text
GET    /v1/health
GET    /v1/config
GET    /v1/models
POST   /v1/analyze
POST   /v1/voice-search
GET    /v1/jobs/{jobId}
DELETE /v1/jobs/{jobId}
```

### Santé

```http
GET /v1/health
```

La réponse indique si Faster-Whisper est activé, installé et déjà chargé.

`GET /v1/models` charge les modèles et permet de vérifier le runtime CPU/CUDA réel.

### Analyse longue

```http
POST /v1/analyze
```

Champs multipart :

- `audio` ;
- `options` contenant un objet `AnalyzeOptions` JSON.

Pour activer Faster-Whisper uniquement sur les zones ambiguës :

```json
{
  "rescue": {
    "whisperFallback": "faster-whisper-local",
    "whisperBeamSize": 5,
    "whisperWordTimestamps": true
  }
}
```

### Analyse asynchrone

```http
POST /v1/analyze?async=true
```

Cette option crée une tâche locale sans contacter de serveur distant.

### Recherche vocale

```http
POST /v1/voice-search
```

Voir `docs/voice-search.md`.


## FFmpeg local

Le décodage de la recherche vocale et des analyses API nécessite un exécutable FFmpeg natif. `npm run build` le télécharge dans `apps/local-api/bin/`. La route `/v1/health` renvoie désormais `ffmpegPath` pour permettre le diagnostic.

Ordre de résolution :

1. variable `QAA_FFMPEG_PATH` ;
2. `apps/local-api/bin/ffmpeg.exe` sous Windows, ou `ffmpeg` sous Linux/macOS ;
3. commande `ffmpeg` du `PATH`.

Pour démarrer l’API et l’application ensemble, utiliser `LANCER_QURAN_AUDIO_ALIGNER.cmd` ou `npm run launch`.


### Sélection CPU/CUDA

Le runtime par défaut est `QAA_WHISPER_DEVICE=cpu` avec INT8. `auto` et `cuda` restent disponibles. En cas de DLL CUDA absente ou d’échec d’inférence GPU, le Worker se replie automatiquement sur CPU INT8 et renseigne `fallbackReason` dans son état. Un répertoire CUDA non standard peut être indiqué avec `QAA_CUDA_PATH`.
