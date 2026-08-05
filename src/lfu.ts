import { BaseCache, type Entry } from './base';
import type { PolicyCacheOptions } from './types';

export type { EvictionEvent, EvictionReason, SetOptions } from './types';
export type { PolicyCacheOptions, PolicyCacheOptions as LFUCacheOptions } from './types';

const DECAY_OPS_PER_ENTRY = 10;
const DECAY_OPS_UNBOUNDED = 1000;

/**
 * Least-frequently-used cache with O(1) inserts, accesses and evictions.
 *
 * Frequencies are kept as buckets — `freq -> keys at that frequency` — plus a
 * `minFreq` pointer, so a victim never costs a scan. Counters are periodically
 * halved (see {@link decay}) so that yesterday's hot key can still be evicted.
 */
export class LFUCache<K, V> extends BaseCache<K, V> {
    private readonly freqs = new Map<number, Set<K>>();
    private readonly decayThreshold: number;
    private minFreq = 0;
    private ops = 0;

    constructor(options: PolicyCacheOptions<K, V> = {}) {
        super(options);
        this.decayThreshold = this.max > 0 ? this.max * DECAY_OPS_PER_ENTRY : DECAY_OPS_UNBOUNDED;
    }

    protected touch(key: K, entry: Entry<V>): void {
        const from = entry.freq;
        const bucket = this.freqs.get(from);

        if (bucket !== undefined) {
            bucket.delete(key);

            if (bucket.size === 0) {
                this.freqs.delete(from);
                if (this.minFreq === from) this.minFreq = from + 1;
            }
        }

        entry.freq = from + 1;
        this.push(entry.freq, key);
        this.countOp();
    }

    protected selectVictim(): K {
        let bucket = this.freqs.get(this.minFreq);

        if (bucket === undefined || bucket.size === 0) {
            this.minFreq = this.lowestFreq();
            bucket = this.freqs.get(this.minFreq);
        }

        return bucket?.values().next().value as K;
    }

    protected onInsert(key: K, entry: Entry<V>): void {
        entry.freq = 1;
        this.push(1, key);
        this.minFreq = 1;
        this.countOp();
    }

    protected onRemove(key: K, entry: Entry<V>): void {
        const bucket = this.freqs.get(entry.freq);

        if (bucket === undefined) return;

        bucket.delete(key);

        if (bucket.size > 0) return;

        this.freqs.delete(entry.freq);
        if (this.minFreq === entry.freq) this.minFreq = 0;
    }

    protected orderedKeys(): K[] {
        return [...this.map.entries()].sort((a, b) => b[1].freq - a[1].freq).map(entry => entry[0]);
    }

    private push(freq: number, key: K): void {
        const bucket = this.freqs.get(freq);

        if (bucket === undefined) this.freqs.set(freq, new Set([key]));
        else bucket.add(key);
    }

    private lowestFreq(): number {
        let min = 0;

        for (const freq of this.freqs.keys()) {
            if (min === 0 || freq < min) min = freq;
        }

        return min;
    }

    private countOp(): void {
        if (++this.ops < this.decayThreshold) return;

        this.ops = 0;
        this.decay();
    }

    private decay(): void {
        this.freqs.clear();

        let min = 0;

        for (const [key, entry] of this.map) {
            entry.freq = Math.max(1, Math.floor(entry.freq / 2));
            this.push(entry.freq, key);

            if (min === 0 || entry.freq < min) min = entry.freq;
        }

        this.minFreq = min;
    }
}
