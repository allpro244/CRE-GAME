export type Sex = "m" | "f";
export declare function kappaOf(sex: Sex): number;
/** S(age): the share of births alive at a (fractional) age, deaths even within each year (UDD). */
export declare function survival(sex: Sex, age: number, raw?: boolean): number;
/** The chance of dying within the year at a whole age, on the scaled table (raw: the SSA table). */
export declare const qx: (sex: Sex, x: number, raw?: boolean) => number;
/** The uniform a person's death is read from: a hash of the seed, the holder, the generation and the person. */
export declare const lifeU: (seed: number, id: string, gen: number, i: number | string) => number;
/** Age at death of a person known to be alive at age `a`: T = S⁻¹(u·S(a)). */
export declare function deathAgeAfter(sex: Sex, a: number, u: number, raw?: boolean): number;
/** Age at death of a person known to have died between ages a0 and a1 (history): inverse survival inside the window. */
export declare function deathAgeBetween(sex: Sex, a0: number, a1: number, u: number, raw?: boolean): number;
/** A life in an annuity: its age now and its sex. */
export interface Life {
    age: number;
    sex: Sex;
}
/**
 * ā at force of interest δ (a decimal a year): a dollar a year, paid monthly
 * while the life lasts (`single`), while both last (`joint`), or until the
 * second death (`last`) [M]. Ages are taken at whole years for the memo.
 */
export declare function annuity(lives: Life[], delta: number, mode?: "single" | "joint" | "last"): number;
