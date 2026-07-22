# Patch v0.2.4 — Faster-Whisper Quran et recherche vocale

## Ajouts

- Worker Python Faster-Whisper persistant ;
- conversion automatique de Tarteel Whisper Base Quran vers CTranslate2 ;
- CPU INT8 par défaut ;
- CUDA float16 ou int8_float16, avec repli CPU ;
- transcription ciblée des régions inconnues et ambiguës ;
- timestamps par mot ;
- comparaison restreinte à la sourate verrouillée ;
- activation/désactivation dans les options avancées ;
- profil Faster-Whisper dans le benchmark par composants ;
- métriques Whisper détaillées ;
- route `POST /v1/voice-search` ;
- SDK local de recherche vocale et enregistreur microphone ;
- onglet autonome de test libre ;
- documentation de Whisper Medium comme option expérimentale future.

## Installation

```powershell
npm ci
npm run build
npm run typecheck
npm test
```

Le premier build télécharge et convertit le modèle. Pour l’ignorer :

```powershell
$env:QAA_SKIP_FASTER_WHISPER="1"
npm run build
```
