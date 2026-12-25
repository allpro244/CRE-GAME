/** Where a column's bytes in use end: the household register's double when they are full, and the room after is zeros. */
export function columnEnd(b: Uint8Array): number {
  let n = b.length;
  while (n > 0 && b[n - 1] === 0) n--;
  return n;
}
