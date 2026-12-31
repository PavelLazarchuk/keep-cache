# keep-cache

## 1.1.1

### Patch Changes

- cfd2040: The development toolchain moves to Vitest 5, tsup 9, size-limit 14 and Changesets 3, with minor updates across ESLint, Prettier and typescript-eslint. TypeScript stays on 6.0 because typescript-eslint does not support 6.1 and later yet.
  
  npm audit reports no vulnerabilities.

## 1.1.0

### Minor Changes

- a1992d9: Autopurge, `size` and eviction-callback fixes.

    - `ttlAutopurge` no longer spins when a TTL is longer than about 24.8 days: the timer delay is clamped to the 32-bit `setTimeout` limit and re-armed when it fires early.
    - `size` and `calculatedSize` purge the expired entries they find (each fires `onEvict` with `'ttl'`) instead of counting around them on every read, so they go back to O(1). Read from inside `onEvict` during a purge, they count live entries without starting a nested purge.
    - `set()` no longer loses track of a new entry's expiry when it purges at the limit.
    - `dispose()` keeps the autopurge timer off for later writes.
    - `clear()` delivers every `'clear'` event even when `onEvict` throws, then rethrows the error (or an `AggregateError` for several).
    - Entry weights without `maxSize` — a `size` passed to `set()` or a `sizeCalculation` — log a one-time `console.warn`, since they are silently ignored.

## 1.0.1

### Patch Changes

- 76401cf: Fix `set()` evicting the very key it was writing. Overwriting an existing key with a heavier value made room only _after_ the new weight was installed, so the policy could pick that same key as the victim — under LFU a freshly written entry is the coldest thing in the cache, so `set(key, bigger)` could return with `key` absent while colder entries stayed resident. Room is now made before the write lands, which also means the entries that pay for it are reported to `onEvict` before the `'replace'` event rather than after.

## 1.0.0

### Major Changes

- Initial release.
- TypeScript support.
- Documentation.
