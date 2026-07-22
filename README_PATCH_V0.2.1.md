# Patch v0.2.1 — benchmark et historique

## Contenu

- bouton de benchmark complet uniquement en mode avancé ;
- huit profils séquentiels et classement heuristique ;
- tableau détaillé avec paramètres, journal, résultat et export par profil ;
- sauvegarde après chaque profil ;
- historique IndexedDB accessible depuis la toolbar ;
- restauration, export et suppression d'analyses et benchmarks ;
- stockage des 30 entrées les plus récentes sans conserver l'audio ;
- optimisation de `#activeVerse` : mise à jour uniquement au changement de segment ;
- protection contre les réponses asynchrones obsolètes ;
- masquage de l'avertissement ONNX d'affectation CPU/WebGPU en production ;
- documentation et skill IA mis à jour.

## Installation du patch

Extraire l'archive à la racine du projet en autorisant le remplacement des fichiers.

## Validation

```powershell
npm run typecheck
npm test
npm run build -w @quran-aligner/browser
npm run build -w @quran-aligner/standalone
```

Pour un build racine complet, les modèles doivent être présents ou téléchargeables :

```powershell
npm run build
```
