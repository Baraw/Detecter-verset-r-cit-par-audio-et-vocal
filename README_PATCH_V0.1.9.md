# Patch v0.1.9 — application

Ce patch doit être extrait à la racine du projet en remplaçant les fichiers existants.

```powershell
npm run build
npm test
npm run typecheck
```

## Fonctionnalités ajoutées

1. activité vocale et bruit de fond adaptatifs ;
2. segments spéciaux de ṣalāh ;
3. pont automatique du même verset autour d’une portion inconnue ;
4. réanalyse multi-échelles des zones parlées non reconnues ;
5. recherche locale autour des références déjà établies ;
6. conservation des candidats et informations CTC partielles ;
7. position approximative à l’intérieur du verset ;
8. point d’adaptation pour Recitation Segmenter ;
9. point d’adaptation pour Whisper Quran ;
10. alignement forcé CTC final.

Les poids Recitation Segmenter et Whisper Quran ne sont pas inclus. Sans eux, le pipeline intégré reste fonctionnel et signale explicitement l’absence des moteurs facultatifs.
