import { afterEach, describe, expect, it, vi } from 'vitest';

import { LFUCache } from '../src/lfu';
import { LRUCache } from '../src/lru';

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('lazy TTL', () => {
    it('expires an entry once the clock passes expiresAt', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttl: 1000 });

        cache.set('a', 1);

        expect(cache.get('a')).toBe(1);

        vi.advanceTimersByTime(999);

        expect(cache.get('a')).toBe(1);

        vi.advanceTimersByTime(1);

        expect(cache.get('a')).toBeUndefined();
        expect(cache.has('a')).toBe(false);
    });

    it('reports an expired entry as missing from get, peek, has and size', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttl: 100 });

        cache.set('a', 1).set('b', 2);
        vi.advanceTimersByTime(150);

        expect(cache.peek('a')).toBeUndefined();
        expect(cache.has('a')).toBe(false);
        expect(cache.size).toBe(0);
        expect(cache.get('a', -1)).toBe(-1);
    });

    it('leaves the entry in place on peek but purges it on get', () => {
        vi.useFakeTimers();

        const onEvict = vi.fn();
        const cache = new LRUCache<string, number>({ ttl: 100, onEvict });

        cache.set('a', 1);
        vi.advanceTimersByTime(150);

        expect(cache.peek('a')).toBeUndefined();
        expect(onEvict).not.toHaveBeenCalled();

        expect(cache.get('a')).toBeUndefined();
        expect(onEvict).toHaveBeenCalledWith({ key: 'a', value: 1, reason: 'ttl' });
    });

    it('honours a per-entry ttl override', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttl: 1000 });

        cache.set('short', 1, { ttl: 100 });
        cache.set('long', 2);
        cache.set('forever', 3, { ttl: 0 });

        vi.advanceTimersByTime(200);

        expect(cache.has('short')).toBe(false);
        expect(cache.has('long')).toBe(true);

        vi.advanceTimersByTime(2000);

        expect(cache.has('long')).toBe(false);
        expect(cache.has('forever')).toBe(true);
    });

    it('never expires anything when no ttl is configured', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>();

        cache.set('a', 1);
        vi.advanceTimersByTime(10_000_000);

        expect(cache.get('a')).toBe(1);
        expect(cache.purgeStale()).toBe(0);
    });

    it('reports deleting an already-expired entry as false and purges it as ttl', () => {
        vi.useFakeTimers();

        const onEvict = vi.fn();
        const cache = new LRUCache<string, number>({ ttl: 100, onEvict });

        cache.set('a', 1);
        vi.advanceTimersByTime(150);

        expect(cache.has('a')).toBe(false);
        expect(cache.delete('a')).toBe(false);
        expect(onEvict).toHaveBeenCalledWith({ key: 'a', value: 1, reason: 'ttl' });
        expect(cache.size).toBe(0);
        expect(cache.delete('a')).toBe(false);
        expect(onEvict).toHaveBeenCalledTimes(1);
    });

    it('validates a per-entry ttl', () => {
        const cache = new LRUCache<string, number>();

        expect(() => cache.set('a', 1, { ttl: -5 })).toThrow(TypeError);
    });

    it('purgeStale removes expired entries and reports the count', () => {
        vi.useFakeTimers();

        const onEvict = vi.fn();
        const cache = new LRUCache<string, number>({ ttl: 100, onEvict });

        cache.set('a', 1).set('b', 2);
        cache.set('c', 3, { ttl: 10_000 });

        vi.advanceTimersByTime(150);

        expect(cache.purgeStale()).toBe(2);
        expect(cache.purgeStale()).toBe(0);
        expect(cache.size).toBe(1);
        expect(onEvict.mock.calls.map(([event]) => event.reason)).toEqual(['ttl', 'ttl']);
    });

    it('lets an entry outlive its TTL when the entry is reset by a later set', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttl: 100 });

        cache.set('a', 1);
        vi.advanceTimersByTime(80);
        cache.set('a', 2);
        vi.advanceTimersByTime(80);

        expect(cache.get('a')).toBe(2);
    });
});

describe('updateAgeOnGet', () => {
    it('restarts the countdown on a successful read', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttl: 100, updateAgeOnGet: true });

        cache.set('a', 1);

        for (let i = 0; i < 5; i++) {
            vi.advanceTimersByTime(80);
            expect(cache.get('a')).toBe(1);
        }

        vi.advanceTimersByTime(101);

        expect(cache.get('a')).toBeUndefined();
    });

    it('is not applied by peek', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttl: 100, updateAgeOnGet: true });

        cache.set('a', 1);
        vi.advanceTimersByTime(80);

        expect(cache.peek('a')).toBe(1);

        vi.advanceTimersByTime(30);

        expect(cache.get('a')).toBeUndefined();
    });

    it('does nothing for an entry without a ttl', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ updateAgeOnGet: true });

        cache.set('a', 1);
        vi.advanceTimersByTime(10_000);

        expect(cache.get('a')).toBe(1);
    });
});

describe('ttlAutopurge', () => {
    it('removes an expired entry without anyone touching the cache', () => {
        vi.useFakeTimers();

        const onEvict = vi.fn();
        const cache = new LRUCache<string, number>({ ttl: 100, ttlAutopurge: true, onEvict });

        cache.set('a', 1);

        expect(onEvict).not.toHaveBeenCalled();

        vi.advanceTimersByTime(101);

        expect(onEvict).toHaveBeenCalledWith({ key: 'a', value: 1, reason: 'ttl' });
        expect(cache.size).toBe(0);

        cache.dispose();
    });

    it('keeps exactly one timer and re-arms it for the next expiry', () => {
        vi.useFakeTimers();

        const setSpy = vi.spyOn(globalThis, 'setTimeout');
        const cache = new LRUCache<string, number>({ ttlAutopurge: true });

        cache.set('late', 1, { ttl: 1000 });
        cache.set('later', 2, { ttl: 2000 });
        cache.set('latest', 3, { ttl: 3000 });

        expect(setSpy).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(1001);

        expect(cache.has('late')).toBe(false);
        expect(cache.size).toBe(2);
        expect(setSpy).toHaveBeenCalledTimes(2);

        vi.advanceTimersByTime(1000);

        expect(cache.has('later')).toBe(false);
        expect(cache.size).toBe(1);

        vi.advanceTimersByTime(1000);

        expect(cache.size).toBe(0);

        cache.dispose();
    });

    it('re-arms when a later set introduces an earlier expiry', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttlAutopurge: true });

        cache.set('late', 1, { ttl: 5000 });
        cache.set('soon', 2, { ttl: 50 });

        vi.advanceTimersByTime(51);

        expect(cache.has('soon')).toBe(false);
        expect(cache.has('late')).toBe(true);

        cache.dispose();
    });

    it('unrefs the timer so it cannot hold a process open', () => {
        vi.useFakeTimers();

        const unref = vi.fn();

        vi.spyOn(globalThis, 'setTimeout').mockImplementation(
            () => ({ unref }) as unknown as ReturnType<typeof setTimeout>
        );

        const cache = new LRUCache<string, number>({ ttl: 100, ttlAutopurge: true });

        cache.set('a', 1);

        expect(unref).toHaveBeenCalledTimes(1);

        cache.dispose();
    });

    it('survives a runtime whose timer handle has no unref', () => {
        vi.useFakeTimers();

        vi.spyOn(globalThis, 'setTimeout').mockImplementation(
            () => 7 as unknown as ReturnType<typeof setTimeout>
        );

        const cache = new LRUCache<string, number>({ ttl: 100, ttlAutopurge: true });

        expect(() => cache.set('a', 1)).not.toThrow();

        cache.dispose();
    });

    it('dispose stops the timer', () => {
        vi.useFakeTimers();

        const onEvict = vi.fn();
        const cache = new LRUCache<string, number>({ ttl: 100, ttlAutopurge: true, onEvict });

        cache.set('a', 1);
        cache.dispose();
        cache.dispose();

        vi.advanceTimersByTime(500);

        expect(onEvict).not.toHaveBeenCalled();
    });

    it('clear stops the timer, and a later set arms a fresh one', () => {
        vi.useFakeTimers();

        const cache = new LFUCache<string, number>({ ttl: 100, ttlAutopurge: true });

        cache.set('a', 1);
        cache.clear();

        vi.advanceTimersByTime(500);

        expect(cache.size).toBe(0);

        cache.set('b', 2);
        vi.advanceTimersByTime(101);

        expect(cache.size).toBe(0);

        cache.dispose();
    });

    it('leaves the armed timer alone when a manual purge changes nothing', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttl: 100, ttlAutopurge: true });

        cache.set('a', 1);

        const setSpy = vi.spyOn(globalThis, 'setTimeout');

        expect(cache.purgeStale()).toBe(0);
        expect(setSpy).not.toHaveBeenCalled();

        vi.advanceTimersByTime(101);

        expect(cache.size).toBe(0);

        cache.dispose();
    });

    it('drops the timer once nothing is left to expire', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttl: 100, ttlAutopurge: true });

        cache.set('a', 1);
        vi.advanceTimersByTime(101);

        expect(vi.getTimerCount()).toBe(0);

        cache.dispose();
    });

    it('does no scheduling at all when ttlAutopurge is off', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttl: 100 });

        cache.set('a', 1);

        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('expired entries never crowd out live ones', () => {
    it('reclaims an expired entry instead of evicting a live one under LFU', () => {
        vi.useFakeTimers();

        const cache = new LFUCache<string, number>({ max: 2 });

        cache.set('hot', 1, { ttl: 1000 });

        for (let i = 0; i < 5; i++) cache.get('hot');

        cache.set('cold', 2);

        vi.advanceTimersByTime(1001);
        cache.set('fresh', 3);

        expect([...cache.keys()].sort()).toEqual(['cold', 'fresh']);
    });

    it('frees weight held by an expired entry before evicting for size', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ maxSize: 10 });

        cache.set('a', 1, { size: 8, ttl: 1000 });

        vi.advanceTimersByTime(1001);

        expect(cache.calculatedSize).toBe(0);

        cache.set('b', 2, { size: 8 });

        expect(cache.calculatedSize).toBe(8);
        expect([...cache.keys()]).toEqual(['b']);
    });

    it('reports an expired victim as ttl, not capacity', () => {
        vi.useFakeTimers();

        const reasons: string[] = [];
        const cache = new LRUCache<string, number>({
            max: 1,
            onEvict: event => reasons.push(`${event.key}:${event.reason}`),
        });

        cache.set('a', 1, { ttl: 1000 });

        vi.advanceTimersByTime(1001);
        cache.set('b', 2);

        expect(reasons).toEqual(['a:ttl']);
    });

    it('treats a write over an expired key as an insert, not a replace', () => {
        vi.useFakeTimers();

        const events: { key: string; value: number; reason: string }[] = [];
        const cache = new LRUCache<string, number>({ onEvict: event => events.push({ ...event }) });

        cache.set('a', 1, { ttl: 1000 });

        vi.advanceTimersByTime(1001);

        expect(cache.has('a')).toBe(false);

        cache.set('a', 2);

        expect(events).toEqual([{ key: 'a', value: 1, reason: 'ttl' }]);
        expect(cache.get('a')).toBe(2);
    });

    it('does not purge a value that onEvict wrote back during the same sweep', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({
            onEvict: event => {
                if (event.reason === 'ttl' && event.value === 1) cache.set(event.key, 2);
            },
        });

        cache.set('a', 1, { ttl: 1000 });

        vi.advanceTimersByTime(1001);

        expect(cache.purgeStale()).toBe(1);
        expect(cache.get('a')).toBe(2);
    });

    it('repairs the expiry hint left behind by a lazy removal', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>();

        for (let i = 0; i < 50; i++) cache.set(`long${i}`, i, { ttl: 10_000 });
        cache.set('temp', 1, { ttl: 100 });

        vi.advanceTimersByTime(150);

        expect(cache.get('temp')).toBeUndefined();
        expect(cache.size).toBe(50);

        const now = vi.spyOn(Date, 'now');

        expect(cache.size).toBe(50);
        expect(now.mock.calls.length).toBeLessThan(5);
    });

    it('does not drop a surviving expiry while repairing the hint', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>();

        cache.set('soon', 1, { ttl: 100 });
        cache.set('later', 2, { ttl: 10_000 });

        vi.advanceTimersByTime(150);

        expect(cache.get('soon')).toBeUndefined();
        expect(cache.size).toBe(1);

        vi.advanceTimersByTime(10_000);

        expect(cache.size).toBe(0);
    });

    it('repairs the hint from calculatedSize too', () => {
        vi.useFakeTimers();

        const cache = new LFUCache<string, number>({ maxSize: 1000 });

        for (let i = 0; i < 50; i++) cache.set(`long${i}`, i, { size: 1, ttl: 10_000 });
        cache.set('temp', 2, { size: 3, ttl: 100 });

        vi.advanceTimersByTime(150);

        expect(cache.delete('temp')).toBe(false);
        expect(cache.calculatedSize).toBe(50);

        const now = vi.spyOn(Date, 'now');

        expect(cache.calculatedSize).toBe(50);
        expect(now.mock.calls.length).toBeLessThan(5);
    });

    it('keeps autopurge armed when a tick finds nothing expired', () => {
        vi.useFakeTimers();

        const cache = new LRUCache<string, number>({ ttlAutopurge: true, updateAgeOnGet: true });

        cache.set('a', 1, { ttl: 1000 });

        vi.advanceTimersByTime(900);
        expect(cache.get('a')).toBe(1);

        vi.advanceTimersByTime(200);
        expect(cache.size).toBe(1);

        vi.advanceTimersByTime(1000);
        expect(cache.size).toBe(0);

        cache.dispose();
    });
});
