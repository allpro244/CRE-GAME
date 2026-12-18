// THE ENGINE'S TYPES, AS THE APP READS THEM (TS_RETIRE_PLAN.md step 5): every type the app outside src/engine
// imports from the engine, in one place. Types only: nothing here runs. When src/engine/ goes, these declarations
// move here and the app's imports stay as they are. Written by hand from tools/no-engine-imports.mjs's type list.
export type { Platform } from "@/engine/citygov";
export type { LoanProduct } from "@/engine/debt";
export type { CapProgram } from "@/engine/dev";
export type { FacilityQuote } from "@/engine/facility";
export type { CapitalSource } from "@/engine/firmMind";
export type { InvestorSource } from "@/engine/investors";
export type { AutoCaps, OccRead } from "@/engine/leasing";
export type { Lender } from "@/engine/lenders";
export type { OwnerView } from "@/engine/ownership";
export type { PortfolioQuote, PortfolioSettlement } from "@/engine/portfolio";
export type { LossClass } from "@/engine/pricing";
export type { ProductSite } from "@/shared/products";
export type { Band } from "@/engine/reputation";
export type { FieldChoice, GameSetup, HomeChoice, RivalCapital } from "@/engine/setup";
export type { Submarket } from "@/engine/space";
export type { Arc, Role } from "@/engine/storyline";
export type { Approach, BooksMonth, BooksYear, BtsCommitment, BuildingDesign, BuiltClass, BuiltRecord, Condition, Contract, DevDraft, DevSetback, DevUse, Development, Econ, EconHistoryPoint, GameState, GroundReview, Holding, LOI, Loan, NewsItem, PropertyEvent, Rival, SaleInstructions, Sector, StartCash, Talks, Tenant, UseMix, Workout } from "@/engine/types";
export type { BridgeKey, GradeKey, PartId, ValueBridge } from "@/engine/value";
export type { EconomyState, FirmColumns, Links } from "@/engine/economy";
export type { Ledger } from "@/engine/sfc";
