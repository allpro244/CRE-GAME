// The pattern book moved to src/design/facades.ts (it draws nothing and imports nothing, and the
// Godot city reads it: src/godot must not reach into src/map/real). Re-exported here so the old
// browser map, the frozen backup, is unchanged.
export * from "@/design/facades";
