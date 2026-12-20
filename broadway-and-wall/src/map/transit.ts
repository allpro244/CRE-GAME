import type { GeneratedCity } from "@/citygen/index.mjs";

type Point = [number, number];

// The generator gives us service membership, not track geometry or stop order.
// For each line, join its stations with a minimum spanning tree. Keep a single
// stroke wherever services share a segment, leaving colour to the demand scale.
export function transitNetwork(stations: GeneratedCity["stations"], project: (ll: Point) => Point) {
  const stops = stations.map(s => project(s.ll));
  const services = new Map<string, number[]>();
  stations.forEach((station, i) => {
    for (const line of station.lines.split(/[\s,]+/).filter(Boolean)) {
      const members = services.get(line) ?? [];
      members.push(i);
      services.set(line, members);
    }
  });

  const edges = new Map<string, [number, number]>();
  for (const [first, ...members] of services.values()) {
    const remaining = new Set(members);
    const nearest = new Map<number, { from: number; distance: number }>();
    let last = first;
    while (remaining.size) {
      let best = Infinity, next = -1;
      for (const i of remaining) {
        const d = Math.hypot(stops[i][0] - stops[last][0], stops[i][1] - stops[last][1]);
        if (d < (nearest.get(i)?.distance ?? Infinity)) nearest.set(i, { from: last, distance: d });
        const { distance } = nearest.get(i)!;
        if (distance < best) { best = distance; next = i; }
      }
      const { from } = nearest.get(next)!;
      const a = Math.min(from, next), b = Math.max(from, next);
      edges.set(a + "-" + b, [a, b]);
      remaining.delete(next);
      last = next;
    }
  }
  // The transit kernel uses relative station weights. There are no daily
  // boarding counts. Equal weights share a rank, including at the top.
  const info = stations.map(({ name, lines, weight }) => ({
    name, lines,
    rank: weight === undefined ? null : 1 + stations.filter(s => (s.weight ?? 0) > weight).length,
  }));
  return { stops, edges: [...edges.values()], info };
}
