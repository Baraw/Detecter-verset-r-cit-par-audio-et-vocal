# Skill local — maintenir Quran Audio Aligner

## But

Permettre à une IA de modifier le projet sans relire tous les fichiers, sans réintroduire les erreurs de résolution de workspaces et sans casser le benchmark ou l'historique.

## Lecture obligatoire avant modification

1. `CAHIER_DES_CHARGES.md`
2. `ARCHITECTURE_AI_GUIDE.md`
3. `DOCUMENTATION_COMPLETE.md`
4. `docs/benchmark-history.md` lorsqu'une modification touche l'interface avancée, les performances ou la persistance
5. le fichier source directement concerné

## Règles d’architecture

- La logique métier va dans `packages/core`.
- Les types publics vont dans `packages/shared`.
- Le navigateur, les Workers et le décodage vont dans `packages/browser`.
- L’interface autonome reste dans `apps/standalone`.
- Le Web Component ne doit pas dupliquer le moteur.
- L’API locale doit renvoyer le même `AlignmentResult` que le SDK.
- Ne jamais ajouter d’iframe ni d’API distante.
- Ne jamais résoudre un import runtime vers un fichier `.d.ts`.
- Les alias Vite doivent pointer vers les sources TypeScript ; les déclarations utilisent `tsconfig.declarations.json`.

## Benchmark

Fichiers :

```text
apps/standalone/src/benchmark.ts
apps/standalone/src/main.ts
apps/standalone/index.html
```

Règles :

- exécuter les profils séquentiellement, jamais en parallèle sur le même GPU ;
- garder une suite curatée, pas un produit cartésien de tous les paramètres ;
- afficher clairement que le classement est heuristique ;
- persister chaque profil terminé pour résister à une interruption ;
- conserver résultat, options et journal ;
- ne pas appeler un profil « meilleur » sur la seule base de la confiance ;
- tenir compte au minimum de la couverture, continuité, déductions et durée.

Fonctions principales :

```ts
createBenchmarkProfiles()
calculateBenchmarkMetrics()
rankCompletedRuns()
resolvedOptionsSummary()
```

## Historique

Fichier unique d'accès aux données :

```text
apps/standalone/src/history.ts
```

Ne pas appeler IndexedDB directement depuis d'autres modules. Les entrées sont limitées aux 30 plus récentes.

Ne jamais stocker le `File`, le Blob audio ou le PCM. Stocker seulement :

- métadonnées du fichier ;
- options ;
- résultat JSON ;
- journaux ;
- session de benchmark.

## Lecteur synchronisé

Le bloc `#activeVerse` ne doit être mis à jour que lorsque `segment.id` change.

Conserver :

```ts
lastActiveSegmentKey
activeVerseRenderVersion
```

Le compteur de version protège contre les réponses asynchrones arrivant dans le désordre.

## ONNX Runtime

Le message `VerifyEachNodeIsAssignedToAnEp` est informatif. Certaines opérations de forme restent volontairement sur CPU.

Dans `packages/browser/src/worker/ort-runner.ts`, conserver le masquage des warnings de production :

```ts
ort.env.logLevel = "error"
logSeverityLevel: 3
```

Ne pas désactiver les erreurs réelles.

## Workflow de modification

1. modifier la source ;
2. mettre à jour les types si nécessaire ;
3. mettre à jour le cahier des charges ou l’architecture si le comportement change ;
4. exécuter :

```powershell
npm run typecheck
npm test
```

5. compiler les workspaces sans téléchargement si les assets sont déjà présents ;
6. pour la validation finale avec réseau :

```powershell
npm run build
npm run verify:deployment
```

## Modèles

- principal : `models/manifest.json` ;
- optionnels : `models/optional-models.json` ;
- téléchargement : `scripts/download-model-assets.mjs` et `scripts/download-optional-model-assets.mjs` ;
- ne pas renommer un dossier de modèle sans mettre à jour la documentation et les chemins de déploiement.

## Validation de l’interface

Vérifier au minimum :

- zone d’upload cliquable et accessible au clavier ;
- fichier invalide refusé ;
- détails du fichier visibles ;
- snackbar visible ;
- Analyser désactivé sans fichier ;
- Annuler actif uniquement pendant l’analyse ou le benchmark ;
- onglets Simple/Avancé ;
- bouton benchmark uniquement en mode avancé ;
- progression globale du benchmark ;
- classement et détails de chaque profil ;
- bouton Historique dans la toolbar ;
- restauration, export et suppression d'une entrée ;
- détails déroulants avec icônes et flèche ;
- journal avancé ;
- export JSON ;
- absence de répétition des mises à jour de `#activeVerse` dans le même segment.

## Livrable d’un patch

Fournir uniquement les fichiers modifiés dans une archive en conservant leurs chemins depuis la racine du dépôt. Ajouter un court fichier `README_PATCH_*.md` listant les changements et les commandes de validation.

## Verrouillage de sourate v0.2.2

Lire obligatoirement `docs/strict-surah-lock.md` avant toute modification de la résolution.

Règles non négociables :

- `continuous` et `salah` publient une seule sourate par épisode ;
- ne jamais utiliser un long segment `low-confidence` comme preuve de changement ;
- seules les ruptures fortes, les formules de ṣalāh et les frontières confirmées de Fātiḥah ouvrent un nouvel épisode ;
- plusieurs scores égaux à `1` sont ambigus ;
- sans candidat dans la sourate verrouillée, produire `continuous-surah-unresolved` ;
- sans consensus initial, produire `conflicting-candidates` ;
- conserver les candidats hors contexte dans `rawPrediction`/`candidates` pour audit ;
- ne fusionner deux portions par `same-ayah-bridge` que si le pont est explicitement identifié ;
- toute évolution doit conserver les tests de `packages/core/test/sequence-resolver.test.ts` et `packages/core/test/inference.test.ts`.

## Benchmark v0.2.3 — règles obligatoires

Le profil de référence unique est construit par :

```ts
balancedContinuousOptions()
```

Il doit rester synchronisé avec les paramètres par défaut visibles dans le HTML et avec `DEFAULT_*` dans `packages/shared/src/defaults.ts`.

Le benchmark se divise en deux familles :

```ts
createBenchmarkProfiles()       // 5 profils d'usage
createModuleAblationProfiles()  // un seul composant modifié à la fois
createBenchmarkSuite()          // sélection de l'utilisateur
```

Règles :

- ne pas réintroduire les profils « bruit sensible » ou « bruit strict » dans la suite standard ;
- le bruit est traité automatiquement par le VAD adaptatif ;
- conserver **Équilibré — continu** comme défaut tant qu'un benchmark avec vérité terrain ne démontre pas mieux ;
- le score équilibré vaut 78 % qualité et 22 % vitesse ;
- une ablation ne doit changer qu'un seul module ;
- réutiliser le résultat `balanced-continuous` comme `module-baseline` lorsqu'il existe déjà ;
- les modules externes doivent être identifiés comme optionnels tant que leur adaptateur n'est pas réellement branché ;
- toute nouvelle inférence ou passe coûteuse doit renseigner `ProcessingMetadata` ;
- ne jamais retirer les compteurs ONNX, fenêtres, recherches locales/globales, CTC, couverture avant/après ou temps par module ;
- conserver le bouton `#copyBenchmarkButton` et le format généré par `formatBenchmarkForAssistant()` ;
- le texte copié doit rester compréhensible sans le fichier JSON original.

Validation UI supplémentaire :

- profils d'usage cochés par défaut ;
- composants facultatifs et masqués tant qu'ils ne sont pas activés ;
- tableau avec score, qualité et vitesse séparés ;
- deltas visibles pour les tests de composants ;
- détails BeerCSS avec métriques, paramètres et journaux ;
- copie fonctionnelle avec repli lorsque `navigator.clipboard` est indisponible.

## Faster-Whisper et recherche vocale v0.2.4

Lecture obligatoire avant modification :

```text
docs/faster-whisper.md
docs/voice-search.md
apps/local-api/src/faster-whisper.ts
apps/local-api/python/faster_whisper_worker.py
packages/core/src/voice-search.ts
```

### Règles Faster-Whisper

- Faster-Whisper reste dans l’API locale ; ne pas l’importer dans le bundle navigateur.
- Le processus Python doit rester persistant afin de ne pas recharger le modèle à chaque région.
- CPU `int8` est le défaut.
- `device=auto` peut choisir CUDA ; tout échec CUDA doit se replier sur CPU.
- Ne jamais transcrire toutes les fenêtres principales par défaut.
- Whisper ne traite que les régions inconnues ou ambiguës sélectionnées par `rescueUnmatchedRegions()`.
- Pour une analyse longue, ne jamais appeler `searchQuranByTranscript()` sans `allowedRefs` lorsqu’une sourate est verrouillée.
- Conserver les timestamps par mot, le runtime et le temps d’inférence dans `ProcessingMetadata`.
- Un résultat Whisper rejeté ne doit pas écraser une preuve Tilawa fiable.
- L’option `rescue.whisperFallback = "off"` doit toujours désactiver totalement le composant.

### Build et modèles

- Source Transformers : `models/optional/whisper-quran-base-source/`.
- Modèle CTranslate2 : `apps/local-api/models/optional/faster-whisper-base-ar-quran-ct2/`.
- Environnement : `apps/local-api/.venv/`.
- Conversion temporaire : `apps/local-api/.venv-convert/`.
- Ne jamais livrer ces dossiers dans un patch source.
- Conserver `QAA_SKIP_FASTER_WHISPER`, `QAA_FORCE_FASTER_WHISPER` et `QAA_KEEP_CONVERSION_ENV`.
- Toute modification des dépendances Python doit mettre à jour le hash de requirements géré par le script.

### Recherche vocale

Contrats publics :

```ts
QuranAlignerLocalClient.voiceSearch()
QuranMicrophoneRecorder
searchQuranByTranscript()
VoiceSearchOptions
VoiceSearchResult
```

Règles :

- limiter la durée d’enregistrement ;
- conserver une restriction facultative par sourates ou `allowedRefs` ;
- normaliser le texte arabe dans `packages/core`, jamais dans l’UI ;
- ne pas stocker le Blob microphone ;
- garder l’onglet de test distinct de l’analyse MP3 ;
- afficher transcription, correspondances, positions, runtime, temps et JSON ;
- ne pas transformer la recherche vocale en contrôle de tajwīd sans modèle et métriques adaptés.

### Benchmark

Le module `whisper-quran` doit rester une ablation facultative par rapport à **Équilibré — continu**. Vérifier :

```text
whisperInferenceCount
whisperAudioSeconds
whisperRecoveredRegionCount
whisperAmbiguousRegionCount
whisperRefinedRegionCount
whisperRejectedRegionCount
moduleTimingsMs.whisperMs
whisperRuntime
```

### Validation minimale supplémentaire

```powershell
python -m py_compile apps/local-api/python/faster_whisper_worker.py
python -m py_compile apps/local-api/python/convert_whisper_model.py
node --check scripts/setup-faster-whisper.mjs
node --check scripts/download-optional-model-assets.mjs
```

Tester aussi :

- API désactivée ;
- modèle absent ;
- CPU INT8 ;
- CUDA indisponible avec repli CPU ;
- annulation d’une transcription ;
- fragment de verset retrouvé au milieu du texte ;
- restriction à une sourate ;
- aucune proposition hors sourate verrouillée dans une analyse longue.


## Mise à jour v0.2.5 — lancement et FFmpeg

- Considérer `LANCER_QURAN_AUDIO_ALIGNER.cmd` comme le point d’entrée Windows recommandé.
- `scripts/launch-local.mjs` gère dépendances, détection de build obsolète, API, serveur web et ouverture du navigateur.
- Ne jamais revenir à une dépendance implicite au `PATH` pour FFmpeg. L’ordre est `QAA_FFMPEG_PATH` → `apps/local-api/bin/ffmpeg(.exe)` → `ffmpeg`.
- `scripts/setup-local-ffmpeg.mjs` est exécuté par `npm run build`.
- Toute modification des sources ou configurations doit changer l’empreinte calculée par `scripts/project-state.mjs`.
- Le marqueur `.qaa/build-state.json` est généré et ne doit pas être versionné.


## Faster-Whisper : CPU/CUDA sûr

- CPU INT8 est le runtime par défaut.
- Ne considérer CUDA disponible que si le GPU et les bibliothèques CUDA 12/cuDNN sont chargeables.
- Toujours conserver un repli automatique CPU au chargement **et** lors de la première inférence.
- Exposer `requestedDevice` et `fallbackReason` dans les diagnostics.
- Ne jamais conseiller de télécharger une DLL NVIDIA isolée depuis un site tiers.

## Encodage UTF-8 Windows v0.2.8

Tous les échanges Node ↔ Python doivent rester en UTF-8, car les transcriptions et les erreurs peuvent contenir de l’arabe.

Règles obligatoires :

- le Worker Python appelle `configure_utf8_stdio()` avant tout `print()` ;
- `stdin`, `stdout` et `stderr` sont reconfigurés en UTF-8 ;
- le pont Node injecte `PYTHONUTF8=1`, `PYTHONIOENCODING=utf-8` et `PYTHONUNBUFFERED=1` ;
- les réponses JSON utilisent `ensure_ascii=False` afin de conserver l’arabe lisible ;
- ne jamais dépendre de la page de code Windows (`cp1252`, `cp850`, etc.) ;
- ne pas remplacer l’arabe par une translittération ou supprimer les caractères pour contourner une erreur d’encodage.

Test minimal à conserver : sérialiser puis écrire sur stdout une réponse contenant `بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ` avec une page de code système non UTF-8 simulée.

## Règles issues du benchmark de juillet 2026

- Ne jamais réactiver CTC par défaut sans démontrer un taux de réussite non nul.
- Ne pas classer un changement entre épisodes comme une incohérence ; pénaliser fortement tout changement de sourate dans un même épisode.
- Écarter du classement un module optionnel dont l’adaptateur est indisponible.
- Limiter Faster-Whisper dans l’analyse longue à 8 régions, 12 s par région et 90 s cumulées ; exiger une sourate verrouillée et des références locales.
- Équilibré — continu demeure le profil par défaut.

## Recherche vocale v0.2.10 — règles obligatoires

Fichiers principaux :

```text
apps/standalone/src/voice-search-ui.ts
apps/local-api/src/engine.ts
apps/local-api/src/audio.ts
apps/local-api/src/faster-whisper.ts
apps/local-api/python/faster_whisper_worker.py
packages/core/src/voice-search.ts
packages/local-client/src/microphone-recorder.ts
```

Règles :

- conserver deux moteurs testables : Faster-Whisper local et SpeechRecognition navigateur `ar-SA` ;
- ne jamais présenter SpeechRecognition comme forcément local ou hors ligne ;
- couper uniquement les silences de bord avant Faster-Whisper, jamais les pauses internes ;
- garder `fastMode=true`, beam 1 et timestamps mot à mot désactivés comme défaut de la recherche courte ;
- conserver le mode détaillé facultatif ;
- l’arrêt automatique ne doit commencer qu’après détection d’une vraie parole ;
- ne jamais supprimer un mot transcrit à partir d’une liste noire ;
- un suffixe peut être retiré seulement si la meilleure correspondance coranique s’améliore nettement ;
- conserver `rawTranscript`, `removedTranscriptTail` et les métadonnées `trim` pour audit ;
- le mode navigateur utilise le même index coranique local pour classer les résultats ;
- l’analyse de fichier audio doit rester désactivée en mode navigateur natif.
