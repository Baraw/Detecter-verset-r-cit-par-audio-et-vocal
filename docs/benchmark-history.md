# Benchmark avancé, composants et historique local

## Objectif

Le benchmark répond désormais à deux questions distinctes :

1. **Quel profil utiliser au quotidien ?**
2. **Quel module apporte réellement un gain, et à quel coût ?**

Le classement reste heuristique tant qu'aucune chronologie corrigée manuellement n'est fournie comme vérité terrain.

## Profil par défaut

Le profil par défaut de l'application et du SDK est :

```text
Équilibré — continu
```

Configuration principale :

```json
{
  "precision": "balanced",
  "sequence": {
    "strategy": "continuous",
    "strictSurahLock": true,
    "requireBreakForSurahChange": true,
    "continuityWeight": 1.2,
    "topKCandidates": 8
  },
  "rescue": {
    "enabled": true,
    "multiScaleWindowSeconds": [7, 10, 16],
    "maximumPasses": 2,
    "localSearchFirst": true,
    "globalSearchFallback": false,
    "forcedAlignment": "off",
    "recitationSegmenter": "heuristic",
    "whisperFallback": "off"
  }
}
```

Le secours global et les modèles lourds ne sont pas activés par défaut.

## Profils d'usage

Le benchmark standard contient cinq profils nettement différenciés :

1. **Rapide — référence** : une passe, sans secours ni alignement final ;
2. **Équilibré — continu** : profil recommandé ;
3. **Équilibré — ṣalāh** : même base avec machine à états de la prière ;
4. **Multi-échelles ciblé** : réanalyse renforcée des seules zones problématiques ;
5. **Précis ciblé** : passe précise et alignement CTC complet, sans recherche globale systématique.

Les anciens profils « bruit sensible » et « bruit strict » ont été retirés du benchmark standard. Sur les essais réels, ils consommaient environ 60 % de temps supplémentaire sans modifier les résultats. Le VAD adaptatif reste actif automatiquement dans le profil recommandé.

## Tests de composants

La case **Comparer les modules et composants** ouvre une liste de tests. Tous partent de la même référence `Équilibré — continu` et ne modifient qu'un seul composant.

Composants disponibles :

- VAD et bruit adaptatif ;
- verrou strict de sourate ;
- secours multi-échelles ;
- machine à états ṣalāh ;
- alignement CTC désactivé puis complet ;
- recherche globale après échec local ;
- Recitation Segmenter V2, si son adaptateur est réellement disponible ;
- Whisper Quran, si son adaptateur est réellement disponible.

La référence des composants réutilise le résultat du profil `Équilibré — continu` lorsqu'il a déjà été calculé dans la même session. Elle ne relance donc pas inutilement le modèle.

## Score

Le score principal est un compromis :

```text
78 % qualité estimée
22 % vitesse
```

Le score de vitesse n'est plus saturé à 100 pour toutes les analyses plus rapides que le temps réel. Il diminue progressivement selon le facteur temps réel.

Le score de qualité combine :

- couverture ;
- confiance ;
- taux de détections directes ;
- continuité ;
- faible nombre de zones non résolues ;
- faible taux de déductions ;
- faible nombre de sauts suspects.

## Mesures enregistrées

Chaque résultat conserve désormais :

- fenêtres principales ;
- fenêtres de secours ;
- nombre total d'inférences ONNX ;
- régions réanalysées ;
- recherches locales et globales ;
- appels Whisper ;
- alignements CTC tentés et réussis ;
- changements de sourate bloqués ;
- zones non résolues ;
- couverture avant et après le secours ;
- gain de couverture du secours ;
- mémoire estimée lorsqu'elle est exposée par le navigateur ;
- temps passé dans : activité, inférence principale, chronologie, secours, séquence, alignement et finalisation.

Les tests de composants affichent aussi les deltas par rapport à la référence :

- score ;
- qualité ;
- vitesse ;
- couverture ;
- temps ;
- inférences ONNX ;
- sauts ;
- versets secourus.

## Bouton « Copier pour analyse »

Le bouton placé au-dessus du tableau copie un rapport Markdown structuré contenant :

- métadonnées du fichier ;
- sélection du benchmark ;
- tableau de classement ;
- métriques détaillées de chaque ligne ;
- paramètres JSON de chaque profil ou composant.

Le texte peut être collé directement dans une conversation pour analyse sans exporter manuellement chaque fichier JSON.

## Historique

La session complète est enregistrée dans IndexedDB après chaque ligne terminée :

```text
Base : quran-audio-aligner-history
Store : entries
Conservation : 30 entrées récentes
```

Aucun audio n'est stocké. Sont conservés : métadonnées, options, résultats, journaux, sélection du benchmark et métriques.

## Fichiers principaux

```text
apps/standalone/src/benchmark.ts
apps/standalone/src/history.ts
apps/standalone/src/main.ts
apps/standalone/index.html
apps/standalone/src/app.css
packages/core/src/analyze.ts
packages/core/src/rescue.ts
packages/core/src/sequence-resolver.ts
packages/shared/src/types.ts
packages/shared/src/defaults.ts
```

### Interprétation des changements de sourate

Le benchmark sépare les changements confirmés entre deux épisodes des changements non confirmés dans un même épisode. Seuls les changements non confirmés sont comptés comme sauts graves. Un composant optionnel absent reçoit un score invalide et ne peut plus arriver en tête grâce à un effet de cache.
