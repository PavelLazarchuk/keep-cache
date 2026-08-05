# keep-cache

## 1.0.1

### Patch Changes

- 76401cf: Fix `set()` evicting the very key it was writing. Overwriting an existing key with a heavier value made room only _after_ the new weight was installed, so the policy could pick that same key as the victim — under LFU a freshly written entry is the coldest thing in the cache, so `set(key, bigger)` could return with `key` absent while colder entries stayed resident. Room is now made before the write lands, which also means the entries that pay for it are reported to `onEvict` before the `'replace'` event rather than after.

## 1.0.0

### Major Changes

- Initial release.
- TypeScript support.
- Documentation.
