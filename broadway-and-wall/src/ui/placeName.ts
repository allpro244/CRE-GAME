/**
 * A lot in words. Its address where it has one; else its block and lot, read from the parcel id (one digit of borough,
 * five of block, four of lot), so no screen prints the id itself.
 */
export function placeName(address: string | null | undefined, bbl: string): string {
  if (address && address !== bbl) return address;
  const m = /^\d(\d{5})(\d{4})/.exec(bbl);
  return m ? `Block ${Number(m[1])}, Lot ${Number(m[2])}` : "Unnamed lot";
}
