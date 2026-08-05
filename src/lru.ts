import { BaseCache, type Entry } from './base';

export type { EvictionEvent, EvictionReason, SetOptions } from './types';
export type { PolicyCacheOptions, PolicyCacheOptions as LRUCacheOptions } from './types';

/**
 * Least-recently-used cache: the entry nobody has touched for the longest goes first.
 *
 * There is no hand-rolled linked list here. A `Map` already keeps insertion order,
 * so `delete` + `set` moves a key to the back and that is the whole MRU promotion.
 * A typed-array linked list wins on throughput under very heavy write pressure;
 * that throughput is deliberately traded for a fraction of the code size.
 */
export class LRUCache<K, V> extends BaseCache<K, V> {
    private cursor: ReturnType<Map<K, Entry<V>>['keys']> | undefined;

    protected touch(key: K, entry: Entry<V>): void {
        this.map.delete(key);
        this.map.set(key, entry);
    }

    protected selectVictim(): K {
        let step = this.cursor?.next();

        if (step === undefined || step.done === true) {
            this.cursor = this.map.keys();
            step = this.cursor.next();
        }

        return step.value as K;
    }

    protected onInsert(): void {}

    protected onRemove(): void {}

    protected orderedKeys(): K[] {
        return [...this.map.keys()].reverse();
    }
}
