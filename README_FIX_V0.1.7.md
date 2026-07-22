# Correctif v0.1.7

Ce lot sépare définitivement :

- les alias runtime Vite vers les sources TypeScript ;
- les alias de génération de déclarations vers les `.d.ts` déjà construits.

Il ajoute également :

- un préflight de workspace avant le build navigateur ;
- des événements typés dans `QuranAligner` ;
- un ordre d’exports TypeScript déterministe ;
- des configurations de déclarations dédiées au navigateur et au Web Component.

## Application

Copier le contenu à la racine du projet en remplaçant les fichiers, puis exécuter :

```powershell
npm run clean
npm run build
npm test
npm run typecheck
```

Validation effectuée avec Node 20+, npm workspaces, Vite 8.1.5 et TypeScript 5.9.3.
