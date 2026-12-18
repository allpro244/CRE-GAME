// react for the panels' bundle (test/native-reads.mjs --panels): react-dom/server needs a server snapshot, and the
// screens' own useSyncExternalStore calls give none; the live snapshot stands in, as the page would read it.
import * as R from "react";
export * from "react";
export default R;
export function useSyncExternalStore<T>(sub: (f: () => void) => () => void, get: () => T, server?: () => T): T {
  return R.useSyncExternalStore(sub, get, server ?? get);
}
