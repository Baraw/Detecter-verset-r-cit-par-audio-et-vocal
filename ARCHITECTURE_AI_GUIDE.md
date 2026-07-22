# Architecture complète — Guide de compréhension pour IA

**Projet :** Quran Audio Aligner  
**Version :** 0.1.9  
**But de ce document :** permettre à une IA ou à un nouveau développeur de comprendre l’intégralité du projet, ses flux, ses responsabilités, ses fonctions publiques et ses points d’extension sans devoir lire chaque fichier source.

---


## 0. Changements structurants v0.1.9

La version 0.1.9 transforme le moteur en pipeline à plusieurs passes. Une IA qui modifie le projet doit retenir les invariants suivants :

1. `analyzePcm()` dans `packages/core/src/analyze.ts` est l’orchestrateur unique.
2. La première passe génère des `AcceptedEvidence`, y compris les preuves rejetées pour diagnostic.
3. `constructTimeline()` fabrique une chronologie provisoire.
4. `rescueUnmatchedRegions()` ne travaille que sur les segments `unmatched` parlés et demande au prédicteur une recherche locale multi-échelles.
5. `resolveSequence()`, `inferSequentialGaps()` et `mergeInferredBridges()` corrigent la continuité sans effacer la prédiction brute.
6. `refineWithForcedAlignment()` peut remplacer un groupe par plusieurs versets aux frontières CTC affinées.
7. Les formules de la ṣalāh sont des `SpecialSegment`, jamais des faux versets.
8. Les adaptateurs externes sont facultatifs ; le cœur doit rester exécutable sans réseau ni modèle supplémentaire.

### 0.1. Nouveaux fichiers et fonctions

| Fichier | Fonction principale | Rôle |
|---|---|---|
| `packages/core/src/activity.ts` | `detectAdaptiveActivityRegions` | estime bruit, seuil parole et régions actives |
| `packages/core/src/special-phrases.ts` | `detectSpecialPhrase` | reconnaît les formules courtes de ṣalāh à partir du transcript phonétique |
| `packages/core/src/ayah-position.ts` | `estimateAyahPosition` | situe une portion dans les mots phonétiques d’un verset |
| `packages/core/src/rescue.ts` | `rescueUnmatchedRegions` | réanalyse ciblée multi-échelles et recherche locale |
| `packages/core/src/ctc-forced-align.ts` | `forceAlignCtc` | Viterbi CTC pur TypeScript sur un texte attendu |
| `packages/core/src/forced-alignment.ts` | `refineWithForcedAlignment` | applique l’alignement CTC aux segments finaux |
| `packages/core/src/inference.ts` | `inferSequentialGaps` | pont même verset, frontière et versets manquants |
| `packages/browser/src/worker/aligner.worker.ts` | `makePredictor` | `transcribeRaw`, top-K Tilawa, positions et alignement |

### 0.2. Contrat du prédicteur

`WindowPredictor.predict(audio, hint)` accepte maintenant :

- `previous` et `next` ;
- `allowedRefs` ;
- `localOnly` ;
- `topK` ;
- `pass` et `scaleSeconds`.

La sortie peut contenir `candidates`, `position`, `tokenCount`, `timeSteps`, `specialLabel` et `specialConfidence`. La méthode facultative `align(audio, refs)` renvoie les frontières relatives issues du CTC.

### 0.3. Points d’extension externes

`AnalyzePcmContext.fallbackPredictor` est le point d’injection prévu pour Whisper Quran. `optionalEngines` indique la présence d’un segmentateur externe ou d’un modèle Whisper. Le navigateur livré ne télécharge pas ces modèles automatiquement ; une absence est signalée par `OPTIONAL_ENGINE_UNAVAILABLE`.


## 1. Résumé exécutable

Le projet reçoit un fichier audio, le décode en PCM mono 16 kHz, le découpe en fenêtres chevauchantes, exécute un modèle FastConformer CTC coranique par fenêtre, transforme chaque prédiction en preuve temporelle, puis construit une chronologie par vote sur des petits intervalles. Les résultats sont ensuite lissés, regroupés, éventuellement complétés par déduction séquentielle et renvoyés dans un JSON versionné.

Le même cœur d’algorithme est utilisé dans :

- le navigateur via Web Worker et ONNX Runtime Web ;
- l’API locale via Node.js, ONNX Runtime Node et FFmpeg système.

Les interfaces sont facultatives :

- application autonome BeerCSS ;
- Web Component ;
- SDK JavaScript ;
- client de l’API locale.

Il n’existe aucune iframe et aucune API distante.

---

## 2. Flux complet des données

```text
File / Buffer audio
        │
        ▼
Validation taille + type
        │
        ▼
Décodage
  navigateur : Web Audio API → FFmpeg.wasm en secours
  API locale : FFmpeg système
        │
        ▼
PCM Float32 mono 16 kHz
        │
        ▼
VAD adaptatif (`detectAdaptiveActivityRegions`)
  - estimation du bruit de fond par percentile
  - seuil relatif en dB
  - régions parlées et silences conservés dans le temps original
        │
        ▼
Segmentation primaire
  - fenêtres selon le profil fast / balanced / precise
  - fenêtres limitées aux régions actives
        │
        ▼
Prédiction FastConformer CTC (`WindowPredictor.predict`)
  - transcription brute
  - top-K candidats Tilawa
  - position approximative dans le verset
  - détection des formules de ṣalāh
        │
        ▼
Chronologie provisoire (`constructTimeline`)
  - ayah
  - ayah-group
  - special
  - unmatched
        │
        ▼
Secours ciblé (`rescueUnmatchedRegions`)
  - seulement sur les zones parlées non résolues
  - fenêtres multi-échelles
  - contexte X+Y, Y+Z ou X+Y+Z
  - recherche locale autour des versets voisins
  - prédicteur de secours facultatif (Whisper Quran)
        │
        ▼
Résolution globale (`resolveSequence`)
  - beam search / Viterbi simplifié
  - bonus même verset et verset suivant
  - pénalités de saut et changement de sourate
  - ruptures créées par silences longs et segments spéciaux
        │
        ▼
Ponts et déductions (`inferSequentialGaps`, `mergeInferredBridges`)
  - X = ayah 5, Y inconnu, Z = ayah 5 → pont du même verset
  - X = ayah 5, Y inconnu, Z = ayah 6 → groupe de frontière
  - X = ayah 4, Y inconnu, Z = ayah 6 → ayah 5 déduite sous conditions
        │
        ▼
Alignement forcé CTC (`refineWithForcedAlignment`)
  - seulement lorsque la séquence attendue est suffisamment fiable
  - Viterbi CTC pur TypeScript (`forceAlignCtc`)
  - frontières réinjectées dans le temps original
        │
        ▼
Fusion des répétitions + résumé + avertissements
        │
        ▼
AlignmentResult JSON versionné
```

### 2.1. Utilisation des ressources de l’utilisateur

- **WebGPU** : inférence FastConformer lorsque disponible.
- **CPU / Web Worker** : décodage, VAD, préparation des fenêtres, classement contextuel et alignement CTC.
- **WASM multithread** : repli navigateur avec nombre de threads calculé depuis `hardwareConcurrency`.
- **API locale** : utilise par défaut tous les cœurs logiques sauf un et accepte un fournisseur ONNX natif configurable.
- Les zones non résolues sont retraitées ; le fichier complet n’est pas systématiquement repassé dans les moteurs lourds.

### 2.2. Moteurs optionnels

Le cœur fonctionne sans moteur supplémentaire. Les adaptateurs facultatifs sont injectés via `AnalyzePcmContext` :

- `fallbackPredictor` pour Whisper Quran ou un autre ASR ;
- `optionalEngines.recitationSegmenter` pour un segmentateur spécialisé ;
- `optionalEngines.whisperQuran` pour déclarer la disponibilité du secours ASR.

Aucun poids externe n’est téléchargé silencieusement. Si une option est activée sans adaptateur, le moteur poursuit avec Tilawa et ajoute `OPTIONAL_ENGINE_UNAVAILABLE` aux avertissements.

---

## 3. Invariants fonctionnels

1. Le PCM interne est toujours mono, Float32, 16 000 Hz.
2. Le moteur ne connaît aucune fonction de surlignage du site hôte.
3. Le JSON est la source de vérité commune.
4. Une déduction porte toujours `source: "inferred"`.
5. Une frontière ambiguë entre plusieurs versets utilise `ayah-group`.
6. Un segment canonique ne doit pas chevaucher un autre segment canonique.
7. Les temps sont en secondes ; `start` est inclusif et `end` exclusif.
8. Les limites de 15 minutes et 35 Mo sont configurables.
9. Le moteur doit pouvoir fonctionner sans Quran.com.
10. L’audio n’est jamais envoyé vers un serveur distant par le navigateur.

---

## 4. Monorepo et ordre de compilation

Le dépôt utilise npm workspaces.

Ordre imposé par le script racine `npm run build` :

1. copie des runtimes ;
2. `@quran-aligner/shared` ;
3. `@quran-aligner/core` ;
4. `@quran-aligner/browser` ;
5. `@quran-aligner/web-component` ;
6. `@quran-aligner/local-client` ;
7. application autonome ;
8. API locale.

Les packages de base doivent être compilés avant les adaptateurs.

---

## 5. Racine du projet

### `package.json`

Rôle :

- définit les workspaces ;
- centralise les versions d’outillage ;
- orchestre build, tests, assets et packaging.

Scripts importants :

- `npm run assets:model` : télécharge les assets Tilawa ;
- `npm run assets:runtime` : copie ONNX WASM et FFmpeg WASM ;
- `npm run build` : compile tout ;
- `npm run dev` : lance l’application autonome ;
- `npm run dev:api` : lance l’API locale ;
- `npm test` : tests du cœur ;
- `npm run package:release` : crée un ZIP source sans `node_modules`.

### `tsconfig.base.json`

Rôle :

- options TypeScript communes ;
- cible ES2022 ;
- strict mode ;
- résolution Bundler ;
- types DOM, Worker et ES.

### `CAHIER_DES_CHARGES.md`

Rôle :

- source fonctionnelle et technique du projet ;
- doit être mis à jour avant toute modification majeure de périmètre.

### `README.md`

Rôle :

- installation ;
- lancement ;
- exemples publics ;
- limites de la version.

### `LICENSE`

Licence du code propre au projet : MIT.

### `THIRD_PARTY_NOTICES.md`

Liste des dépendances et responsabilités de licence.

### `MODEL_LICENSES.md`

Licence séparée du modèle ONNX.

### `DATA_SOURCES.md`

Origine des données textuelles et des assets.

---

## 6. Répertoire `models/`

### `models/manifest.json`

Contrat de téléchargement du modèle.

Champs importants :

- `id` : identifiant stable ;
- `version` : version du lot d’assets ;
- `modelVersion` : version renvoyée dans `AlignmentResult` ;
- `sampleRate` : doit rester 16000 ;
- `blankId` : token CTC vide, 1024 pour le modèle actuel ;
- `files[]` : URL et caractère obligatoire de chaque asset.

Le script d’assets crée ensuite `manifest.resolved.json` avec les hashes calculés.

---

## 7. Répertoire `scripts/`

### `download-model-assets.mjs`

Responsabilité :

1. lire `models/manifest.json` ;
2. télécharger chaque asset ;
3. éviter de retélécharger un fichier existant non vide ;
4. calculer SHA-256 ;
5. copier les assets vers le navigateur et l’API locale ;
6. écrire `manifest.resolved.json`.

Fonctions :

- `download(file, destination)` : télécharge vers un fichier `.part`, puis renomme ;
- `sha256(path)` : calcule le hash du fichier.

Points d’extension :

- reprise HTTP partielle ;
- vérification d’un hash officiel ;
- mirrors supplémentaires.

### `copy-runtime-assets.mjs`

Responsabilité :

- copier les fichiers ONNX Runtime nécessaires vers `public/ort/` ;
- copier `ffmpeg-core.js` et `ffmpeg-core.wasm` vers `public/ffmpeg/`.

Fonction principale :

- `copyMatching(sourceDir, targetDir, matcher)`.

### `clean.mjs`

Supprime les dossiers `dist`, `.vite` et `release`.

### `package-release.mjs`

Crée un dossier de livraison source et un ZIP. Il exclut implicitement `node_modules` et les builds.

---

## 8. Package `@quran-aligner/shared`

Chemin : `packages/shared/`

Ce package ne contient aucune IA ni logique audio. Il définit les contrats communs.

### `src/types.ts`

Fichier central de types.

Types de configuration :

- `SearchMode`
- `RepetitionMode`
- `BoundaryPrecision`
- `AnalyzeOptions`
- `ResolvedAnalyzeOptions`
- `AnalysisLimits`
- `ConfidenceThresholds`
- `InferenceOptions`

Types de sortie :

- `AlignmentResult`
- `AlignmentSegment`
- `AyahSegment`
- `AyahGroupSegment`
- `SpecialSegment`
- `UnmatchedSegment`
- `RawEvidence`
- `AlignmentSummary`
- `AlignmentWarning`
- `ProcessingMetadata`

Types d’intégration :

- `BrowserAlignerConfig`
- `LocalApiConfig`
- `ModelManifest`
- `QuranVerseRecord`

Règle : toute donnée traversant plusieurs packages doit être définie ici.

### `src/defaults.ts`

Constantes :

- `SAMPLE_RATE = 16000`
- `ENGINE_VERSION = "0.1.0"`
- `SCHEMA_VERSION = "1.0.0"`
- `DEFAULT_LIMITS`
- `DEFAULT_CONFIDENCE_THRESHOLDS`
- `DEFAULT_INFERENCE_OPTIONS`

Fonction :

#### `resolveAnalyzeOptions(options)`

Transforme des options partielles en objet complet et stable. Toutes les couches doivent appeler cette logique plutôt que réinventer des défauts.

### `src/errors.ts`

Classe :

#### `QuranAlignerError`

Propriétés :

- `code`
- `message`
- `recoverable`
- `details`

Méthode :

- `toJSON()` : sérialisation Worker/API.

Fonction :

- `asQuranAlignerError(error)` : normalise une exception inconnue.

### `src/validation.ts`

Fonctions :

- `assertSurah`
- `assertAyah`
- `validateRange`
- `validateAnalyzeOptions`
- `validateFileLimits`

Règle : la validation fonctionnelle doit rester identique dans le navigateur et l’API locale.

### `src/time.ts`

Utilitaires :

- `clamp`
- `roundTime`
- `formatTimestamp`

### `schemas/`

- `analyze-options.schema.json`
- `alignment-result.schema.json`

Ces schémas sont destinés aux intégrateurs non TypeScript et à la validation externe.

---

## 9. Package `@quran-aligner/core`

Chemin : `packages/core/`

C’est le moteur d’alignement indépendant de l’environnement. Il n’importe ni ONNX Runtime, ni DOM, ni Node.

### `src/contracts.ts`

Interfaces d’injection :

#### `QuranPrediction`

Résultat normalisé d’une inférence de fenêtre :

```ts
{
  surah,
  ayah,
  ayahEnd,
  score,
  transcript
}
```

#### `WindowPredictor`

Interface unique :

```ts
predict(audio: Float32Array): Promise<QuranPrediction>
```

Le navigateur et Node fournissent chacun une implémentation.

#### `AnalyzePcmContext`

Contient :

- predictor ;
- version modèle ;
- backend ;
- callback progression ;
- AbortSignal.

### `src/quran-index.ts`

Classe `QuranIndex`.

Responsabilités :

- indexer les versets par `surah:ayah` ;
- connaître le nombre de versets par sourate ;
- valider les références ;
- générer une plage ;
- tester une continuité simple.

Méthodes :

- `key`
- `has`
- `get`
- `ayahCount`
- `range`
- `isSequential`

### `src/audio-utils.ts`

Fonctions :

- `rms(audio)` : énergie moyenne ;
- `rmsRange(audio, sampleRate, start, end)` : énergie d’un intervalle ;
- `sliceSeconds(...)` : extraction sûre.

Aucune transformation de fréquence ici : le cœur reçoit déjà du 16 kHz.

### `src/windowing.ts`

#### `profileForPrecision(precision)`

Profils actuels :

- fast : 12 s / pas 8 s / bin 1 s ;
- balanced : 8 s / pas 4 s / bin 0,5 s ;
- precise : 6 s / pas 2 s / bin 0,25 s.

#### `createWindows(duration, profile)`

Produit une couverture complète, y compris la fin du fichier.

### `src/evidence.ts`

#### `predictionToEvidence(...)`

Étapes :

1. normaliser le score ;
2. vérifier la référence dans le Coran ;
3. vérifier le seuil minimal ;
4. développer `ayah → ayahEnd` en références ;
5. limiter la taille du groupe ;
6. appliquer les contraintes utilisateur ;
7. construire une signature, par exemple `36:4+36:5`.

Le résultat garde les preuves rejetées avec `rejectionReason`.

Fonction interne :

- `refAllowed(ref, options)`.

### `src/timeline.ts`

Cœur temporel de la v0.1.

#### `buildBins(...)`

Pour chaque petit intervalle temporel :

1. trouve les fenêtres qui le recouvrent ;
2. pondère chaque preuve selon :
   - score acoustique ;
   - chevauchement ;
   - distance au bord de la fenêtre ;
3. cumule les votes par signature ;
4. sélectionne la meilleure signature ;
5. calcule une confiance moyenne pondérée ;
6. marque le silence par RMS.

#### `smoothBins(...)`

Remplace un très court trou lorsque les deux côtés portent exactement la même signature.

#### `binsToSegments(...)`

Compresse les bins consécutifs en :

- `ayah`
- `ayah-group`
- `unmatched`

#### `mergeRepeatedSegments(...)`

Applique `repetitionMode`.

En mode `merge` :

- étend l’intervalle ;
- conserve `repeatCount` et `occurrences` quand il s’agit d’un verset unique.

#### `relabelBasmala(...)`

Heuristique :

- si `1:1` est détecté brièvement juste avant une autre sourate ;
- hors mode explicitement Fātiḥah ;
- le segment devient `special/basmala`.

#### `constructTimeline(params)`

Fonction publique orchestrant les étapes précédentes.

### `src/inference.ts`

#### `inferSequentialGaps(...)`

Transforme un segment `unmatched` en déduction seulement si :

- voisins coraniques ;
- même sourate ;
- confiance élevée des voisins ;
- nombre de versets manquants compris dans la limite ;
- durée du trou acceptable ;
- références existantes.

Un verset manquant donne `ayah`. Deux versets manquants donnent `ayah-group`.

### `src/summary.ts`

#### `summarize(segments)`

Calcule :

- nombres détectés/déduits ;
- groupes ;
- durées reconnue/non reconnue ;
- confiance moyenne ;
- sourates.

#### `createWarnings(segments)`

Crée les avertissements normalisés.

### `src/analyze.ts`

Fonction principale :

#### `analyzePcm(audio, metadata, options, quranRecords, context)`

Ordre exact :

1. valider les options ;
2. résoudre les défauts ;
3. créer `QuranIndex` ;
4. calculer durée et profil ;
5. créer les fenêtres ;
6. ignorer les fenêtres silencieuses ;
7. appeler `context.predictor.predict` ;
8. transformer en preuves ;
9. construire la chronologie ;
10. appliquer la déduction ;
11. résumer ;
12. créer les avertissements ;
13. renvoyer `AlignmentResult`.

C’est la fonction à appeler depuis tout nouveau backend.

---

## 10. Package `@quran-aligner/browser`

Chemin : `packages/browser/`

Responsabilités :

- décodage ;
- Worker ;
- ONNX Runtime Web ;
- cache des assets ;
- API publique.

### `src/quran-aligner.ts`

Classe publique `QuranAligner`.

#### `QuranAligner.create(config)`

- résout la configuration ;
- crée le Worker ;
- initialise le modèle ;
- attend `ready`.

#### `analyze(file, options)`

1. valide le fichier ;
2. décode ;
3. valide la durée ;
4. transfère le buffer PCM au Worker ;
5. attend `AlignmentResult`.

#### `on(event, listener)`

Événements :

- ready ;
- progress ;
- complete ;
- cancelled ;
- error.

#### `cancel()`

Envoie un message d’annulation au Worker.

#### `dispose()`

Libère la session et termine le Worker.

#### `analyzeQuranAudio(...)`

Fonction raccourcie créant puis détruisant une instance.

### `src/audio/native-decode.ts`

#### `decodeNative(file, onProgress)`

- `AudioContext.decodeAudioData` ;
- mélange des canaux ;
- `OfflineAudioContext` pour 16 kHz.

Fonctions internes :

- `mixToMono`
- `resample`

### `src/audio/ffmpeg-decode.ts`

#### `decodeWithFfmpeg(file, baseUrl, onProgress)`

- charge FFmpeg.wasm paresseusement ;
- écrit le fichier dans le FS virtuel ;
- convertit vers `f32le`, mono, 16 kHz ;
- renvoie `Float32Array`.

### `src/audio/decode.ts`

#### `decodeAudioFile(...)`

Essaie natif puis FFmpeg.wasm.

### `src/worker/messages.ts`

Contrat strict des messages entre UI et Worker.

Requêtes :

- init
- analyze
- cancel
- dispose

Réponses :

- ready
- progress
- complete
- cancelled
- error

### `src/worker/cache.ts`

Fonctions :

- `fetchCached`
- `fetchJson`
- `fetchBuffer`

Le cache est nommé `quran-aligner-model-v0.1`.

### `src/worker/ort-runner.ts`

#### `createOrtRunner(params)`

1. essaie WebGPU si demandé/disponible ;
2. configure les chemins WASM ;
3. configure SIMD et threads ;
4. crée `InferenceSession` ;
5. si WebGPU échoue, retente WASM ;
6. renvoie un `SessionRunner` compatible Tilawa.

La méthode `runner.run(audio)` crée :

- tensor `audio_signal` `[1, N]` ;
- tensor `length` int64 `[1]` ;
- retourne logprobs et dimensions.

### `src/worker/aligner.worker.ts`

État global du Worker :

- config ;
- session Tilawa ;
- quran local ;
- version ;
- session ORT ;
- AbortController.

#### `initialize(requestId, config)`

- charge manifeste ;
- charge modèle et JSON ;
- crée ORT ;
- crée Tilawa ;
- envoie ready.

#### `analyze(request)`

- construit `WindowPredictor` autour de `tilawa.transcribe` ;
- appelle `analyzePcm` ;
- relaie progression et résultat.

---

## 11. Package `@quran-aligner/web-component`

Chemin : `packages/web-component/`

### Élément public

```html
<quran-audio-aligner>
```

Classe : `QuranAudioAlignerElement`.

Méthodes publiques :

- `configure(options)`
- `analyze(file, options?)`
- `cancel()`
- `dispose()`

Modes :

- simple ;
- advanced ;
- headless.

Événements DOM :

- `quran-alignment-start`
- `quran-aligner-progress`
- `quran-alignment-complete`
- `quran-alignment-error`

Le composant utilise Shadow DOM et embarque BeerCSS sous forme de texte compilé.

---

## 12. Package `@quran-aligner/local-client`

Chemin : `packages/local-client/`

Classe `QuranAlignerLocalClient`.

Méthodes :

- `health()`
- `analyze(file, options)`
- `createJob(file, options)`
- `getJob(jobId)`
- `cancelJob(jobId)`

Ce package n’exécute aucune IA. Il parle uniquement à `127.0.0.1`.

---

## 13. Application `@quran-aligner/standalone`

Chemin : `apps/standalone/`

### `index.html`

Déclare :

- en-tête ;
- onglets simple/avancé ;
- champs d’analyse ;
- options ;
- progression ;
- résumé ;
- lecteur ;
- tableau ;
- JSON ;
- dialogue d’édition.

### `src/main.ts`

État :

- `uiMode`
- `aligner`
- `result`
- `selectedFile`
- `audioUrl`
- map locale du Coran.

Fonctions :

- `parseNumbers`
- `parseRanges`
- `currentOptions`
- `getAligner`
- `loadQuran`
- `checkAssets`
- `setMode`
- `segmentRefs`
- `verseText`
- `renderActiveVerse`
- `renderResult`
- `openEdit`
- `saveEdit`
- `analyze`
- `exportJson`

Synchronisation :

- écoute `audio.timeupdate` ;
- trouve le segment contenant `currentTime` ;
- affiche le texte local ;
- tente Quran.com seulement si l’option est cochée.

Édition :

- modifier temps et référence ;
- confirmer ;
- supprimer ;
- écouter un segment.

### `src/app.css`

Uniquement les règles non couvertes proprement par BeerCSS :

- largeur audio ;
- overflow tableau/JSON ;
- direction arabe ;
- classe `hide`.

### `vite.config.ts`

- base relative ;
- build ES2022 ;
- COOP/COEP en dev et preview.

---

## 14. Application `@quran-aligner/local-api`

Chemin : `apps/local-api/`

### `src/config.ts`

Variables d’environnement et sécurité d’origine.

Fonction :

- `originAllowed(origin)`.

### `src/audio.ts`

#### `decodeWithFfmpeg(buffer, path, signal)`

- lance FFmpeg ;
- envoie le fichier à stdin ;
- récupère `f32le` par stdout ;
- ne crée aucun fichier temporaire ;
- respecte AbortSignal.

### `src/engine.ts`

Classe `NodeQuranAlignerEngine`.

#### `load()`

- charge manifeste ;
- charge JSON ;
- crée ONNX Runtime Node ;
- crée Tilawa ;
- conserve la session.

#### `analyze(params)`

- valide taille ;
- décode ;
- valide durée ;
- crée predictor ;
- appelle `analyzePcm`.

### `src/jobs.ts`

Classe `JobStore`.

Méthodes :

- `create`
- `get`
- `publicView`
- `update`
- `cancel`

Les jobs vivent en mémoire et disparaissent au redémarrage.

### `src/server.ts`

Configure Fastify, CORS et multipart.

Routes :

- `GET /v1/health`
- `GET /v1/config`
- `GET /v1/models`
- `POST /v1/analyze`
- `GET /v1/jobs/:jobId`
- `DELETE /v1/jobs/:jobId`

Fonction :

- `readMultipart(request)` : extrait fichier et options.

Sécurité :

- token Bearer si configuré ;
- CORS ;
- limite de fichier ;
- localhost par défaut.

---

## 15. Assets navigateur

### `apps/standalone/public/models/`

Contient les assets téléchargés.

### `apps/standalone/public/ort/`

Contient les `.wasm` et modules ONNX Runtime.

### `apps/standalone/public/ffmpeg/`

Contient le cœur FFmpeg.wasm.

Ces dossiers ont un `.gitkeep` pour exister avant téléchargement.

---

## 16. Algorithme de confiance

Le score final d’un bin n’est pas une probabilité calibrée universelle.

Il est construit à partir :

- score Tilawa ;
- présence sur plusieurs fenêtres ;
- chevauchement ;
- position dans la fenêtre ;
- cohérence du vote.

Seuils par défaut :

- high : 0,85 ;
- medium : 0,65 ;
- minimumAccepted : 0,50 ;
- automaticInference : 0,65.

Toute modification du calcul doit conserver l’intervalle `[0,1]`.

---

## 17. Gestion des versets groupés

Un `ayah-group` est utilisé lorsque :

- Tilawa renvoie `ayahEnd` ;
- ou une déduction couvre plusieurs versets ;
- ou une future étape juge une frontière inséparable.

Il est interdit de créer plusieurs segments canoniques identiques avec le même intervalle sans `sharedIntervalGroupId`. La v0.1 utilise directement `ayah-group`.

---

## 18. Évolutions prévues et emplacement

### Affinage CTC précis

Créer :

```text
packages/core/src/boundary-refinement/
```

Le module recevra les logprobs brutes et effectuera un alignement forcé local autour des transitions.

### Classifieur de segments spéciaux

Créer :

```text
packages/core/src/special-segments/
```

Il devra rester optionnel et ne pas polluer le moteur Tilawa.

### Cache avec vérification SHA-256

Étendre :

```text
packages/browser/src/worker/cache.ts
```

### Traitement en lot

Ajouter au-dessus de `QuranAligner.analyze`, sans modifier `analyzePcm`.

### Persistance des jobs locaux

Remplacer `JobStore` par une implémentation disque dans `apps/local-api`, sans modifier les routes.

---

## 19. Procédure de modification sûre

Pour modifier le projet :

1. vérifier `CAHIER_DES_CHARGES.md` ;
2. modifier les types dans `shared` si le contrat change ;
3. mettre à jour les JSON Schemas ;
4. modifier le cœur ;
5. adapter navigateur et Node ;
6. mettre à jour l’application ;
7. ajouter ou modifier les tests ;
8. mettre à jour ce document ;
9. exécuter :
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

---

## 20. Diagnostic rapide

### L’application indique que le modèle manque

Exécuter :

```bash
npm run assets:model
```

### ONNX WASM ne charge pas

Exécuter :

```bash
npm run assets:runtime
```

Vérifier `apps/standalone/public/ort/`.

### WebGPU échoue

Le Worker retente automatiquement WASM.

### M4A/Opus ne se décode pas

Vérifier `apps/standalone/public/ffmpeg/` et la console. Le natif peut varier selon le navigateur.

### API locale : FFmpeg introuvable

Configurer :

```text
QAA_FFMPEG_PATH=/chemin/vers/ffmpeg
```

### Résultat vide

Vérifier :

- seuil de confiance ;
- mode ou plages trop restrictifs ;
- modèle installé ;
- niveau sonore ;
- récitation réellement coranique.

---

## 21. Définition de « première version fonctionnelle »

La v0.1 est considérée fonctionnelle si elle :

- compile ;
- charge le modèle ;
- décode les formats prévus ;
- produit une chronologie sur un audio réel ;
- exporte un JSON ;
- synchronise le lecteur de démonstration ;
- fonctionne avec le SDK ;
- expose le Web Component ;
- expose l’API locale.

Elle ne promet pas encore des frontières phonétiques exactes. Les frontières sont explicitement marquées `estimated` ou `shared`.


## Mise à jour 0.2.0 — interface, documentation et assets optionnels

### Interface autonome

- `apps/standalone/index.html` contient une zone d’upload BeerCSS clairement identifiable.
- `apps/standalone/src/main.ts` valide le format, la taille et la durée, affiche les métadonnées, gère le snackbar et pilote les états des boutons.
- `apps/standalone/src/app.css` contient uniquement les compléments nécessaires à la zone d’upload, aux flèches des `<details>` et au journal.
- Tous les `<details>` utilisent les classes `border vertical-margin padding small-blur`, une icône de sujet et une flèche `expand_more`.

### Téléchargement des modèles

- `models/optional-models.json` décrit les dépôts Hugging Face facultatifs.
- `scripts/download-optional-model-assets.mjs` interroge l’API Hugging Face, reprend les `.part`, enregistre la révision et copie les modèles vers le standalone et l’API locale.
- `scripts/verify-deployment.mjs` vérifie que le dossier `apps/standalone/dist` contient la page, les runtimes et les modèles attendus.
- Le script racine `build` appelle désormais `npm run assets`, donc le modèle principal et les modèles optionnels sont installés avant compilation.

### Documentation d’utilisation

`DOCUMENTATION_COMPLETE.md` est la source de vérité pour :

- démarrage local ;
- déploiement web ;
- SDK JavaScript ;
- Web Component ;
- API locale ;
- téléchargement des modèles ;
- diagnostic.

Le fichier `skills/quran-audio-aligner/SKILL.md` transforme ces règles en procédure courte pour une IA de maintenance.

## Extension v0.2.1 — benchmark et historique

### Nouveaux modules standalone

```text
apps/standalone/src/benchmark.ts
apps/standalone/src/history.ts
docs/benchmark-history.md
```

`benchmark.ts` ne doit contenir aucune logique d'inférence. Il compose uniquement des `AnalyzeOptions`, calcule des métriques sur `AlignmentResult` et classe les exécutions.

`history.ts` est l'unique couche d'accès IndexedDB. Ne pas disperser des appels IndexedDB dans l'interface.

### Flux benchmark

```text
fichier sélectionné
→ currentOptions()
→ createBenchmarkProfiles()
→ exécution séquentielle avec la même instance QuranAligner
→ calculateBenchmarkMetrics()
→ persistance après chaque profil
→ rankCompletedRuns()
→ restauration facultative du meilleur résultat
```

Les profils doivent rester peu nombreux et représentatifs. Ne jamais générer automatiquement le produit cartésien de tous les réglages.

### Flux historique

```text
analyse ou benchmark terminé
→ saveHistoryEntry()
→ IndexedDB
→ bouton toolbar Historique
→ getHistoryEntry()
→ renderResult() / renderBenchmark()
```

L'audio n'est jamais stocké. Une entrée historique peut donc restaurer les résultats, mais pas la lecture sans resélection du fichier.

### Règle de performance du lecteur

Le gestionnaire `timeupdate` compare `segment.id` à `lastActiveSegmentKey`. Ne jamais rappeler `renderActiveVerse` tant que la clé ne change pas. Conserver le mécanisme `activeVerseRenderVersion` pour éviter les courses asynchrones.

## Extension v0.2.2 — verrouillage strict de la sourate

La résolution séquentielle ne fonctionne plus comme un simple ensemble de bonus et pénalités. `packages/core/src/sequence-resolver.ts` construit désormais des **épisodes de récitation**, choisit une sourate par consensus, puis interdit la publication d'une autre sourate à l'intérieur de l'épisode.

Flux :

```text
segments bruts
→ détection des ruptures fortes et frontières de Fātiḥah
→ épisodes
→ calibration des scores ambigus
→ consensus de sourate
→ verrouillage
→ beam search local dans la sourate
→ portions douteuses conservées comme unresolved
→ ponts et inférences
```

Invariants obligatoires :

- ne jamais réintroduire une recherche globale au milieu d'un épisode seulement parce que plusieurs fenêtres échouent ;
- un `low-confidence` long n'est pas une rupture ; seul un silence réellement classé ou une formule spéciale casse le verrou ;
- les scores égaux à `1` doivent être déclassés si la marge au deuxième candidat est nulle ;
- sans consensus de sourate, publier `conflicting-candidates`, pas la meilleure prédiction brute ;
- dans une sourate verrouillée, publier `continuous-surah-unresolved` plutôt qu'une autre sourate ;
- `same-ayah-bridge` exige une raison de pont explicite ; une simple source `inferred` ne permet pas la fusion.

Documentation dédiée : `docs/strict-surah-lock.md`.

# Architecture v0.2.3 — benchmark et télémétrie locale

Le benchmark est divisé en :

```text
createBenchmarkProfiles()         -> profils d'usage
createModuleAblationProfiles()    -> un composant modifié à la fois
createBenchmarkSuite()            -> sélection finale de l'utilisateur
```

La référence des composants est `balancedContinuousOptions()`. Ne pas modifier un test d'ablation avec plusieurs paramètres indépendants.

`ProcessingMetadata` contient les compteurs et temps internes. Toute nouvelle passe coûteuse doit renseigner son compteur et son temps dans `moduleTimingsMs`.

Le rapport copié est construit par `formatBenchmarkForAssistant()`. Conserver un format Markdown lisible et des paramètres JSON complets.


## 24. Faster-Whisper Quran et recherche vocale — v0.2.4

### Composants locaux

```text
apps/local-api/python/faster_whisper_worker.py
  Worker NDJSON persistant ; charge le modèle une seule fois ; retourne segments et mots.

apps/local-api/src/faster-whisper.ts
  Passerelle Node ↔ Python ; gestion démarrage, timeout, annulation, statut CPU/CUDA.

apps/local-api/src/engine.ts
  Adaptateur `WindowPredictor` Whisper et route métier de recherche vocale.

packages/core/src/voice-search.ts
  Normalisation arabe, recherche de sous-fragments et classement des versets.

packages/local-client/src/index.ts
  Client `/v1/voice-search`.

packages/local-client/src/microphone-recorder.ts
  Capture microphone WebM/Opus.

apps/standalone/src/voice-search-ui.ts
  Onglet interne de test libre.
```

### Invariant de sûreté séquentielle

Le prédicteur Whisper ne doit jamais effectuer une recherche globale lorsqu’un épisode possède une sourate verrouillée. `allowedRefs` doit être construit avant la transcription ou immédiatement après, puis transmis à `searchQuranByTranscript`.

### Cycle d’une analyse

```text
Tilawa principal
→ timeline et épisodes
→ secours Tilawa local
→ sélection des gaps et segments ambigus
→ transcription Faster-Whisper
→ recherche textuelle dans allowedRefs
→ conversion en AcceptedEvidence
→ nouvelle timeline
```

### Cycle de recherche vocale

```text
Blob/File
→ LocalClient
→ multipart /v1/voice-search
→ FFmpeg 16 kHz mono
→ Worker Faster-Whisper
→ searchQuranByTranscript
→ VoiceSearchResult
```

### Build modèles

`scripts/download-optional-model-assets.mjs` télécharge la source Transformers. `scripts/setup-faster-whisper.mjs` crée les environnements Python et convertit le modèle. Les `.venv`, modèles téléchargés et modèles convertis ne doivent jamais être inclus dans un patch source ou un ZIP de release.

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

