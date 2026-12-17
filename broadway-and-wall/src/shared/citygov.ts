// Moved from src/engine/citygov.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { Platform } from "@/shared/engineTypes";

export const PLATFORM_LABEL: Record<Platform, string> = { growth: "pro-growth", populist: "populist", austerity: "austerity" };

export const PLATFORM_PARTY: Record<Platform, string> = { growth: "Civic Alliance", populist: "Labor-Tenants", austerity: "Taxpayers' League" };
