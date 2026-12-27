/** One measure: how many lettings, the rent they were for ($ a year), and that rent times each outcome over the market's and times its square. */
type Sums = [number, number, number, number];
/** How a firm's own lettings came out against the market it prices empty space by: months taken, rent signed, how fast its flats fill (month/forecasts.rs). */
export interface LetRecord {
    m: number;
    time?: Sums;
    rents?: Sums;
    flats?: Sums;
}
export {};
