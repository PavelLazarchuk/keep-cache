import { describe, expect, it, vi } from 'vitest';

import { LFUCache } from '../src/lfu';

describe('LFUCache', () => {
    it('evicts the least frequently used entry', () => {
        const cache = new LFUCache<string, number>({ max: 3 });

        cache.set('a', 1).set('b', 2).set('c', 3);
        cache.get('a');
        cache.get('a');
        cache.get('b');

        cache.set('d', 4);

        expect(cache.has('c')).toBe(false);
        expect(cache.has('a')).toBe(true);
        expect(cache.has('b')).toBe(true);
    });

    it('breaks ties inside a frequency bucket as LRU', () => {
        const cache = new LFUCache<string, number>({ max: 3 });

        cache.set('a', 1).set('b', 2).set('c', 3);
        cache.set('d', 4);

        expect(cache.has('a')).toBe(false);
        expect(cache.has('b')).toBe(true);

        cache.get('b');
        cache.get('c');
        cache.get('d');
        cache.set('e', 5);

        expect(cache.has('b')).toBe(false);
        expect(cache.has('c')).toBe(true);
    });

    it('counts an overwriting set as an access', () => {
        const cache = new LFUCache<string, number>({ max: 2 });

        cache.set('a', 1).set('b', 2);
        cache.set('a', 10);
        cache.set('c', 3);

        expect(cache.has('b')).toBe(false);
        expect(cache.get('a')).toBe(10);
    });

    it('does not count peek or has as an access', () => {
        const cache = new LFUCache<string, number>({ max: 2 });

        cache.set('a', 1).set('b', 2);
        cache.get('a');

        expect(cache.peek('b')).toBe(2);
        expect(cache.has('b')).toBe(true);

        cache.set('c', 3);

        expect(cache.has('b')).toBe(false);
        expect(cache.has('a')).toBe(true);
    });

    it('iterates most-frequently-used first', () => {
        const cache = new LFUCache<string, number>({ max: 3 });

        cache.set('a', 1).set('b', 2).set('c', 3);
        cache.get('c');
        cache.get('c');
        cache.get('b');

        expect([...cache.keys()]).toEqual(['c', 'b', 'a']);
        expect([...cache.values()]).toEqual([3, 2, 1]);
    });

    it('recomputes the minimum frequency after the coldest key is deleted', () => {
        const cache = new LFUCache<string, number>({ max: 3 });

        cache.set('a', 1).set('b', 2).set('c', 3);
        cache.get('b');
        cache.get('c');
        expect(cache.delete('a')).toBe(true);

        cache.set('d', 4);
        cache.set('e', 5);

        expect(cache.has('d')).toBe(false);
        expect(cache.has('b')).toBe(true);
        expect(cache.has('c')).toBe(true);
        expect(cache.has('e')).toBe(true);
    });

    it('rescans for the minimum frequency mid-eviction, after the min bucket empties', () => {
        const evicted: string[] = [];
        const cache = new LFUCache<string, number>({
            maxSize: 10,
            onEvict: event => evicted.push(event.key),
        });

        cache.set('a', 1, { size: 2 });
        cache.set('b', 2, { size: 2 });
        cache.set('c', 3, { size: 2 });
        cache.set('d', 4, { size: 2 });
        cache.get('a');
        cache.get('a');
        cache.get('b');
        cache.get('b');
        cache.get('c');
        cache.get('a');

        cache.set('e', 5, { size: 6 });

        expect(evicted).toEqual(['d', 'c']);
        expect(cache.has('a')).toBe(true);
        expect(cache.has('b')).toBe(true);
        expect(cache.has('e')).toBe(true);
        expect(cache.calculatedSize).toBe(10);
    });

    it('keeps working after clear wipes the frequency buckets', () => {
        const cache = new LFUCache<string, number>({ max: 2 });

        cache.set('a', 1).set('b', 2);
        cache.get('a');
        cache.clear();

        cache.set('x', 10).set('y', 20);
        cache.get('y');
        cache.set('z', 30);

        expect(cache.has('x')).toBe(false);
        expect(cache.has('y')).toBe(true);
        expect(cache.has('z')).toBe(true);
    });

    it('lets a formerly hot key decay until it becomes the victim', () => {
        const cache = new LFUCache<string, number>({ max: 2 });

        cache.set('a', 1);
        for (let i = 0; i < 60; i++) cache.get('a');

        cache.set('b', 2);
        cache.get('b');

        const control = new LFUCache<string, number>({ max: 2 });

        control.set('a', 1);
        for (let i = 0; i < 60; i++) control.get('a');
        control.set('b', 2);
        control.get('b');
        control.set('c', 3);

        expect(control.has('a')).toBe(true);
        expect(control.has('b')).toBe(false);

        for (let i = 0; i < 200; i++) cache.get('b');

        cache.set('c', 3);

        expect(cache.has('a')).toBe(false);
        expect(cache.has('b')).toBe(true);
        expect(cache.has('c')).toBe(true);
    });

    it('decays on the flat threshold when max is not set', () => {
        const cache = new LFUCache<string, number>({ maxSize: 100, sizeCalculation: () => 1 });

        cache.set('hot', 1);
        for (let i = 0; i < 2000; i++) cache.get('hot');

        cache.set('cold', 2);
        for (let i = 0; i < 2000; i++) cache.get('cold');

        for (let i = 0; i < 98; i++) cache.set(`filler-${i}`, i);
        cache.set('overflow', 0);

        expect(cache.has('hot')).toBe(true);
        expect(cache.has('cold')).toBe(true);
    });

    it('fires onEvict with the LFU victim', () => {
        const onEvict = vi.fn();
        const cache = new LFUCache<string, number>({ max: 2, onEvict });

        cache.set('a', 1).set('b', 2);
        cache.get('a');
        cache.set('c', 3);

        expect(onEvict).toHaveBeenCalledTimes(1);
        expect(onEvict).toHaveBeenCalledWith({ key: 'b', value: 2, reason: 'capacity' });
    });

    it('supports object keys', () => {
        const key = { id: 1 };
        const cache = new LFUCache<object, string>({ max: 1 });

        cache.set(key, 'value');

        expect(cache.get(key)).toBe('value');
        expect([...cache.keys()]).toEqual([key]);
    });
});
