// Moved from engine/peers.ts (TS_RETIRE_PLAN.md step 5): the peer cities' sources, pure data.
import PEERS from "@/data/peerCities.json";

export const PEER_SOURCES = (PEERS as unknown as { sources: { series: string; url: string; retrieved?: string }[] }).sources;
