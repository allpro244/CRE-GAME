import { useNewLook } from "@/ui/look";

/**
 * WHO IS WHO AT A GLANCE (docs/studio-look/DIRECTIONS.md, "Icons and marks"): a mark before a name, never in its place. The
 * shape says what they are: a firm flies a flag, a lender has a round seal, a shop an awning, an office a door plate, a
 * workshop a saw-tooth roof. The letters come from the name. Only your own flag has a color. Drawn here, new look only.
 */
export type MarkKind = "you" | "firm" | "lender" | "shop" | "office" | "works";

const SKIP = new Set(["the", "of", "and", "&", "co", "co."]);
/** "Alden Savings & Trust": AS. A tenant has one letter, a firm and a lender two: nine lenders, no two alike. */
function letters(name: string, n: number): string {
  const words = name.split(/\s+/).filter((w) => w && !SKIP.has(w.toLowerCase()));
  return words.slice(0, n).map((w) => w.replace(/^[^\p{L}\p{N}]+/u, "").charAt(0).toUpperCase()).join("");
}

/** The space a tenant takes says which mark it has. Apartments have none. */
export const tenantMark = (use: string | undefined): MarkKind | null =>
  use === "retail" ? "shop" : use === "industrial" ? "works" : use === "office" ? "office" : null;

const SHAPE: Record<MarkKind, { body: string; x: number; y: number; n: number }> = {
  you: { body: "M1 1h1.8v1.4H21v11.2H2.8V19H1z", x: 11.9, y: 11.4, n: 2 },
  firm: { body: "M1 1h1.8v1.4H21v11.2H2.8V19H1z", x: 11.9, y: 11.4, n: 2 },
  lender: { body: "M11 .4a9.6 9.6 0 1 0 0 19.2 9.6 9.6 0 0 0 0-19.2z", x: 11, y: 13.2, n: 2 },
  shop: { body: "M3 1h16l2 5.4a2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.4.6h-2.2a2.25 2.25 0 0 1-4.4-.6 2.25 2.25 0 0 1-4.5 0zM3 9.6h16V19H3z", x: 11, y: 17.4, n: 1 },
  office: { body: "M4.5 2h13A1.5 1.5 0 0 1 19 3.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 3 16.5v-13A1.5 1.5 0 0 1 4.5 2z", x: 11, y: 13.6, n: 1 },
  works: { body: "M2 19V6.6L7.6 1.6v5L13.2 1.6v5L18.8 1.6V6H20v13z", x: 11, y: 16.6, n: 1 },
};

export function Mark({ kind, name, big }: { kind: MarkKind | null | undefined; name: string; big?: boolean }) {
  const late = useNewLook();
  if (!late || !kind) return null;
  const s = SHAPE[kind];
  return (
    <svg className={`mark mark-${kind}${big ? " mark-big" : ""}`} viewBox="0 0 22 20" aria-hidden>
      <path d={s.body} />
      {kind === "lender" && big && <circle cx="11" cy="10" r="7.6" />}
      <text transform={`translate(${s.x} ${s.y}) scale(${big && kind === "lender" ? 0.62 : 0.73})`}>{letters(name, s.n)}</text>
    </svg>
  );
}
