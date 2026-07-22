# Installation sous Windows

## Prérequis

- Node.js 20.11 ou supérieur
- npm fourni avec Node.js
- PowerShell ou Windows Terminal

Vérifier :

```powershell
node --version
npm --version
```

## Installation recommandée

Depuis la racine du projet :

```powershell
npm config set registry https://registry.npmjs.org/
npm cache verify
npm ci --foreground-scripts --loglevel verbose
```

`npm ci` est préférable à `npm install` car le projet fournit un lockfile reproductible.

L'installation peut télécharger plusieurs centaines de mégaoctets, notamment ONNX Runtime pour navigateur et pour Windows. Une phase apparemment immobile peut durer plusieurs minutes pendant l'extraction de `onnxruntime-node`.

## Si l'installation reste bloquée

Interrompre avec `Ctrl+C`, puis exécuter :

```powershell
Remove-Item -Recurse -Force node_modules -ErrorAction SilentlyContinue
npm cache clean --force
npm ci --registry=https://registry.npmjs.org/ --foreground-scripts --loglevel silly
```

Pour enregistrer le diagnostic :

```powershell
npm ci --registry=https://registry.npmjs.org/ --foreground-scripts --loglevel verbose 2>&1 | Tee-Object npm-install.log
```

## Installer uniquement la version navigateur

L'API locale ajoute `onnxruntime-node`, qui est une dépendance lourde. Pour travailler seulement sur le site navigateur :

```powershell
npm install --workspace=@quran-aligner/standalone --include-workspace-root --registry=https://registry.npmjs.org/
```

Cependant, npm peut encore résoudre l'ensemble du monorepo selon sa version. La méthode complète `npm ci` reste la plus fiable.
