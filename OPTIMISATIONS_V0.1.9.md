# Optimisations v0.1.9 — Portions de versets et ṣalāh

## Objectif

Réduire les longues zones `unmatched` observées lorsqu’un réciteur s’arrête au milieu d’un verset, répète une portion ou insère une formule de prière.

## Ordre réel d’exécution

1. Décodage et PCM 16 kHz.
2. VAD adaptatif : percentile du bruit + marge en dB + variation temporelle.
3. Fenêtres principales Tilawa.
4. Top-K à partir de `transcribeRaw()` et `QuranDB.retrieveCandidates()`.
5. Chronologie provisoire.
6. Réanalyse des inconnus aux échelles 4/7/10/16/24 s.
7. Recherche locale limitée aux ancrages voisins ; recherche globale seulement en repli.
8. Détection des formules de ṣalāh.
9. Viterbi séquentiel et ponts contextuels.
10. Forced alignment CTC des groupes, ou de tous les versets si demandé.

## Modes avancés

| Mode | Comportement |
|---|---|
| `tilawa` | passe principale, peu de calcul supplémentaire |
| `tilawa-segmented` | VAD adaptatif + secours multi-échelles, recommandé |
| `hybrid` | mêmes passes + adaptateur Whisper facultatif |
| `maximum-local` | paramètres lourds pour API locale et forced alignment |

## Limites connues

- Le détecteur des formules est phonétique et heuristique ; il doit être calibré avec des enregistrements variés.
- Recitation Segmenter V2 et Whisper Quran ne sont pas distribués avec le dépôt. Les options et interfaces existent, mais un adaptateur/modèle doit être ajouté séparément.
- L’alignement CTC est le plus fiable lorsque la suite de versets est déjà correcte.
- Le score final est une confiance calibrée interne, pas une probabilité statistique garantie.

## Variables API locale

```text
QAA_CPU_THREADS=0              # 0 = tous les cœurs sauf un
QAA_EXECUTION_PROVIDER=cpu     # fournisseur ONNX Runtime installé
```

## Validation

```bash
npm run build
npm test
npm run typecheck
```

La validation v0.1.9 couvre 8 fichiers de tests et 11 tests : activité adaptative, pont même verset, position partielle, formules spéciales, séquence, déduction et fenêtres.
