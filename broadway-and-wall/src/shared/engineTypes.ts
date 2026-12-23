// THE ENGINE'S TYPES, AS THE APP READS THEM (TS_RETIRE_PLAN.md step 5): every type the app outside src/engine
// imports from the engine, in one place. Types only: nothing here runs. When src/engine/ goes, these declarations
// move here and the app's imports stay as they are. Written by hand from tools/no-engine-imports.mjs's type list.
export type { Platform } from "@/shared/types/engine/citygov";
export type { LoanProduct } from "@/shared/types/engine/debt";
export type { CapProgram } from "@/shared/types/engine/dev";
export type { FacilityQuote } from "@/shared/types/engine/facility";
export type { CapitalSource } from "@/shared/types/engine/firmMind";
export type { InvestorSource } from "@/shared/types/engine/investors";
export type { AutoCaps, OccRead } from "@/shared/types/engine/leasing";
export type { Lender } from "@/shared/types/engine/lenders";
export type { OwnerView } from "@/shared/types/engine/ownership";
export type { PortfolioQuote, PortfolioSettlement } from "@/shared/types/engine/portfolio";
export type { LossClass } from "@/shared/types/engine/pricing";
export type { ProductSite } from "@/shared/products";
export type { Band } from "@/shared/types/engine/reputation";
export type { FieldChoice, GameSetup, HomeChoice, RivalCapital } from "@/shared/types/engine/setup";
export type { Submarket } from "@/shared/types/engine/space";
export type { Arc, Role } from "@/shared/types/engine/storyline";
export type { Approach, BooksMonth, BooksYear, BtsCommitment, BuildingDesign, BuiltClass, BuiltRecord, Condition, Contract, DevDraft, DevSetback, DevUse, Development, Econ, EconHistoryPoint, GameState, GroundReview, Holding, LOI, Loan, NewsItem, PreLet, PropertyEvent, Rival, SaleInstructions, Sector, StartCash, Talks, Tenant, UseMix, Workout } from "@/shared/types/engine/types";
export type { BridgeKey, GradeKey, PartId, ValueBridge } from "@/shared/types/engine/value";
export type { EconomyState, FirmColumns, Links } from "@/shared/types/engine/economy";
export type { Ledger } from "@/shared/types/engine/sfc";
