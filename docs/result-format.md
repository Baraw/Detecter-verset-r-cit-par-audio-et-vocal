# Format du résultat

Le résultat suit `schemaVersion: "1.0.0"`.

## Types de segments

### `ayah`

Un verset unique.

### `ayah-group`

Plusieurs versets partagent le même intervalle lorsque la frontière n’est pas suffisamment fiable.

### `special`

Segment non coranique identifié ou reclassé, par exemple une basmalah avant une autre sourate.

### `unmatched`

Silence, parole non reconnue ou confiance insuffisante.

## Détection et déduction

- `source: "detected"` : produit directement par les preuves acoustiques ;
- `source: "inferred"` : proposé par continuité entre deux détections fortes ;
- `source: "manually-confirmed"` : validé par l’utilisateur ;
- `source: "manually-edited"` : modifié par l’utilisateur.

Une interface ne doit jamais présenter une déduction comme une détection directe.

## Temps

- secondes décimales ;
- `start` inclusif ;
- `end` exclusif ;
- précision enregistrée au millième de seconde ;
- segments canoniques ordonnés chronologiquement.
