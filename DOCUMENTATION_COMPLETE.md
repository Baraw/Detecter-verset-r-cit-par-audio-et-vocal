# Quran Audio Aligner — documentation complète

**Version documentaire : 0.2.4**  
**Application :** détection locale et horodatage de versets coraniques dans un fichier audio.  
**Principe de confidentialité :** le fichier audio reste sur l’appareil, sauf si un intégrateur modifie volontairement cette architecture.

---

## 1. Ce que contient le projet

Le dépôt fournit quatre manières d’utiliser le moteur :

1. **Application web autonome** : page prête à utiliser, avec upload, options, lecteur et export JSON.
2. **SDK JavaScript navigateur** : intégration sans interface imposée dans un site existant.
3. **Web Component** : composant `<quran-audio-aligner>` intégrable dans une page HTML.
4. **API locale** : service Node.js accessible uniquement sur `127.0.0.1` par défaut.

Le moteur, les contrats JSON et les règles séquentielles sont partagés entre ces méthodes.

Ne font pas partie du projet :

- iframe hébergée ;
- API distante publique ;
- transfert obligatoire des audios vers un serveur.

---

## 2. Prérequis

- Node.js **20.11 ou supérieur** ;
- npm ;
- espace disque suffisant pour les modèles ;
- connexion Internet au premier build pour récupérer les modèles manquants ;
- FFmpeg installé sur la machine uniquement pour certains usages de l’API locale.

Vérification :

```powershell
node --version
npm --version
```

Installation :

```powershell
npm ci
```

En cas de problème de registre npm :

```powershell
npm config set registry https://registry.npmjs.org/
npm cache verify
npm ci --foreground-scripts --loglevel verbose
```

---

## 3. Modèles téléchargés automatiquement

La commande `npm run build` vérifie et installe automatiquement :

### Moteur principal

- Tilawa FastConformer ONNX ;
- vocabulaire ;
- tokens CTC du Coran ;
- texte coranique local.

### Ressources facultatives

- `obadx/recitation-segmenter-v2` ;
- `tarteel-ai/whisper-base-ar-quran`.

Les dépôts Hugging Face sont interrogés au moment du téléchargement. Le script enregistre la révision exacte obtenue dans `.complete.json`, reprend les fichiers `.part` interrompus et ne retélécharge pas les fichiers déjà présents.

Emplacements canoniques :

```text
models/optional/recitation-segmenter-v2/
models/optional/whisper-quran-base/
```

Copies préparées pour les applications :

```text
apps/standalone/public/models/optional/
apps/local-api/models/optional/
```

Pour forcer un nouveau téléchargement :

```powershell
$env:QAA_FORCE_OPTIONAL_MODELS="1"
npm run assets:optional-models
```

Pour ignorer volontairement les modèles optionnels :

```powershell
$env:QAA_SKIP_OPTIONAL_MODELS="1"
npm run build
```

> Les fichiers téléchargés rendent les modèles disponibles au projet. Leur utilisation effective dépend du moteur choisi et de l’adaptateur correspondant. Le FastConformer Tilawa reste le moteur principal du navigateur.

Commandes ciblées :

```powershell
npm run assets:model
npm run assets:optional-models
npm run assets:runtime
npm run assets
```

---

## 4. Build complet et vérification

```powershell
npm run build
npm test
npm run typecheck
npm run verify:deployment
```

`npm run build` effectue dans l’ordre :

1. nettoyage des anciens fichiers générés ;
2. vérification de l’arbre source ;
3. copie des runtimes ONNX et FFmpeg ;
4. téléchargement du modèle principal s’il est absent ;
5. téléchargement des deux modèles optionnels s’ils sont absents ;
6. compilation des packages partagés ;
7. compilation du moteur ;
8. compilation du SDK navigateur ;
9. compilation du Web Component ;
10. compilation du client de l’API locale ;
11. compilation de l’application autonome ;
12. compilation de l’API locale.

---

# MÉTHODE 1 — Application web autonome

## 5. Développement local

```powershell
npm run dev
```

Ouvrir l’URL indiquée par Vite, généralement :

```text
http://localhost:5173/
```

## 6. Utilisation de l’interface

1. Cliquer sur la zone colorée **« Cliquez ici pour ajouter votre fichier audio »**, ou y déposer un fichier.
2. Formats acceptés : MP3, WAV, M4A, OGG, WebM, Opus et AAC.
3. Limites par défaut : 35 Mo et 15 minutes.
4. Le nom, la taille, la durée et le type du fichier s’affichent dans la zone.
5. Un snackbar BeerCSS confirme que le fichier est prêt.
6. Le bouton **Analyser** reste désactivé tant qu’aucun fichier valide n’a été sélectionné.
7. Le bouton **Annuler** n’est actif que pendant une analyse.
8. Le mode **Simple** contient les réglages essentiels.
9. Le mode **Avancé** affiche les moteurs, seuils, détails déroulants, journal, chronologie et JSON.

## 7. Build de production

```powershell
npm run build
```

Le dossier à publier est exclusivement :

```text
apps/standalone/dist/
```

La page de départ est :

```text
apps/standalone/dist/index.html
```

Ne pas publier `apps/standalone/index.html`, car il s’agit du fichier source Vite.

## 8. Déploiement sur hébergement web

Copier **tout le contenu** de :

```text
apps/standalone/dist/
```

vers, par exemple :

```text
public_html/quran-aligner/
```

L’arborescence distante doit conserver :

```text
quran-aligner/
├── index.html
├── assets/
├── models/
│   ├── fastconformer_full_mixed.onnx
│   └── optional/
├── ort/
└── ffmpeg/
```

Ouvrir ensuite :

```text
https://votre-site.example/quran-aligner/
```

ou :

```text
https://votre-site.example/quran-aligner/index.html
```

Ne pas ouvrir la page par double-clic avec une URL `file:///` : les Workers et WASM nécessitent HTTP ou HTTPS.

## 9. Configuration Apache `.htaccess`

Créer un `.htaccess` dans le dossier publié :

```apache
<IfModule mod_headers.c>
  Header always set Cross-Origin-Opener-Policy "same-origin"
  Header always set Cross-Origin-Embedder-Policy "require-corp"
  Header always set Cross-Origin-Resource-Policy "same-origin"
</IfModule>

<IfModule mod_mime.c>
  AddType application/wasm .wasm
  AddType application/octet-stream .onnx .safetensors
  AddType text/javascript .mjs
  AddType application/json .json
</IfModule>
```

Ces en-têtes permettent notamment le WASM multithread. En leur absence, le moteur doit utiliser un repli moins performant.

---

# MÉTHODE 2 — SDK JavaScript navigateur

## 10. Fichiers à déployer

Build :

```powershell
npm run build -w @quran-aligner/browser
```

Sortie :

```text
packages/browser/dist/
```

Conserver l’intégralité du dossier, notamment les chunks du Worker sous `assets/`.

Le site intégrateur doit aussi héberger :

```text
/models/
/ort/
/ffmpeg/
```

Les ressources déjà préparées dans l’application standalone peuvent servir de référence.

## 11. Exemple SDK

```html
<input id="audio" type="file" accept="audio/*">
<button id="analyze">Analyser</button>
<pre id="output"></pre>

<script type="module">
  import { QuranAligner } from "/quran-sdk/index.js";

  const aligner = await QuranAligner.create({
    modelBaseUrl: "/quran-assets/models/",
    runtimeBaseUrl: "/quran-assets/ort/",
    ffmpegBaseUrl: "/quran-assets/ffmpeg/",
    backend: "auto",
    limits: {
      maxDurationSeconds: 15 * 60,
      maxFileSizeBytes: 35 * 1024 * 1024
    }
  });

  aligner.on("progress", (event) => {
    console.log(event.phase, event.percent, event.message);
  });

  document.querySelector("#analyze").addEventListener("click", async () => {
    const file = document.querySelector("#audio").files[0];
    const result = await aligner.analyze(file, {
      searchMode: "automatic",
      precision: "balanced",
      inference: { enabled: true },
      sequence: { strategy: "continuous" }
    });

    document.querySelector("#output").textContent = JSON.stringify(result, null, 2);
  });
</script>
```

## 12. Synchroniser un lecteur existant

```js
function findSegmentAtTime(segments, time) {
  return segments.find((segment) => time >= segment.start && time < segment.end);
}

audio.addEventListener("timeupdate", () => {
  const segment = findSegmentAtTime(result.segments, audio.currentTime);
  if (!segment) return;

  if (segment.type === "ayah") {
    highlightVerse(segment.surah, segment.ayah);
  } else if (segment.type === "ayah-group") {
    highlightVerses(segment.ayahs);
  }
});
```

## 13. Annulation et nettoyage

```js
aligner.cancel();
await aligner.dispose();
```

---

# MÉTHODE 3 — Web Component

## 14. Build et fichiers

```powershell
npm run build -w @quran-aligner/web-component
```

Publier tout :

```text
packages/web-component/dist/
```

avec son dossier `assets/`, puis les ressources `models`, `ort` et `ffmpeg`.

## 15. Intégration HTML

```html
<script type="module" src="/quran-component/index.js"></script>

<quran-audio-aligner
  display-mode="advanced"
  language="fr"
  search-mode="automatic"
  precision="balanced"
  max-duration-seconds="900"
  max-file-size-bytes="36700160"
  model-base-url="/quran-assets/models/"
  runtime-base-url="/quran-assets/ort/"
  ffmpeg-base-url="/quran-assets/ffmpeg/">
</quran-audio-aligner>
```

## 16. Récupérer le résultat

```js
const component = document.querySelector("quran-audio-aligner");

component.addEventListener("quran-alignment-complete", (event) => {
  const result = event.detail;
  console.log(result.segments);
});

component.addEventListener("quran-alignment-progress", (event) => {
  console.log(event.detail);
});

component.addEventListener("quran-alignment-error", (event) => {
  console.error(event.detail);
});
```

Modes d’affichage :

```text
simple
advanced
headless
```

Le Web Component utilise un Shadow DOM afin de limiter les conflits CSS avec le site hôte.

---

# MÉTHODE 4 — API locale

## 17. Principe

L’API locale lance le calcul sur l’ordinateur de l’utilisateur et écoute par défaut :

```text
http://127.0.0.1:17863
```

Elle ne doit pas écouter sur `0.0.0.0` sauf décision explicite de l’administrateur.

## 18. Démarrage en développement

```powershell
npm run dev:api
```

Après build :

```powershell
node apps/local-api/dist/server.js
```

## 19. Endpoints

```text
GET    /v1/health
GET    /v1/config
GET    /v1/models
POST   /v1/analyze
GET    /v1/jobs/{jobId}
DELETE /v1/jobs/{jobId}
```

## 20. Appel JavaScript direct

```js
const form = new FormData();
form.append("audio", file);
form.append("options", JSON.stringify({
  searchMode: "automatic",
  precision: "precise",
  sequence: { strategy: "salah" }
}));

const response = await fetch("http://127.0.0.1:17863/v1/analyze", {
  method: "POST",
  body: form
});

const result = await response.json();
```

## 21. Client JavaScript de l’API locale

Build :

```powershell
npm run build -w @quran-aligner/local-client
```

Exemple :

```js
import { QuranAlignerLocalClient } from "/quran-local-client/index.js";

const client = new QuranAlignerLocalClient({
  endpoint: "http://127.0.0.1:17863"
});

const health = await client.health();
const result = await client.analyze(file, {
  searchMode: "restricted-surahs",
  surahs: [1, 6]
});
```

## 22. CORS et sécurité

Configurer dans `.env` ou selon la configuration de l’application :

- origines autorisées ;
- port ;
- jeton local éventuel ;
- limites de taille et de durée ;
- dossier temporaire ;
- suppression des fichiers après traitement.

Ne jamais exposer l’API locale directement sur Internet.

---

## 23. Structure essentielle du dépôt

```text
packages/shared/       contrats, types, valeurs par défaut, erreurs
packages/core/         logique audio, chronologie, déduction, alignement
packages/browser/      SDK, décodage, Worker, ONNX Runtime Web
packages/web-component composant réutilisable
packages/local-client/ client HTTP localhost
apps/standalone/       application BeerCSS prête à publier
apps/local-api/        serveur local Node.js
models/                manifestes et modèles
scripts/               téléchargement, copie, vérification et packaging
docs/                  documentation spécialisée
skills/                consignes de travail destinées aux IA
```

Pour le détail fonction par fonction, consulter `ARCHITECTURE_AI_GUIDE.md`.

---

## 24. Diagnostic

### Le modèle est indiqué absent

```powershell
npm run assets
```

### Le build tente un téléchargement très long

C’est normal au premier build : Whisper Quran et les autres modèles peuvent être volumineux. Les téléchargements suivants sont ignorés si les fichiers et `.complete.json` existent.

### Reprendre un téléchargement

Relancer simplement :

```powershell
npm run assets:optional-models
```

Les fichiers `.part` sont repris lorsque le serveur accepte les requêtes `Range`.

### Ignorer temporairement les modèles optionnels

```powershell
$env:QAA_SKIP_OPTIONAL_MODELS="1"
npm run build
```

### Le navigateur est lent

Vérifier :

- HTTPS ;
- COOP/COEP ;
- disponibilité WebGPU ;
- profil `balanced` ;
- suppression adaptative des silences ;
- absence d’autres applications GPU intensives.

### L’application ne démarre pas avec un double-clic

Utiliser Vite ou un serveur HTTP :

```powershell
npm run dev
```

ou publier `apps/standalone/dist/`.

---

## 25. Confidentialité

- aucun audio n’est envoyé par le moteur navigateur ;
- aucune télémétrie n’est activée par défaut ;
- Quran.com est facultatif et ne reçoit que les références demandées pour l’affichage ;
- l’API locale reçoit le fichier uniquement sur `127.0.0.1` ;
- les intégrateurs doivent conserver ces garanties lorsqu’ils modifient le projet.

---

## 26. Documentation associée

- `README.md` : démarrage rapide ;
- `CAHIER_DES_CHARGES.md` : décisions fonctionnelles et techniques ;
- `ARCHITECTURE_AI_GUIDE.md` : carte complète du code ;
- `DOCUMENTATION_COMPLETE.md` : utilisation et déploiement selon chaque méthode ;
- `MODEL_LICENSES.md` : modèles et licences ;
- `DATA_SOURCES.md` : provenances des données ;
- `VALIDATION_REPORT.md` : état des validations ;
- `skills/quran-audio-aligner/SKILL.md` : procédure de travail pour une IA.

---

# MÉTHODE 5 — Benchmark avancé et historique

## Benchmark sur un seul audio

Le mode **Avancé** propose le bouton **Lancer tous les profils**. Il exécute séquentiellement huit configurations représentatives. Les analyses ne sont pas lancées en parallèle, car elles partageraient le même GPU et pourraient dégrader les performances ou provoquer un dépassement mémoire.

Le tableau final est trié du meilleur au moins bon selon un score heuristique. Il affiche la couverture, la confiance, les versets détectés ou déduits, les sauts suspects, le temps de calcul et le facteur par rapport au temps réel.

Chaque ligne contient un bloc BeerCSS déroulant **Détails** avec :

- description du profil ;
- paramètres complets ;
- journal détaillé ;
- bouton pour restaurer la chronologie ;
- bouton d'export JSON.

Le classement n'est pas une vérité terrain. Il sert à choisir les réglages les plus prometteurs pour un audio donné.

## Historique

Le bouton **Historique** est disponible dans la toolbar. L'application conserve localement :

- date et heure ;
- nom, taille, type et durée du fichier ;
- paramètres ;
- chronologie complète ;
- journal détaillé ;
- résultats de benchmark et classement.

Les données sont stockées dans IndexedDB. Les fichiers audio ne sont pas enregistrés. Pour réécouter une ancienne chronologie, il faut resélectionner le même fichier audio.

L'historique conserve les 30 entrées les plus récentes et permet de revisualiser, exporter ou supprimer chaque entrée.

## Optimisation du lecteur synchronisé

`#activeVerse` n'est plus reconstruit à chaque événement `timeupdate`. La mise à jour n'a lieu que lorsque l'identifiant du segment actif change. Un numéro de version empêche également les réponses asynchrones anciennes de remplacer un verset plus récent.

## Message ONNX Runtime

L'avertissement indiquant que certaines opérations n'ont pas été affectées au fournisseur WebGPU est normal : ONNX Runtime garde volontairement certaines opérations de forme sur le CPU. La configuration de production masque désormais ce niveau de journal tout en laissant visibles les erreurs réelles.

Documentation technique complémentaire :

```text
docs/benchmark-history.md
```

# Mise à jour v0.2.2 — mode de continuité stricte

Les modes `continuous` et `salah` utilisent maintenant un verrou de sourate par épisode. Aucun réglage supplémentaire n'est requis : `strictSurahLock` est activé par défaut.

Dans le tableau avancé et le JSON :

- `episodeId` indique l'épisode de récitation ;
- `lockedSurah` indique la sourate retenue ;
- `continuous-surah-unresolved` signifie qu'une portion n'a pas été identifiée, mais que le moteur a volontairement refusé un candidat d'une autre sourate ;
- `possibleAyahs` donne les versets voisins à réexaminer ;
- `rawPrediction` conserve la prédiction acoustique rejetée.

Pour une compilation de récitations volontairement non séquentielle, choisir :

```ts
sequence: { strategy: "free" }
```

Ce profil est le seul qui autorise les changements sans rupture.

Voir `docs/strict-surah-lock.md` pour le fonctionnement détaillé.

# Mise à jour v0.2.3 — benchmark sélectionnable

Dans le mode **Avancé**, deux familles peuvent être sélectionnées :

- **Profils d'usage** : cinq profils finaux, activés par défaut ;
- **Comparer les modules et composants** : tests facultatifs, plus longs, qui modifient un seul composant à la fois.

Le profil quotidien recommandé et les réglages par défaut sont **Équilibré — continu**.

Les composants optionnels externes sont décochés par défaut. Les cocher n'a de sens que lorsque leurs adaptateurs sont réellement reliés au moteur ; un simple téléchargement de fichiers de modèle ne suffit pas.

Le bouton **Copier pour analyse**, situé au-dessus du tableau, produit un rapport structuré comprenant classement, paramètres et compteurs internes. Il est prévu pour être collé directement dans une conversation.

Les détails de chaque ligne affichent notamment : fenêtres, inférences ONNX, régions réanalysées, recherches locales/globales, couverture avant/après secours, alignements CTC, changements de sourate bloqués, mémoire disponible et temps par composant.


---

## 18. Faster-Whisper Quran dans l’API locale — v0.2.4

Le moteur facultatif est exécuté par un Worker Python persistant. Il utilise `tarteel-ai/whisper-base-ar-quran` converti en CTranslate2.

Configuration de l’analyse longue :

```text
CPU : int8
CUDA : float16
CUDA quantifié facultatif : int8_float16
VAD : activé
Faster-Whisper : désactivé par défaut dans l’analyse longue
```

Configuration de la recherche vocale courte :

```text
Silences de début/fin : coupés par défaut
Arrêt automatique après silence : activé
Beam : 1
Timestamps par mot : désactivés
Mode détaillé beam/timestamps : facultatif
```

Il n’analyse pas tout le fichier. Il reçoit uniquement :

- les zones inconnues après le secours Tilawa ;
- les segments déduits ;
- les segments de confiance moyenne ;
- les segments dont la marge entre candidats est faible.

Pour chaque région, la comparaison textuelle est restreinte aux références locales de la sourate verrouillée. L’objectif est de compléter la chronologie sans réintroduire des changements de sourate incohérents.

Installation, variables et diagnostic : [`docs/faster-whisper.md`](docs/faster-whisper.md).

## 19. Recherche vocale courte

L’application autonome contient un onglet indépendant de l’analyse MP3 longue. Il permet :

- de comparer Faster-Whisper Quran avec la reconnaissance native du navigateur en `ar-SA` ;
- l’enregistrement au microphone ;
- le choix d’un petit fichier pour Faster-Whisper ;
- l’arrêt automatique après environ 1,1 seconde de silence ;
- la découpe du silence initial et final avant Faster-Whisper ;
- la transcription arabe ;
- la suppression contrôlée d’un court suffixe halluciné lorsque celui-ci dégrade la correspondance coranique ;
- la recherche globale ou restreinte à certaines sourates ;
- l’affichage des meilleurs versets et de la position du fragment ;
- les timestamps par mot en mode détaillé ;
- l’export visuel du JSON de test.

Route :

```text
POST http://127.0.0.1:17863/v1/voice-search
```

SDK :

```ts
const client = new QuranAlignerLocalClient({
  endpoint: "http://127.0.0.1:17863"
});

const result = await client.voiceSearch(audio, {
  resultCount: 8,
  maxDurationSeconds: 15,
  fastMode: true,
  trimBoundarySilence: true,
  filterHallucinatedTail: true
});
```

Guide complet : [`docs/voice-search.md`](docs/voice-search.md).

## 20. Build automatique de Faster-Whisper

`npm run build` exécute désormais :

```text
assets:runtime
→ assets:model
→ assets:optional-models
→ assets:faster-whisper
→ compilation des workspaces
```

La première exécution peut être longue et utiliser plusieurs gigaoctets temporaires à cause du modèle source, de PyTorch et de la conversion. L’environnement de conversion est supprimé après réussite.

Variables de contrôle :

```text
QAA_SKIP_FASTER_WHISPER=1
QAA_SKIP_OPTIONAL_MODELS=1
QAA_FORCE_FASTER_WHISPER=1
QAA_FORCE_OPTIONAL_MODELS=1
QAA_KEEP_CONVERSION_ENV=1
```

## 21. Whisper Medium

Whisper Medium peut être converti et branché à la même passerelle CTranslate2. Il n’est pas téléchargé automatiquement et ne constitue pas le défaut.

Il peut améliorer certains cas acoustiques difficiles, mais il est beaucoup plus lourd, plus lent et n’est pas nécessairement spécialisé sur le Coran. Il doit être évalué dans un benchmark contrôlé avant toute activation générale.


# Lancement local automatique et FFmpeg — v0.2.5

Sous Windows, le fichier `LANCER_QURAN_AUDIO_ALIGNER.cmd` devient le point d’entrée recommandé. Il vérifie Node.js et les dépendances, compare l’empreinte des sources à `.qaa/build-state.json`, lance un build uniquement lorsque nécessaire, démarre `@quran-aligner/local-api` et `@quran-aligner/standalone`, attend les routes de santé et ouvre la page.

Le build exécute `npm run assets:ffmpeg`. Ce script télécharge un binaire statique FFmpeg 6.1.1 adapté à la plateforme dans `apps/local-api/bin/`. La résolution de l’API suit cet ordre : `QAA_FFMPEG_PATH`, binaire local du projet, commande système `ffmpeg`.

Commandes utiles :

```powershell
npm run assets:ffmpeg
npm run launch
$env:QAA_FORCE_LOCAL_FFMPEG="1"; npm run assets:ffmpeg
$env:QAA_SKIP_LOCAL_FFMPEG="1"; npm run build
```

La documentation détaillée se trouve dans `docs/windows-launcher.md`.


### Repli CUDA sûr — v0.2.7

Faster-Whisper fonctionne désormais en CPU INT8 par défaut. Les modes `auto` et `cuda` vérifient les bibliothèques CUDA avant utilisation et reviennent automatiquement au CPU si `cublas64_12.dll`, cuDNN ou une autre dépendance GPU ne peut pas être chargée. Le même repli est effectué si l’erreur apparaît seulement lors de la première inférence.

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

