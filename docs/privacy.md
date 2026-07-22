# Confidentialité

## Navigateur

- le fichier est décodé dans la page ;
- les échantillons sont transférés vers un Web Worker local ;
- ONNX Runtime travaille localement ;
- le fichier n’est pas envoyé à un serveur ;
- les assets du modèle peuvent être téléchargés puis mis en cache.

## API locale

Le navigateur envoie le fichier uniquement à `127.0.0.1`. Le processus local le transmet à FFmpeg par flux mémoire, puis analyse le PCM. Aucun fichier permanent n’est créé.

## Quran.com facultatif

L’option de démonstration ne transmet que la référence `sourate:verset`. Elle ne transmet jamais l’audio.
