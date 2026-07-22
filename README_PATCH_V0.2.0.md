# Patch v0.2.0

## Interface standalone

- zone d’upload BeerCSS visible, cliquable, accessible au clavier et compatible glisser-déposer ;
- icône d’upload et texte indiquant formats, taille et durée maximales ;
- métadonnées du fichier affichées après sélection ;
- snackbar BeerCSS après ajout ou erreur ;
- bouton Analyser désactivé tant qu’aucun fichier valide n’est prêt ;
- bouton Annuler actif uniquement pendant l’analyse ;
- classes `border vertical-margin padding small-blur` sur tous les `<details>` ;
- icône thématique et flèche animée dans chaque `<summary>`.

## Modèles

- le build exécute désormais `npm run assets` ;
- téléchargement automatique du modèle Tilawa ;
- téléchargement automatique des snapshots Hugging Face Recitation Segmenter V2 et Whisper Quran s’ils sont absents ;
- reprise des fichiers `.part` ;
- révision Hugging Face enregistrée dans `.complete.json` ;
- copie vers le standalone et l’API locale ;
- `QAA_SKIP_OPTIONAL_MODELS=1` permet un build volontairement sans modèles optionnels ;
- `QAA_FORCE_OPTIONAL_MODELS=1` force leur renouvellement.

## Documentation

- ajout de `DOCUMENTATION_COMPLETE.md` ;
- ajout du skill local `skills/quran-audio-aligner/SKILL.md` ;
- mise à jour de README, architecture, licences, sources et validation.

## Validation effectuée

```powershell
npm run typecheck
npm test
npm run build -w @quran-aligner/standalone
```

- typecheck des 7 workspaces : réussi ;
- 8 suites et 11 tests : réussis ;
- build standalone : réussi ;
- serveur Vite : réponse HTTP 200 avec COOP/COEP.

Le téléchargement distant réel des modèles Hugging Face n’a pas pu être exécuté dans l’environnement de génération, dont la résolution DNS externe est désactivée.
