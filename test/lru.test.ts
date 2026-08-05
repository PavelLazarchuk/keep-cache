import { describe, expect, it, vi } from 'vitest';

import { Cache } from '../src/index';
import { LRUCache } from '../src/lru';

describe('LRUCache', () => {
    it('evicts the least recently used entry when max is exceeded', () => {
        const cache = new LRUCache<string, number>({ max: 3 });

        cache.set('a', 1).set('b', 2).set('c', 3);
        cache.set('d', 4);

        expect(cache.has('a')).toBe(false);
        expect([...cache.keys()]).toEqual(['d', 'c', 'b']);
    });

    it('promotes an entry on get, so the next victim changes', () => {
        const cache = new LRUCache<string, number>({ max: 3 });

        cache.set('a', 1).set('b', 2).set('c', 3);
        expect(cache.get('a')).toBe(1);

        cache.set('d', 4);

        expect(cache.has('a')).toBe(true);
        expect(cache.has('b')).toBe(false);
        expect([...cache.keys()]).toEqual(['d', 'a', 'c']);
    });

    it('promotes an entry when set overwrites an existing key', () => {
        const cache = new LRUCache<string, number>({ max: 2 });

        cache.set('a', 1).set('b', 2);
        cache.set('a', 10);
        cache.set('c', 3);

        expect(cache.get('a')).toBe(10);
        expect(cache.has('b')).toBe(false);
    });

    it('does not promote on peek or has', () => {
        const cache = new LRUCache<string, number>({ max: 2 });

        cache.set('a', 1).set('b', 2);
        expect(cache.peek('a')).toBe(1);
        expect(cache.has('a')).toBe(true);

        cache.set('c', 3);

        expect(cache.has('a')).toBe(false);
        expect(cache.has('b')).toBe(true);
    });

    it('returns the fallback for a missing key and undefined without one', () => {
        const cache = new LRUCache<string, number>();

        expect(cache.get('nope')).toBeUndefined();
        expect(cache.get('nope', 42)).toBe(42);
        expect(cache.peek('nope')).toBeUndefined();
    });

    it('reports size and honours delete and clear', () => {
        const cache = new LRUCache<string, number>();

        cache.set('a', 1).set('b', 2);

        expect(cache.size).toBe(2);
        expect(cache.delete('a')).toBe(true);
        expect(cache.delete('a')).toBe(false);
        expect(cache.size).toBe(1);

        cache.clear();

        expect(cache.size).toBe(0);
        expect(cache.calculatedSize).toBe(0);
        expect([...cache.entries()]).toEqual([]);
    });

    it('grows without bound when max is omitted', () => {
        const cache = new LRUCache<number, number>();

        for (let i = 0; i < 500; i++) cache.set(i, i);

        expect(cache.size).toBe(500);
        expect(cache.get(0)).toBe(0);
    });

    it('picks the right victim after the eviction cursor is exhausted', () => {
        const cache = new LRUCache<string, number>({ max: 2 });

        cache.set('a', 1).set('b', 2);
        cache.delete('a');
        cache.delete('b');

        cache.set('c', 3).set('d', 4);
        cache.get('c');
        cache.set('e', 5);

        expect(cache.has('d')).toBe(false);
        expect([...cache.keys()]).toEqual(['e', 'c']);
    });

    it('picks the right victim after clear', () => {
        const cache = new LRUCache<string, number>({ max: 2 });

        cache.set('a', 1).set('b', 2).set('c', 3);
        cache.clear();

        cache.set('x', 1).set('y', 2);
        cache.get('x');
        cache.set('z', 3);

        expect(cache.has('y')).toBe(false);
        expect([...cache.keys()]).toEqual(['z', 'x']);
    });

    it('matches a reference LRU over a long randomised workload', () => {
        const max = 24;
        const cache = new LRUCache<string, number>({ max });
        let reference: string[] = [];

        const use = (key: string) => {
            reference = [key, ...reference.filter(k => k !== key)].slice(0, max);
        };

        let seed = 1;
        const next = (bound: number) => {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;

            return seed % bound;
        };

        for (let step = 0; step < 20_000; step++) {
            const key = `k${next(max * 3)}`;
            const roll = next(10);

            if (roll < 5) {
                cache.set(key, step);
                use(key);
            } else if (roll < 9) {
                if (cache.get(key) !== undefined) use(key);
            } else {
                cache.delete(key);
                reference = reference.filter(k => k !== key);
            }

            expect([...cache.keys()]).toEqual(reference);
        }

        expect(cache.size).toBeLessThanOrEqual(max);
    });

    it('supports object keys by identity', () => {
        const first = { id: 1 };
        const second = { id: 1 };
        const cache = new LRUCache<object, string>({ max: 2 });

        cache.set(first, 'first').set(second, 'second');

        expect(cache.get(first)).toBe('first');
        expect(cache.get(second)).toBe('second');
        expect(cache.get({ id: 1 })).toBeUndefined();

        cache.delete(first);

        expect(cache.size).toBe(1);
    });

    it('set returns the cache for chaining', () => {
        const cache = new LRUCache<string, number>();

        expect(cache.set('a', 1)).toBe(cache);
    });

    it('dispose is idempotent and harmless without autopurge', () => {
        const cache = new LRUCache<string, number>();

        cache.set('a', 1);
        cache.dispose();
        cache.dispose();

        expect(cache.get('a')).toBe(1);
    });

    it('rejects invalid options', () => {
        expect(() => new LRUCache({ max: 0 })).toThrow(TypeError);
        expect(() => new LRUCache({ max: 1.5 })).toThrow(TypeError);
        expect(() => new LRUCache({ max: -1 })).toThrow(TypeError);
        expect(() => new LRUCache({ maxSize: 0 })).toThrow(TypeError);
        expect(() => new LRUCache({ maxSize: Number.POSITIVE_INFINITY })).toThrow(TypeError);
        expect(() => new LRUCache({ ttl: -1 })).toThrow(TypeError);
        expect(() => new LRUCache({ ttl: Number.NaN })).toThrow(TypeError);
        expect(() => new LRUCache({ sizeCalculation: 1 as never })).toThrow(TypeError);
        expect(() => new LRUCache({ onEvict: 'nope' as never })).toThrow(TypeError);
    });

    it('accepts explicit zero and undefined for the optional numbers', () => {
        const cache = new LRUCache<string, number>({ ttl: 0, max: undefined, maxSize: undefined });

        cache.set('a', 1);

        expect(cache.get('a')).toBe(1);
        expect(cache.calculatedSize).toBe(0);
    });
});

describe('Cache policy dispatch', () => {
    it('defaults to LRU', () => {
        const cache = new Cache<string, number>({ max: 2 });

        cache.set('a', 1).set('b', 2);
        cache.get('a');
        cache.set('c', 3);

        expect(cache.has('a')).toBe(true);
        expect(cache.has('b')).toBe(false);
    });

    it('forwards every member to the selected policy', () => {
        const onEvict = vi.fn();
        const cache = new Cache<string, number>({ policy: 'lfu', max: 2, ttl: 1000, onEvict });

        expect(cache.set('a', 1)).toBe(cache);
        cache.set('b', 2);

        expect(cache.get('a')).toBe(1);
        expect(cache.get('missing', 7)).toBe(7);
        expect(cache.peek('b')).toBe(2);
        expect(cache.has('b')).toBe(true);
        expect(cache.size).toBe(2);
        expect(cache.calculatedSize).toBe(0);
        expect([...cache.keys()]).toEqual(['a', 'b']);
        expect([...cache.values()]).toEqual([1, 2]);
        expect([...cache.entries()]).toEqual([
            ['a', 1],
            ['b', 2],
        ]);
        expect([...cache]).toEqual([
            ['a', 1],
            ['b', 2],
        ]);
        expect(cache.purgeStale()).toBe(0);
        expect(cache.delete('b')).toBe(true);

        cache.clear();
        cache.dispose();

        expect(cache.size).toBe(0);
        expect(onEvict).toHaveBeenCalledTimes(2);
    });

    it('rejects an unknown policy', () => {
        expect(() => new Cache({ policy: 'mru' as never })).toThrow(TypeError);
    });

    it('constructs with no options at all', () => {
        const cache = new Cache<string, number>();

        cache.set('a', 1);

        expect(cache.get('a')).toBe(1);
    });
});
