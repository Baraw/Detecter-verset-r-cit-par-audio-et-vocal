# Third-party notices

This project integrates or optionally uses:

- **Tilawa / `@tilawa/core`** — MIT code; Quran-specific CTC recognition glue.
- **Cyberistic/NVIDIA FastConformer model asset** — distributed separately; upstream model license is CC-BY-4.0. Review `MODEL_LICENSES.md`.
- **ONNX Runtime Web / Node** — MIT.
- **BeerCSS** — MIT.
- **FFmpeg.wasm** — LGPL/GPL-related licensing depends on the selected build. The browser fallback is optional and loaded only when native decoding fails.
- **Fastify and plugins** — MIT.
- **Quran text assets** — supplied by the upstream Tilawa release. Verify provenance before redistribution.

No upstream model or Quran data file is committed by default. Run `npm run assets:model` to download the exact release assets referenced by `models/manifest.json`.

## Faster-Whisper / CTranslate2

La fonctionnalité locale facultative utilise Faster-Whisper et CTranslate2. Les dépendances Python sont installées dans `apps/local-api/.venv` au premier build et ne sont pas incluses dans les archives de patch. Les avis et licences de leurs distributions Python restent applicables.

## Whisper Base Arabic Quran

Le modèle `tarteel-ai/whisper-base-ar-quran`, déclaré sous Apache-2.0 par son dépôt, est téléchargé et converti localement. Aucun poids n’est incorporé dans le code source du projet.


## FFmpeg static binary

Le build local peut télécharger un binaire FFmpeg 6.1.1 issu des publications `eugeneware/ffmpeg-static`. Le code de téléchargement n’intègre pas le binaire dans le dépôt. L’utilisation et la redistribution du binaire restent soumises à la licence de la construction FFmpeg téléchargée et aux licences des codecs activés.
