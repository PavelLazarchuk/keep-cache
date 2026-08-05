import { afterEach, describe, expect, it, vi } from 'vitest';

import { Cache } from '../src/index';
import { LFUCache } from '../src/lfu';
import { LRUCache } from '../src/lru';

afterEach(() => {
    vi.useRealTimers();
});

describe('iteration', () => {
    it('walks an LRU cache most-recently-used first', () => {
        const cache = new LRUCache<string, number>();

        cache.set('a', 1).set('b', 2).set('c', 3);
        cache.get('a');

        expect([...cache.keys()]).toEqual(['a', 'c', 'b']);
        expect([...cache.values()]).toEqual([1, 3, 2]);
        expect([...cache.entries()]).toEqual([
            ['a', 1],
            ['c', 3],
            ['b', 2],
        ]);
    });

    it('walks an LFU cache most-frequently-used first', () => {
        const cache = new LFUCache<string, number>();

        cache.set('a', 1).set('b', 2).set('c', 3);
        cache.get('b');
        cache.get('b');
        cache.get('c');

        expect([...cache.keys()]).toEqual(['b', 'c', 'a']);
    });

    it('is spreadable and for-of-able through Symbol.iterator', () => {
        const cache = new LRUCache<string, number>();

        cache.set('a', 1).set('b', 2);

        const collected: [string, number][] = [];

        for (const pair of cache) collected.push(pair);

        expect(collected).toEqual([
            ['b', 2],
            ['a', 1],
        ]);
        expect([...cache]).toEqual(collected);
        expect(Object.fromEntries(cache)).toEqual({ a: 1, b: 2 });
    });

    it('skips expired entries without removing them', () => {
        vi.useFakeTimers();

        const onEvict = vi.fn();
        const cache = new LRUCache<string, number>({ ttl: 100, onEvict });

        cache.set('stale', 1);
        vi.advanceTimersByTime(60);
        cache.set('fresh', 2);
        vi.advanceTimersByTime(60);

        expect([...cache.keys()]).toEqual(['fresh']);
        expect([...cache.values()]).toEqual([2]);
        expect([...cache.entries()]).toEqual([['fresh', 2]]);
        expect([...cache]).toEqual([['fresh', 2]]);
        expect(onEvict).not.toHaveBeenCalled();
        expect(cache.purgeStale()).toBe(1);
    });

    it('skips expired entries under LFU as well', () => {
        vi.useFakeTimers();

        const cache = new LFUCache<string, number>({ ttl: 100 });

        cache.set('a', 1);
        cache.get('a');
        vi.advanceTimersByTime(60);
        cache.set('b', 2);
        vi.advanceTimersByTime(60);

        expect([...cache.keys()]).toEqual(['b']);
    });

    it('tolerates deleting the current key mid-iteration', () => {
        const cache = new LRUCache<string, number>();

        cache.set('a', 1).set('b', 2).set('c', 3);

        const seen: string[] = [];

        for (const key of cache.keys()) {
            seen.push(key);
            cache.delete(key);
        }

        expect(seen).toEqual(['c', 'b', 'a']);
        expect(cache.size).toBe(0);
    });

    it('iterates an empty cache without yielding anything', () => {
        const cache = new LRUCache<string, number>();

        expect([...cache.keys()]).toEqual([]);
        expect([...cache.values()]).toEqual([]);
        expect([...cache.entries()]).toEqual([]);
    });

    it('iterates through the dispatching Cache', () => {
        const cache = new Cache<string, number>({ policy: 'lru' });

        cache.set('a', 1).set('b', 2);

        expect([...cache.keys()]).toEqual(['b', 'a']);
        expect([...cache.values()]).toEqual([2, 1]);
        expect([...cache.entries()]).toEqual([
            ['b', 2],
            ['a', 1],
        ]);
        expect([...cache]).toEqual([
            ['b', 2],
            ['a', 1],
        ]);
    });

    it('keeps object keys intact through iteration', () => {
        const alpha = { name: 'alpha' };
        const beta = { name: 'beta' };
        const cache = new LRUCache<{ name: string }, number>();

        cache.set(alpha, 1).set(beta, 2);

        expect([...cache.keys()]).toEqual([beta, alpha]);
        expect([...cache.keys()][0]).toBe(beta);
    });
});
