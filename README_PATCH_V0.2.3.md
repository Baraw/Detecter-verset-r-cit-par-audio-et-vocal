# Patch v0.2.3 — benchmark utile et mesurable

## Changements

- `Équilibré — continu` devient le profil par défaut du moteur et de l'interface.
- Les profils redondants de bruit sont retirés du benchmark standard.
- Cinq profils d'usage finaux sont conservés.
- Ajout d'un benchmark facultatif par composants et tests d'ablation.
- Réutilisation du résultat équilibré pour éviter un calcul de référence en double.
- Ajout du bouton **Copier pour analyse**.
- Ajout des mesures détaillées : ONNX, fenêtres, secours, recherches, CTC, verrou de sourate, couverture avant/après, mémoire et temps par module.
- Nouveau score : 78 % qualité, 22 % vitesse.
- Documentation et skill mis à jour.

## Validation

```powershell
npm run typecheck
npm test
npm run build
```
