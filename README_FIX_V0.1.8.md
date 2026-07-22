# Correctif v0.1.8 — résolution indépendante des workspaces npm

Ce correctif élimine la dépendance aux liens symboliques `node_modules/@quran-aligner/*` pour les opérations de build, de test et de typecheck.

## Correctifs

- alias TypeScript centralisés pour tous les packages internes ;
- génération des déclarations séparée de `tsup` pour `shared`, `core` et `local-client` ;
- résolution Vitest explicite de `@quran-aligner/shared` ;
- API locale compilée avec `core` et `shared` incorporés dans le bundle ;
- suppression automatique des anciens `.d.ts` et `.js` générés dans `src/` ;
- contrôle pré-build empêchant le retour de ces fichiers parasites ;
- `npm run build` effectue désormais un nettoyage propre avant compilation.

## Application

Extraire cette archive directement à la racine du projet, en remplaçant les fichiers existants.

Puis exécuter :

```powershell
npm run build
npm test
npm run typecheck
```

Il n'est plus nécessaire de lancer `npm run clean` séparément : le build le fait automatiquement.

## Validation réalisée

Les commandes ci-dessus ont été validées avec :

- Vite 8.1.5 ;
- TypeScript 5.9.3 ;
- Vitest 4.1.10 ;
- tous les liens `node_modules/@quran-aligner/*` temporairement supprimés.

Résultats :

- 7 workspaces compilés ;
- 4 fichiers de tests réussis ;
- 6 tests réussis ;
- typecheck réussi pour tous les workspaces.
