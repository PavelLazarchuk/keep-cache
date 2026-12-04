import type { EvictionEvent, EvictionReason, PolicyCacheOptions, SetOptions } from './types';

export interface Entry<V> {
    value: V;
    size: number;
    expiresAt: number;
    ttl: number;
    freq: number;
}

interface UnrefTimer {
    unref?: () => void;
}

const MAX_TIMEOUT = 2_147_483_647;

let warnedWeights = false;

function warnWeights(): void {
    if (warnedWeights) return;

    warnedWeights = true;
    console.warn('keep-cache: entry weights are ignored without `maxSize`');
}

function readCount(value: number | undefined, name: string): number {
    if (value === undefined) return 0;
    if (!Number.isInteger(value) || value <= 0) {
        throw new TypeError(`keep-cache: \`${name}\` must be a positive integer, got ${value}`);
    }

    return value;
}

function readWeight(value: number | undefined, name: string): number {
    if (value === undefined) return 0;
    if (!Number.isFinite(value) || value <= 0) {
        throw new TypeError(
            `keep-cache: \`${name}\` must be a positive finite number, got ${value}`
        );
    }

    return value;
}

function readTtl(value: number | undefined, name: string): number {
    if (value === undefined) return 0;
    if (!Number.isFinite(value) || value < 0) {
        throw new TypeError(
            `keep-cache: \`${name}\` must be a non-negative finite number, got ${value}`
        );
    }

    return value;
}

function readFn<T>(value: T | undefined, name: string): T | undefined {
    if (value !== undefined && typeof value !== 'function') {
        throw new TypeError(`keep-cache: \`${name}\` must be a function`);
    }

    return value;
}

export abstract class BaseCache<K, V> implements Iterable<[K, V]> {
    protected readonly map = new Map<K, Entry<V>>();
    protected readonly max: number;

    private readonly maxSize: number;
    private readonly sizeCalculation: ((value: V, key: K) => number) | undefined;
    private readonly defaultTtl: number;
    private readonly updateAgeOnGet: boolean;
    private readonly autopurge: boolean;
    private readonly evictionListener: ((event: EvictionEvent<K, V>) => void) | undefined;

    private weight = 0;
    private nextExpiry = 0;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private timerAt = 0;
    private disposed = false;
    private purging = false;

    constructor(options: PolicyCacheOptions<K, V> = {}) {
        this.max = readCount(options.max, 'max');
        this.maxSize = readWeight(options.maxSize, 'maxSize');
        this.defaultTtl = readTtl(options.ttl, 'ttl');
        this.sizeCalculation = readFn(options.sizeCalculation, 'sizeCalculation');
        this.evictionListener = readFn(options.onEvict, 'onEvict');
        this.updateAgeOnGet = options.updateAgeOnGet === true;
        this.autopurge = options.ttlAutopurge === true;

        if (this.maxSize === 0 && this.sizeCalculation !== undefined) warnWeights();
    }

    protected abstract touch(key: K, entry: Entry<V>): void;
    protected abstract selectVictim(): K;
    protected abstract onInsert(key: K, entry: Entry<V>): void;
    protected abstract onRemove(key: K, entry: Entry<V>): void;
    protected abstract orderedKeys(): K[];

    get(key: K): V | undefined;
    get(key: K, fallback: V): V;
    get(key: K, fallback?: V): V | undefined {
        const entry = this.map.get(key);

        if (entry === undefined) return fallback;

        if (this.isExpired(entry)) {
            this.remove(key, entry, 'ttl');

            return fallback;
        }

        if (this.updateAgeOnGet && entry.ttl > 0) {
            entry.expiresAt = Date.now() + entry.ttl;
        }

        this.touch(key, entry);

        return entry.value;
    }

    peek(key: K): V | undefined {
        const entry = this.map.get(key);

        return entry === undefined || this.isExpired(entry) ? undefined : entry.value;
    }

    set(key: K, value: V, options?: SetOptions): this {
        const ttl = options?.ttl === undefined ? this.defaultTtl : readTtl(options.ttl, 'ttl');
        const size = this.measure(key, value, options?.size);
        const expiresAt = ttl > 0 ? Date.now() + ttl : 0;
        const stale = this.map.get(key);

        if (stale !== undefined && this.isExpired(stale)) this.remove(key, stale, 'ttl');

        const existing = this.map.get(key);

        if (existing === undefined) {
            this.makeRoom(size);

            const entry: Entry<V> = { value, size, expiresAt, ttl, freq: 0 };

            this.map.set(key, entry);
            this.weight += size;
            this.onInsert(key, entry);
        } else {
            const previous = existing.value;

            this.detach(key, existing);
            this.makeRoom(size);

            const intruder = this.map.get(key);

            if (intruder !== undefined) this.remove(key, intruder, 'replace');

            existing.value = value;
            existing.size = size;
            existing.ttl = ttl;
            existing.expiresAt = expiresAt;
            this.map.set(key, existing);
            this.weight += size;
            this.touch(key, existing);
            this.emit(key, previous, 'replace');
        }

        if (ttl > 0 && (this.nextExpiry === 0 || expiresAt < this.nextExpiry)) {
            this.nextExpiry = expiresAt;
        }

        this.armTimer(expiresAt);
        this.enforceLimits();

        return this;
    }

    has(key: K): boolean {
        const entry = this.map.get(key);

        return entry !== undefined && !this.isExpired(entry);
    }

    delete(key: K): boolean {
        const entry = this.map.get(key);

        if (entry === undefined) return false;

        const expired = this.isExpired(entry);

        this.remove(key, entry, expired ? 'ttl' : 'delete');

        return !expired;
    }

    clear(): void {
        const survivors = this.evictionListener === undefined ? undefined : [...this.map];

        for (const [key, entry] of this.map) this.onRemove(key, entry);

        this.map.clear();
        this.weight = 0;
        this.nextExpiry = 0;
        this.clearTimer();

        if (survivors === undefined) return;

        const errors: unknown[] = [];

        for (const [key, entry] of survivors) {
            try {
                this.emit(key, entry.value, 'clear');
            } catch (error) {
                errors.push(error);
            }
        }

        if (errors.length === 1) throw errors[0];
        if (errors.length > 1) {
            throw new AggregateError(errors, 'keep-cache: onEvict threw');
        }
    }

    purgeStale(): number {
        return this.expiredPending() ? this.purge() : 0;
    }

    private purge(): number {
        const stale: K[] = [];

        for (const [key, entry] of this.map) {
            if (this.isExpired(entry)) stale.push(key);
        }

        let removed = 0;
        const outer = this.purging;

        this.purging = true;

        try {
            for (const key of stale) {
                const entry = this.map.get(key);

                if (entry === undefined || !this.isExpired(entry)) continue;

                this.remove(key, entry, 'ttl');
                removed++;
            }
        } finally {
            this.purging = outer;
        }

        this.refreshExpiry();

        return removed;
    }

    get size(): number {
        return this.live(false);
    }

    get calculatedSize(): number {
        return this.live(true);
    }

    private live(weighted: boolean): number {
        if (this.expiredPending()) {
            if (!this.purging) {
                this.purge();
            } else {
                let total = 0;

                for (const entry of this.map.values()) {
                    if (!this.isExpired(entry)) total += weighted ? entry.size : 1;
                }

                return total;
            }
        }

        return weighted ? this.weight : this.map.size;
    }

    *keys(): IterableIterator<K> {
        for (const key of this.orderedKeys()) {
            const entry = this.map.get(key);

            if (entry !== undefined && !this.isExpired(entry)) yield key;
        }
    }

    *values(): IterableIterator<V> {
        for (const key of this.orderedKeys()) {
            const entry = this.map.get(key);

            if (entry !== undefined && !this.isExpired(entry)) yield entry.value;
        }
    }

    *entries(): IterableIterator<[K, V]> {
        for (const key of this.orderedKeys()) {
            const entry = this.map.get(key);

            if (entry !== undefined && !this.isExpired(entry)) yield [key, entry.value];
        }
    }

    [Symbol.iterator](): IterableIterator<[K, V]> {
        return this.entries();
    }

    dispose(): void {
        this.disposed = true;
        this.clearTimer();
    }

    private isExpired(entry: Entry<V>): boolean {
        return entry.expiresAt !== 0 && entry.expiresAt <= Date.now();
    }

    private measure(key: K, value: V, explicit: number | undefined): number {
        if (this.maxSize === 0) {
            if (explicit !== undefined) warnWeights();

            return 0;
        }

        const size = explicit ?? this.sizeCalculation?.(value, key);

        if (size === undefined) {
            throw new TypeError(
                'keep-cache: `maxSize` is set, so every entry needs a weight — pass `sizeCalculation` to the constructor or `size` to set()'
            );
        }

        if (!Number.isFinite(size) || size <= 0) {
            throw new TypeError(
                `keep-cache: entry size must be a positive finite number, got ${size}`
            );
        }

        if (size > this.maxSize) {
            throw new TypeError(
                `keep-cache: entry size ${size} exceeds maxSize ${this.maxSize}; storing it would empty the cache`
            );
        }

        return size;
    }

    private detach(key: K, entry: Entry<V>): void {
        this.map.delete(key);
        this.weight -= entry.size;
        this.onRemove(key, entry);
    }

    private remove(key: K, entry: Entry<V>, reason: EvictionReason): void {
        this.detach(key, entry);
        this.emit(key, entry.value, reason);
    }

    private emit(key: K, value: V, reason: EvictionReason): void {
        this.evictionListener?.({ key, value, reason });
    }

    private makeRoom(incoming: number): void {
        if (this.atLimit(incoming) && this.expiredPending()) this.purge();

        while (this.max > 0 && this.map.size >= this.max) {
            if (!this.evictOne('capacity')) return;
        }

        while (this.maxSize > 0 && this.weight + incoming > this.maxSize) {
            if (!this.evictOne('size')) return;
        }
    }

    private enforceLimits(): void {
        if (this.atLimit(0) && this.expiredPending()) this.purge();

        while (this.max > 0 && this.map.size > this.max) {
            if (!this.evictOne('capacity')) return;
        }

        while (this.maxSize > 0 && this.weight > this.maxSize) {
            if (!this.evictOne('size')) return;
        }
    }

    private atLimit(incoming: number): boolean {
        return (
            (this.max > 0 && this.map.size >= this.max) ||
            (this.maxSize > 0 && this.weight + incoming >= this.maxSize)
        );
    }

    private expiredPending(): boolean {
        return this.nextExpiry !== 0 && this.nextExpiry <= Date.now();
    }

    private evictOne(reason: EvictionReason): boolean {
        const key = this.selectVictim();
        const entry = this.map.get(key);

        if (entry === undefined) return false;

        this.remove(key, entry, reason);

        return true;
    }

    private armTimer(expiresAt: number): void {
        if (!this.autopurge || this.disposed || expiresAt === 0) return;
        if (this.timerAt !== 0 && this.timerAt <= expiresAt) return;

        this.startTimer(expiresAt);
    }

    private refreshExpiry(): void {
        let next = 0;

        for (const entry of this.map.values()) {
            if (entry.expiresAt !== 0 && (next === 0 || entry.expiresAt < next))
                next = entry.expiresAt;
        }

        this.nextExpiry = next;

        if (!this.autopurge || this.disposed) return;

        if (next === 0) {
            this.clearTimer();

            return;
        }

        if (this.timerAt !== next) this.startTimer(next);
    }

    private startTimer(at: number): void {
        this.clearTimer();
        this.timerAt = at;

        const handle = setTimeout(
            () => {
                this.timer = undefined;
                this.timerAt = 0;
                this.purge();
            },
            Math.min(Math.max(0, at - Date.now()), MAX_TIMEOUT)
        );

        (handle as unknown as UnrefTimer).unref?.();
        this.timer = handle;
    }

    private clearTimer(): void {
        if (this.timer !== undefined) clearTimeout(this.timer);

        this.timer = undefined;
        this.timerAt = 0;
    }
}
