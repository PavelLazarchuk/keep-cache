import type { BaseCache } from './base';
import { LFUCache } from './lfu';
import { LRUCache } from './lru';
import type { CacheOptions, SetOptions } from './types';

export { LFUCache } from './lfu';
export { LRUCache } from './lru';
export type {
    CacheOptions,
    EvictionEvent,
    EvictionPolicy,
    EvictionReason,
    PolicyCacheOptions,
    SetOptions,
} from './types';

/**
 * A cache that picks its eviction policy from `options.policy` and forwards to
 * {@link LRUCache} or {@link LFUCache}.
 *
 * Importing this pulls in both policies. Import `keep-cache/lru` or
 * `keep-cache/lfu` directly when you know which one you want and would rather
 * the other never reach your bundle.
 */
export class Cache<K, V> implements Iterable<[K, V]> {
    private readonly inner: BaseCache<K, V>;

    constructor(options: CacheOptions<K, V> = {}) {
        const { policy = 'lru', ...rest } = options;

        if (policy !== 'lru' && policy !== 'lfu') {
            throw new TypeError(
                `keep-cache: \`policy\` must be 'lru' or 'lfu', got ${String(policy)}`
            );
        }

        this.inner = policy === 'lfu' ? new LFUCache<K, V>(rest) : new LRUCache<K, V>(rest);
    }

    get(key: K): V | undefined;
    get(key: K, fallback: V): V;
    get(key: K, fallback?: V): V | undefined {
        return this.inner.get(key, fallback as V);
    }

    peek(key: K): V | undefined {
        return this.inner.peek(key);
    }

    set(key: K, value: V, options?: SetOptions): this {
        this.inner.set(key, value, options);

        return this;
    }

    has(key: K): boolean {
        return this.inner.has(key);
    }

    delete(key: K): boolean {
        return this.inner.delete(key);
    }

    clear(): void {
        this.inner.clear();
    }

    purgeStale(): number {
        return this.inner.purgeStale();
    }

    get size(): number {
        return this.inner.size;
    }

    get calculatedSize(): number {
        return this.inner.calculatedSize;
    }

    keys(): IterableIterator<K> {
        return this.inner.keys();
    }

    values(): IterableIterator<V> {
        return this.inner.values();
    }

    entries(): IterableIterator<[K, V]> {
        return this.inner.entries();
    }

    [Symbol.iterator](): IterableIterator<[K, V]> {
        return this.inner.entries();
    }

    dispose(): void {
        this.inner.dispose();
    }
}
