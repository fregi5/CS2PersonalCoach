# Engine Spotted normalization

`events.PlayerSpottersChanged` reports that Source 2's spotter relationship for
a target was updated. The parser then evaluates `target.IsSpottedBy(observer)`
for current participants. This is an engine spotted/radar relationship. It is
not field of view, map-geometry line of sight, smoke occlusion, player
attention, or actual visual perception.

Canonical output stores normalized set transitions, not every raw callback:

```text
raw callback
  -> read and sort current spotter IDs
  -> group by round + tick + spotted player
  -> retain the final set in that tick
  -> compare with the previous committed tick
  -> emit only a changed set
```

Repeated callbacks and intermediate sets within one tick remain diagnostic
counts. An unchanged final set produces no transition. Multiple spotters are
kept because a target may be engine-spotted by several observers at once.
`RoundStart` flushes the prior round and resets state without inventing removed
edges. `RoundEnd` and EOF flush pending groups so the final tick is retained.

`capabilities.engineSpotted.playerSpottersChangedObserved=false` means the Demo
did not provide this evidence. That differs from an available query returning
an empty set, which means callbacks were available but no spotter was present
in the reconstructed state at that tick.

The production canonical JSON contains normalized transitions. Raw callback
samples remain in `eventdiagnostic` reports so browser bundles are not inflated.
The Replay Bundle expands normalized added/removed members into its existing
raw-perception edge sidecar for compatibility; it does not include raw callback
history.

Real callback availability has been observed in the tested professional-match,
Perfect World platform, and Faceit demos. This cross-source observation does
not make the data FOV or LOS. It is one evidence input for a future Player
Information Engine, not the final visibility decision.
