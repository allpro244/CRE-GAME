# The engine's declarations (TS_RETIRE_PLAN.md step 5)

Every type and signature the TypeScript engine (`src/engine/`) declared, as `.d.ts` files: what the app, the
interface wrappers (`src/iface/gen`) and `tools/rs-iface-gen.mjs` read once `src/engine/` is deleted. They were emitted
by the compiler from the engine's sources (`tsc --declaration --emitDeclarationOnly`, imports out of the engine
rewritten to `@/`), so they match the engine byte for byte in meaning. Nothing here runs: the functions they declare
are answered by the Rust engine (engine-rs) through `src/iface/runtime.ts`.

Edit them by hand from now on, alongside the Rust struct or arm that changed.
