# Recherche vocale d’un verset

## Objectif

Ce module est distinct de l’analyse longue. Il accepte une récitation courte :

- verset complet ;
- début, milieu ou fin d’un verset ;
- quelques mots seulement.

Il renvoie une transcription arabe et les versets les plus proches.

## Deux moteurs comparables

### 1. API locale Faster-Whisper Quran

Pipeline par défaut :

```text
Microphone ou fichier court
→ FFmpeg 16 kHz mono
→ découpe adaptative des silences au début et à la fin
→ VAD Silero
→ Faster-Whisper Quran CPU INT8
→ suppression facultative d’un court suffixe halluciné
→ normalisation arabe
→ recherche floue dans le texte coranique local
```

Réglages rapides par défaut :

```text
beam : 1
timestamps mot à mot : désactivés
arrêt après environ 1,1 s de silence : activé
découpe des silences de bord : activée
condition_on_previous_text : désactivé
```

Le mode détaillé permet de réactiver un beam supérieur et les timestamps mot à mot.

### 2. Reconnaissance native du navigateur

La case **Mode navigateur natif ar-SA — sans notre API ni Whisper** utilise `SpeechRecognition` ou `webkitSpeechRecognition` avec la langue fixée à `ar-SA`.

Ce mode :

- ne dépend pas de l’API Quran Audio Aligner ;
- permet une comparaison directe avec Faster-Whisper ;
- recherche ensuite le texte reconnu dans le même index coranique local ;
- fonctionne uniquement au microphone ;
- dépend du navigateur et peut utiliser un service vocal du fournisseur du navigateur. Il ne faut donc pas le présenter comme forcément hors ligne.

## Silences et hallucinations de fin

La recherche API coupe seulement les silences ou le bruit stable placés **avant la première parole** et **après la dernière parole**. Les pauses internes à la récitation sont conservées.

Le résultat expose :

```json
{
  "trim": {
    "applied": true,
    "startSeconds": 0.82,
    "endSeconds": 1.14,
    "analyzedDurationSeconds": 4.36
  }
}
```

Une seconde passe compare la transcription au texte coranique. Un suffixe court n’est supprimé que s’il dégrade nettement la meilleure correspondance, par exemple un ajout produit pendant le silence final. La réponse conserve alors :

```json
{
  "transcript": "الله لا اله الا هو الحي القيوم",
  "rawTranscript": "الله لا اله الا هو الحي القيوم والمسلم",
  "removedTranscriptTail": "والمسلم"
}
```

Cette règle n’est pas une liste noire de mots : elle dépend du gain réel de correspondance avec le Coran.

## Tester dans l’application autonome

1. lancer `LANCER_QURAN_AUDIO_ALIGNER.cmd` ;
2. ouvrir l’onglet **Recherche vocale** ;
3. choisir l’un des deux moteurs ;
4. réciter puis arrêter, ou laisser l’arrêt automatique détecter le silence ;
5. comparer transcription, temps et meilleurs versets.

Le mode navigateur ne peut pas analyser un fichier audio. Le test par fichier reste réservé à l’API Faster-Whisper.

## API locale

Route :

```http
POST /v1/voice-search
Content-Type: multipart/form-data
```

Champs :

- `audio` : fichier ou enregistrement ;
- `options` : JSON.

Options rapides recommandées :

```json
{
  "resultCount": 8,
  "maxDurationSeconds": 15,
  "fastMode": true,
  "beamSize": 1,
  "wordTimestamps": false,
  "vadFilter": true,
  "vadMinimumSilenceMs": 420,
  "trimBoundarySilence": true,
  "boundaryPaddingMs": 160,
  "filterHallucinatedTail": true
}
```

Pour un diagnostic détaillé :

```json
{
  "fastMode": false,
  "beamSize": 5,
  "wordTimestamps": true
}
```

## SDK JavaScript

```ts
import {
  QuranAlignerLocalClient,
  QuranMicrophoneRecorder
} from "@quran-aligner/local-client";

const client = new QuranAlignerLocalClient({
  endpoint: "http://127.0.0.1:17863"
});

const recorder = new QuranMicrophoneRecorder();
await recorder.start({
  maxDurationMs: 15_000,
  autoStopAfterSilenceMs: 1_100,
  onAutoStop: async () => {
    const audio = await recorder.stop();
    const result = await client.voiceSearch(audio, {
      fastMode: true,
      trimBoundarySilence: true,
      filterHallucinatedTail: true
    });
    console.log(result.transcript, result.matches);
  }
});
```

Recherche restreinte :

```ts
await client.voiceSearch(audio, {
  surahs: [36],
  resultCount: 5,
  fastMode: true
});
```

## Limites

- une expression très courte et commune peut correspondre à plusieurs versets ;
- la reconnaissance native varie fortement selon le navigateur et la connexion ;
- le filtre de suffixe ne s’active que lorsque la correspondance coranique s’améliore nettement ;
- ce module ne contrôle pas encore chaque makhraj ni chaque règle de tajwīd ;
- les timestamps mot à mot restent approximatifs et ralentissent la recherche.

## Futur contrôle du verset sélectionné

Le même socle permettra :

```ts
checkRecitation(audio, expectedVerse, options)
```

Cette méthode alignera la récitation uniquement sur le verset attendu et ses voisins afin de détecter progression, omission et répétition.
