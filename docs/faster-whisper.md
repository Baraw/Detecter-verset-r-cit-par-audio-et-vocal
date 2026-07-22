# Faster-Whisper Quran — installation et fonctionnement

## Rôle

Faster-Whisper est un moteur **facultatif de secours** exécuté par l’API locale. Il ne remplace pas Tilawa sur tout le fichier.

Pipeline :

```text
Tilawa analyse l’audio complet
→ verrouillage de la sourate par épisode
→ détection des régions inconnues ou ambiguës
→ Faster-Whisper transcrit seulement ces régions
→ comparaison textuelle limitée aux versets autorisés de la sourate verrouillée
→ acceptation ou rejet de la preuve Whisper
→ reconstruction de la chronologie
```

Cette restriction est obligatoire : une transcription proche d’un verset situé dans une autre sourate ne doit pas casser la continuité de l’épisode.

## Modèle installé

Source : `tarteel-ai/whisper-base-ar-quran`.

Le premier `npm run build` :

1. télécharge les fichiers Transformers nécessaires dans `models/optional/whisper-quran-base-source/` ;
2. crée `apps/local-api/.venv/` ;
3. installe `faster-whisper`, CTranslate2 et NumPy ;
4. crée temporairement `apps/local-api/.venv-convert/` ;
5. convertit le modèle vers CTranslate2 ;
6. place le modèle dans `apps/local-api/models/optional/faster-whisper-base-ar-quran-ct2/` ;
7. supprime l’environnement temporaire de conversion.

Le modèle CTranslate2 est stocké en float32 afin de permettre plusieurs modes de calcul au chargement :

- CPU : `int8` par défaut ;
- CPU de compatibilité : `int8_float32` ;
- CUDA : `float16` par défaut ;
- CUDA quantifié : `int8_float16`.

## Prérequis

- Node.js 20.11 ou supérieur ;
- Python 3.9 ou supérieur accessible par `python`, `python3`, `py -3` ou `QAA_PYTHON` ;
- FFmpeg pour décoder les requêtes audio de l’API locale ;
- espace disque disponible pour le modèle source, le modèle converti, l’environnement Python et les dépendances de conversion.

## Commandes

Installation automatique complète :

```powershell
npm run build
```

Installation ciblée :

```powershell
npm run assets:optional-models
npm run assets:faster-whisper
```

Forcer la réinstallation ou la reconversion :

```powershell
$env:QAA_FORCE_OPTIONAL_MODELS="1"
$env:QAA_FORCE_FASTER_WHISPER="1"
npm run assets:faster-whisper
```

Conserver l’environnement de conversion pour diagnostic :

```powershell
$env:QAA_KEEP_CONVERSION_ENV="1"
npm run assets:faster-whisper
```

Build volontairement sans Faster-Whisper :

```powershell
$env:QAA_SKIP_FASTER_WHISPER="1"
npm run build
```

Build sans aucun modèle optionnel :

```powershell
$env:QAA_SKIP_OPTIONAL_MODELS="1"
npm run build
```

## Configuration de l’API locale

Voir `apps/local-api/.env.example`.

Variables principales :

```text
QAA_WHISPER_ENABLED=1
QAA_WHISPER_DEVICE=cpu
QAA_WHISPER_CPU_COMPUTE=int8
QAA_WHISPER_CUDA_COMPUTE=float16
QAA_WHISPER_BEAM_SIZE=5
QAA_WHISPER_TIMEOUT_MS=600000
QAA_CPU_THREADS=0
```

`QAA_WHISPER_DEVICE=cpu` est désormais la valeur par défaut : aucune bibliothèque CUDA n’est nécessaire.

Pour tester le GPU automatiquement :

```text
QAA_WHISPER_DEVICE=auto
```

Le Worker vérifie alors la carte **et** la présence de `cublas64_12.dll` et `cudnn_ops_infer64_8.dll`. Si une bibliothèque manque, si le modèle CUDA ne se charge pas ou si la première inférence échoue, il recharge le modèle en CPU INT8 et recommence automatiquement la requête.

Pour forcer CUDA :

```text
QAA_WHISPER_DEVICE=cuda
```

Même dans ce mode, l’API se replie sur CPU plutôt que d’interrompre la recherche. Pour utiliser réellement CUDA sous Windows, installer CUDA Toolkit 12.x et cuDNN 8, puis vérifier que leurs dossiers `bin` sont présents dans `PATH`. Un chemin personnalisé peut être indiqué avec `QAA_CUDA_PATH`. Ne pas télécharger les DLL séparément depuis des sites non officiels.

## Activation dans une analyse

```json
{
  "rescue": {
    "whisperFallback": "faster-whisper-local",
    "whisperBeamSize": 5,
    "whisperWordTimestamps": true,
    "whisperVadFilter": true,
    "whisperVadMinimumSilenceMs": 500,
    "whisperMaximumRegionSeconds": 12
  }
}
```

Dans l’application autonome :

1. ouvrir le mode **Avancé** ;
2. sélectionner **API locale** ;
3. choisir **Faster-Whisper Quran — API locale** ;
4. tester l’API ;
5. lancer l’analyse.

## Régions envoyées à Whisper

Whisper est appelé uniquement pour :

- une région `unmatched` encore non récupérée par Tilawa ;
- un segment déduit ;
- un segment sous le seuil de confiance élevée ;
- un segment dont les deux meilleurs candidats ont une marge faible.

Il n’est pas appelé pour chaque fenêtre principale.

Pour une région d’un épisode verrouillé sur la sourate 6, la recherche textuelle Whisper reçoit seulement les références locales de la sourate 6. Les candidats d’autres sourates sont exclus avant la décision finale.

## Timestamps par mot

Le résultat brut de Faster-Whisper contient :

```json
{
  "word": "اللَّهُ",
  "start": 1.42,
  "end": 1.83,
  "probability": 0.91
}
```

Ces timestamps servent à :

- estimer la portion lue dans un verset ;
- améliorer une frontière ;
- afficher la transcription détaillée ;
- préparer le futur contrôle de récitation mot à mot.

Ils ne remplacent pas encore l’alignement CTC final.

## Mesures de benchmark

Le composant **Faster-Whisper Quran** peut être coché dans le benchmark par composants. Les mesures incluent :

- nombre d’appels Whisper ;
- durée totale d’audio transcrite ;
- régions inconnues récupérées ;
- régions ambiguës testées ;
- régions raffinées ;
- résultats rejetés ;
- temps Whisper ;
- appareil, type de calcul et modèle utilisés.

## Whisper Medium — possibilité documentée, non installé par défaut

Un modèle Whisper Medium converti en CTranslate2 peut être ajouté ultérieurement.

Avantages possibles :

- meilleure robustesse acoustique sur certains microphones, bruits ou récitateurs ;
- davantage de capacité pour les segments difficiles ;
- meilleur contexte sur les portions longues.

Inconvénients :

- modèle et mémoire beaucoup plus importants ;
- démarrage et inférence nettement plus lents ;
- modèle généraliste s’il n’est pas spécifiquement adapté au Coran ;
- risque de normalisation ou d’hallucination plus élevé qu’une recherche contrainte ;
- gain non garanti face à Base Quran spécialisé.

Il doit donc rester une option de benchmark local et ne pas devenir le défaut avant validation sur une vérité terrain.

## Fichiers d’implémentation

```text
apps/local-api/python/faster_whisper_worker.py
apps/local-api/python/convert_whisper_model.py
apps/local-api/python/requirements.txt
apps/local-api/python/requirements-conversion.txt
apps/local-api/src/faster-whisper.ts
apps/local-api/src/engine.ts
scripts/setup-faster-whisper.mjs
scripts/download-optional-model-assets.mjs
models/optional-models.json
```


## Erreur `cublas64_12.dll`

Cette erreur signifie que la carte NVIDIA a été détectée, mais que le runtime CUDA 12 n’est pas chargeable. Le correctif v0.2.7 empêche cette erreur de bloquer l’application :

1. CPU INT8 est utilisé par défaut ;
2. le mode `auto` teste les DLL avant de sélectionner CUDA ;
3. une erreur CUDA pendant la première transcription déclenche un rechargement CPU et une nouvelle tentative ;
4. la réponse `runtime` expose `requestedDevice` et `fallbackReason`.

Pour revenir immédiatement au CPU dans une installation existante :

```powershell
$env:QAA_WHISPER_DEVICE="cpu"
.\LANCER_QURAN_AUDIO_ALIGNER.cmd
```

## Limites recommandées pour l’analyse longue

```json
{
  "whisperMaximumRegionSeconds": 12,
  "whisperMaximumRegions": 8,
  "whisperMaximumTotalSeconds": 90,
  "forcedAlignment": "off"
}
```

Whisper ne doit recevoir que des régions avec une sourate verrouillée et une liste locale de versets autorisés. La recherche vocale libre conserve sa configuration distincte.

## Recherche vocale rapide — v0.2.10

La recherche vocale courte utilise des réglages distincts de l’analyse longue :

- découpe adaptative du silence initial et final avant l’inférence ;
- beam 1 par défaut ;
- timestamps mot à mot désactivés par défaut ;
- VAD Silero avec marge courte ;
- seuil anti-hallucination sur les silences ;
- filtrage des segments combinant forte probabilité de silence et faible log-probabilité ;
- suppression d’un court suffixe uniquement s’il dégrade nettement la correspondance avec le texte coranique.

Le mode détaillé reste disponible pour les diagnostics nécessitant beam 5 et timestamps mot à mot.
