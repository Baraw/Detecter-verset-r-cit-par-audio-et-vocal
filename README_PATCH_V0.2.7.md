# Correctif v0.2.7 — repli CUDA sûr

## Problème corrigé

```text
Library cublas64_12.dll is not found or cannot be loaded
```

CTranslate2 pouvait détecter une carte NVIDIA alors que les bibliothèques CUDA nécessaires à Faster-Whisper n’étaient pas chargeables. L’erreur pouvait apparaître seulement à la première transcription.

## Changements

- CPU INT8 devient le runtime par défaut.
- Le mode `auto` vérifie le GPU, cuBLAS CUDA 12 et cuDNN avant de sélectionner CUDA.
- Recherche des DLL dans `CUDA_PATH`, `CUDA_HOME`, `QAA_CUDA_PATH` et `PATH`.
- Repli CPU au chargement du modèle CUDA.
- Repli CPU et nouvelle tentative si la première inférence CUDA échoue.
- Diagnostics `requestedDevice` et `fallbackReason`.
- CUDA reste activable avec `QAA_WHISPER_DEVICE=auto` ou `cuda`.

## Utilisation immédiate

Aucune installation CUDA n’est nécessaire pour le mode par défaut. Relancer simplement :

```text
LANCER_QURAN_AUDIO_ALIGNER.cmd
```

Pour utiliser le GPU, installer officiellement CUDA Toolkit 12.x et cuDNN 8, puis choisir `auto` ou `cuda`.
