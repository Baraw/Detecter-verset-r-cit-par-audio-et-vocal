# Rapport de validation — v0.2.4

## Périmètre

Validation des ajouts Faster-Whisper Quran, recherche vocale, SDK local, onglet autonome, benchmark et documentation.

## Validations réussies

### TypeScript statique

Les sources suivantes ont été validées avec TypeScript 5.8.3 et des déclarations externes minimales lorsque les dépendances npm n’étaient pas disponibles :

- `packages/shared/src` ;
- `packages/core/src` et tests ;
- `packages/local-client/src` ;
- `packages/browser/src` ;
- `apps/standalone/src` ;
- `apps/local-api/src`.

Résultat : aucune erreur TypeScript dans les modifications v0.2.4.

### Python

```text
apps/local-api/python/faster_whisper_worker.py
apps/local-api/python/convert_whisper_model.py
```

Validation `py_compile` réussie.

### Scripts Node

Validation syntaxique réussie :

```text
scripts/setup-faster-whisper.mjs
scripts/download-optional-model-assets.mjs
scripts/package-release.mjs
```

### Recherche vocale

Test d’exécution autonome réussi :

- normalisation `إِلَٰهَ` → `اله` ;
- fragment `لا إله إلا هو` retrouvé dans `2:255` ;
- position interne du fragment retrouvée ;
- restriction `allowedRefs` respectée.

### Interface

- onglet Analyse / Recherche vocale distinct ;
- microphone et fichier court ;
- route API configurable ;
- options de sourates, nombre de résultats, durée et beam ;
- affichage transcription, runtime, temps, mots et résultats ;
- option Faster-Whisper dans l’analyse avancée ;
- composant Faster-Whisper dans le benchmark ;
- métriques Whisper incluses dans le rapport copiable.

### Build des assets

La chaîne est câblée ainsi :

```text
npm run assets:optional-models
→ téléchargement Tarteel Whisper Base Quran
npm run assets:faster-whisper
→ environnement Python
→ conversion CTranslate2
→ modèle local API
```

Les scripts vérifient les fichiers existants, enregistrent un fingerprint et évitent la reconversion inutile.

## Validation non exécutable dans l’environnement actuel

Le `npm ci` complet n’a pas pu aboutir, car le registre npm interne a retourné :

```text
503 Service Temporarily Unavailable
why-is-node-running-2.3.0.tgz
```

Un essai direct avec le registre public n’a pas permis de contourner la restriction réseau de l’environnement. Par conséquent :

- le build Vite/Tsup réel n’a pas été relancé ici ;
- l’installation réelle de Faster-Whisper et le téléchargement Hugging Face n’ont pas été exécutés ici ;
- le runtime CPU/CUDA doit être validé sur la machine de destination.

## Commandes à exécuter sur la machine de destination

```powershell
npm ci
npm run typecheck
npm test
npm run build
npm run verify:deployment
```

Puis :

```powershell
npm run dev:api
npm run dev
```

Tests manuels recommandés :

1. `GET /v1/health` ;
2. `GET /v1/models` et contrôle `cpu/int8` ou `cuda/float16` ;
3. recherche vocale avec un fragment de verset ;
4. analyse longue avec Whisper désactivé ;
5. même analyse avec `faster-whisper-local` ;
6. benchmark du composant Faster-Whisper ;
7. contrôle qu’aucun candidat Whisper hors sourate verrouillée n’est publié.


## Validation v0.2.5

- syntaxe Node des nouveaux scripts : validée ;
- calcul d’empreinte des sources : validé ;
- sélection du binaire FFmpeg local et repli système : vérifiés statiquement ;
- lanceur Windows : structure et commandes validées ;
- téléchargement distant réel du binaire : non exécuté dans l’environnement de génération sans DNS externe ;
- build TypeScript complet : à confirmer sur le poste utilisateur après extraction, les dépendances npm n’étant pas présentes dans l’environnement de génération.


## v0.2.7

- Compilation Python du Worker : réussie.
- Valeur par défaut CPU INT8 vérifiée dans le Worker, la configuration et `.env.example`.
- Prévalidation CUDA/cuBLAS/cuDNN ajoutée.
- Repli lors du chargement et lors de l’inférence ajouté.
- Types de diagnostic `requestedDevice` et `fallbackReason` ajoutés.

## Réglages validés après le benchmark du 22 juillet 2026

- Profil par défaut : **Équilibré — continu**.
- VAD adaptatif : activé.
- Verrou strict de sourate : activé et obligatoire dans les profils normaux.
- Secours multi-échelles : activé uniquement sur les régions inconnues ou réellement ambiguës.
- Alignement CTC : **désactivé par défaut partout** ; disponible seulement comme test expérimental, car 35 tentatives sur l’audio de référence n’ont produit aucun alignement valide.
- Faster-Whisper dans l’analyse longue : désactivé par défaut. Lorsqu’il est activé, il est limité à 8 régions, 12 secondes par région et 90 secondes cumulées, uniquement dans la sourate verrouillée.
- Machine à états ṣalāh : à activer seulement pour un enregistrement de prière.
- Recitation Segmenter V2 : un benchmark est déclaré invalide si l’adaptateur externe n’est pas réellement disponible.

Le score du benchmark distingue désormais les changements de sourate confirmés par un changement d’épisode des changements non confirmés. Ces derniers, ainsi que les grands sauts et retours anormaux, reçoivent une pénalité forte et ne peuvent plus être compensés par une couverture artificiellement élevée.


## Validation v0.2.9

- Compilation TypeScript du package `shared` : réussie.
- Vérification syntaxique de `benchmark.ts` : aucune erreur autre que l’import de workspace volontairement non résolu dans l’environnement sans `node_modules`.
- Compilation Python du Worker Faster-Whisper : réussie.
- Vérification syntaxique du lanceur Node : réussie.
- Simulation du nouveau score sur les métriques fournies : le profil sans verrou de sourate chute fortement au lieu d’être récompensé par sa couverture de 98 %.
- CTC est désactivé dans les valeurs partagées, les profils d’usage et l’interface ; il reste uniquement disponible comme benchmark expérimental.
- Le build complet n’a pas été exécuté dans cet environnement, car les dépendances npm ne sont pas installées.
