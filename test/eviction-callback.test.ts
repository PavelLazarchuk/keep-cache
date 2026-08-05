import { afterEach, describe, expect, it, vi } from 'vitest';

import { LFUCache } from '../src/lfu';
import { LRUCache } from '../src/lru';
import type { EvictionEvent, EvictionReason } from '../src/types';

afterEach(() => {
    vi.useRealTimers();
});

function record() {
    const events: EvictionEvent<string, number>[] = [];

    return { events, onEvict: (event: EvictionEvent<string, number>) => events.push(event) };
}

describe('onEvict reasons', () => {
    it('fires capacity exactly once when max is exceeded', () => {
        const { events, onEvict } = record();
        const cache = new LRUCache<string, number>({ max: 1, onEvict });

        cache.set('a', 1);
        cache.set('b', 2);

        expect(events).toEqual([{ key: 'a', value: 1, reason: 'capacity' }]);
    });

    it('fires size exactly once when maxSize is exceeded', () => {
        const { events, onEvict } = record();
        const cache = new LRUCache<string, number>({ maxSize: 4, onEvict });

        cache.set('a', 1, { size: 3 });
        cache.set('b', 2, { size: 3 });

        expect(events).toEqual([{ key: 'a', value: 1, reason: 'size' }]);
    });

    it('fires ttl exactly once when an expired entry is read', () => {
        vi.useFakeTimers();

        const { events, onEvict } = record();
        const cache = new LRUCache<string, number>({ ttl: 50, onEvict });

        cache.set('a', 1);
        vi.advanceTimersByTime(60);

        cache.get('a');
        cache.get('a');

        expect(events).toEqual([{ key: 'a', value: 1, reason: 'ttl' }]);
    });

    it('fires delete exactly once for an explicit delete', () => {
        const { events, onEvict } = record();
        const cache = new LRUCache<string, number>({ onEvict });

        cache.set('a', 1);

        expect(cache.delete('a')).toBe(true);
        expect(cache.delete('a')).toBe(false);
        expect(events).toEqual([{ key: 'a', value: 1, reason: 'delete' }]);
    });

    it('fires clear once per entry', () => {
        const { events, onEvict } = record();
        const cache = new LRUCache<string, number>({ onEvict });

        cache.set('a', 1).set('b', 2);
        cache.clear();
        cache.clear();

        expect(events).toEqual([
            { key: 'a', value: 1, reason: 'clear' },
            { key: 'b', value: 2, reason: 'clear' },
        ]);
    });

    it('fires replace exactly once, carrying the old value', () => {
        const { events, onEvict } = record();
        const cache = new LRUCache<string, number>({ onEvict });

        cache.set('a', 1);
        cache.set('a', 2);

        expect(events).toEqual([{ key: 'a', value: 1, reason: 'replace' }]);
        expect(cache.get('a')).toBe(2);
    });

    it('covers all six reasons across one lifecycle', () => {
        vi.useFakeTimers();

        const seen = new Set<EvictionReason>();
        const cache = new LRUCache<string, number>({
            max: 2,
            maxSize: 10,
            ttl: 1000,
            onEvict: event => seen.add(event.reason),
        });

        cache.set('a', 1, { size: 1 });
        cache.set('a', 11, { size: 1 });
        cache.set('b', 2, { size: 1 });
        cache.set('c', 3, { size: 1 });
        cache.delete('c');
        cache.set('d', 4, { size: 9 });
        cache.set('e', 5, { size: 9 });
        vi.advanceTimersByTime(2000);
        cache.get('e');
        cache.set('f', 6, { size: 1 });
        cache.clear();

        expect([...seen].sort()).toEqual(['capacity', 'clear', 'delete', 'replace', 'size', 'ttl']);
    });
});

describe('onEvict ordering and reentrancy', () => {
    it('runs after the entry is gone from the cache', () => {
        let sizeInsideCallback = -1;
        let stillPresent = true;
        const cache = new LRUCache<string, number>({
            max: 1,
            onEvict: event => {
                sizeInsideCallback = cache.size;
                stillPresent = cache.has(event.key);
            },
        });

        cache.set('a', 1);
        cache.set('b', 2);

        expect(sizeInsideCallback).toBe(0);
        expect(stillPresent).toBe(false);
    });

    it('tolerates a reentrant set inside the callback', () => {
        const cache = new LRUCache<string, number>({
            max: 2,
            onEvict: event => {
                if (event.reason === 'capacity') cache.set('recycled', event.value);
            },
        });

        cache.set('a', 1).set('b', 2).set('c', 3);

        expect(cache.size).toBe(2);
        expect([...cache.keys()]).toEqual(['c', 'recycled']);
        expect(cache.get('recycled')).toBe(2);
    });

    it('re-enforces max when the callback refills the cache while room is being made', () => {
        let refilled = false;
        const cache = new LRUCache<string, number>({
            max: 3,
            maxSize: 100,
            onEvict: event => {
                if (event.reason !== 'size' || refilled) return;

                refilled = true;
                cache.set('x', 8, { size: 1 });
                cache.set('y', 9, { size: 1 });
            },
        });

        cache.set('heavy', 1, { size: 60 });
        cache.set('light', 2, { size: 1 });

        cache.set('incoming', 3, { size: 50 });

        expect(cache.size).toBe(3);
        expect(cache.calculatedSize).toBe(52);
        expect([...cache.keys()]).toEqual(['incoming', 'y', 'x']);
    });

    it('tolerates a reentrant delete inside the callback', () => {
        const cache = new LRUCache<string, number>({
            max: 2,
            onEvict: event => {
                if (event.reason === 'capacity') cache.delete('b');
            },
        });

        cache.set('a', 1).set('b', 2).set('c', 3);

        expect(cache.size).toBe(1);
        expect([...cache.keys()]).toEqual(['c']);
    });

    it('tolerates a reentrant clear inside the callback', () => {
        let cleared = false;
        const cache = new LRUCache<string, number>({
            max: 2,
            onEvict: event => {
                if (event.reason !== 'capacity' || cleared) return;

                cleared = true;
                cache.clear();
            },
        });

        cache.set('a', 1).set('b', 2).set('c', 3);

        expect(cache.size).toBe(1);
        expect(cache.get('c')).toBe(3);
    });

    it('tolerates a reentrant purgeStale inside the callback', () => {
        vi.useFakeTimers();

        const reasons: EvictionReason[] = [];
        const cache = new LRUCache<string, number>({
            ttl: 50,
            onEvict: event => {
                reasons.push(event.reason);
                cache.purgeStale();
            },
        });

        cache.set('a', 1).set('b', 2).set('c', 3);
        vi.advanceTimersByTime(60);

        expect(cache.purgeStale()).toBeGreaterThan(0);
        expect(reasons).toEqual(['ttl', 'ttl', 'ttl']);
        expect(cache.size).toBe(0);
    });

    it('lets a throwing callback propagate rather than swallowing it', () => {
        const cache = new LRUCache<string, number>({
            max: 1,
            onEvict: () => {
                throw new Error('boom');
            },
        });

        cache.set('a', 1);

        expect(() => cache.set('b', 2)).toThrow('boom');
    });

    it('works the same under LFU', () => {
        const { events, onEvict } = record();
        const cache = new LFUCache<string, number>({ max: 1, onEvict });

        cache.set('a', 1);
        cache.set('a', 2);
        cache.set('b', 3);
        cache.delete('b');

        expect(events.map(event => event.reason)).toEqual(['replace', 'capacity', 'delete']);
    });

    it('is optional', () => {
        const cache = new LRUCache<string, number>({ max: 1 });

        expect(() => cache.set('a', 1).set('b', 2).clear()).not.toThrow();
    });
});
