# Résolution séquentielle — phases 1 à 6

## But

Éviter qu'une fenêtre isolée fasse basculer la détection vers un verset acoustiquement proche mais situé ailleurs dans le Coran.

## Phase 1 — continuité minimale

- bonus pour le même verset et le verset suivant ;
- petite tolérance pour un saut court ;
- pénalité pour retour arrière et saut distant ;
- correction d'un saut isolé encadré par deux versets consécutifs ;
- conservation de `rawPrediction` et de `resolutionReason`.

## Phase 2 — recherche en cascade

Le contrat réserve : voisinage direct, même sourate, sourates autorisées, puis recherche globale. Le résolveur exploite aujourd'hui tous les candidats fournis par le prédicteur. Le Tilawa public ne renvoie qu'un résultat principal ; l'API `candidates` est déjà prévue pour un futur top-K réel.

## Phase 3 — chemin global

`resolveSequence()` construit un chemin par beam search/Viterbi simplifié. Le score additionne :

- score acoustique ;
- bonus de continuité ;
- pénalité de saut ;
- pénalité de changement de sourate ;
- bonus de rupture longue.

## Phase 4 — marqueurs de rupture

Un changement de sourate est moins pénalisé après une interruption dépassant `longSilenceSeconds`. Les segments spéciaux déjà prévus pourront ensuite fournir des marqueurs plus précis : basmalah, takbīr, āmīn, salām et autres.

## Phase 5 — profil ṣalāh

`sequence.strategy = "salah"` réduit la pénalité d'un retour à la Fātiḥah après une rupture. Le schéma est prêt pour les cycles de rakʿah et les segments spéciaux.

## Phase 6 — calibrage

Tous les poids sont configurables dans `SequenceOptions` :

- `continuityWeight` ;
- `sameAyahBonus` ;
- `nextAyahBonus` ;
- `distantJumpPenalty` ;
- `surahChangePenalty` ;
- `confirmedSurahChangeBonus` ;
- `switchConfirmationWindows` ;
- `minimumSwitchMargin` ;
- `localSearchRadius` ;
- `globalSearchUnlockFailures` ;
- `maxSequentialGap`.

Les valeurs par défaut sont dans `packages/shared/src/defaults.ts`.

## Profils

```ts
sequence: { strategy: "continuous" } // défaut
sequence: { strategy: "salah" }
sequence: { strategy: "free" }
```

## Ordre du pipeline

```text
prédictions acoustiques
→ chronologie initiale
→ resolveSequence()
→ inferSequentialGaps()
→ résumé et avertissements
```

## Build TypeScript corrigé

Le mapping de `@quran-aligner/shared` est limité au `tsconfig` du package core. Cela permet à `tsup --dts` de résoudre les types sous Windows sans entraîner les sources des autres workspaces dans le `rootDir` du package navigateur.
