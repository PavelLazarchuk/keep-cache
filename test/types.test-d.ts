import { expectTypeOf } from 'expect-type';
import { describe, it } from 'vitest';

import { Cache } from '../src/index';
import { LFUCache } from '../src/lfu';
import { LRUCache } from '../src/lru';
import type { CacheOptions, EvictionEvent, EvictionReason, SetOptions } from '../src/types';

describe('public types', () => {
    it('narrows get() by whether a fallback is supplied', () => {
        const cache = new Cache<string, number>();

        expectTypeOf(cache.get('a')).toEqualTypeOf<number | undefined>();
        expectTypeOf(cache.get('a', 0)).toEqualTypeOf<number>();
        expectTypeOf(cache.peek('a')).toEqualTypeOf<number | undefined>();
    });

    it('returns the cache from set for chaining', () => {
        const cache = new Cache<string, number>();

        expectTypeOf(cache.set('a', 1)).toEqualTypeOf<Cache<string, number>>();
        expectTypeOf(new LRUCache<string, number>().set('a', 1)).toEqualTypeOf<
            LRUCache<string, number>
        >();
    });

    it('exposes the documented surface', () => {
        const cache = new Cache<string, number>();

        expectTypeOf(cache.has('a')).toEqualTypeOf<boolean>();
        expectTypeOf(cache.delete('a')).toEqualTypeOf<boolean>();
        expectTypeOf(cache.clear()).toEqualTypeOf<void>();
        expectTypeOf(cache.purgeStale()).toEqualTypeOf<number>();
        expectTypeOf(cache.dispose()).toEqualTypeOf<void>();
        expectTypeOf(cache.size).toEqualTypeOf<number>();
        expectTypeOf(cache.calculatedSize).toEqualTypeOf<number>();
        expectTypeOf(cache.keys()).toEqualTypeOf<IterableIterator<string>>();
        expectTypeOf(cache.values()).toEqualTypeOf<IterableIterator<number>>();
        expectTypeOf(cache.entries()).toEqualTypeOf<IterableIterator<[string, number]>>();
        expectTypeOf(cache).toExtend<Iterable<[string, number]>>();
    });

    it('accepts non-string keys, including objects and symbols', () => {
        interface User {
            id: number;
        }

        const byUser = new LRUCache<User, string>();
        const user: User = { id: 1 };

        expectTypeOf(byUser.get(user)).toEqualTypeOf<string | undefined>();
        expectTypeOf([...byUser.keys()]).toEqualTypeOf<User[]>();

        const bySymbol = new LFUCache<symbol, number>();

        expectTypeOf(bySymbol.get(Symbol('k'))).toEqualTypeOf<number | undefined>();

        const byTuple = new Cache<[number, number], boolean>();

        expectTypeOf(byTuple.peek([1, 2])).toEqualTypeOf<boolean | undefined>();
    });

    it('types the constructor options', () => {
        expectTypeOf<CacheOptions<string, number>['policy']>().toEqualTypeOf<
            'lru' | 'lfu' | undefined
        >();
        expectTypeOf<CacheOptions<string, number>['max']>().toEqualTypeOf<number | undefined>();
        expectTypeOf<CacheOptions<string, number>['sizeCalculation']>().toEqualTypeOf<
            ((value: number, key: string) => number) | undefined
        >();
        expectTypeOf<SetOptions>().toEqualTypeOf<{ ttl?: number; size?: number }>();
    });

    it('types the eviction event', () => {
        expectTypeOf<EvictionReason>().toEqualTypeOf<
            'capacity' | 'size' | 'ttl' | 'delete' | 'clear' | 'replace'
        >();
        expectTypeOf<EvictionEvent<string, number>>().toEqualTypeOf<{
            key: string;
            value: number;
            reason: EvictionReason;
        }>();

        new LRUCache<string, number>({
            onEvict: event => {
                expectTypeOf(event).toEqualTypeOf<EvictionEvent<string, number>>();
            },
        });
    });

    it('rejects a policy option on the standalone constructors', () => {
        // @ts-expect-error `policy` is meaningless once the class is chosen.
        new LRUCache<string, number>({ policy: 'lfu' });
        // @ts-expect-error `policy` is meaningless once the class is chosen.
        new LFUCache<string, number>({ policy: 'lru' });
    });

    it('rejects wrongly typed arguments', () => {
        const cache = new Cache<string, number>();

        // @ts-expect-error the key type is string.
        cache.get(1);
        // @ts-expect-error the value type is number.
        cache.set('a', 'one');
        // @ts-expect-error `size` is a number.
        cache.set('a', 1, { size: '5' });
        // @ts-expect-error unknown option.
        new Cache<string, number>({ maxAge: 100 });
    });
});
