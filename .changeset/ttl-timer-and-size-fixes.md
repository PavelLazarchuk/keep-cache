---
'keep-cache': minor
---

Autopurge, `size` and eviction-callback fixes.

- `ttlAutopurge` no longer spins when a TTL is longer than about 24.8 days: the timer delay is clamped to the 32-bit `setTimeout` limit and re-armed when it fires early.
- `size` and `calculatedSize` purge the expired entries they find (each fires `onEvict` with `'ttl'`) instead of counting around them on every read, so they go back to O(1). Read from inside `onEvict` during a purge, they count live entries without starting a nested purge.
- `set()` no longer loses track of a new entry's expiry when it purges at the limit.
- `dispose()` keeps the autopurge timer off for later writes.
- `clear()` delivers every `'clear'` event even when `onEvict` throws, then rethrows the error (or an `AggregateError` for several).
- Entry weights without `maxSize` — a `size` passed to `set()` or a `sizeCalculation` — log a one-time `console.warn`, since they are silently ignored.
