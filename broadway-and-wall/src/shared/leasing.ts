// Moved from src/engine/leasing.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

export const AUTO_CAP_MAX = 2;

// What a listing exclusive is paid on every new lease signed while it holds the file.
// [S~] Leasing commissions run ~4-6% of aggregate base rent over the term
// (A.CRE glossary "Leasing Commissions"; cove.is glossary, citing CBRE); an
// exclusive agent at 6% is the top of that range.
export const EXCLUSIVE_FEE = 0.06;

/** The tenant's broker's commission on a new lease, which the landlord pays [S~: the bottom of the 4-6% of aggregate base rent above, A.CRE / CBRE]. */
export const TENANT_REP_FEE = 0.04;

/**
 * MARKET-STANDARD ANNUAL BUMP. Every lease used to escalate at this rate in
 * silence. It stays the baseline so putting bumps on the letter does not
 * rewrite every mandate score overnight — only a bump ABOVE or BELOW 2.5%
 * moves net effective.
 * [S~] Fixed bumps of 2-3% a year are the most common office/industrial
 * escalation; Manhattan brokers quote ~3% typical (Metro Manhattan Office
 * Space, "How New York City landlords calculate annual commercial rent
 * increases"). 2.5% is mid-range.
 */
export const DEFAULT_BUMP_PCT = 2.5;
