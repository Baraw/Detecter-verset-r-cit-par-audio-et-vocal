# Patch v0.2.5 — FFmpeg local et lanceur unique

## Corrigé

- résolution automatique de `apps/local-api/bin/ffmpeg.exe` ;
- message explicite lorsque FFmpeg est réellement absent ;
- téléchargement automatique d’un binaire FFmpeg statique pendant `npm run build` ;
- affichage du chemin FFmpeg dans `/v1/health` et `/v1/config`.

## Ajouté

- `LANCER_QURAN_AUDIO_ALIGNER.cmd` ;
- installation npm automatique si nécessaire ;
- détection d’un build absent ou obsolète par empreinte des sources ;
- démarrage conjoint de l’API et de l’application web ;
- attente de disponibilité puis ouverture automatique du navigateur ;
- documentation `docs/windows-launcher.md`.
