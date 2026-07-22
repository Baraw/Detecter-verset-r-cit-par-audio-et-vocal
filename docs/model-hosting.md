# Hébergement du modèle

## Installation automatique

```bash
npm run assets:model
```

Le script lit `models/manifest.json`, télécharge les assets et crée `manifest.resolved.json`.

## Auto-hébergement

Le développeur peut copier les fichiers du dossier `apps/standalone/public/models/` vers son propre domaine puis fournir :

```ts
{
  modelBaseUrl: "https://static.example.org/quran-aligner/models/"
}
```

## Cache

Le Worker utilise Cache Storage lorsque disponible. Le modèle n’est donc normalement téléchargé qu’une fois par origine.

## Intégrité

Le script de téléchargement calcule les SHA-256 et les place dans `manifest.resolved.json`. Une future version pourra vérifier ces hashes dans le navigateur avant l’inférence.
