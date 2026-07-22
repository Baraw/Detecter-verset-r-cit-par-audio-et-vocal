# Data sources

The first version expects the following assets from the Tilawa v0.2.0 release:

- `vocab.json`
- `quran_ctc_tokens.json`
- `quran.json`
- `fastconformer_full_mixed.onnx`
- optionally `export_metadata.json`

The engine uses the Quran text only as a closed recognition corpus and for displaying references. The standalone application can display this local text. Quran.com API integration is optional and disabled by default.


## Moteurs optionnels v0.1.9

Recitation Segmenter V2 et Whisper Quran sont mentionnés comme adaptateurs facultatifs, mais aucun poids de modèle ni code tiers supplémentaire n’est redistribué dans cette version. Leur licence devra être auditée au moment où leurs assets seront effectivement ajoutés.


## Snapshots Hugging Face automatiques

La liste des dépôts se trouve dans `models/optional-models.json`. `scripts/download-optional-model-assets.mjs` récupère la liste des fichiers auprès de l’API Hugging Face, télécharge le snapshot correspondant à la révision résolue et écrit `.complete.json`. Les sources actuelles sont :

- `obadx/recitation-segmenter-v2` ;
- `tarteel-ai/whisper-base-ar-quran`.

## Recherche vocale et Faster-Whisper v0.2.4

- modèle source : `tarteel-ai/whisper-base-ar-quran` ;
- métadonnées et révision : API Hugging Face, enregistrées dans `models/optional/whisper-quran-base-source/.complete.json` ;
- texte de recherche : `quran.json` déjà fourni par le modèle principal ;
- modèle converti : produit localement, non considéré comme une nouvelle source de données ;
- aucune donnée microphone ni transcription utilisateur n’est ajoutée à un corpus par défaut.
