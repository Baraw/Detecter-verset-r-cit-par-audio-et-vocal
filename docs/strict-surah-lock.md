# Verrouillage strict de la sourate par épisode — v0.2.2

## Objectif

Empêcher une chronologie incohérente du type :

```text
2:125 → 56:40 → 2:126 → 31:24 → 26:220
```

lorsqu'aucune rupture réelle de la récitation n'a été détectée.

La continuité n'est plus seulement un bonus de score. Dans les stratégies `continuous` et `salah`, elle devient une contrainte dure : **une seule sourate peut être publiée à l'intérieur d'un épisode continu**.

## Définition d'un épisode

Un épisode se termine ou recommence après un marqueur suffisamment fort :

- silence classé comme tel ;
- takbīr ;
- āmīn ;
- `samiʿa Allāhu liman ḥamidah` ;
- `rabbanā laka al-ḥamd` ;
- salām ;
- istiʿādhah ou basmalah ;
- dhikr, invocation ou parole identifiée ;
- début confirmé d'une nouvelle Fātiḥah ;
- fin confirmée de la Fātiḥah suivie d'une autre sourate.

Une portion seulement `low-confidence` ne casse pas le verrou. Une mauvaise reconnaissance prolongée ne doit donc plus permettre une recherche globale dans une autre sourate.

## Consensus de sourate

Pour chaque épisode, `packages/core/src/sequence-resolver.ts` :

1. rassemble le candidat direct et les candidats alternatifs de chaque segment ;
2. calibre les scores avec la marge au deuxième candidat ;
3. neutralise les égalités artificielles, notamment plusieurs scores à `1.000` ;
4. agrège le soutien par sourate ;
5. renforce les confirmations répétées et les séquences directes ;
6. choisit une sourate seulement si le consensus minimal est atteint.

Si aucun consensus suffisant n'est trouvé, les prédictions brutes ne sont pas publiées. Elles deviennent `conflicting-candidates`.

## Résolution après verrouillage

Une fois la sourate `S` verrouillée :

- seuls `S:A`, `S:A+1`, les petits sauts avant/arrière et les groupes voisins sont considérés ;
- un candidat appartenant à une autre sourate est conservé dans `candidates` ou `rawPrediction`, mais jamais publié ;
- une portion sans candidat local crédible devient :

```json
{
  "type": "unmatched",
  "reason": "continuous-surah-unresolved",
  "surahContext": 6,
  "possibleAyahs": [164, 165],
  "lockedSurah": 6
}
```

Cette décision préfère une zone honnêtement non résolue à une fausse transition.

## Fātiḥah et ṣalāh

Le moteur peut créer une nouvelle frontière d'épisode :

- au début confirmé d'une suite de la Fātiḥah ;
- après un segment contenant ou soutenant fortement `1:7` ;
- après `āmīn` ou un autre marqueur de la prière.

Une seule ressemblance isolée avec `1:1` ou `1:2` ne suffit pas : la fenêtre suivante doit également soutenir les premiers versets de la Fātiḥah.

## Champs ajoutés

Les segments peuvent contenir :

```ts
episodeId?: string;
lockedSurah?: number;
```

Les segments non résolus peuvent contenir :

```ts
surahContext?: number;
possibleAyahs?: number[];
rawPrediction?: AyahCandidate;
resolutionReason?: string;
```

Les métadonnées de traitement ajoutent :

```ts
episodeCount?: number;
surahLockCount?: number;
lockedSurahUnresolvedCount?: number;
```

## Paramètres

```ts
sequence: {
  strictSurahLock: true,
  requireBreakForSurahChange: true,
  episodeConsensusSegments: 8,
  minimumSurahConfirmations: 2,
  episodeMinimumSupport: 0.72,
  episodeConsensusMargin: 0.08,
  ambiguousCandidateMargin: 0.06,
  allowFatihaEpisodeBoundary: true,
  unresolvedWithinLockedSurah: true
}
```

`strategy: "free"` désactive volontairement cette contrainte pour les montages ou compilations non séquentiels.

## Règle `same-ayah-bridge`

La fusion n'est désormais permise que lorsque la raison explicite est `same-ayah-bridge`. Le simple fait qu'un segment ait été déduit ne suffit plus.

## Tests de régression

`packages/core/test/sequence-resolver.test.ts` vérifie notamment :

- `2:125 → 56 → 2:126` ne publie jamais la sourate 56 ;
- une suite `6:160…6:164` reste dans la sourate 6 malgré des candidats 25, 1 ou 2 ;
- une nouvelle sourate reste autorisée après la Fātiḥah ;
- plusieurs candidats égaux à `1.000` ne constituent pas une certitude ;
- le profil `free` conserve son comportement libre.
