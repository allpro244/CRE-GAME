// The loan arithmetic moved to src/shared/amortize.ts (TS_RETIRE_PLAN.md step 5: pure, no game state; the Debt tab
// recasts its own copy of a loan with it); re-exported here so the engine reads it where it always did.
export * from "@/shared/amortize";
