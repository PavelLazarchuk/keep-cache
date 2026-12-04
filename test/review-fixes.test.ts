import { afterEach, describe, expect, it, vi } from 'vitest';

import { LRUCache } from '../src/lru';
import type { EvictionEvent } from '../src/types';

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('autopurge timer delay', () => {
    it('clamps delays beyond the 32-bit setTimeout limit instead of spinning', () => {
        vi.useFakeTimers();

        const spy = vi.spyOn(globalThis, 'setTimeout');
        const day = 24 * 60 * 60 * 1000;
        const cache = new LRUCache<string, number>({ ttlAutopurge: true });

        cache.set('a', 1, { ttl: 30 * day });

        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.calls[0]?.[1]).toBe(2_147_483_647);

        vi.advanceTimersByTime(2_147_483_647);

        expect(cache.get('a')).toBe(1);
        expect(spy).toHaveBeenCalledTimes(2);

        vi.advanceTimersByTime(30 * day);

        expect(cache.size).toBe(0);
        expect(spy.mock.calls.length).toBeLessThan(5);

        cache.dispose();
    });
});

describe('size with lingering expired entries', () => {
    it('purges what it finds so later reads take the fast path', () => {
        vi.useFakeTimers();

        const events: EvictionEvent<string, number>[] = [];
        const cache = new LRUCache<string, number>({ onEvict: e => events.push(e) });

        for (let i = 0; i < 50; i++) cache.set(`k${i}`, i);
        cache.set('temp', 1, { ttl: 100 });
        vi.advanceTimersByTime(150);

        expect(cache.size).toBe(50);
        expect(events).toEqual([{ key: 'temp', value: 1, reason: 'ttl' }]);

        const now = vi.spyOn(Date, 'now');

        expect(cache.size).toBe(50);
        expect(cache.calculatedSize).toBe(0);
        expect(now.mock.calls.length).toBeLessThan(5);
    });
});

describe('dispose', () => {
    it('keeps the autopurge timer off for later writes', () => {
        vi.useFakeTimers();

        const spy = vi.spyOn(globalThis, 'setTimeout');
        const cache = new LRUCache<string, number>({ ttlAutopurge: true, ttl: 100 });

        cache.dispose();
        cache.set('a', 1);
        vi.advanceTimersByTime(200);

        expect(spy).not.toHaveBeenCalled();
        expect(cache.get('a')).toBeUndefined();
    });
});

describe('weights without maxSize', () => {
    it('warns once per process, for an explicit size or a sizeCalculation', async () => {
        vi.resetModules();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { LRUCache: Fresh } = await import('../src/lru');

        const cache = new Fresh<string, number>();
        cache.set('a', 1, { size: 3 });
        cache.set('b', 2, { size: 3 });
        new Fresh<string, number>({ sizeCalculation: () => 1 });

        expect(warn).toHaveBeenCalledTimes(1);
        expect(cache.calculatedSize).toBe(0);
    });

    it('warns for a sizeCalculation that has no maxSize to count against', async () => {
        vi.resetModules();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { LRUCache: Fresh } = await import('../src/lru');

        new Fresh<string, number>({ sizeCalculation: () => 1 });
        new Fresh<string, number>({ maxSize: 10, sizeCalculation: () => 1 });

        expect(warn).toHaveBeenCalledTimes(1);
    });
});

describe('size read from onEvict during a purge', () => {
    it('counts live entries without starting a nested purge', () => {
        vi.useFakeTimers();

        const log: string[] = [];
        const cache = new LRUCache<string, number>({
            onEvict: ({ key }) => log.push(`${key}:${cache.size}`),
        });

        cache.set('keep', 0);
        cache.set('a', 1, { ttl: 10 });
        cache.set('b', 2, { ttl: 10 });
        vi.advanceTimersByTime(20);

        expect(cache.size).toBe(1);
        expect(log).toEqual(['a:1', 'b:1']);
    });
});

describe('clear with a throwing onEvict', () => {
    it('delivers every event and rethrows a single error as is', () => {
        const seen: string[] = [];
        const boom = new Error('boom');
        const cache = new LRUCache<string, number>({
            onEvict: ({ key }) => {
                seen.push(key);
                if (key === 'a') throw boom;
            },
        });

        cache.set('a', 1).set('b', 2);

        expect(() => cache.clear()).toThrow(boom);
        expect(seen).toEqual(['a', 'b']);
        expect(cache.size).toBe(0);
    });

    it('aggregates several errors', () => {
        const cache = new LRUCache<string, number>({
            onEvict: ({ key }) => {
                throw new Error(key);
            },
        });

        cache.set('a', 1).set('b', 2);

        let caught: unknown;

        try {
            cache.clear();
        } catch (error) {
            caught = error;
        }

        expect(caught).toBeInstanceOf(AggregateError);
        expect((caught as AggregateError).errors.map(e => (e as Error).message)).toEqual([
            'a',
            'b',
        ]);
    });
});

describe('set at the limit with expired entries pending', () => {
    it('keeps tracking the new entry expiry after purging', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ max: 2 });

        cache.set('a', 1, { ttl: 10 });
        cache.set('b', 2);
        vi.advanceTimersByTime(20);
        cache.set('c', 3, { ttl: 10 });
        vi.advanceTimersByTime(20);

        expect(cache.size).toBe(1);
        expect(cache.purgeStale()).toBe(0);
    });
});
