import type { ReactNode } from "react";

/** Label, value, and the value's color class where it is a loss or a warning. */
export type Fact = [k: ReactNode, v: ReactNode, cls?: string] | null | false | undefined | "";

/** Two columns of the one table (.tb): the name of a figure, and the figure at the right. */
export function Facts({ rows, head, foot }: { rows: Fact[]; head?: [ReactNode, ReactNode?]; foot?: Fact }) {
  return (
    <table className="tb">
      {head && <thead><tr><th>{head[0]}</th><th className="n">{head[1]}</th></tr></thead>}
      <tbody>{rows.map((r, i) => r && <tr key={i}><td>{r[0]}</td><td className={"n" + (r[2] ? ` ${r[2]}` : "")}>{r[1]}</td></tr>)}</tbody>
      {foot && <tfoot><tr><td>{foot[0]}</td><td className={"n" + (foot[2] ? ` ${foot[2]}` : "")}>{foot[1]}</td></tr></tfoot>}
    </table>
  );
}
