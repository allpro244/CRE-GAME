export declare class NumMemo<V> {
    private cap;
    private map;
    private n;
    constructor(cap?: number);
    get(k: readonly unknown[]): V | undefined;
    /** Remember `v` under `k` (a copy of the key is kept; the caller may reuse its array). */
    set(k: readonly unknown[], v: V): void;
}
