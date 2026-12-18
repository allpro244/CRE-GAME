# What a reviewer checks here

1. **No fake numbers** (`broadway-and-wall/CLAUDE.md`): a new constant has a source in its comment; no random draw decides something the model can compute; no clamp that binds in normal play.
2. **Money moves through the ledger**: every write to `s.cash` has a `logBooks` entry; every other balance write calls `mleg`.
3. **Determinism**: no `Math.random`, `Date.now` or thread-count dependence in the engine; a month is byte-identical on any machine.
4. **Godot stays decoupled**: `src/godot/` imports nothing from `src/map/`.
5. **Frozen code stays frozen**: no polish to `src/map/` drawing or `src/ui/next/`.
6. **Tests can fail**: a new check must be able to move; flag any that measures a cap or zero.

Skip style nits. Flag real bugs and breaks of the rules above.
