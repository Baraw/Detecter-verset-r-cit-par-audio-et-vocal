# Patch v0.2.2 — verrouillage strict de la sourate

## Changements

- sourate verrouillée par épisode continu ;
- consensus sur plusieurs segments ;
- changement autorisé uniquement après rupture forte ou Fātiḥah ;
- candidats hors sourate remplacés par `continuous-surah-unresolved` ;
- épisodes sans consensus remplacés par `conflicting-candidates` ;
- recalibrage des égalités de scores à `1.000` ;
- correction de la fusion `same-ayah-bridge` ;
- métadonnées `episodeId`, `lockedSurah`, `surahContext` et `possibleAyahs` ;
- documentation et skill mis à jour.

## Validation

```powershell
npm run typecheck
npm test
npm run build
```

Le build complet télécharge les modèles absents. Pour valider seulement le code sans téléchargement optionnel, utiliser les commandes workspace documentées dans `DOCUMENTATION_COMPLETE.md`.
