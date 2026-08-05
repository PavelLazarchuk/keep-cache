export type EvictionReason = 'capacity' | 'size' | 'ttl' | 'delete' | 'clear' | 'replace';

export interface EvictionEvent<K, V> {
    key: K;
    value: V;
    reason: EvictionReason;
}

export type EvictionPolicy = 'lru' | 'lfu';

export interface PolicyCacheOptions<K, V> {
    max?: number;
    maxSize?: number;
    sizeCalculation?: (value: V, key: K) => number;
    ttl?: number;
    updateAgeOnGet?: boolean;
    ttlAutopurge?: boolean;
    onEvict?: (event: EvictionEvent<K, V>) => void;
}

export interface CacheOptions<K, V> extends PolicyCacheOptions<K, V> {
    policy?: EvictionPolicy;
}

export interface SetOptions {
    ttl?: number;
    size?: number;
}
