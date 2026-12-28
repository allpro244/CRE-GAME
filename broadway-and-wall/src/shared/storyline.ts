// Moved from src/engine/storyline.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { Role, Arc } from "@/shared/engineTypes";

export const ROLE_LABEL: Record<Role, string> = {
  trouble: "In trouble",
  nemesis: "Nemesis",
  neighbour: "Neighbour",
  highFlyer: "High-flyer",
  circling: "Circling",
  upstart: "Upstart",
};

export const ARC_LABEL: Record<Arc, string> = {
  raising: "Raising",
  deploying: "Deploying",
  overreaching: "Overreaching",
  strained: "Strained",
  crisis: "Crisis",
  rescued: "Rescued",
  fireSale: "Fire sale",
  foreclosed: "Foreclosed",
  takenOver: "Taken over",
  steady: "Steady",
};
