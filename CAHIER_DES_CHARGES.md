# Cahier des charges technique — Quran Audio Aligner

**Version :** 0.1.9  
**Statut :** Spécification consolidée après retour sur un enregistrement réel de ṣalāh  
**Date :** 21 juillet 2026  
**Nature du projet :** moteur réutilisable de détection et d’horodatage de versets coraniques dans un fichier audio, fonctionnant principalement en local dans le navigateur.

---

## 1. Vision du projet

Le projet doit permettre à un utilisateur de sélectionner un fichier audio contenant une récitation coranique, puis d’obtenir automatiquement une chronologie indiquant quels versets sont récités et à quels intervalles.

Le résultat doit être indépendant de toute interface ou de tout lecteur particulier. Il pourra être :

- exploité par un site web existant ;
- intégré au moyen d’un SDK JavaScript ;
- utilisé au moyen d’un Web Component prêt à l’emploi ;
- consulté dans une application HTML autonome incluse dans le projet ;
- produit par une API locale installable sur l’ordinateur.

Le traitement principal doit être réalisé sur l’appareil de l’utilisateur. L’audio ne doit pas être transmis à un serveur distant.

### 1.1. Exemple de résultat attendu

```json
{
  "schemaVersion": "1.0.0",
  "segments": [
    {
      "id": "seg_0001",
      "type": "ayah",
      "surah": 1,
      "ayah": 1,
      "start": 12.42,
      "end": 18.73,
      "confidence": 0.96,
      "source": "detected"
    },
    {
      "id": "seg_0002",
      "type": "ayah-group",
      "ayahs": [
        { "surah": 1, "ayah": 2 },
        { "surah": 1, "ayah": 3 }
      ],
      "start": 18.73,
      "end": 29.15,
      "confidence": 0.82,
      "source": "detected"
    }
  ]
}
```

Le site intégrateur pourra ensuite utiliser les intervalles pour appeler sa propre fonction de surlignage.

---

## 2. Périmètre retenu

Le projet comprendra cinq produits ou couches.

1. **Moteur central**
   - reconnaissance ;
   - mise en correspondance avec le Coran ;
   - alignement temporel ;
   - génération du résultat normalisé.

2. **SDK JavaScript pour navigateur**
   - décodage audio ;
   - rééchantillonnage ;
   - gestion du modèle ;
   - Web Worker ;
   - cache local ;
   - API publique simple.

3. **Application HTML autonome**
   - modes simple et avancé ;
   - sélection du fichier ;
   - réglages ;
   - tableau des résultats ;
   - export JSON ;
   - lecteur de démonstration facultatif.

4. **Web Component**
   - composant visuel intégrable dans différents sites ;
   - interface complète ou pilotable depuis le site hôte ;
   - événements JavaScript normalisés.

5. **API locale installable**
   - service accessible uniquement sur `127.0.0.1` ;
   - utilisation par un site ou une application locale ;
   - même contrat d’entrée et de sortie que le SDK navigateur.

### 2.1. Éléments totalement exclus

Les éléments suivants sont exclus du projet :

- intégration par iframe ;
- API distante hébergée ;
- traitement IA sur un serveur public ;
- envoi automatique des fichiers audio vers un serveur ;
- stockage distant des récitations ;
- dépendance obligatoire à un compte utilisateur.

---

## 3. Principe d’architecture

```text
                        ┌───────────────────────────┐
                        │ quran-aligner-core        │
                        │                           │
                        │ Audio normalisé           │
                        │ → versets horodatés       │
                        └─────────────┬─────────────┘
                                      │
             ┌────────────────────────┼─────────────────────────┐
             │                        │                         │
             ▼                        ▼                         ▼
     SDK navigateur          Web Component / HTML        API locale
     Web Worker + ONNX       autonome BeerCSS            localhost
```

Le moteur central ne doit dépendre :

- ni du lecteur du site intégrateur ;
- ni de BeerCSS ;
- ni de Quran.com ;
- ni d’un framework comme React, Vue ou Angular ;
- ni de l’interface de démonstration.

L’application HTML, le Web Component et l’API locale ne sont que des adaptateurs autour du même contrat.

---

## 4. Technologies principales retenues

### 4.1. Langage

- TypeScript avec mode strict ;
- JavaScript ESM généré pour la distribution ;
- aucune dépendance à un framework d’interface dans le cœur.

### 4.2. Inférence

- modèle initial : FastConformer CTC spécialisé dans la récitation coranique, basé sur les travaux du projet Tilawa ;
- format : ONNX ;
- moteur navigateur : ONNX Runtime Web ;
- ordre de préférence :
  1. WebGPU ;
  2. WebAssembly multithread ;
  3. WebAssembly simple.

Le modèle doit être chargé dans un Web Worker afin de ne pas bloquer l’interface.

### 4.3. Interface

- BeerCSS dans sa version stable la plus récente au moment de la compilation ;
- Material Design 3 ;
- pas de feuille CSS applicative lourde ;
- seuls quelques ajustements minimaux sont autorisés lorsque BeerCSS ne couvre pas un besoin fonctionnel précis ;
- thème clair et sombre pris en charge.

### 4.4. Données coraniques

Le moteur doit embarquer localement les données nécessaires à la reconnaissance :

- numéros de sourates ;
- numéros de versets ;
- ordre canonique ;
- texte arabe normalisé adapté au modèle ;
- tokens CTC ou données pré-calculées ;
- noms de sourates traduits pour l’interface.

L’API Quran.com ne doit pas être nécessaire au fonctionnement du moteur.

Elle pourra seulement être utilisée dans la démonstration avancée pour récupérer un texte d’affichage, sous réserve de respecter les modalités d’accès et d’authentification de l’API au moment de l’implémentation. Un jeu de texte coranique local doit rester disponible comme solution fiable et hors ligne.

---

## 5. Formats audio acceptés

La première version doit accepter :

- MP3 ;
- WAV ;
- M4A ;
- OGG ;
- WebM ;
- Opus.

Les extensions ne doivent pas être le seul critère. Le type MIME et la capacité réelle de décodage doivent être vérifiés.

### 5.1. Pipeline audio interne

Tout audio accepté doit être converti vers :

```text
PCM Float32
mono
16 000 Hz
```

### 5.2. Décodage

Ordre recommandé :

1. décodage natif via Web Audio API ;
2. secours facultatif par décodeur WASM ou FFmpeg WASM lorsque le navigateur ne sait pas décoder le conteneur ;
3. message d’erreur explicite si le codec n’est pas pris en charge sur l’appareil.

`Opus` peut se trouver principalement dans un conteneur OGG ou WebM. L’interface peut afficher « Opus » comme format accepté, mais le moteur doit détecter le conteneur réel.

---

## 6. Limites configurables

Toutes les limites doivent être regroupées dans une configuration centrale et ne jamais être codées en dur dans l’interface.

### 6.1. Valeurs par défaut

```ts
const DEFAULT_LIMITS = {
  maxDurationSeconds: 15 * 60,
  maxFileSizeBytes: 35 * 1024 * 1024
};
```

Donc :

- durée maximale par défaut : **15 minutes** ;
- taille maximale par défaut : **35 Mo**.

### 6.2. Modification

Ces valeurs doivent pouvoir être modifiées :

- lors de la compilation ;
- au démarrage du SDK ;
- par attribut du Web Component ;
- dans le fichier de configuration de l’application autonome ;
- dans la configuration de l’API locale.

Exemple :

```ts
const aligner = await QuranAligner.create({
  limits: {
    maxDurationSeconds: 30 * 60,
    maxFileSizeBytes: 100 * 1024 * 1024
  }
});
```

Les deux limites doivent être contrôlées. Un fichier très compressé peut être léger mais trop long, tandis qu’un WAV court peut être lourd.

---

## 7. Contenu audio à gérer

Le moteur doit être conçu pour des enregistrements pouvant contenir :

- récitation coranique ;
- silences ;
- pauses longues ;
- répétitions de versets ;
- retours vers des versets antérieurs ;
- erreurs occasionnelles de récitation ;
- hésitations ;
- phrases d’invocation ou d’évocation ;
- éléments habituels de la prière ;
- plusieurs récitations de la Fātiḥah ;
- plusieurs sourates ;
- portions seulement de certaines sourates ;
- changement de sourate sans annonce ;
- versets récités très liés les uns aux autres ;
- frontières de versets difficiles à distinguer.

### 7.1. Expressions non coraniques et segments spéciaux

Le moteur doit pouvoir identifier ou au minimum isoler les éléments suivants :

- istiʿādhah ;
- basmalah hors contexte de la sourate al-Fātiḥah ;
- `اللَّهُ أَكْبَرُ` ;
- `آمِين` ;
- salām final ;
- formules de dhikr connues de la ṣalāh ;
- invocations ou parole non reconnue.

Le moteur ne doit pas forcer ces expressions à correspondre à un verset.

Types de segments prévus :

```ts
type SpecialLabel =
  | "istiadhah"
  | "basmala"
  | "takbir"
  | "amin"
  | "salam"
  | "dhikr"
  | "dua"
  | "speech"
  | "silence"
  | "unknown";
```

Tous les labels n’ont pas besoin d’être reconnus dès le premier prototype. Le schéma les réserve dès maintenant.

---

## 8. Modes d’analyse

### 8.1. Mode automatique

Le moteur cherche dans tout le Coran.

```ts
{
  searchMode: "automatic"
}
```

### 8.2. Sourate unique

Le fichier contient une seule sourate, entière ou partielle.

```ts
{
  searchMode: "single-surah",
  surah: 36
}
```

### 8.3. Sourates autorisées

Le moteur cherche uniquement parmi une liste.

```ts
{
  searchMode: "restricted-surahs",
  surahs: [1, 36, 55, 67]
}
```

### 8.4. Séquence attendue

Les sourates sont probablement récitées dans l’ordre fourni.

```ts
{
  searchMode: "known-sequence",
  surahs: [1, 112, 113, 114]
}
```

### 8.5. Intervalles attendus par sourate

L’utilisateur doit pouvoir préciser un ou plusieurs intervalles probables :

```ts
{
  searchMode: "restricted-ranges",
  ranges: [
    { surah: 2, fromAyah: 255, toAyah: 257 },
    { surah: 36, fromAyah: 1, toAyah: 12 },
    { surah: 67, fromAyah: 1, toAyah: 5 }
  ]
}
```

Cette contrainte doit :

- réduire l’espace de recherche ;
- accélérer le traitement ;
- améliorer le classement des candidats ;
- rester facultative ;
- ne pas empêcher de signaler qu’un passage détecté semble se trouver hors de la plage attendue.

### 8.6. Nombre attendu de sourates

Le nombre de sourates peut être fourni comme indice secondaire :

```ts
{
  expectedSurahCount: 3
}
```

Il ne doit jamais remplacer les listes ou plages de recherche.

---

## 9. Répétitions et retours en arrière

### 9.1. Répétitions

Choix retenu : **option B, fusion des répétitions dans la sortie simplifiée**.

Exemple :

```text
36:2 récité de 05.20 à 08.40
36:2 répété de 08.40 à 11.30
```

Sortie simplifiée :

```json
{
  "type": "ayah",
  "surah": 36,
  "ayah": 2,
  "start": 5.2,
  "end": 11.3,
  "repeatCount": 2
}
```

Le résultat détaillé doit néanmoins conserver les occurrences internes afin de ne pas perdre l’information :

```json
{
  "occurrences": [
    { "start": 5.2, "end": 8.4 },
    { "start": 8.4, "end": 11.3 }
  ]
}
```

Configuration :

```ts
repetitionMode: "merge"
```

Valeurs réservées :

```ts
type RepetitionMode = "merge" | "preserve" | "first-only";
```

### 9.2. Retours en arrière

Ils sont autorisés, même s’ils devraient être rares.

```ts
allowBacktracking: true
```

Le moteur doit les pénaliser dans le classement sans les interdire.

---

## 10. Versets liés et intervalles partagés

Certaines récitations ne présentent pas une frontière acoustique suffisamment nette entre deux versets. Il faut éviter de créer de faux timestamps trop précis.

### 10.1. Solution retenue

Le schéma doit accepter un segment de type `ayah-group`.

```json
{
  "id": "seg_0012",
  "type": "ayah-group",
  "ayahs": [
    { "surah": 36, "ayah": 4 },
    { "surah": 36, "ayah": 5 },
    { "surah": 36, "ayah": 6 }
  ],
  "start": 42.18,
  "end": 57.62,
  "confidence": 0.79,
  "boundaryStatus": "shared"
}
```

Cette représentation est préférable à trois lignes contradictoires ayant exactement le même intervalle.

### 10.2. Vue aplatie facultative

Pour les intégrateurs qui exigent une ligne par verset, le SDK proposera une vue dérivée :

```json
[
  {
    "surah": 36,
    "ayah": 4,
    "start": 42.18,
    "end": 57.62,
    "sharedIntervalGroupId": "seg_0012"
  },
  {
    "surah": 36,
    "ayah": 5,
    "start": 42.18,
    "end": 57.62,
    "sharedIntervalGroupId": "seg_0012"
  }
]
```

La source canonique reste toutefois le segment groupé.

### 10.3. Taille maximale du groupe

Par défaut :

```ts
maxAyahsPerSharedInterval: 4
```

Cette valeur doit être configurable.

---

## 11. Déduction de versets manquants

Le moteur peut tenter de compléter un passage par continuité, mais il ne doit jamais présenter une déduction comme une détection directe.

### 11.1. Exemple

Résultats observés :

```text
36:4 — confiance élevée
segment incertain
36:6 — confiance élevée
```

Le moteur peut proposer :

```json
{
  "type": "ayah",
  "surah": 36,
  "ayah": 5,
  "start": 28.45,
  "end": 34.10,
  "confidence": 0.74,
  "source": "inferred",
  "inference": {
    "reason": "sequential-gap",
    "previous": "36:4",
    "next": "36:6"
  }
}
```

### 11.2. Conditions minimales

Une déduction séquentielle est permise seulement si :

- le verset précédent et le suivant appartiennent à la même sourate ;
- il existe une rupture exacte et courte dans l’ordre ;
- les segments encadrants dépassent un seuil configurable ;
- aucune autre détection forte ne concurrence l’hypothèse ;
- la durée disponible est cohérente ;
- le passage n’est pas principalement du silence ;
- le mode d’analyse autorise l’ordre séquentiel.

### 11.3. Limites

Par défaut :

```ts
const DEFAULT_INFERENCE = {
  enabled: true,
  maxMissingAyahs: 2,
  minimumNeighborConfidence: 0.85,
  minimumInferredConfidence: 0.65
};
```

Une déduction de plus de deux versets consécutifs ne doit pas être faite automatiquement dans le MVP.

### 11.4. Sorties distinctes

Le résultat doit distinguer :

```ts
type SegmentSource =
  | "detected"
  | "inferred"
  | "manually-confirmed"
  | "manually-edited";
```

Le tableau avancé affichera clairement la provenance.

---

## 12. Confiance

### 12.1. Score

Chaque détection reçoit un score normalisé entre `0` et `1`.

```ts
confidence: number;
```

Ce score devra combiner, selon les possibilités du modèle :

- score CTC ;
- différence avec le deuxième candidat ;
- cohérence avec les segments voisins ;
- cohérence avec les sourates ou plages indiquées ;
- stabilité entre plusieurs fenêtres ;
- qualité de la frontière ;
- présence de parole non coranique.

### 12.2. Seuils configurables

Valeurs initiales :

```ts
const DEFAULT_CONFIDENCE_THRESHOLDS = {
  high: 0.85,
  medium: 0.65,
  minimumAccepted: 0.50,
  automaticInference: 0.65
};
```

Classification :

```ts
type ConfidenceLevel =
  | "high"
  | "medium"
  | "low"
  | "rejected";
```

Tous les seuils doivent pouvoir être modifiés dans le mode avancé et dans les options du SDK.

### 12.3. Candidats alternatifs

Un segment incertain pourra contenir :

```json
{
  "candidates": [
    { "surah": 36, "ayah": 5, "confidence": 0.58 },
    { "surah": 36, "ayah": 6, "confidence": 0.31 }
  ]
}
```

---

## 13. Précision temporelle

Trois profils sont définis :

```ts
type BoundaryPrecision = "fast" | "balanced" | "precise";
```

### 13.1. Fast

- analyse en une passe ou avec affinage minimal ;
- utile pour un aperçu.

### 13.2. Balanced

- valeur par défaut ;
- analyse globale ;
- affinage autour des transitions détectées ;
- compromis entre vitesse et précision.

### 13.3. Precise

- fenêtres plus fines ;
- plusieurs passes autour des frontières ;
- validation de stabilité ;
- calcul plus lent.

La première version fonctionnelle peut commencer avec `balanced`, tout en réservant les trois valeurs dans l’API.

---

## 14. Résultat JSON normalisé

### 14.1. Structure générale

```ts
interface AlignmentResult {
  schemaVersion: string;
  engineVersion: string;
  modelVersion: string;
  audio: AudioMetadata;
  options: ResolvedAnalyzeOptions;
  segments: AlignmentSegment[];
  summary: AlignmentSummary;
  warnings: AlignmentWarning[];
  processing: ProcessingMetadata;
}
```

### 14.2. Métadonnées audio

```ts
interface AudioMetadata {
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
  duration: number;
  originalSampleRate?: number;
  processingSampleRate: 16000;
  channels: 1;
  fingerprint?: string;
}
```

### 14.3. Types de segments

```ts
type AlignmentSegment =
  | AyahSegment
  | AyahGroupSegment
  | SpecialSegment
  | UnmatchedSegment;
```

### 14.4. Verset

```ts
interface AyahSegment {
  id: string;
  type: "ayah";
  surah: number;
  ayah: number;
  start: number;
  end: number;
  confidence: number;
  confidenceLevel: ConfidenceLevel;
  source: SegmentSource;
  repeatCount?: number;
  occurrences?: TimeInterval[];
  candidates?: AyahCandidate[];
  boundaryStatus: "exact" | "estimated" | "shared";
}
```

### 14.5. Groupe de versets

```ts
interface AyahGroupSegment {
  id: string;
  type: "ayah-group";
  ayahs: AyahReference[];
  start: number;
  end: number;
  confidence: number;
  confidenceLevel: ConfidenceLevel;
  source: SegmentSource;
  boundaryStatus: "shared";
}
```

### 14.6. Segment spécial

```ts
interface SpecialSegment {
  id: string;
  type: "special";
  label: SpecialLabel;
  start: number;
  end: number;
  confidence?: number;
  source: SegmentSource;
  surahContext?: number;
}
```

### 14.7. Segment non reconnu

```ts
interface UnmatchedSegment {
  id: string;
  type: "unmatched";
  start: number;
  end: number;
  reason:
    | "low-confidence"
    | "silence"
    | "non-quran-speech"
    | "conflicting-candidates"
    | "unsupported-content"
    | "unknown";
  candidates?: AyahCandidate[];
}
```

### 14.8. Règles temporelles

- unité : seconde ;
- nombres décimaux ;
- précision interne recommandée : milliseconde ;
- `start` inclusif ;
- `end` exclusif ;
- `end` doit être strictement supérieur à `start` ;
- ordre chronologique obligatoire ;
- pas de chevauchement entre segments canoniques, sauf information explicite ;
- les intervalles partagés doivent utiliser `ayah-group`.

---

## 15. API publique du SDK navigateur

### 15.1. Initialisation

```ts
import { QuranAligner } from "@quran-aligner/browser";

const aligner = await QuranAligner.create({
  modelBaseUrl: "/quran-aligner/models/",
  backend: "auto",
  limits: {
    maxDurationSeconds: 900,
    maxFileSizeBytes: 36700160
  }
});
```

### 15.2. Analyse

```ts
const result = await aligner.analyze(file, {
  searchMode: "restricted-ranges",
  ranges: [
    { surah: 1, fromAyah: 1, toAyah: 7 },
    { surah: 112, fromAyah: 1, toAyah: 4 }
  ],
  expectedSurahCount: 2,
  precision: "balanced",
  repetitionMode: "merge",
  allowBacktracking: true,
  inference: {
    enabled: true
  }
});
```

### 15.3. Progression

```ts
aligner.on("progress", event => {
  console.log(event.phase, event.percent);
});
```

Phases :

```ts
type ProcessingPhase =
  | "validating-file"
  | "loading-model"
  | "decoding-audio"
  | "resampling-audio"
  | "detecting-activity"
  | "recognition"
  | "matching"
  | "boundary-refinement"
  | "sequence-inference"
  | "finalizing"
  | "completed";
```

Événement :

```ts
interface ProgressEvent {
  phase: ProcessingPhase;
  percent: number;
  processedSeconds?: number;
  totalSeconds?: number;
  message?: string;
}
```

### 15.4. Contrôle

```ts
aligner.cancel();
await aligner.dispose();
```

### 15.5. Événements réservés

```text
ready
progress
provisional-segment
segment
warning
complete
cancelled
error
```

Le résultat final ne doit pas dépendre des événements provisoires.

---

## 16. Gestion et distribution du modèle

### 16.1. Deux méthodes autorisées

1. modèle hébergé par le site intégrateur ;
2. modèle récupéré depuis une URL fournie par le projet.

### 16.2. Manifeste

```json
{
  "id": "quran-fastconformer",
  "version": "0.1.0",
  "format": "onnx",
  "files": [
    {
      "name": "model.onnx",
      "size": 0,
      "sha256": "",
      "required": true
    },
    {
      "name": "vocab.json",
      "size": 0,
      "sha256": "",
      "required": true
    },
    {
      "name": "quran_ctc_tokens.json",
      "size": 0,
      "sha256": "",
      "required": true
    }
  ],
  "minimumEngineVersion": "0.1.0"
}
```

### 16.3. Téléchargement

Comme le poids du téléchargement n’est pas un obstacle majeur :

- privilégier la précision et la compatibilité plutôt qu’une quantification agressive ;
- afficher la taille avant le premier téléchargement ;
- afficher une progression réelle ;
- mettre le modèle en cache ;
- permettre une préinstallation ;
- vérifier l’intégrité des fichiers ;
- permettre de supprimer ou renouveler le cache.

### 16.4. Cache

- Cache Storage pour les fichiers du modèle ;
- IndexedDB pour les manifestes, préférences et résultats temporaires ;
- Service Worker dans l’application autonome ;
- aucune obligation de mode hors ligne dans le tout premier prototype, mais l’architecture doit le permettre.

---

## 17. Structure du dépôt

```text
quran-audio-aligner/
├── packages/
│   ├── shared/
│   │   ├── src/types/
│   │   ├── src/schemas/
│   │   ├── src/errors/
│   │   └── src/config/
│   │
│   ├── core/
│   │   ├── src/model/
│   │   ├── src/recognition/
│   │   ├── src/matching/
│   │   ├── src/alignment/
│   │   ├── src/inference/
│   │   └── src/postprocessing/
│   │
│   ├── browser/
│   │   ├── src/audio/
│   │   ├── src/worker/
│   │   ├── src/runtime/
│   │   ├── src/cache/
│   │   └── src/public-api/
│   │
│   ├── web-component/
│   │   ├── src/component/
│   │   ├── src/i18n/
│   │   └── src/public-api/
│   │
│   └── local-client/
│       └── src/
│
├── apps/
│   ├── standalone/
│   │   ├── src/simple/
│   │   ├── src/advanced/
│   │   ├── src/player/
│   │   └── public/
│   │
│   ├── demo-integration/
│   └── local-api/
│
├── models/
│   ├── manifests/
│   └── README.md
│
├── examples/
│   ├── vanilla-html/
│   ├── existing-player/
│   └── local-api/
│
├── docs/
│   ├── integration.md
│   ├── result-format.md
│   ├── model-hosting.md
│   └── privacy.md
│
├── LICENSE
├── THIRD_PARTY_NOTICES.md
├── MODEL_LICENSES.md
└── DATA_SOURCES.md
```

Les dossiers `iframe` et `remote-api` ne doivent pas exister.

---

## 18. Application HTML autonome

L’application autonome doit proposer deux modes.

### 18.1. Mode simple

Le mode simple présente uniquement :

- fichier audio ;
- mode de recherche ;
- sélection de sourate ou de sourates ;
- plages facultatives de versets ;
- bouton d’analyse ;
- progression ;
- résumé du résultat ;
- téléchargement JSON.

Les seuils et options techniques ne sont pas affichés par défaut.

### 18.2. Mode avancé

Le mode avancé ajoute :

- taille et durée du fichier ;
- backend détecté ;
- état du modèle ;
- précision choisie ;
- seuils de confiance modifiables ;
- activation ou désactivation de la déduction ;
- nombre maximal de versets déduits ;
- gestion des répétitions ;
- retours en arrière ;
- segments spéciaux ;
- liste des candidats alternatifs ;
- résultat JSON brut ;
- tableau détaillé ;
- outils de correction manuelle simples.

### 18.3. Tableau des résultats

Colonnes minimales :

| Colonne | Description |
|---|---|
| Index | ordre chronologique |
| Type | verset, groupe, spécial, non reconnu |
| Sourate | numéro et nom |
| Verset(s) | numéro unique ou plage |
| Début | temps formaté et secondes |
| Fin | temps formaté et secondes |
| Durée | intervalle calculé |
| Confiance | score et niveau |
| Source | détecté, déduit ou corrigé |
| Frontière | exacte, estimée ou partagée |
| Candidats | alternatives éventuelles |
| Actions | écouter, modifier, supprimer, confirmer |

### 18.4. Lecteur facultatif de démonstration

Le mode avancé peut proposer une option :

```text
Afficher les versets pendant la lecture
```

Fonctionnement :

1. l’utilisateur lance l’audio ;
2. le lecteur utilise `currentTime` ;
3. le segment actif est recherché ;
4. le ou les versets correspondants sont affichés ;
5. le texte actif est mis en évidence.

Le texte pourra être :

- chargé localement par défaut ;
- récupéré facultativement via l’API Quran.com ;
- mis en cache après récupération.

Le moteur et l’export ne doivent jamais dépendre de cette API.

### 18.5. BeerCSS

L’application utilisera BeerCSS :

- composants natifs ;
- dialogues ;
- champs ;
- menus ;
- onglets ou navigation adaptée ;
- tableau responsive ;
- progressions ;
- thème clair/sombre ;
- classes utilitaires du framework.

Aucun système CSS supplémentaire ne doit être créé pour reproduire ce que BeerCSS fournit déjà.

---

## 19. Web Component

Nom :

```html
<quran-audio-aligner></quran-audio-aligner>
```

### 19.1. Modes d’affichage

```html
<quran-audio-aligner display-mode="simple"></quran-audio-aligner>
```

```html
<quran-audio-aligner display-mode="advanced"></quran-audio-aligner>
```

```html
<quran-audio-aligner display-mode="headless"></quran-audio-aligner>
```

Le mode `headless` expose l’API sans imposer l’interface.

### 19.2. Exemple

```html
<quran-audio-aligner
  language="fr"
  search-mode="automatic"
  precision="balanced"
  max-duration-seconds="900"
  max-file-size-bytes="36700160"
  model-base-url="/models/"
></quran-audio-aligner>
```

### 19.3. Événement final

```js
const component = document.querySelector("quran-audio-aligner");

component.addEventListener("quran-alignment-complete", event => {
  const result = event.detail;
  myExistingPlayer.loadAlignment(result.segments);
});
```

### 19.4. Isolation

- Shadow DOM recommandé ;
- possibilité de désactiver l’interface interne ;
- événements composés pour traverser le Shadow DOM ;
- variables CSS limitées pour l’adaptation au site hôte ;
- aucune dépendance obligatoire à BeerCSS sur la page hôte.

Le composant peut embarquer BeerCSS dans son interface ou utiliser une construction isolée afin de ne pas imposer le framework au reste du site.

---

## 20. API locale installable

### 20.1. Adresse par défaut

```text
http://127.0.0.1:17863
```

### 20.2. Endpoints

```text
GET    /v1/health
GET    /v1/config
GET    /v1/models
POST   /v1/analyze
GET    /v1/jobs/{jobId}
DELETE /v1/jobs/{jobId}
```

### 20.3. Requête

```http
POST /v1/analyze
Content-Type: multipart/form-data
```

Champs :

- `audio` : fichier ;
- `options` : JSON conforme au même schéma que le SDK.

### 20.4. Sécurité

- écoute sur `127.0.0.1` uniquement par défaut ;
- jamais `0.0.0.0` sans réglage explicite ;
- CORS avec liste blanche d’origines ;
- jeton local facultatif mais recommandé ;
- taille et durée contrôlées ;
- noms de fichiers neutralisés ;
- aucun chemin arbitraire reçu du navigateur ;
- suppression des fichiers temporaires ;
- aucune télémétrie ;
- journalisation sans contenu audio.

### 20.5. Résultat

La réponse doit être strictement compatible avec `AlignmentResult`.

Le site pourra remplacer le backend sans modifier son code de traitement du résultat.

---

## 21. Erreurs normalisées

```ts
type QuranAlignerErrorCode =
  | "FILE_REQUIRED"
  | "FILE_TOO_LARGE"
  | "AUDIO_TOO_LONG"
  | "UNSUPPORTED_CONTAINER"
  | "UNSUPPORTED_CODEC"
  | "AUDIO_DECODE_FAILED"
  | "INVALID_OPTIONS"
  | "MODEL_MANIFEST_FAILED"
  | "MODEL_DOWNLOAD_FAILED"
  | "MODEL_INTEGRITY_FAILED"
  | "MODEL_INCOMPATIBLE"
  | "WEBGPU_UNAVAILABLE"
  | "WASM_INITIALIZATION_FAILED"
  | "OUT_OF_MEMORY"
  | "ANALYSIS_CANCELLED"
  | "NO_QURAN_DETECTED"
  | "INTERNAL_ERROR";
```

Structure :

```ts
interface QuranAlignerError {
  code: QuranAlignerErrorCode;
  message: string;
  recoverable: boolean;
  details?: unknown;
}
```

Les messages traduits sont gérés par l’interface. Le moteur renvoie toujours un code stable.

---

## 22. Vie privée

Engagement par défaut :

```text
Le fichier audio reste sur l’appareil.
Aucun fichier n’est envoyé à un serveur distant.
```

Le projet ne doit intégrer :

- aucune télémétrie par défaut ;
- aucun pixel de suivi ;
- aucun service d’analyse externe obligatoire ;
- aucun cookie non nécessaire ;
- aucune remontée automatique d’erreur contenant le nom ou le contenu du fichier.

L’API Quran.com facultative ne reçoit que les références de versets nécessaires à l’affichage, jamais le fichier audio.

---

## 23. Licence et dépendances

Licence envisagée pour le projet :

- MIT, sous réserve de vérification finale des composants réutilisés.

Fichiers obligatoires :

```text
LICENSE
THIRD_PARTY_NOTICES.md
MODEL_LICENSES.md
DATA_SOURCES.md
```

Avant toute publication, vérifier séparément :

- licence du code Tilawa réutilisé ;
- licence du modèle ONNX ;
- licence des tokenizers et vocabulaires ;
- licence des données coraniques ;
- licence d’ONNX Runtime Web ;
- licence de BeerCSS ;
- conditions d’utilisation de Quran.com ;
- licences des éventuels décodeurs audio WASM.

---

## 24. Première version fonctionnelle

### 24.1. Objectif

Produire une preuve de fonctionnement réutilisable capable de :

1. charger un modèle local ou distant ;
2. sélectionner un fichier compatible ;
3. contrôler 15 minutes et 35 Mo par défaut ;
4. décoder et normaliser l’audio ;
5. analyser le fichier dans un Worker ;
6. détecter une suite de versets ;
7. produire des intervalles ;
8. créer des groupes lorsque la frontière est indéterminable ;
9. distinguer détection et déduction ;
10. exporter le résultat JSON ;
11. lire l’audio dans la démonstration ;
12. afficher le ou les versets actifs ;
13. fonctionner sans transfert du MP3.

### 24.2. Périmètre fonctionnel du premier prototype

Priorité :

- `single-surah` ;
- `restricted-surahs` ;
- `restricted-ranges` ;
- profil `balanced` ;
- répétitions fusionnées ;
- retours en arrière autorisés ;
- groupes de versets ;
- déduction d’un ou deux versets manquants ;
- segments non reconnus ;
- mode avancé sous forme de tableau.

Le mode `automatic` complet sera implémenté si le moteur Tilawa permet une recherche globale suffisamment stable sans travail supplémentaire disproportionné. Sinon, il reste dans le contrat et sera activé à l’étape suivante.

### 24.3. Hors du premier prototype

- reconnaissance parfaite de chaque formule de ṣalāh ;
- correction automatique des erreurs de récitation ;
- analyse mot à mot ;
- microphone en direct ;
- traitement par lots ;
- édition audio ;
- export SRT/VTT/CSV ;
- applications natives mobiles ;
- API distante ;
- iframe.

---

## 25. Ordre de développement

### Phase 0 — audit technique

- figer la version ou le commit de Tilawa ;
- vérifier la licence du modèle ;
- confirmer les entrées et sorties ONNX ;
- vérifier que les opérations sont compatibles avec ONNX Runtime WebGPU et WASM ;
- mesurer le poids réel des fichiers ;
- documenter les différences entre sortie CTC brute et résultat verset.

### Phase 1 — contrats

Créer :

```text
packages/shared/src/types
packages/shared/src/schemas
packages/shared/src/errors
packages/shared/src/config
```

Livrables :

- types TypeScript ;
- JSON Schema des options ;
- JSON Schema du résultat ;
- erreurs normalisées ;
- configuration par défaut.

### Phase 2 — moteur minimal

- chargement ONNX ;
- entrée PCM 16 kHz mono ;
- reconnaissance d’un court extrait ;
- correspondance avec un verset ;
- résultat console.

### Phase 3 — audio navigateur

- sélection de fichier ;
- validation ;
- décodage ;
- rééchantillonnage ;
- Web Worker ;
- progression ;
- annulation.

### Phase 4 — chronologie

- découpage en fenêtres chevauchantes ;
- candidats par fenêtre ;
- continuité de séquence ;
- gestion des silences ;
- fusion des répétitions ;
- groupes de versets ;
- affinage des frontières.

### Phase 5 — déduction prudente

- détection des lacunes séquentielles ;
- application des seuils ;
- étiquetage `source: inferred` ;
- conservation des résultats bruts ;
- possibilité de désactivation.

### Phase 6 — application autonome

- BeerCSS ;
- mode simple ;
- mode avancé ;
- tableau ;
- JSON brut ;
- lecteur ;
- affichage dynamique du verset ;
- export.

### Phase 7 — SDK propre

- API documentée ;
- build ESM ;
- gestion du modèle ;
- exemples d’intégration ;
- fichier README.

### Phase 8 — Web Component

- modes simple, avancé et headless ;
- événements ;
- options ;
- isolation visuelle ;
- exemple sans framework.

### Phase 9 — API locale

- serveur local ;
- endpoints ;
- client JavaScript ;
- sécurité ;
- exécutable ou procédure d’installation.

---

## 26. Décisions figées

| Sujet | Décision |
|---|---|
| Langage | TypeScript |
| Moteur initial | FastConformer CTC / Tilawa, après audit |
| Inférence | ONNX Runtime Web |
| Priorité d’exécution | WebGPU, WASM multithread, WASM |
| Calcul principal | appareil de l’utilisateur |
| Formats | MP3, WAV, M4A, OGG, WebM, Opus |
| Durée par défaut | 15 minutes |
| Taille par défaut | 35 Mo |
| Limites | configurables |
| Répétitions | fusionnées, détails conservés |
| Retours en arrière | autorisés |
| Frontières ambiguës | groupe de 2 à 4 versets |
| Basmala et formules | segments spéciaux |
| Déduction | autorisée et clairement marquée |
| Précision par défaut | balanced |
| Interface | BeerCSS stable récent |
| Application | modes simple et avancé |
| Affichage Quran.com | facultatif, démonstration seulement |
| Texte local | obligatoire comme solution principale |
| Intégration | SDK + Web Component |
| API | localhost seulement |
| Iframe | exclue |
| API distante | exclue |
| Télémétrie | aucune |
| Résultat | JSON versionné |
| Licence visée | MIT, à confirmer après audit |

---

## 27. Points restant à déterminer pendant l’audit

Ces points ne bloquent pas la rédaction du code de structure, mais doivent être résolus avant de stabiliser le moteur :

1. commit exact de Tilawa à utiliser ;
2. modèle exact et variante éventuelle ;
3. compatibilité complète WebGPU ;
4. qualité réelle des sorties temporelles CTC ;
5. stratégie de fenêtrage optimale ;
6. format de tokens coraniques ;
7. calcul précis du score de confiance ;
8. liste initiale des segments spéciaux réellement reconnaissables ;
9. besoin réel de FFmpeg WASM pour M4A, Opus et certains navigateurs ;
10. méthode d’accès à Quran.com retenue pour la démonstration ;
11. méthode d’intégration de BeerCSS dans le Shadow DOM ;
12. technologie de l’API locale : Node.js, Rust/Tauri ou autre.

---

## 28. Références techniques initiales

- BeerCSS : https://www.beercss.com/
- Dépôt BeerCSS : https://github.com/beercss/beercss
- ONNX Runtime Web : https://onnxruntime.ai/docs/tutorials/web/
- ONNX Runtime WebGPU : https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html
- Quran.com Developers : https://quran.com/developers
- Documentation Quran Foundation : https://api-docs.quran.foundation/
- Projet Tilawa / Offline Tarteel : https://github.com/yazinsai/offline-tarteel

---

## 29. Règle de développement

Toute nouvelle fonctionnalité doit respecter cette séparation :

```text
moteur indépendant
→ contrat stable
→ adaptateurs
→ interfaces facultatives
```

Aucune logique essentielle de détection ou d’alignement ne doit être placée directement dans l’application HTML ou dans le Web Component.

Le résultat JSON est la source de vérité commune à toutes les intégrations.


---

## 30. Amendement v0.1.9 — récupération des portions incomplètes

Le retour réel du fichier de 747,9 secondes a montré que les fenêtres fixes classaient près de la moitié de l’audio comme inconnue, principalement lorsque le réciteur faisait une pause à l’intérieur du même verset. Les décisions suivantes remplacent l’ancienne logique de silence RMS fixe et de fenêtre unique.

### 30.1. Les dix améliorations obligatoires

1. **Activité adaptative** : estimation du bruit par percentile, seuil relatif en dB et mesure de variation temporelle. Les timestamps originaux sont toujours conservés.
2. **Formules de ṣalāh** : classement séparé de `Allāhu akbar`, `āmīn`, `samiʿa Allāhu liman ḥamidah`, `rabbanā laka al-ḥamd`, salām, basmalah, istiʿādhah et adhkār connus.
3. **Pont du même verset** : `X = 6:164`, `Y = inconnu`, `Z = 6:164` donne une portion inférée de 6:164, puis les trois portions sont fusionnées.
4. **Fenêtres multi-échelles** : les zones inconnues sont réanalysées avec 4, 7, 10, 16 et 24 secondes, dans une limite configurable.
5. **Recherche locale prioritaire** : les versets proches des ancrages avant/après sont essayés avant le Coran entier.
6. **Preuves CTC partielles** : conservation du transcript phonétique, du nombre de tokens, du nombre de pas temporels et des meilleurs candidats.
7. **Position interne dans le verset** : estimation `startRatio/endRatio` d’une portion au sein du texte phonétique du verset.
8. **Segmentation de récitation** : segmentation heuristique intégrée ; adaptateur réservé pour Recitation Segmenter V2.
9. **Secours Whisper Quran** : adaptateur facultatif prévu. Le modèle n’est pas embarqué ; son absence génère un avertissement sans bloquer l’analyse.
10. **Alignement forcé CTC** : Viterbi monotone sur les logits FastConformer et les tokens coraniques, notamment pour séparer un `ayah-group`.

### 30.2. Pipeline consolidé

```text
Audio original
→ bruit adaptatif / régions actives
→ fenêtres principales
→ Tilawa transcribeRaw + top-K
→ première chronologie
→ détection des portions inconnues
→ secours multi-échelles avec voisinage local
→ formules spéciales et ruptures de ṣalāh
→ résolution Viterbi séquentielle
→ ponts même verset / frontières / versets manquants
→ alignement forcé CTC
→ JSON final
```

### 30.3. Confiance

Le score brut de correspondance Tilawa n’est plus présenté comme une probabilité. Il est calibré avec la marge entre les deux premiers candidats et plafonné sous 1. Une correction contextuelle conserve `rawPrediction` et ne devient jamais artificiellement certaine.

### 30.4. Ressources machine

- navigateur : WebGPU prioritaire, Worker dédié, WASM multithread utilisant jusqu’à 12 threads ou `hardwareConcurrency - 1` ;
- API locale : `intraOpNumThreads` utilise par défaut tous les cœurs sauf un ; variables `QAA_CPU_THREADS` et `QAA_EXECUTION_PROVIDER` ;
- les passes lourdes ne sont lancées que sur les portions non résolues.

### 30.5. Statut des moteurs externes

- **intégrés** : FastConformer Tilawa, VAD adaptatif, segmentation heuristique, top-K local, positions partielles et forced alignment CTC ;
- **adaptateurs prévus mais modèles non fournis** : Recitation Segmenter V2 et Whisper Quran ;
- aucune API distante et aucune iframe ne sont ajoutées.

## Extension fonctionnelle — benchmark et historique local

L'application autonome doit proposer, uniquement en mode avancé :

- une suite curatée de profils exécutés séquentiellement sur un seul audio ;
- un classement heuristique du meilleur au moins bon ;
- les paramètres et journaux détaillés de chaque ligne ;
- la possibilité de charger ou exporter chaque résultat ;
- une persistance IndexedDB des analyses et benchmarks ;
- un bouton Historique dans la toolbar ;
- aucune conservation du fichier audio ;
- une mise à jour du verset actif uniquement lors d'un changement de segment.

## 31. Amendement v0.2.2 — continuité stricte par épisode

### 31.1. Principe fonctionnel

Pour les stratégies `continuous` et `salah`, une récitation est supposée rester dans la même sourate jusqu'à une rupture confirmée. Les changements de sourate ne sont plus de simples hypothèses pénalisées : ils sont interdits dans le résultat final à l'intérieur d'un épisode verrouillé.

### 31.2. Ruptures autorisant un nouvel épisode

- silence réel ;
- takbīr, āmīn, salām ou formules de transition de la ṣalāh ;
- nouvelle Fātiḥah confirmée sur plusieurs segments ;
- fin de la Fātiḥah suivie d'une autre sourate ;
- basmalah, istiʿādhah, dhikr ou parole spéciale identifiée.

Une zone non reconnue, même longue, ne constitue pas à elle seule une rupture.

### 31.3. Résultat attendu

La suite suivante est interdite :

```text
2:125 → 56:40 → 2:126
```

Le moteur doit produire plutôt :

```text
2:125 → portion non résolue dans la sourate 2 → 2:126
```

ou un groupe `2:125–126` si la frontière peut être déduite.

### 31.4. Ambiguïté

Plusieurs candidats possédant le même score maximal ne constituent pas une détection forte. La confiance doit prendre en compte la marge entre les candidats et la stabilité temporelle.

## Benchmark v0.2.3

- Le profil par défaut est **Équilibré — continu**.
- Le temps reste un critère du classement à hauteur de 22 %.
- Le benchmark standard ne doit contenir que des profils présentant des différences fonctionnelles réelles.
- Les paramètres de bruit redondants sont remplacés par un VAD adaptatif automatique.
- Les tests de composants sont facultatifs et comparent chaque module à une référence commune.
- Les résultats doivent exposer les coûts internes et les gains marginaux.
- Un bouton doit copier un rapport structuré directement collable dans une conversation.


## 23. Exigences Faster-Whisper et recherche vocale — v0.2.4

### Secours transcription

- Le moteur doit être facultatif et désactivable par analyse.
- CPU INT8 est le réglage par défaut.
- CUDA doit être détecté automatiquement et utiliser float16 ou int8_float16.
- Un échec CUDA doit provoquer un repli CPU, pas l’échec complet de l’API.
- Seules les régions ambiguës ou non résolues doivent être transcrites.
- Les mots et leurs timestamps doivent être conservés.
- La comparaison doit être limitée à la sourate verrouillée.
- Les preuves Whisper doivent rester distinguées des preuves Tilawa.
- Le benchmark doit mesurer appels, durée audio, récupérations, raffinements, rejets et temps.

### Recherche vocale

- Le module doit être distinct de l’analyse longue tout en partageant types, index et normalisation.
- Il doit accepter microphone et fichier court.
- Il doit retrouver un verset entier ou un fragment interne.
- Il doit proposer une restriction facultative par sourates ou références.
- Il doit exposer une route API locale et un client SDK.
- Une interface de test interne doit permettre l’amélioration avant intégration dans une autre application.
- Aucun audio ne doit être persisté par défaut.

### Installation

- Le premier `npm run build` doit télécharger la source Whisper, installer Faster-Whisper et convertir le modèle CTranslate2.
- Des variables doivent permettre de sauter ou forcer cette étape.
- Whisper Medium doit être documenté comme option expérimentale, sans installation automatique.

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

