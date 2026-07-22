# Correctif v0.2.8 — UTF-8 arabe sous Windows

## Erreur corrigée

```text
'charmap' codec can't encode characters ...
```

Cette erreur apparaissait lorsque Python héritait d’une page de code Windows telle que cp1252 alors que Faster-Whisper renvoyait une transcription arabe.

## Modifications

- `stdin`, `stdout` et `stderr` du Worker Faster-Whisper forcés en UTF-8 ;
- variables `PYTHONUTF8=1` et `PYTHONIOENCODING=utf-8` injectées par le pont Node ;
- toutes les réponses JSON du Worker peuvent contenir de l’arabe sans échouer ;
- `stderr` utilise `backslashreplace` comme protection ultime pour les diagnostics.

## Utilisation

Extraire le patch à la racine du projet, remplacer les fichiers, puis relancer :

```text
LANCER_QURAN_AUDIO_ALIGNER.cmd
```

Le lanceur détectera les sources modifiées et reconstruira automatiquement l’API locale.

## Validation recommandée

```powershell
python -m py_compile apps/local-api/python/faster_whisper_worker.py
npm run typecheck
npm run build
```
