import type { Sector } from "./types";
import { INDUSTRY_IDS, COMP_PER_WORKER_2023, type IndustryId } from "./industryData";
export { INDUSTRY_IDS, COMP_PER_WORKER_2023, type IndustryId };
import { N_IND, IO_A, INDUSTRY_INDEX, INDUSTRIES, TENANT_TYPES, NAT_TREND, type Industry, type SpaceType, type BuyerType, type Where } from "@/shared/industries";
export { N_IND, IO_A, INDUSTRY_INDEX, INDUSTRIES, TENANT_TYPES, NAT_TREND, type Industry, type SpaceType, type BuyerType, type Where };
/** The BEA summary industries summed into each (the IO table's columns and rows). */
export declare const BEA_CODES: Record<IndustryId, readonly string[]>;
export declare const BUYER_TYPES: readonly BuyerType[];
/** Household purchases at producer prices, 2023, $bn (BEA Use table column F010). The within-category mix of the household budget. [S] */
export declare const PCE_2023_BN: Record<IndustryId, number>;
/** Share of US employment, CES 2023 [D]. */
export declare const NAT_EMP_SHARE: Record<IndustryId, number>;
/** Total input coefficient bought from the industries, per $ of output (row sum of IO_A) [D]. */
export declare const IO_ROW_SUM: Record<IndustryId, number>;
/** State and local government: its heads follow the register's people (economy.ts `staff`); its output is the city's provision. */
export declare const IND_ID_GOV: IndustryId;
/** The building trades: what the town builds and repairs (economy.ts `constructionBought`). */
export declare const IND_ID_CON: IndustryId;
/** Insurance carriers: they keep what an employer's health premium does not pay out in claims (MLR). */
export declare const IND_ID_INS: IndustryId;
/** Warehousing: where the online share of a shop's margin is earned (economy.ts `spendVector`). */
export declare const IND_ID_ONLINE: IndustryId;
/** The shops whose margin the online share moves. */
export declare const RETAIL_IDS: readonly IndustryId[];
/**
 * HEALTH CARE, AND HOW A HEALTH DOLLAR SPLITS: the care households' own
 * spending, their employers' insurance and Washington buy, by what US
 * households' health consumption buys of each (PCE at producer prices, BEA
 * Use 2023: ambulatory $1,456bn, hospitals $1,431bn, nursing $311bn) [D].
 */
export declare const HEALTH_SPLIT: Partial<Record<IndustryId, number>>;
/**
 * THE ENGINE'S TEN TRADES, BY THE FLOOR THEY RENT, AS INDUSTRIES. A trade on a
 * floor is drawn into the industries that rent that kind of floor, weighted
 * by their US employment (CES 2023, thousands, as INDUSTRIES' empK) [S~]:
 *   office  finance -> banks 2,620 / securities 1,030 / real-estate brokers
 *           and managers 1,172 (QCEW 2023 NAICS 5312-5313); insurance -> insurance; law -> law firms;
 *           design -> accounting, consulting, design and R&D; tech -> IT
 *           services 2,500 / data and internet 870 / software publishing 830;
 *           media -> broadcasting 900 / film and music 450 / publishing 830;
 *           medical -> doctors and clinics; logistics -> freight forwarding;
 *           a food or apparel firm's office is its head office.
 *   retail  apparel -> other shops 7,300 / department stores 3,100 / car
 *           dealers 2,050; food -> restaurants 12,400 / grocers 3,150 /
 *           repair and personal care 5,800 / gyms 1,950 / theatres 165
 *           (550 × 0.3 on the floor); medical -> doctors and clinics.
 *   sheds   logistics -> wholesale 6,100 / warehousing 1,850 / trucking 1,560
 *           / couriers and forwarding 1,865; food -> food plants 1,990 /
 *           grocery wholesalers ~850; apparel -> textile mills 210 / apparel
 *           110 / apparel wholesalers ~150.
 * A firm's industry is its trade's: a law firm is never drawn a headquarters.
 * Industries with no trade here (metal works, machinery, hospitals, City
 * Hall...) are the off-map sample's, and new firms form for them on the
 * street too (streetRolls.ts `formFor`).
 */
export type Floor = "office" | "retail" | "industrial";
export declare const TRADE_TO_INDUSTRY: Record<Floor, Partial<Record<Sector, readonly [IndustryId, number][]>>>;
/** A floor's industry when its trade has no row above. */
export declare const FLOOR_DEFAULT: Record<Floor, IndustryId>;
/**
 * HOW EACH INDUSTRY IS FINANCED: the engine trade whose books (market.ts
 * FIRM_PROFILE — leverage as debt over EBITDA, the floating share, the credit
 * spread) it borrows. One answer to how a trade borrows, not a second table.
 * Government — and the city's enterprises — borrow through bonds, not a bank,
 * and have none.
 */
export declare const FINANCE_LIKE: Record<IndustryId, Sector | null>;
/**
 * WHAT A HOUSEHOLD SPENDS ITS NON-HOUSING BUDGET ON. BLS Consumer Expenditure
 * Survey 2023 (Sep 2024 release), all consumer units, dollars a year, rounded
 * to $50 [S]: food at home 6,050; food away 3,950; alcohol 650; tobacco 350;
 * apparel and services 2,050; utilities, fuels and public services 4,600
 * (telephone ~1,500 of it); household operations 1,800; housekeeping supplies
 * 900; furnishings and equipment 2,450; vehicle purchases 4,950; gasoline
 * 2,450; other vehicle expenses 4,900; public transport 950; health care
 * 6,150; entertainment 3,650; personal care 950; reading 100; education 1,650;
 * miscellaneous 1,100. Shelter (14,950), cash contributions and personal
 * insurance and pensions are left out: shelter is the household register's
 * rent or mortgage, the other two are not purchases. Grouped [S~ where a
 * category is split, e.g. entertainment into goods and fees]:
 *   groceries   food and alcohol at home, tobacco                       6,800
 *   goods       apparel, furnishings, supplies, vehicles, gasoline,
 *               entertainment goods, personal-care products, reading,
 *               drugs                                                    15,700
 *   eatingOut   food and alcohol away                                    4,200
 *   services    utilities and phone, household operations, vehicle
 *               repair, insurance and finance, transport, admissions,
 *               personal-care services, childcare, miscellaneous        15,950
 *   health      health care                                              6,150
 *   education   education                                                1,650
 * Within each, the dollars go to industries in proportion to what US
 * households buy from them at producer prices (BEA Use table 2023, PCE column
 * F010, PCE_2023_BN) — so a dollar of goods pays the plant, the wholesaler and
 * the shop their national shares [D]. The shops' margin on groceries goes to
 * grocers and to supercentres and warehouse clubs, which sell about 30% of US
 * food at home (USDA ERS, Food Expenditure Series) [S~]; on goods, to car
 * dealers, the general merchandisers' other 70% and the other shops, by their
 * PCE. Health: providers 93%, net health insurance 7% (BEA NIPA T2.4.5 2023:
 * health care services $3.05T against net health insurance $0.21T) [S].
 */
export type SpendCategory = "groceries" | "goods" | "eatingOut" | "services" | "health" | "education";
export declare const CE_2023: Record<SpendCategory, number>;
export declare const SPEND_SHARE: Record<SpendCategory, number>;
/** Groceries' share of what households spend in shops (CE 2023, groceries over groceries and goods) [D]: weighs the two online shares into one (market.ts ONLINE). */
export declare const ONLINE_GROCERY_W: number;
type Bridge = Partial<Record<IndustryId | "primary", number>>;
/**
 * A category's dollar, by industry. The shops' part is their margin, of which
 * the online share (market.ts `e.online`, the engine's own) is earned by
 * warehousing-and-fulfilment rather than a shopfront — see economy.ts.
 */
export declare const SPEND_BRIDGE: Record<SpendCategory, Bridge>;
/**
 * WHERE EACH INDUSTRY'S WORKERS SIT (step 2; split by industry in 2b).
 *
 *   offFloor   on property of its own that is not the leasable stock [S~]:
 *     hospitals, nursing homes 1.0; private schools and colleges 0.9 (tutoring
 *              and training centres in rented space the rest);
 *     doctors and clinics 0.26 — offices of physicians 2,950k, dentists
 *              1,060k, other practitioners 1,170k, outpatient centres 1,070k
 *              (~6,250k of 8,400k, CES 2023) rent office or shop floor; home
 *              health and the rest do not;
 *     childcare and social services 0.75 — day-care centres and agencies'
 *              offices in rented space, home care (most of it) not;
 *     state and local government 1.0 (its own schools, offices, stations,
 *              yards); its enterprises 1.0 (depots, plants, piers); federal
 *              defence 1.0 (bases); federal civilian 0.64 — GSA FY2023 leased
 *              177M of 363M rentable sf (0.49) for the ~1,610k outside the
 *              Postal Service: 1 - 0.49 x 1,610 / 2,210;
 *     construction 1.0 (yards, depots and the sites);
 *     utilities 0.8 (plants and yards; their offices the rest); transit 0.9
 *              (depots and stations); theatres, stadiums and museums 0.7;
 *              hotels 1.0 (the game does not let hotel rooms);
 *     the region's facilities and the port 1.0 — runways, yards, refinery,
 *              mills, quarries, fields, piers.
 *   remote     whose workplace is their home: ACS 2019 (1-year), 5.7% of
 *              workers worked from home (Census, 2022); the industry split
 *              leans on BLS, "Job Flexibilities and Work Schedules 2017-18"
 *              (USDL-19-1691) — about 50% able to work at home in financial
 *              activities and professional services against about 10% in
 *              retail and leisure — the 5.7% shared in that proportion,
 *              rounded [S~]. Space is not taken for them.
 *   the rest   on the floor its industry rents (`space`): office, shop or shed.
 */
export declare const OFF_FLOOR: Record<IndustryId, number>;
export declare const REMOTE: Record<IndustryId, number>;
/** The leasable class each industry's on-floor workers rent. */
export declare function floorOf(i: IndustryId): Floor;
/**
 * THE FLOOR A HEAD TAKES, BY INDUSTRY, against its class's (FORMULA_LEDGER
 * #10). A firm's space is its heads times its industry's feet a worker —
 * `sfPerWorker` less the share who work from home (`REMOTE`) — a law firm's
 * 250 sf against a call centre's 200, a restaurant's 250 against a car
 * dealer's 1,000. The engine's class constant (market.ts SF_PER_JOB) carries
 * the level and this the industry's place against the class's mean, weighted
 * by the nation's on-floor workers in each (CES 2023 × (1 - offFloor)): the
 * header's own rule — sfPerWorker is rounded, so its level error must cancel
 * and its mix must not. An industry on another class's floor (a wholesaler's
 * office), or one with no figure, takes the class's mean.
 */
export declare const FLOOR_MEAN: Record<Floor, number>;
export declare function sfMix(ind: number | undefined, k: Floor): number;
/**
 * THE TOWN'S JOBS OFF THE COMMERCIAL FLOORS, as a share of all its jobs: the
 * national share of the industries that work from buildings of their own —
 * hospitals, schools, City Hall, depots, the region's airport and yards —
 * which a region has in proportion to its size, whatever its floors hold [D]:
 * the sum of empK x offFloor over the metro's industries (construction, left
 * to its demand, and the out-of-town ones apart) over their employment.
 */
export declare const OFF_FLOOR_SHARE_NAT: number;
/**
 * THE NATION'S DEMAND FOR EACH INDUSTRY, as employment: the town is a small
 * open economy and sells its exports into the national market for them, so an
 * export industry's jobs here follow that industry's jobs in the nation —
 * through its trend, its cycle — and the town's share of them.
 *
 * NAT_TREND: US payroll growth a year, 1990 to 2019, BLS CES annual averages
 * (thousands, rounded) [S~], by summary industry: food, drink and tobacco
 * 1,640 -> 1,790 (+0.24%); textile mills 690 -> 230; apparel and leather 1,000
 * -> 120; paper 640 -> 370; printing 820 -> 420; primary metals 690 -> 380;
 * fabricated metal 1,610 -> 1,440; machinery 1,410 -> 1,090; motor vehicles and
 * parts 1,055 -> 1,000; aerospace, ships and other 1,080 -> 690; computers and
 * electronics 1,900 -> 1,070; electrical 630 -> 400; chemicals 1,040 -> 840;
 * plastics 830 -> 730; petroleum 150 -> 110; wood 540 -> 400; furniture 600 ->
 * 380; miscellaneous 690 -> 600; nonmetallic minerals 530 -> 410; wholesale
 * 5,270 -> 5,900; warehousing 410 -> 1,180; trucking 1,120 -> 1,520; transit
 * 270 -> 500; air 530 -> 500; rail 270 -> 230; utilities 740 -> 550; car
 * dealers 1,650 -> 2,050; grocers 2,780 -> 3,060; general merchandise 2,500 ->
 * 3,100; other retail 6,250 -> 7,400; restaurants 6,600 -> 12,250; hotels
 * 1,620 -> 2,100; arts 390 -> 530; recreation 790 -> 1,670; other services
 * 4,260 -> 5,900; waste 230 -> 400; publishing 870 -> 760; film 255 -> 430;
 * broadcasting and telecoms 1,250 -> 870; data and internet 250 -> 650; IT
 * services 410 -> 2,250; banks 2,250 -> 2,700; securities and funds 470 ->
 * 970; insurance 2,020 -> 2,800; real estate 1,300 -> 1,640; rental and
 * leasing 550 -> 630; legal 910 -> 1,140; other professional 2,300 -> 5,700;
 * administrative and support 3,600 -> 9,000; headquarters 1,670 -> 2,420;
 * private education 1,690 -> 3,800; ambulatory 2,850 -> 7,700; hospitals 3,510
 * -> 5,200; nursing 1,860 -> 3,400; social assistance 1,100 -> 4,300;
 * construction 5,260 -> 7,490; federal 3,100 -> 2,810; state and local 15,200
 * -> 19,800; logging 85 -> 50; oil and gas 190 -> 160; other mining 270 ->
 * 200; mining support 150 -> 320. Farms are not in CES: hired farm employment
 * roughly flat (USDA ERS), 0. These carry the labour-force growth of their
 * years (0.9% a year, 1990-2019); since they move only each trade's share of
 * the nation's labour force (NAT_LABOUR_FORCE_GROWTH, below), that common
 * part cancels.
 *
 * CYCLE_BETA: each industry's payroll swing per unit of the nation's, BLS CES
 * December 2007 to its trough against total nonfarm (-6.3%) [S~]: motor
 * vehicles and parts about -40% (6.3); wood, furniture and textiles -30%
 * (4.8); mining support -30% (4.8); primary metals -28% (4.4); construction
 * -27% (4.3); apparel -27% (4.3); nonmetallic minerals and logging -25%
 * (4.0); plastics -22% (3.5); fabricated metal -21% (3.4); car dealers and
 * printing -20% (3.2); machinery -18% (2.9); electrical -17% (2.7); rental and
 * leasing -15% (2.4); administrative and support (temp help -30%) -13% (2.1);
 * trucking and rail -13% (2.1); computers and electronics, paper and
 * publishing -12% (1.9); couriers and transport support, mining -10% (1.6);
 * misc manufacturing -10% (1.6); real estate, telecoms, hotels, other retail
 * -9% (1.4); professional services -9% (1.4); wholesale and banks -8% (1.3);
 * air -8% (1.3); warehousing -7% (1.1); insurance -7% (1.1); chemicals,
 * securities and water transport -6% (1.0); arts and recreation -5% (0.8);
 * film -5% (0.8); other services -4% (0.6); petroleum -4% (0.6); legal, IT
 * services, headquarters, aerospace and general merchandise -3% (0.5);
 * restaurants -3% (0.5); food plants and farms -2% (0.3); grocers -1% (0.2);
 * health, education, social assistance, government, utilities, transit and
 * oil and gas held or rose (0). It moves what the nation buys of the town's
 * exports; what the town buys of itself moves with the town's own incomes.
 */
/**
 * THE NATION'S LABOUR FORCE, its growth a year [S~]. The trades' trends above
 * are rates each trade grew at while the whole workforce grew 0.9% a year
 * (BLS CPS 1990-2019, 125.8M to 163.5M); compounded trade by trade for a
 * century they do not add up to a nation — at its own mix they multiply its
 * payrolls about elevenfold, the fast trades (health, IT, staffing) carrying
 * the sum, where US payrolls grew about 3.5x over the twentieth century (BLS
 * nonfarm, 1919-2019, on a labour force that more than tripled). So the
 * nation's employment in a trade is its labour force times the trade's share
 * (economy.ts `tickExports`): the trends move the shares — each trade's against
 * the rest, renormalised, so tech and care gain on apparel and print — and the
 * labour force sets the total. Its growth is CBO's projection of the potential
 * labour force, about 0.4% a year over 2024-34 and 0.3% over 2035-54 (CBO, The
 * Demographic Outlook 2024-2054 and Long-Term Budget Outlook, 2024): the
 * boomers retiring and fertility under replacement. Past 2054 nobody
 * projects; it holds there.
 */
export declare const NAT_LABOUR_FORCE_GROWTH = 0.0035;
export declare const CYCLE_BETA: Record<IndustryId, number>;
export declare const NAT_TREND_HALF_Y: number;
/** The opening mix's mean trend: the part of every trade's trend that is the nation's, not a lead over it. */
export declare const NAT_TREND_MEAN: number;
/**
 * HOW A BUYER WEIGHS PRICE AGAINST QUALITY, ONE NUMBER AN INDUSTRY: the
 * elasticity of substitution between its suppliers, by Rauch's (1999, JIE)
 * classification of what it sells — goods traded on an organised exchange
 * (homogeneous), goods with a reference price in the trade press, and
 * differentiated goods. Services are not in Rauch's goods; they sell on
 * reputation and fit, and are classed differentiated here [K].
 *
 * Broda & Weinstein (2006, QJE, "Globalization and the gains from variety")
 * estimate these elasticities product by product and find them highest for
 * Rauch's commodities and lowest for differentiated goods, with medians round
 * three for the disaggregated goods. The levels [S~]: differentiated 3 (their
 * median); reference-priced 5 (1 + the trade elasticity of about 4,
 * Simonovska & Waugh 2014 — economy.ts used it for every industry before);
 * homogeneous 10 [K: a commodity's sellers are near-perfect substitutes, and
 * past ten price is all that matters]. A buyer's choice among suppliers
 * (economy.ts `tickExports`, `tickLinks`) weighs a supplier's quality (a
 * demand shifter, Khandelwal 2010; Hallak & Schott 2011) once and its price
 * against its kind's to the power -SUBST_ELAST: steel is bought on price, a
 * lawyer on quality.
 */
export type Rauch = "homogeneous" | "reference" | "differentiated";
export declare const RAUCH: Record<IndustryId, Rauch>;
export declare const SUBST_ELAST: Record<IndustryId, number>;
/**
 * A SAVE FROM BEFORE STEP 2b numbered its firms', earners' and tenants'
 * industries in the 24 of step 2. Each old industry's largest successor by US
 * employment (economy.ts reopens the books on the 68; households.ts and the
 * street's tenants are renumbered with this).
 */
export declare const OLD24_TO_68: readonly IndustryId[];
/**
 * HEALTH CARE IS MOSTLY PAID BY SOMEONE ELSE. The household budget (CE_2023)
 * carries what households pay themselves — premiums and out of pocket — but
 * BEA's personal consumption of health care counts the care itself, most of
 * it paid by employers' insurance and by Washington. Without those two the
 * town's hospitals had a seventh of their customers. CMS National Health
 * Expenditure Accounts 2023 [S]: Medicare $1,029.8bn; Medicaid $871.7bn, of
 * which the federal share ~64% (MACPAC FMAP, FY2023) = $558bn; over 334.9M
 * people (Census) = $4,742 a person a year paid from outside the town. An
 * employer's insurance contribution (PAY_SPLIT.insurance) buys care at the
 * medical loss ratio — 80-85% of premium paid out in claims (ACA MLR rule; 85%
 * large group) — the rest is the insurer's [S].
 */
export declare const FED_HEALTH_PER_PERSON_2023: number;
export declare const MLR = 0.85;
/**
 * WHERE A DOLLAR OF COMPENSATION GOES. BLS Employer Costs for Employee
 * Compensation, private industry, Dec 2023: wages and salaries 70.6%, paid
 * leave 7.4%, supplemental pay 3.3% (all three cash to the worker); insurance
 * 7.6%; retirement 3.5%; legally required (Social Security, Medicare, UI)
 * 7.6% [S].
 */
export declare const PAY_SPLIT: {
    readonly cash: 0.813;
    readonly insurance: 0.076;
    readonly retirement: 0.035;
    readonly payrollTax: 0.076;
};
/** Taxes on production and imports: state and local's share, NIPA 2023 (federal excise and customs ~ $0.18T of ~$1.93T) [S~]. */
export declare const PROD_TAX_LOCAL = 0.91;
/** Federal corporate income tax rate (TCJA 2017) — the same 21% the engine's tenant books pay [S]. */
export declare const CORP_TAX = 0.21;
/** State and local income and sales taxes on a household, about 4% of income (ITEP; households.ts TAX_RATES) [S]. */
export declare const HH_LOCAL_TAX = 0.04;
/**
 * The share of a firm's payout that stays in town: proprietors' income
 * (~$1.9T, NIPA 2023) over proprietors' plus corporate profits (~$3.3T) —
 * owner-run firms pay their owners here; a corporation's shareholders are the
 * whole country, of which one town holds a negligible slice [D~].
 */
export declare const LOCAL_OWNER_SHARE = 0.37;
/**
 * MAINTENANCE AND REPAIR OF THE STANDING STOCK. In the BEA's accounts the
 * repair of a building is construction output bought as an intermediate
 * input by whoever owns it — commodities 230301 (nonresidential maintenance
 * and repair, $204.4bn in 2017) and 230302 (residential, $84.5bn): about a
 * fifth of the construction industry's output, and none of it in the
 * pipeline of new building. The industries in IO_A already buy their own
 * share through the table's construction column; the buildings' OWNERS are
 * not an industry here (they are the landlords' account, and owner-occupiers
 * are households), so their repairs are what the first cut was missing.
 * BEA Input-Output, Use Before Redefinitions, Producers' Prices, 2017 detail
 * (IOUse_Before_Redefinitions_PRO_2017_Detail.xlsx, the 2017 sheet; the
 * benchmark year — the summary table does not split the construction row):
 *   commercial landlords  531ORE (other real estate: lessors of nonresidential
 *                         buildings and the rest) buys $43,151M of 230301 on
 *                         an output of $1,265,027M — 3.41 cents a dollar of rent  [D]
 *   flats let to tenants  531HST (tenant-occupied housing) buys $3,791M of 230302
 *                         on $480,396M — 0.79 cents a dollar of rent (improvements
 *                         to rental housing are investment, F02R, not repair)       [D]
 *   owner-occupiers       531HSO buys $71,972M of 230302; over owner-occupied real
 *                         estate at market value, $26,664,700M at end-2017 (Federal
 *                         Reserve Z.1, FL155035015) — 0.27% of the house's value a year [D]
 */
export declare const REPAIR_PER_COMMERCIAL_RENT: number;
export declare const REPAIR_PER_FLAT_RENT: number;
export declare const REPAIR_OWNER_PER_VALUE_YR: number;
/**
 * THE PRICE OF OIL. The town opens in 2000 (types.ts START_YEAR) at that
 * year's WTI average, $30.38 a barrel (EIA, Cushing spot, annual) [S]; it
 * moves with the nation's prices (`natCpi`) and, in real terms, with the
 * nation's supply shocks — the same shocks the engine's inflation already
 * runs (market.ts, SUPPLY SHOCKS; the embargo swan sets one), read the same
 * way the engine reads them (a shock under fiscal pressure is demand, not
 * supply). OIL_PER_SHOCK is the real price, in log points, that a supply
 * shock of one point of annual inflation carries, calibrated to the two
 * oil-led episodes [K, calibrated]: 1973-74, real crude about x3 (+1.1 log;
 * EIA refiner acquisition cost) against about 7 points of excess CPI
 * inflation; 1979-80, about x2.5 (+0.9) against about 4.5 points — 16 and
 * 20, so 18. A favourable shock (a decade of cheap oil: 1986, 1998) runs it
 * the other way. The price rises over a quarter and gives back half of a
 * shock's real rise in three years [K]: real oil stayed high for a decade
 * after 1974 and fell back within months after 1990.
 */
export declare const OIL_PRICE_2000 = 30.38;
export declare const OIL_PER_SHOCK = 18;
export declare const OIL_RISE_M = 3, OIL_HALF_LIFE_M = 36;
