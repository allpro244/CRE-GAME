import { PEER_SOURCES } from "@/shared/peers";
import type { GameState } from "./types";
type Series = Record<string, number>;
type Peer = {
    name: string;
    state: string;
    county: string;
    pop: Series;
    unemp: Series;
    avgPay: Series;
    fmr2br: Series;
};
export type RankRow = {
    name: string;
    state: string;
    you?: boolean;
    pop: number;
    growth10: number | null;
    unemp: number;
    pay: number;
    rent2br: number;
    projected: boolean;
};
/** A peer's population in a year: the record, or its projection past the record. */
export declare function peerPop(p: Peer, year: number): number;
export declare function cityRankings(s: GameState, townName: string): {
    year: number;
    recordEnds: number;
    rows: RankRow[];
};
export { PEER_SOURCES };
