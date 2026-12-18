import type { ParcelRecord } from "@/data/types";
import type { GameState } from "./types";
export type StorySection = "yours" | "market" | "deeds" | "street" | "skyline" | "places";
export interface StoryBeat {
    m: number;
    text: string;
    tone?: "up" | "down";
}
export interface Story {
    /** Stable across months, so a story can be recognised as the same story. */
    id: string;
    section: StorySection;
    /** The small caps over the headline — what KIND of story this is. */
    kicker: string;
    head: string;
    body: string;
    /** The month of the latest fact in it. */
    m: number;
    /** How surprising it is, before recency. Comparable across sections. */
    score: number;
    bbl?: string;
    mine?: boolean;
    /** A deed's whole arc, oldest first, for the stories that are an arc. */
    beats?: StoryBeat[];
}
export interface StoryStat {
    label: string;
    value: string;
    note: string;
    /** Set when the note is a record or a turn worth flagging. */
    flag?: boolean;
}
export interface Paper {
    stories: Story[];
    numbers: StoryStat[];
    /** "Ten years ago this month" — one line from the city's own past. */
    almanac: {
        m: number;
        text: string;
        bbl?: string;
    }[];
}
type Parcels = Record<string, ParcelRecord>;
export declare function writePaper(g: GameState, parcels: Parcels): Paper;
/**
 * How much a story deserves the page THIS month: surprise, plus a bonus for
 * being fresh that fades over about a year and a half. Old stories never
 * reach zero — the best arc in the city is still worth reading in year
 * thirty — but a new one has to be beaten, not just outlasted. The player's
 * own stories get no bonus here: they have a section of their own, and a
 * neighbour's ordinary sale should not lead the paper over the city's news.
 */
export declare function storyRank(s: Story, month: number): number;
/**
 * A small deterministic shuffle among stories of similar rank, keyed to the
 * season, so the deeper features rotate rather than sit on the page for a
 * decade. It is a hash, not the game's RNG: reading the paper must never move
 * a random stream.
 */
export declare function rotation(id: string, month: number): number;
export {};
