import { describe, expect, it, vi } from 'vitest';

import { Cache } from '../src/index';
import { LFUCache } from '../src/lfu';
import { LRUCache } from '../src/lru';

describe('maxSize', () => {
    it('tracks calculatedSize from sizeCalculation', () => {
        const cache = new LRUCache<string, string>({
            maxSize: 100,
            sizeCalculation: value => value.length,
        });

        cache.set('a', 'xxx').set('b', 'yyyyy');

        expect(cache.calculatedSize).toBe(8);
        expect(cache.size).toBe(2);
    });

    it('evicts in a loop until the incoming entry fits', () => {
        const evicted: string[] = [];
        const cache = new LRUCache<string, number>({
            maxSize: 10,
            onEvict: event => evicted.push(event.key),
        });

        cache.set('a', 1, { size: 3 });
        cache.set('b', 2, { size: 3 });
        cache.set('c', 3, { size: 3 });

        expect(cache.calculatedSize).toBe(9);

        cache.set('big', 4, { size: 9 });

        expect(evicted).toEqual(['a', 'b', 'c']);
        expect(cache.calculatedSize).toBe(9);
        expect([...cache.keys()]).toEqual(['big']);
    });

    it('reports the size reason for weight-driven evictions', () => {
        const onEvict = vi.fn();
        const cache = new LRUCache<string, number>({ maxSize: 5, onEvict });

        cache.set('a', 1, { size: 3 });
        cache.set('b', 2, { size: 3 });

        expect(onEvict).toHaveBeenCalledTimes(1);
        expect(onEvict).toHaveBeenCalledWith({ key: 'a', value: 1, reason: 'size' });
    });

    it('lets an explicit size override sizeCalculation', () => {
        const sizeCalculation = vi.fn(() => 4);
        const cache = new LRUCache<string, number>({ maxSize: 10, sizeCalculation });

        cache.set('a', 1, { size: 1 });

        expect(cache.calculatedSize).toBe(1);
        expect(sizeCalculation).not.toHaveBeenCalled();
    });

    it('calls sizeCalculation once per set, with the value and key', () => {
        const sizeCalculation = vi.fn((value: number) => value);
        const cache = new LRUCache<string, number>({ maxSize: 100, sizeCalculation });

        cache.set('a', 5);
        cache.get('a');
        cache.get('a');

        expect(sizeCalculation).toHaveBeenCalledTimes(1);
        expect(sizeCalculation).toHaveBeenCalledWith(5, 'a');
    });

    it('adjusts calculatedSize when an existing key is overwritten', () => {
        const cache = new LRUCache<string, string>({
            maxSize: 100,
            sizeCalculation: value => value.length,
        });

        cache.set('a', 'xxxxx');

        expect(cache.calculatedSize).toBe(5);

        cache.set('a', 'y');

        expect(cache.calculatedSize).toBe(1);
        expect(cache.size).toBe(1);
    });

    it('evicts when an overwrite pushes the total over the limit', () => {
        const onEvict = vi.fn();
        const cache = new LRUCache<string, string>({
            maxSize: 10,
            sizeCalculation: value => value.length,
            onEvict,
        });

        cache.set('a', 'xxx').set('b', 'yyy');
        cache.set('a', 'xxxxxxxxx');

        expect(onEvict.mock.calls.map(([event]) => [event.key, event.reason])).toEqual([
            ['b', 'size'],
            ['a', 'replace'],
        ]);
        expect(cache.calculatedSize).toBe(9);
        expect([...cache.keys()]).toEqual(['a']);
    });

    it('never lets an overwrite evict the very key it is writing', () => {
        const events: [string, string][] = [];
        const cache = new LFUCache<string, string>({
            maxSize: 10,
            onEvict: event => events.push([event.key, event.reason]),
        });

        cache.set('a', 'A', { size: 5 }).set('b', 'B', { size: 5 });
        cache.get('b');
        cache.get('b');

        cache.set('a', 'A2', { size: 9 });

        expect(cache.get('a')).toBe('A2');
        expect(cache.has('b')).toBe(false);
        expect(cache.calculatedSize).toBe(9);
        expect(events).toEqual([
            ['b', 'size'],
            ['a', 'replace'],
        ]);
    });

    it('throws a TypeError for an entry heavier than maxSize', () => {
        const cache = new LRUCache<string, number>({ maxSize: 10 });

        cache.set('keeper', 1, { size: 4 });

        expect(() => cache.set('oversized', 2, { size: 11 })).toThrow(TypeError);
        expect(cache.size).toBe(1);
        expect(cache.calculatedSize).toBe(4);
        expect(cache.has('keeper')).toBe(true);
    });

    it('throws a TypeError when no weight is available for an entry', () => {
        const cache = new LRUCache<string, number>({ maxSize: 10 });

        expect(() => cache.set('a', 1)).toThrow(TypeError);
        expect(cache.size).toBe(0);
    });

    it('throws a TypeError for a non-positive or non-finite weight', () => {
        const cache = new LRUCache<string, number>({ maxSize: 10 });

        expect(() => cache.set('a', 1, { size: 0 })).toThrow(TypeError);
        expect(() => cache.set('a', 1, { size: -2 })).toThrow(TypeError);
        expect(() => cache.set('a', 1, { size: Number.NaN })).toThrow(TypeError);
    });

    it('ignores weights entirely when maxSize is not set', () => {
        const sizeCalculation = vi.fn(() => 1000);
        const cache = new LRUCache<string, number>({ sizeCalculation });

        cache.set('a', 1).set('b', 2);

        expect(cache.calculatedSize).toBe(0);
        expect(sizeCalculation).not.toHaveBeenCalled();
    });

    it('applies max and maxSize together', () => {
        const cache = new LRUCache<string, number>({ max: 2, maxSize: 100 });

        cache.set('a', 1, { size: 10 });
        cache.set('b', 2, { size: 10 });
        cache.set('c', 3, { size: 10 });

        expect(cache.size).toBe(2);
        expect(cache.calculatedSize).toBe(20);
        expect(cache.has('a')).toBe(false);
    });

    it('restores calculatedSize to zero after delete and clear', () => {
        const cache = new LRUCache<string, number>({ maxSize: 100 });

        cache.set('a', 1, { size: 7 }).set('b', 2, { size: 3 });
        cache.delete('a');

        expect(cache.calculatedSize).toBe(3);

        cache.clear();

        expect(cache.calculatedSize).toBe(0);
    });

    it('applies weight limits under LFU too', () => {
        const cache = new LFUCache<string, number>({ maxSize: 10 });

        cache.set('a', 1, { size: 4 });
        cache.set('b', 2, { size: 4 });
        cache.get('a');
        cache.set('c', 3, { size: 4 });

        expect(cache.has('b')).toBe(false);
        expect(cache.has('a')).toBe(true);
        expect(cache.calculatedSize).toBe(8);
    });

    it('applies weight limits through the dispatching Cache', () => {
        const cache = new Cache<string, number>({ maxSize: 6, sizeCalculation: () => 2 });

        cache.set('a', 1).set('b', 2).set('c', 3).set('d', 4);

        expect(cache.calculatedSize).toBe(6);
        expect(cache.has('a')).toBe(false);
    });
});
