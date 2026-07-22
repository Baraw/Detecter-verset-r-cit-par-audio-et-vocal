# Model licenses

## Initial model

- File: `fastconformer_full_mixed.onnx`
- Upstream release: Tilawa v0.2.0
- Upstream base/model attribution: Cyberistic / NVIDIA FastConformer
- Declared upstream license: CC-BY-4.0

The model is downloaded separately and is not covered by this repository's MIT license.

Before public redistribution, preserve the upstream attribution and verify the current license at the model source and Tilawa release page.


## Moteurs optionnels v0.1.9

Recitation Segmenter V2 et Whisper Quran sont mentionnés comme adaptateurs facultatifs, mais aucun poids de modèle ni code tiers supplémentaire n’est redistribué dans cette version. Leur licence devra être auditée au moment où leurs assets seront effectivement ajoutés.


## Modèles optionnels téléchargés au build

### Recitation Segmenter V2

- Dépôt : `obadx/recitation-segmenter-v2`
- Licence déclarée : MIT
- Usage prévu : segmentation spécialisée des pauses de récitation.
- Dossier : `models/optional/recitation-segmenter-v2/`

### Whisper Quran Base

- Dépôt : `tarteel-ai/whisper-base-ar-quran`
- Licence déclarée : Apache-2.0
- Usage prévu : transcription de secours des portions non résolues.
- Dossier : `models/optional/whisper-quran-base/`

Le script enregistre la révision Hugging Face exacte dans le fichier `.complete.json` de chaque modèle. Avant redistribution, vérifier également les fichiers de licence présents dans les snapshots téléchargés.

## Faster-Whisper Quran — v0.2.4

| Élément | Origine | Licence déclarée | Usage |
|---|---|---|---|
| `tarteel-ai/whisper-base-ar-quran` | Hugging Face / Tarteel AI | Apache-2.0 | Source Transformers convertie localement en CTranslate2 |
| `faster-whisper` | SYSTRAN | MIT | Runtime de transcription |
| `CTranslate2` | OpenNMT | MIT | Inférence quantifiée CPU/CUDA et conversion |
| Silero VAD via Faster-Whisper | Silero | licence du composant distribué par la dépendance | Filtrage facultatif des silences |

Le projet ne redistribue pas les poids Whisper dans les patchs source. Ils sont téléchargés sur la machine de l’utilisateur et la révision est enregistrée dans `.complete.json`.

Whisper Medium n’est pas téléchargé ni redistribué par défaut. Toute intégration future devra documenter le dépôt exact, la licence, la révision et la spécialisation coranique éventuelle.


## FFmpeg local

FFmpeg n’est pas un modèle d’IA. Il est téléchargé comme dépendance d’exécution native afin de décoder les conteneurs audio reçus par l’API locale. Le binaire n’est pas inclus dans les patchs et doit être audité séparément avant redistribution publique.
