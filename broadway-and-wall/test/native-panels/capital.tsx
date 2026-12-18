// The Capital desk: debt, lenders, investors, books (test/native-panels/run.tsx).
import { DebtPage } from "@/ui/panels/DebtPage";
import { BanksPage } from "@/ui/panels/BankProfile";
import { TheBanks, YourCash, LenderCards } from "@/ui/panels/BanksDesk";
import { InvestorsPage } from "@/ui/panels/InvestorsPage";
import { BooksPage } from "@/ui/panels/BooksPage";
import { RefiSection, RefiGlance } from "@/ui/panels/RefiDesk";
import { CreditLine } from "@/ui/panels/CreditLineDesk";
import { FundDesk } from "@/ui/panels/FundDesk";
import { FundSplit } from "@/ui/panels/FundSplit";
import { SyndicateDesk } from "@/ui/panels/SyndicateDesk";
import { TakePrivateDesk, TakenPrivateRecord } from "@/ui/panels/TakePrivateDesk";
import { SponsorRecord } from "@/ui/panels/SponsorRecord";
import type { PanelCase } from "./run";

export default [
  { name: "Debt", el: () => <DebtPage /> },
  { name: "Lenders", el: () => <BanksPage /> },
  { name: "The banks", el: () => <TheBanks /> },
  { name: "Your cash", el: () => <YourCash /> },
  { name: "Lender cards", el: () => <LenderCards /> },
  { name: "Investors", el: () => <InvestorsPage /> },
  { name: "Books", el: () => <BooksPage /> },
  ...[0, 1, 2].map((i) => ({ name: `Refi deed ${i}`, el: (c) => (c.own[i] ? <><RefiSection bbl={c.own[i]} /><RefiGlance bbl={c.own[i]} /></> : null) }) satisfies PanelCase),
  { name: "Credit line", el: () => <CreditLine /> },
  { name: "Fund", el: () => <FundDesk /> },
  { name: "Fund split", el: (c) => <FundSplit game={c.g} parcels={c.parcels} equity={5e6} /> },
  { name: "Syndicate", el: () => <SyndicateDesk /> },
  { name: "Take private", el: (c) => { const f = c.g.rivals?.[0]; return f ? <TakePrivateDesk firmId={f.id} /> : null; } },
  { name: "Taken private", el: () => <TakenPrivateRecord /> },
  { name: "Sponsor record", el: () => <SponsorRecord /> },
] satisfies PanelCase[];
