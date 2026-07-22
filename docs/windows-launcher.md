# Lanceur local Windows

Le fichier `LANCER_QURAN_AUDIO_ALIGNER.cmd`, placé à la racine du projet, est le point d’entrée recommandé sous Windows.

## Ce qu’il fait

1. vérifie que Node.js 20.11 ou supérieur est disponible ;
2. installe ou actualise les dépendances npm lorsque `package-lock.json` a changé ;
3. calcule une empreinte des sources, configurations et scripts ;
4. exécute `npm run build` uniquement si les sources sont plus récentes que le dernier build ou si les sorties sont absentes ;
5. démarre l’API locale sur `http://127.0.0.1:17863` ;
6. démarre l’application web sur `http://127.0.0.1:4173` ;
7. attend que les deux services répondent ;
8. ouvre automatiquement la page dans le navigateur.

L’état du dernier build est conservé dans `.qaa/build-state.json`. Ce dossier est généré localement et ignoré par Git.

## Utilisation

Double-cliquer sur :

```text
LANCER_QURAN_AUDIO_ALIGNER.cmd
```

La fenêtre doit rester ouverte pendant l’utilisation. `Ctrl+C` arrête les serveurs lancés par le script.

## Reconstruction automatique

Une reconstruction est déclenchée lorsqu’un fichier de code, une configuration, un manifeste de modèle ou un script de build a changé. Une simple modification de documentation ne force pas de recompilation.

## FFmpeg

`npm run build` télécharge automatiquement un binaire FFmpeg local dans :

```text
apps/local-api/bin/ffmpeg.exe
```

L’API le sélectionne avant la commande `ffmpeg` du système. Pour imposer un autre binaire :

```powershell
$env:QAA_FFMPEG_PATH="C:\outils\ffmpeg\bin\ffmpeg.exe"
```

Pour désactiver le téléchargement automatique :

```powershell
$env:QAA_SKIP_LOCAL_FFMPEG="1"
npm run build
```
