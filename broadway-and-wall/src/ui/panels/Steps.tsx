/** Steps through a menu; past its end is `none`, where the order has an unlimited setting. */
export function Steps<T extends number>({ value, menu, show, none, set, name }: { value: T | undefined; menu: readonly T[]; show: (v: T) => string; none?: string; set: (v: T | undefined) => void; name: string }) {
  const at = value === undefined ? menu.length : menu.findIndex((x) => x >= value), last = none ? menu.length : menu.length - 1;
  return (
    <span className="seg" role="group" aria-label={name}>
      <button type="button" className="btn btn-sm" aria-label="Lower" disabled={at <= 0} title={at <= 0 ? "Lowest" : undefined} onClick={() => set(menu[at - 1])}>−</button>
      <span className="btn btn-sm order-at">{value === undefined ? none : show(value)}</span>
      <button type="button" className="btn btn-sm" aria-label="Higher" disabled={at >= last} title={at >= last ? "Highest" : undefined} onClick={() => set(at + 1 >= menu.length ? undefined : menu[at + 1])}>+</button>
    </span>
  );
}
