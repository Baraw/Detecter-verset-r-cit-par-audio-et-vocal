# Correctif v0.2.6 — lancement npm sous Windows

## Erreur corrigée

```text
Installation ou mise à jour des dépendances npm…
ÉCHEC : spawn EINVAL
```

Sous Windows, `npm.cmd` est un script de commande et non un exécutable natif. Le lanceur l'appelait directement avec `child_process.spawn()`, ce qui peut produire `EINVAL` selon la version de Node.js et l'environnement Windows.

## Correctif

Tous les appels npm du lanceur passent désormais explicitement par :

```text
cmd.exe /d /s /c call npm.cmd ...
```

Cela concerne :

- `npm install` ;
- `npm run build` ;
- le démarrage de l'API locale ;
- le démarrage du serveur web.

Le correctif fonctionne également lorsque le chemin du projet contient des espaces ou des caractères accentués.

## Journal d'erreur

En cas d'échec, le détail complet est enregistré dans :

```text
.qaa/launcher-error.log
```

## Utilisation

Remplacer les fichiers du patch, puis double-cliquer sur :

```text
LANCER_QURAN_AUDIO_ALIGNER.cmd
```
