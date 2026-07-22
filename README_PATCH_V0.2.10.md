# Patch v0.2.10 — recherche vocale rapide et comparative

## Modifications

- découpe adaptative des silences au début et à la fin avant Faster-Whisper ;
- conservation des pauses internes ;
- arrêt automatique après environ 1,1 seconde de silence une fois la parole commencée ;
- mode rapide par défaut : beam 1 et timestamps mot à mot désactivés ;
- seuils Faster-Whisper renforcés contre les hallucinations de silence ;
- rejet des segments combinant forte probabilité de silence et faible log-probabilité ;
- suppression contrôlée d’un court suffixe seulement s’il dégrade la correspondance avec le Coran ;
- conservation de la transcription brute et du suffixe retiré dans le JSON ;
- nouveau mode navigateur natif `ar-SA`, sans appel à l’API Quran Audio Aligner ni à Faster-Whisper ;
- recherche locale dans le même index coranique pour comparer les deux moteurs ;
- beam, timestamps, découpe et arrêt automatique configurables dans l’onglet Recherche vocale.

## Validation

```powershell
npm run typecheck
npm test
npm run build
```
