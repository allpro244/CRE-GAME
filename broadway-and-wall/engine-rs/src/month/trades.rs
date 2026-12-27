//! WHO RENTS WHAT FLOOR, AND WHAT THEY ARE CALLED: the trades the town's offices, shops and sheds house, the floor
//! the town needs from each, and the names their firms go by (draws.rs gives a new firm its trade and its name).
use super::tables as T;
use crate::fmath::log;
use crate::jsnum::{max, min};
use crate::state::types::Econ;

/// THE TRADES EACH KIND OF FLOOR HOUSES: (trade, floor, the share of its staff who work on that floor, broad trade).
/// The rest of its staff work where nobody in this game rents to them: a dealer on his own lot, a church, a cinema.
/// Census County Business Patterns 2023, staff by NAICS, https://www2.census.gov/programs-surveys/cbp/datasets/2023/cbp23us.zip,
/// unless a line says otherwise. 1.0 is a trade with no such group in the table, not a measured share.
/// Trades with work in town but no line here have no landlord yet: head offices, staffing, childcare, schools, public
/// offices. They are on hold by the owner's word, and the list is in TENANT_PLAN.md, step 5.
pub const TRADE_FLOOR: &[(&str, &str, f64, &str)] = &[
    // less branches, which stand in shops: 660,019 of 2,975,672 work at a bank or credit union site (5221) of under 20.
    // Weak: a small site is not always a branch
    ("banks", "office", 0.78, "finance"),
    ("securities", "office", 1.0, "finance"),
    ("realestate", "office", 1.0, "finance"),
    ("insurance", "office", 1.0, "insurance"),
    ("legal", "office", 1.0, "law"),
    // less vets (54194) 6.6%. Laboratories (5417), 14.0%, stay in: nothing splits their desks from their benches
    ("professional", "office", 0.93, "design"),
    ("compdesign", "office", 1.0, "tech"),
    ("data", "office", 1.0, "tech"),
    ("publishing", "office", 1.0, "tech"),
    // less phone shops (517312 sites of under 20 staff), 10.6%, and installers on the road, 168,590 of 647,120 (BLS,
    // https://www.bls.gov/oes/2023/may/naics3_517000.htm, 49-2022 and 49-9052) of the 77.7% who are not broadcasters
    ("telecom", "office", 0.69, "media"),
    // less cinemas (51213) 36.7%
    ("film", "office", 0.63, "media"),
    // less petrol stations (447) 12.7% and sellers with no shop (454) 13.8%
    ("retail", "retail", 0.735, "apparel"),
    // general stores that rent: the warehouse clubs and supercenters (452311, 1,966,549 of 2,666,463 staff) own their
    // boxes, bar 933 of 7,183 stores (Walmart U.S. 566 of 4,605 and Sam's Club 87 of 600 leased,
    // https://www.sec.gov/Archives/edgar/data/104169/000010416925000021/wmt-20250131.htm; Target 280 of 1,978,
    // https://corporate.target.com/investors/annual/2024-annual-report/10-k-report/10-k-part-i/item-2-properties).
    // Department and dollar stores counted as renting. Weak: three owners stand for all, by stores and not by staff
    ("genmerch", "retail", 0.36, "apparel"),
    // parts and tyres (4413) only: dealers (4411, 4412) stand on their own lots
    ("autodealers", "retail", 0.27, "apparel"),
    // less canteens, caterers and food trucks (7223) 6.4%
    ("restaurants", "retail", 0.94, "food"),
    ("grocers", "retail", 1.0, "food"),
    // less churches (8131) 28.1%, foundations, campaigns and unions in offices (8132, 8133, 8139) 15.9%, clubs, funeral
    // homes, car parks and car washes 11.5%, machine repair and linen plants (8113, 81233) 6.1%
    ("otherservices", "retail", 0.38, "food"),
    // gyms, bowling, arcades and small places of play (71394, 71395, 71312, 71399): no golf, ski runs, casinos, parks
    ("recreation", "retail", 0.6, "food"),
    ("arts", "retail", 1.0, "food"),
    // practices that moved in 2024, share that chose a shop: JLL Medical Outpatient Building Perspective 2025, page 8,
    // https://jll.com/content/dam/legacy/jll-com/documents/pdf/research/jll-2025-medical-outpatient-building-perspective.pdf.
    // Weak: one year, one broker, counted by practice. The rest want medical buildings and offices (on hold)
    ("ambulatory", "retail", 0.08, "medical"),
    ("wood", "industrial", 1.0, "logistics"),
    ("minerals", "industrial", 1.0, "logistics"),
    ("fabmetal", "industrial", 1.0, "logistics"),
    ("machinery", "industrial", 1.0, "logistics"),
    ("electronics", "industrial", 1.0, "logistics"),
    ("electrical", "industrial", 1.0, "logistics"),
    ("vehicles", "industrial", 1.0, "logistics"),
    ("aerospace", "industrial", 1.0, "logistics"),
    ("furniture", "industrial", 1.0, "logistics"),
    ("miscmfg", "industrial", 1.0, "logistics"),
    ("food", "industrial", 1.0, "food"),
    ("textiles", "industrial", 1.0, "apparel"),
    ("apparel", "industrial", 1.0, "apparel"),
    ("paper", "industrial", 1.0, "logistics"),
    ("printing", "industrial", 1.0, "logistics"),
    ("chemicals", "industrial", 1.0, "logistics"),
    ("plastics", "industrial", 1.0, "logistics"),
    ("wholesale", "industrial", 1.0, "logistics"),
    ("trucking", "industrial", 1.0, "logistics"),
    // couriers (492) 57.4% and packers (4889) 1.1%: the rest work at airports, docks, rail yards and forwarders' desks
    ("transportsup", "industrial", 0.585, "logistics"),
    ("warehousing", "industrial", 1.0, "logistics"),
    ("rental", "industrial", 1.0, "logistics"),
    ("waste", "industrial", 1.0, "logistics"),
];

/// A trade's line of TRADE_FLOOR by its industry number, if any floor houses it: (floor, share of staff, broad trade).
pub fn floor_line(ind: usize) -> Option<(&'static str, f64, &'static str)> {
    static BY: std::sync::OnceLock<Vec<Option<(&'static str, f64, &'static str)>>> = std::sync::OnceLock::new();
    let by = BY.get_or_init(|| T::INDUSTRY_IDS.iter().map(|id| TRADE_FLOOR.iter().find(|r| r.0 == *id).map(|r| (r.1, r.2, r.3))).collect());
    by.get(ind).copied().flatten()
}

/// HOW BIG THE COMPANIES OF A TRADE ARE: its US workplaces with under 5 staff, 5 to 9, 10 to 19, 20 to 49, 50 to 99, 100 to
/// 249, 250 to 499, 500 to 999, and 1,000 or more. Census County Business Patterns 2023, cbp23us.zip as above, the same
/// codes and the same parts left out as in TRADE_FLOOR.
const WORKPLACES: &[(&str, [f64; 9])] = &[
    ("banks", [76759.0, 56792.0, 26262.0, 10239.0, 3352.0, 2073.0, 784.0, 442.0, 325.0]),            // 521 522
    ("securities", [90294.0, 12395.0, 6277.0, 4108.0, 1452.0, 817.0, 316.0, 132.0, 98.0]),           // 523 525
    ("realestate", [340469.0, 45014.0, 17226.0, 8012.0, 2428.0, 1210.0, 322.0, 113.0, 30.0]),        // 531
    ("insurance", [119921.0, 29517.0, 12454.0, 7547.0, 2964.0, 2218.0, 929.0, 506.0, 403.0]),        // 524
    ("legal", [129665.0, 27636.0, 13420.0, 7181.0, 1977.0, 933.0, 210.0, 52.0, 18.0]),               // 5411
    ("professional", [460154.0, 74419.0, 43405.0, 29672.0, 10676.0, 6385.0, 2004.0, 778.0, 488.0]),  // 541 less 5411 5415 54194
    ("compdesign", [106750.0, 14402.0, 9870.0, 7920.0, 3268.0, 2340.0, 780.0, 313.0, 170.0]),        // 5415
    ("data", [19091.0, 4121.0, 3072.0, 2557.0, 1220.0, 1067.0, 469.0, 225.0, 124.0]),                // 518 519
    ("publishing", [17032.0, 4920.0, 3573.0, 3148.0, 1489.0, 1264.0, 506.0, 237.0, 163.0]),          // 511
    ("telecom", [22815.0, 6460.0, 5306.0, 4020.0, 1715.0, 1059.0, 316.0, 169.0, 71.0]),              // 515 517 less 517312
    ("film", [21944.0, 1903.0, 967.0, 595.0, 231.0, 147.0, 57.0, 18.0, 17.0]),                       // 512 less 51213
    ("retail", [224704.0, 120867.0, 82563.0, 62108.0, 10681.0, 5490.0, 399.0, 61.0, 13.0]),          // 44 less 441 445 447 452 454
    ("genmerch", [7319.0, 24588.0, 13024.0, 4173.0, 1729.0, 660.0, 56.0, 4.0, 0.0]),                 // 452 less 452311
    ("autodealers", [16922.0, 19303.0, 18420.0, 3808.0, 302.0, 53.0, 6.0, 3.0, 0.0]),                // 4413
    ("restaurants", [179496.0, 117302.0, 152861.0, 162015.0, 40039.0, 7325.0, 230.0, 37.0, 6.0]),    // 722 less 7223
    ("grocers", [82130.0, 27904.0, 18193.0, 12158.0, 9688.0, 9330.0, 755.0, 133.0, 7.0]),            // 445
    ("otherservices", [290539.0, 88209.0, 44697.0, 15361.0, 1743.0, 468.0, 100.0, 21.0, 5.0]),       // 811 less 8113, 812 less 8122 81233 81293
    ("recreation", [32984.0, 12423.0, 12092.0, 9076.0, 2978.0, 1278.0, 269.0, 20.0, 3.0]),           // 71312 71394 71395 71399
    ("arts", [61445.0, 6371.0, 3878.0, 2810.0, 1110.0, 726.0, 309.0, 120.0, 47.0]),                  // 711 712
    ("ambulatory", [309213.0, 124788.0, 79171.0, 33902.0, 6990.0, 3101.0, 765.0, 265.0, 151.0]),     // 6211 6212 6213
];
const STAFF_FROM: [f64; 9] = [1.0, 5.0, 10.0, 20.0, 50.0, 100.0, 250.0, 500.0, 1000.0];
/// The smallest suite cut out of a building, in feet (SIZE_DIST's floor). A whole shop or office can be smaller.
const LEAST_SF: f64 = T::COMMERCIAL_SUITE_MIN;

/// THE SIZES A NEW COMPANY OF THIS TRADE COMES IN, on this kind of floor, up to `most` feet: the US count of its trade's
/// workplaces, at the feet a worker takes, from the `least` feet there is a place for. Inside a class the count falls with the square of the staff, which gives the
/// Census's own average in every class (20 to 49: 30.5 against 30.2; 100 to 249: 153 against 152).
pub struct Sizes { least: f64, sf_head: f64, class: [(f64, f64, f64); 9], all: f64 }
impl Sizes {
    pub fn of(ind: usize, k: &str, least: f64, most: f64) -> Option<Sizes> {
        let n = WORKPLACES.iter().find(|r| r.0 == T::INDUSTRY_IDS[ind])?.1;
        let sf_head = super::streetmonth::sf_head(ind, k);
        if !(sf_head > 0.0) { return None; }
        let (lo, hi) = (least / sf_head, max(least, most) / sf_head);
        let inv = |i: usize| if i < 9 { 1.0 / STAFF_FROM[i] } else { 0.0 };
        let mut class = [(0.0, 0.0, 0.0); 9];
        let mut all = 0.0;
        for i in 0..9 {
            // (in one over the staff, where the count is even)
            let (a, b) = (min(inv(i), 1.0 / lo), max(inv(i + 1), 1.0 / hi));
            if !(a > b) { continue; }
            class[i] = (n[i] * (a - b) / (inv(i) - inv(i + 1)), a, b);
            all += class[i].0;
        }
        Some(Sizes { least, sf_head, class, all })
    }
    /// The size with this share of the trade's companies under it
    pub fn at(&self, share: f64) -> f64 {
        let mut u = share * self.all;
        for (w, a, b) in self.class {
            if !(w > 0.0) { continue; }
            if u <= w { return self.sf_head / (a - (a - b) * u / w); }
            u -= w;
        }
        self.class.iter().rev().find(|c| c.0 > 0.0).map_or(self.least, |c| self.sf_head / c.2)
    }
    /// The average company's
    pub fn mean(&self) -> f64 {
        if !(self.all > 0.0) { return self.least; }
        self.class.iter().filter(|c| c.0 > 0.0).fold(0.0, |s, (w, a, b)| s + w * log(a / b) / (a - b)) / self.all * self.sf_head
    }
}

/// The average company on this kind of floor here: its trades' companies in the parts their work takes. None where no trade has its own sizes.
pub fn mean_company(e: &Econ, k: &str) -> Option<f64> {
    let need = floor_need(e, k);
    let here = e.floorShare.as_ref().and_then(|x| x.get(k)).map_or(1.0, |x| x.0);
    let (mut feet, mut firms) = (0.0, 0.0);
    for (i, n) in need.iter().enumerate() {
        if !(*n > 0.0) { continue; }
        let Some(x) = Sizes::of(i, k, LEAST_SF, here * n) else { continue };
        feet += n;
        firms += n / x.mean();
    }
    if firms > 0.0 { Some(feet / firms) } else { None }
}

/// The trade of a store or plant that signs before a building is up (tables.rs ANCHOR_NAMES), by what its name says it does.
const ANCHOR_TRADE: &[(&str, &[&str])] = &[
    ("grocers", &["Harvest Table Market", "County Fresh Foods", "Riverside Grocers", "Green Basket", "Prairie Pantry"]),
    ("retail", &["Homestead Supply", "Northgate Outfitters", "Bramble Home", "Pinecrest Sports", "Linden Pet and Feed", "Cobalt Office Supply",
        "Keystone Home Center", "Atlas Electronics", "Fieldstone Furniture", "Mainline Hardware", "Corner Rx Pharmacy"]),
    ("genmerch", &["Summit Warehouse Club", "Granary Discount"]),
    ("banks", &["First Prairie Bank", "Tidewater Credit Union"]),
    ("restaurants", &["Burger Depot", "Morning Grind Coffee"]),
    ("otherservices", &["Quick Lube and Tire"]),
    ("fabmetal", &["Halvorsen Precision", "Ironbridge Fabrication"]),
    ("plastics", &["Ridgeway Plastics"]),
    ("food", &["Calder Food Processing"]),
    ("vehicles", &["Westfield Components"]),
];
pub fn anchor_trade(name: &str) -> Option<usize> {
    let trade = ANCHOR_TRADE.iter().find(|r| r.1.contains(&name))?.0;
    T::INDUSTRY_IDS.iter().position(|id| *id == trade)
}

/// THE FLOOR THE WHOLE TOWN NEEDS from each trade this kind of floor houses, in feet: the trade's heads in town, less
/// those who work off any floor, the share who work on this one, and the feet a head takes. 0 for every other trade.
pub fn floor_need(e: &Econ, k: &str) -> Vec<f64> {
    let emp = e.eco.as_ref().and_then(|x| x.emp.as_ref());
    (0..T::INDUSTRY_IDS.len()).map(|i| {
        let Some((_, seat, _)) = floor_line(i).filter(|r| r.0 == k) else { return 0.0 };
        // no firm has opened its books yet: the town's own mix, which the economy opens on (economy.rs opening_off_map)
        let heads = match emp {
            Some(v) => v.get(i).map_or(0.0, |x| x.0),
            None => T::NAT_EMP_SHARE[i] * e.townLQ.as_ref().and_then(|l| l.get(i)).map_or(1.0, |x| x.0),
        };
        heads * (1.0 - T::INDUSTRY_OFF_FLOOR[i]) * seat * super::streetmonth::sf_head(i, k)
    }).collect()
}

/// A NEW FIRM'S TRADE: the one with the least floor for its work, counted with half the newcomer on it. That is Webster's
/// way of sharing seats in whole numbers, so each trade ends within half a firm of its share and a small trade is not
/// left out. The town's jobs decide, with no draw. `have`: feet each trade holds or is looking for. None: no work here.
pub fn trade_for(have: &[f64], need: &[f64], sf: impl Fn(usize) -> f64) -> Option<usize> {
    let mut best: Option<(usize, f64)> = None;
    for (i, n) in need.iter().enumerate() {
        if !(*n > 0.0) { continue; }
        let r = (have.get(i).copied().unwrap_or(0.0) + sf(i) / 2.0) / n;
        if best.is_none_or(|b| r < b.1) { best = Some((i, r)); }
    }
    best.map(|b| b.0)
}

// ---------------------------------------------------------------- names

/// WHAT EACH TRADE'S FIRMS ARE CALLED: {S} and {T} a surname, {F} a first name, {P} a place word. A trade's firms take its
/// patterns in turn, so a pattern is worn by as many firms whatever number of names it can make. One pattern has an
/// ampersand where 5% or more of the trade's names do in San Francisco's register of businesses (69,095 open, counted
/// 2026-12-22, https://data.sfgov.org/resource/g8m3-pdis.json: all 4.9%, law 19%, trucking 14%, software 0.8%), two in law, else none.
/// Where a trade is several kinds of business its patterns follow how many there are (County Business Patterns 2023): 80% of
/// publishing works at software makers; of 59,516 general stores 83% are dollar and variety stores, 13% clubs and
/// superstores, 4% department stores.
pub const TRADE_NAMES: &[(&str, &[&str])] = &[
    ("banks", &[
        "{P} Merchants Bank", "{S} {T} Bank", "{P} Trust and Savings", "{P} Mortgage", "{S} Commercial Credit",
        "{P} Commercial Bank", "{P} Private Bank", "{S} Home Loans", "{P} Equipment Finance", "{S} {T} Lending",
        "{P} Student Loan", "{P} International Bank",
    ]),
    ("securities", &[
        "{P} Fund Managers", "{S} Securities", "{P} Equity Partners", "{S} {T} Wealth Management", "{P} Credit Fund",
        "{S} Family Office", "{P} Growth Fund", "{P} Investment Counsel", "{P} Securities Trading", "{S} Brokerage",
        "{P} Commodities", "{S} {T} Advisors", "{S}, {T} & Co.",
    ]),
    ("realestate", &[
        "{P} Property Managers", "{S} {T} Real Estate", "{P} Office Leasing", "{S} Appraisal", "{P} Tenant Advisors",
        "{S} {T} Commercial Brokers", "{P} Residential Management", "{S} Realty Advisors", "{P} Land Brokers",
        "{S} Building Management", "{P} Corporate Housing", "{S} {T} Realty",
    ]),
    ("insurance", &[
        "{P} Mutual Fire Insurance", "{P} Assurance", "{S} {T} Insurance", "{P} Life Insurance", "{P} Casualty",
        "{P} Reinsurance", "{P} Medical Plans", "{S} Claims Adjusters", "{P} Title Insurance", "{P} Surety",
        "{P} Benefits Administrators", "{S} {T} Insurance Brokers", "{S} & {T} Underwriters",
    ]),
    ("legal", &[
        "{S} {T} LLP", "Law Offices of {F} {S}", "{P} Trial Lawyers", "{S} Legal", "{S} Law Firm", "{P} Patent Law",
        "{S} Immigration Law", "{P} Title and Escrow", "{P} Injury Lawyers", "{S} {T} Law", "{S} & {T} LLP",
        "{S} & {T}, Attorneys at Law",
    ]),
    ("professional", &[
        "{S} {T} CPAs", "{P} Management Consultants", "{S} Structural Engineers", "{P} Brand Marketing", "{S} Interiors",
        "{P} Research Laboratories", "{S} {T} Architecture", "{P} Public Relations", "{S} Accounting", "{P} Advertising Agency",
        "{P} Strategy Advisors", "{S} {T} Engineering", "{S} & {T} Architects",
    ]),
    ("compdesign", &[
        "{P} Computer Systems", "{P} IT Services", "{S} Digital Services", "{P} Network Security", "{P} Analytics",
        "{S} {T} Technologies", "{P} Systems Integration", "{S} Data Systems", "{P} Web Design", "{P} Network Services",
        "{P} Software Consulting", "{S} Cloud Services",
    ]),
    ("data", &[
        "{P} Internet", "{P} Hosting", "{S} Data Centers", "{P} Data Exchange", "{P} Data Processing", "{S} Colocation",
        "{P} Newswire", "{S} Data Archives", "{P} Web Search", "{P} Online", "{P} Cloud Storage", "{S} Server Farms",
    ]),
    ("publishing", &[
        "{P} Software", "{P} Educational Software", "{P} Game Studio", "The {P} Courier", "{P} Business Software",
        "{S} Medical Software", "{P} Payroll Software", "{S} {T} Books", "{P} Design Software", "{P} Accounting Software",
        "{P} Monthly", "{S} Software",
    ]),
    ("telecom", &[
        "{P} Public Broadcasting", "{P} Community Radio", "{P} Telephone", "{S} Communications", "{P} Fiber Networks",
        "{P} Cable Service", "{P} Local Television", "{S} Satellite", "{S} {T} Broadcasting", "{P} Broadband",
        "{P} Mobile Networks", "{P} Sports Network",
    ]),
    ("film", &[
        "{P} Motion Pictures", "{S} Post Production", "{P} Film Studios", "{S} {T} Films", "{P} Recording Studios",
        "{S} Animation", "{P} Sound Stage", "{S} Music Publishing", "{P} Documentary Films", "{S} Visual Effects",
        "{P} Records", "{S} Film Editing",
    ]),
    ("retail", &[
        "{P} Pharmacy", "{S}'s Shoes", "{P} Bookshop", "{S} {T} Jewelers", "{P} Electronics", "{S} Hardware",
        "{S} {T} Home Furnishings", "{P} Outfitters", "{F}'s Boutique", "{P} Toys and Games", "{F}'s Flowers", "{P} Optical",
        "{P} Pet Supply", "{P} Cycles", "{S} {T} Menswear", "{P} Stationers", "{F}'s Gifts", "{P} Rugs and Lighting",
        "{S} & {T} Clothiers",
    ]),
    ("genmerch", &[
        "{P} Dollar Store", "{S}'s Variety", "{P} General Store", "{S}'s Emporium", "{P} Bargains", "{S}'s Five and Dime",
        "{P} Warehouse Club", "{S} {T} Stores", "{P} Superstore", "{S}'s Closeouts", "{P} Surplus", "{P} Discount Mart",
        "{S} & {T} Department Store",
    ]),
    ("autodealers", &[
        "{S} Tire and Auto", "{P} Auto Parts", "{F}'s Tires", "{P} Tire Center", "{S} Auto Supply", "{P} Car Audio",
        "{S} Wheel and Rim", "{P} Truck Accessories", "{S} Speed Shop", "{P} Motorcycle Parts", "{F}'s Auto Parts",
        "{P} Car Accessories", "{S} & {T} Auto Parts",
    ]),
    ("restaurants", &[
        "The {P} Room", "{P} Coffee Bar", "{F}'s Kitchen", "{P} Grill", "{F}'s Tavern", "{P} Pizza", "{P} Noodle Bar",
        "{F}'s Cafe", "{P} Tacos", "{F}'s Bistro", "{P} Tap Room", "{F}'s Diner", "{P} Oyster Bar", "{S}'s Pub",
        "{F}'s Sandwiches", "{P} Sushi", "{P} Curry House", "{S}'s Steakhouse", "{S} & {T} Bakery",
    ]),
    ("grocers", &[
        "{P} Grocery", "{F}'s Market", "{P} Wine and Spirits", "{F}'s Deli", "{P} Fruit Market", "{S} Butcher Shop",
        "{P} Natural Foods", "{S}'s Fish Market", "{P} Corner Market", "{P} Liquors", "{P} Cheese Shop", "{S} & {T} Fine Foods",
    ]),
    ("otherservices", &[
        "{F}'s Barber Shop", "{P} Cleaners", "{P} Nails", "{S} {T} Salon", "{P} Laundromat", "{S} Shoe Repair", "{P} Day Spa",
        "{S} {T} Tailoring", "{P} Computer Repair", "{F}'s Hair Studio", "{P} Pet Grooming", "{S} Watch Repair",
        "{S} Auto Repair", "{F}'s Garage", "{P} Photo Lab", "{P} Tattoo", "{P} Barbers", "{S} Upholstery", "{S} & {T} Hair",
    ]),
    ("recreation", &[
        "{P} Fitness", "{S}'s Gym", "{P} Yoga", "{S} {T} Pilates", "{P} Lanes", "{S} Boxing Club", "{P} Climbing",
        "{S}'s Billiards", "{P} Arcade", "{P} Racquet Club", "{P} Athletic Club", "{P} Cycling Studio",
    ]),
    ("arts", &[
        "{P} Playhouse", "{S} Dance Company", "{P} Players", "{S} Gallery", "{P} Comedy Club", "{S} Concert Hall",
        "{P} Jazz Club", "{P} Repertory", "{S} Puppet Theater", "{P} Opera Workshop", "{P} Improv", "{P} History Museum",
    ]),
    ("ambulatory", &[
        "{P} Dental", "{P} Urgent Care", "{S} Family Dentistry", "{P} Eye Care", "{F} {S}, DDS", "{P} Physical Therapy",
        "{S} Chiropractic", "{P} Walk In Clinic", "{S} Orthodontics", "{P} Pediatrics", "{P} Hearing Center",
        "{P} Family Medicine", "{S} Podiatry",
    ]),
    ("wood", &[
        "{S} Millwork", "{P} Lumber Works", "{S} Crate and Pallet", "{P} Pallet Company", "{S} Door and Window",
        "{P} Hardwoods", "{S} Stair Works", "{P} Truss Company", "{S} Veneer", "{P} Wood Turning",
    ]),
    ("minerals", &[
        "{S} Stone Works", "{P} Architectural Glass", "{S} Marble and Granite", "{P} Precast", "{S} Tile and Terrazzo",
        "{P} Ready Mix", "{S} Brick and Block", "{P} Countertops", "{S} Art Glass", "{P} Ceramics",
    ]),
    ("fabmetal", &[
        "{S} Machine Shop", "{P} Metal Works", "{S} Sheet Metal", "{P} Steel Fabricators", "{S} Welding", "{P} Plating",
        "{P} Ornamental Iron", "{S} Tool and Die", "{P} Fasteners", "{S} Metal Stamping", "{P} Precision Machining",
        "{S} & {T} Iron Works",
    ]),
    ("machinery", &[
        "{S} Machinery Company", "{P} Pump Company", "{S} Conveyor", "{P} Packaging Machines", "{S} Gear Works",
        "{P} Machine Builders", "{S} Compressor", "{P} Commercial Refrigeration", "{S} Boiler Works",
        "{P} Automation Equipment",
    ]),
    ("electronics", &[
        "{P} Instruments", "{S} Circuits", "{P} Controls", "{S} Sensors", "{P} Circuit Assembly", "{S} Test Equipment",
        "{P} Optics", "{S} Instrument Company", "{P} Microdevices", "{S} Audio Manufacturing",
    ]),
    ("electrical", &[
        "{S} Motor Controls", "{P} Switchgear", "{S} Transformer", "{P} Lamp Works", "{S} Wire and Cable",
        "{P} Electric Motors", "{S} Appliance Manufacturing", "{P} Power Supplies", "{S} Panel Boards", "{P} Generator Company",
    ]),
    ("vehicles", &[
        "{S} Truck Bodies", "{P} Brake Systems", "{S} Trailer Works", "{P} Axle Company", "{S} Driveline",
        "{P} Vehicle Seating", "{S} Van Conversions", "{P} Exhaust Systems", "{S} Bus Works", "{P} Auto Components",
    ]),
    ("aerospace", &[
        "{S} Boat Works", "{P} Marine Fabricators", "{P} Aerostructures", "{P} Shipfitters", "{S} Propeller", "{S} Air Parts",
        "{S} Avionics", "{P} Aircraft Interiors", "{S} Marine Engines", "{P} Rail Car Works",
    ]),
    ("furniture", &[
        "{S} Cabinet Works", "{P} Furniture Makers", "{S} Mattress Company", "{P} Office Furniture", "{P} Store Fixtures",
        "{S} Casework", "{P} Cabinets", "{S} Shades and Blinds", "{P} Upholstered Furniture", "{S} Chair Company",
        "{S} & {T} Furniture Makers",
    ]),
    ("miscmfg", &[
        "{P} Sign Works", "{S} Surgical Instruments", "{P} Medical Devices", "{S} Dental Laboratory", "{P} Toy Company",
        "{S} Jewelry Manufacturing", "{P} Orthotics", "{S} Brush Company", "{P} Exhibits and Displays",
        "{S} Awards and Trophies", "{P} Sporting Goods Works", "{S} Lens Laboratory",
    ]),
    ("food", &[
        "{S} Baking Company", "{P} Provisions", "{S} Sausage Company", "{P} Coffee Roasters", "{S} Noodle Company",
        "{P} Bottling", "{S} Confections", "{P} Tortilla Factory", "{S} Ice Cream Company", "{P} Juice Company",
        "{S} Meat Packers", "{P} Pickle Works",
    ]),
    ("textiles", &[
        "{S} Knitting Mills", "{P} Textiles", "{S} Dye Works", "{P} Fabric Finishing", "{S} Linen Mills", "{P} Canvas Works",
        "{S} Embroidery", "{P} Carpet Mills", "{S} Trimmings", "{P} Drapery Workroom", "{S} & {T} Weavers",
    ]),
    ("apparel", &[
        "{S} Garment Company", "{P} Uniforms", "{S} Pattern and Sample", "{P} Sewing Contractors", "{S} Leather Goods",
        "{P} Knitwear", "{S} Belt and Bag", "{P} Outerwear", "{S} Cut and Sew", "{P} Handbags", "{S} Hat Company",
        "{S} & {T} Shirtmakers",
    ]),
    ("paper", &[
        "{P} Box Company", "{S} Packaging Company", "{P} Paper Converting", "{S} Carton", "{P} Corrugated", "{S} Label Company",
        "{P} Envelope Company", "{S} Tissue Products", "{P} Folding Box", "{S} Paper Tube",
    ]),
    ("printing", &[
        "{S} Printing Company", "{P} Printing and Graphics", "{S} Lithographers", "{P} Digital Print", "{S} Bindery",
        "{P} Screen Printing", "{P} Large Format", "{S} Engraving", "{P} Print and Mail", "{S} Letterpress",
        "{S} & {T} Printers",
    ]),
    ("chemicals", &[
        "{P} Coatings", "{S} Paint Works", "{P} Adhesives", "{S} Specialty Chemicals", "{P} Biologics", "{S} Ink Company",
        "{P} Soap Works", "{S} Resins", "{P} Cosmetics Laboratory", "{P} Generic Medicines", "{P} Industrial Gases",
        "{P} Cleaning Compounds",
    ]),
    ("plastics", &[
        "{S} Vinyl Products", "{P} Molded Products", "{S} Injection Molding", "{P} Extrusions", "{S} Gasket and Seal",
        "{P} Foam Fabricators", "{S} Thermoforming", "{P} Rubber Products", "{S} Bottle Company", "{P} Film and Bag",
    ]),
    ("wholesale", &[
        "{P} Wholesale Distributors", "{S} Dry Goods Wholesale", "{P} Restaurant Supply", "{S} Electrical Supply",
        "{P} Plumbing Supply", "{S} Paper and Janitorial", "{P} Beverage Distributors", "{S} {T} Imports", "{P} Medical Supply",
        "{S} Seafood Wholesale", "{P} Building Materials", "{S} Steel Supply", "{S} & {T} Produce",
    ]),
    ("trucking", &[
        "{S} Trucking", "{P} Freight Lines", "{S} Moving and Storage", "{P} Haulage", "{S} Cartage", "{P} Motor Freight",
        "{P} Van Lines", "{P} Truck Lines", "{S} & {T} Transfer",
    ]),
    ("transportsup", &[
        "{P} Couriers", "{S} Courier Service", "{P} Messenger Service", "{S} Export Packing", "{P} Parcel",
        "{S} Packing and Crating", "{P} Delivery", "{P} Same Day", "{S} Expedited", "{P} Overnight", "{S} & {T} Delivery",
    ]),
    ("warehousing", &[
        "{P} Warehouse Company", "{S} Cold Storage", "{P} Fulfillment", "{S} Storage and Distribution", "{P} Document Storage",
        "{S} Bonded Warehouse", "{S} Fine Art Storage", "{P} Distribution Center", "{P} Bulk Storage",
        "{S} Refrigerated Storage", "{P} Furniture Storage", "{S} {T} Warehousing",
    ]),
    ("rental", &[
        "{S} Equipment Rental", "{P} Tool Rental", "{S} Party Rental", "{P} Trailer Rental", "{S} Truck Leasing",
        "{P} Scaffold Rental", "{S} Lift Rental", "{P} Stage and Lighting Rental", "{S} Tent Rental",
        "{P} Medical Equipment Rental",
    ]),
    ("waste", &[
        "{S} Carting", "{P} Recycling", "{S} Environmental Services", "{P} Waste Removal", "{S} Salvage", "{P} Abatement",
        "{S} Septic", "{P} Document Shredding", "{S} Roll Off Containers", "{P} Medical Waste", "{S} & {T} Hauling",
    ]),
];
pub const SURNAMES: &[&str] = &[
    "Alden", "Ashe", "Bellamy", "Calder", "Daventry", "Ellery", "Fenwick", "Garland", "Hale", "Harrow", "Ingram", "Keel",
    "Larkin", "Lowell", "Merritt", "Norland", "Oakes", "Pell", "Quill", "Rowan", "Thorne", "Tern", "Vane", "Weir", "Whitlow",
    "Winslow", "Yardley", "Abbott", "Carver", "Dunmore", "Everard", "Fairley", "Greer", "Holloway", "Kemble", "Lyle", "Nash",
    "Orme", "Prentice", "Rigging", "Strand", "Abruzzo", "Applewhite", "Arceneaux", "Baptiste", "Barrowman", "Bhattacharya",
    "Birdsong", "Blackstock", "Bouchard", "Broadnax", "Castellanos", "Chaudhry", "Crabtree", "Culpepper", "Dacosta",
    "Dinwiddie", "Drummond", "Eberhardt", "Espinoza", "Fairbairn", "Ferrante", "Fitzwilliam", "Fothergill", "Goodnight",
    "Haddad", "Honeycutt", "Ibarra", "Kaminski", "Kettering", "Kovalenko", "Lightfoot", "Lindqvist", "Mayhew", "Merriweather",
    "Montefiore", "Nakagawa", "Nightingale", "Novak", "Oglesby", "Okafor", "Okonkwo", "Oyelaran", "Papadakis", "Pennington",
    "Petrov", "Pruitt", "Quarles", "Quintanilla", "Ravenscroft", "Rinaldi", "Sandoval", "Santoro", "Satterfield", "Sorensen",
    "Stallworth", "Sundstrom", "Szymanski", "Takahashi", "Thibodeaux", "Trowbridge", "Umstead", "Underhill", "Valdez",
    "Vandermeer", "Villanueva", "Wetherby", "Whitaker", "Yarborough", "Zielinski", "Applegate", "Huckaby", "Lattimore",
    "Mulvaney", "Ostrowski", "Quackenbush", "Rasmussen", "Tillinghast", "Vandenberg", "Wolverton",
];
pub const PLACES: &[&str] = &[
    "Harborline", "Quayside", "Slipway", "Gantry", "Pier Four", "Bell Slip", "Kiln Street", "Customs House", "Tidewater",
    "Seawall", "Brightwater", "Spindrift", "Gullwing", "Foundry", "Maritime", "Cordage", "Saltmarsh", "Wharf Street", "Lantern",
    "Mooring", "Capstan", "Chandlery", "Blue Hull", "Ropewalk", "Breakwater", "Ferry Lane", "Water Street", "Old Pier",
    "Long Wharf", "Granary", "Mill Race", "Signal Hill", "Battery", "Bowsprit", "Ledger", "Halyard", "Sextant", "Abbey Gate",
    "Alder", "Arsenal", "Bellflower", "Birchwood", "Bluebell", "Bridge Street", "Buttonwood", "Cedar Hill", "Chapel Street",
    "Clock Tower", "Cobblestone", "Copper Beech", "Crossroads", "Driftwood", "Eastgate", "Elmwood", "Foxglove", "Garrison",
    "Gaslight", "Goldfinch", "Hawthorn", "Heron", "Iron Gate", "Juniper", "Kingfisher", "Laurel", "Market Square", "Nightjar",
    "Osprey", "Overlook", "Riverbend", "Roundhouse", "Sandpiper", "Station House", "Stonebridge", "Swallowtail", "Sycamore",
    "Thistle", "Tollgate", "Trolley", "Tulip", "Weathervane", "Westgate", "White Oak", "Windmill", "Wisteria", "Brickyard",
    "Catalpa", "Cooperage", "Cormorant", "Curlew", "Hazelwood", "Hornbeam", "Lamplighter", "Lapwing", "Larkspur", "Lockkeeper",
    "Marigold", "Millpond", "Mulberry", "Plover", "Primrose", "Quince", "Rookery", "Sailmaker", "Snowdrop", "Tamarack",
    "Tanager", "Tannery", "Tidemill", "Weighhouse",
];
pub const FIRST_NAMES: &[&str] = &[
    "Amara", "Bruno", "Celia", "Dario", "Desmond", "Elsie", "Enzo", "Frankie", "Greta", "Gus", "Hector", "Hugo", "Ida", "Imani",
    "Joaquin", "June", "Kofi", "Lena", "Lottie", "Lucille", "Manny", "Marta", "Mei", "Nadia", "Nico", "Nora", "Omar", "Opal",
    "Otis", "Paco", "Pilar", "Priya", "Quincy", "Rafael", "Rosa", "Ruth", "Sadie", "Simone", "Tess", "Theo", "Vera", "Vito",
    "Walt", "Yolanda", "Yuki", "Cosimo", "Delphine", "Hattie", "Ignacio", "Winnie",
];
/// Names these lists make that a real company or place carries, so no firm here gets one. All 735,033 were looked up on
/// 2026-12-22 in New York State's companies (4.3 million), the business registers of San Francisco and Chicago, the
/// FDIC's banks and the New York exchanges' lists, and the ones without a second surname on Wikidata.
pub const REAL_NAMES: &[&str] = &[
    "Abbott Environmental Services", "Abbott Trucking", "Alden Auto Repair", "Alden Interiors", "Amara's Boutique",
    "Arsenal Abatement", "Arsenal Online", "Battery Delivery", "Battery Records", "Bluebell Records",
    "Bridge Street Laundromat", "Bruno's Barber Shop", "Bruno's Bistro", "Castellanos Trucking", "Catalpa Dental",
    "Cobblestone Fitness", "Cobblestone Records", "Cobblestone Software", "Eastgate Cabinets", "Elmwood Motion Pictures",
    "Elsie's Kitchen", "Enzo's Garage", "Ferrante Chiropractic", "Foundry Fitness", "Foundry Recycling", "Frankie's Cafe",
    "Frankie's Flowers", "Garland Gallery", "Garland Trucking", "Gaslight Coffee Roasters", "Goldfinch Tattoo", "Greer Gallery",
    "Greer Interiors", "Haddad Law Firm", "Hale Interiors", "Hattie's Kitchen", "Hector's Barber Shop", "Hugo's Market",
    "Hugo's Tavern", "Ibarra Trucking", "Ida's Boutique", "Juniper Pharmacy", "Juniper Provisions", "Keel Communications",
    "Kingfisher Physical Therapy", "Kofi's Garage", "Kofi's Kitchen", "Lantern Physical Therapy", "Lantern Pizza",
    "Larkin Cold Storage", "Larkin Gallery", "Laurel Dental", "Ledger Lanes", "Lena's Deli", "Lowell Trucking", "Manny's Cafe",
    "Manny's Deli", "Marigold Arcade", "Market Square Records", "Merritt Machinery Company", "Millpond Dental",
    "Mulberry Family Medicine", "Mulberry Pharmacy", "Nadia's Kitchen", "Nash Printing Company", "Nightingale Gallery",
    "Nightingale Law Firm", "Oakes Software", "Oglesby Trucking", "Omar's Kitchen", "Osprey Software", "Pennington Gallery",
    "Prentice Interiors", "Primrose Cleaners", "Primrose Pharmacy", "Priya's Kitchen", "Pruitt Communications", "Rafael's Deli",
    "Rinaldi Interiors", "Riverbend Cleaners", "Rosa's Cafe", "Rowan Gallery", "Rowan Software", "Sadie's Kitchen",
    "Sandoval Auto Repair", "Sandpiper Physical Therapy", "Sextant Coffee Roasters", "Simone's Boutique", "Simone's Kitchen",
    "Sorensen Law Firm", "Spindrift Players", "Stonebridge Family Medicine", "Strand Communications",
    "Sycamore Management Consultants", "Tamarack Software", "Tern Software", "Tidewater Analytics", "Trowbridge Gallery",
    "Tulip Laundromat", "Tulip Physical Therapy", "Valdez Auto Repair", "Valdez Trucking", "Vera's Barber Shop",
    "Villanueva Trucking", "Vito's Barber Shop", "Water Street Pharmacy", "Water Street Public Relations", "Weir Welding",
    "Westgate Arcade", "Whitaker Trucking", "White Oak Equity Partners", "Windmill Software", "Windmill Wine and Spirits",
    "Winnie's Garage", "Winslow Podiatry", "Yolanda's Boutique", "Zielinski Legal",
];

fn words(slot: &str) -> &'static [&'static str] { match slot { "{P}" => PLACES, "{F}" => FIRST_NAMES, _ => SURNAMES } }
/// How many names a pattern makes. A second surname is never the first one again.
pub fn makes(p: &str) -> usize {
    ["{S}", "{P}", "{F}"].iter().filter(|x| p.contains(**x)).map(|x| words(x).len()).product::<usize>() * if p.contains("{T}") { SURNAMES.len() - 1 } else { 1 }
}
/// The pattern's name number `j` of the `makes(p)` it has.
pub fn name_at(p: &str, mut j: usize) -> String {
    let mut out = p.to_string();
    let mut first = 0;
    for slot in ["{S}", "{P}", "{F}"] {
        if !p.contains(slot) { continue; }
        let w = words(slot);
        if slot == "{S}" { first = j % w.len(); }
        out = out.replacen(slot, w[j % w.len()], 1);
        j /= w.len();
    }
    if p.contains("{T}") { let t = j % (SURNAMES.len() - 1); out = out.replacen("{T}", SURNAMES[if t >= first { t + 1 } else { t }], 1); }
    out
}
fn gcd(a: usize, b: usize) -> usize { if b == 0 { a } else { gcd(b, a % b) } }
/// NAME NUMBER `n` OF A TRADE IN THIS TOWN: its patterns in turn, and each pattern's words in an order of the town's own
/// that comes to every one of them once. None twice until a pattern has made all it can; the second time round it is told
/// apart by a street of the town ("Elmwood Pizza of Canal Street"), and by a number when the streets are used up too.
pub fn trade_name<'a>(seed: f64, trade: &str, n: usize, streets: impl FnOnce() -> &'a Vec<String>) -> String {
    let pats = T::get(TRADE_NAMES, trade).unwrap_or(TRADE_NAMES[0].1);
    let hash = |key: String| (super::demand::hash01(&key) * 4294967296.0) as usize;
    let town = crate::fmt::number_to_string(seed);
    let p = pats[(n + hash(format!("{town}:{trade}"))) % pats.len()];
    let (round, all) = (n / pats.len(), makes(p));
    let start = hash(format!("{town}:{p}:from")) % all;
    let mut step = 1 + hash(format!("{town}:{p}:step")) % all;
    while gcd(step, all) != 1 { step += 1; }
    let name = name_at(p, (start + (round % all) * step) % all);
    let again = round / all;
    if again == 0 { return name; }
    let st = streets();
    match st.get(again - 1) { Some(x) => format!("{name} of {x}"), None => format!("{name} {}", again + 1 - st.len()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn ind(id: &str) -> usize { T::INDUSTRY_IDS.iter().position(|x| *x == id).unwrap() }

    /// Every office and shop trade has its own sizes, its companies average what the Census counts, and none is under a suite or over what it is held to.
    #[test]
    fn companies_come_at_their_trades_sizes() {
        for (i, id) in T::INDUSTRY_IDS.iter().enumerate() {
            if floor_line(i).is_some_and(|x| x.0 != "industrial") { assert!(WORKPLACES.iter().any(|r| r.0 == *id), "{id} has no sizes"); }
        }
        let law = Sizes::of(ind("legal"), "office", LEAST_SF, 250_000.0).unwrap();
        let ins = Sizes::of(ind("insurance"), "office", LEAST_SF, 250_000.0).unwrap();
        for x in [&law, &ins] {
            let n = 200_000;
            let all: Vec<f64> = (0..n).map(|j| x.at((j as f64 + 0.5) / n as f64)).collect();
            assert!(all.windows(2).all(|w| w[1] >= w[0]), "sizes do not rise with the share");
            assert!((all[0] / LEAST_SF - 1.0).abs() < 0.01 && all[n - 1] <= 250_000.0 + 1.0, "{} to {}", all[0], all[n - 1]);
            assert!((all.iter().sum::<f64>() / n as f64 / x.mean() - 1.0).abs() < 0.005, "the average is {}", x.mean());
        }
        // law firms are small and insurers' offices large
        assert!(ins.mean() > 1.5 * law.mean(), "{} against {}", ins.mean(), law.mean());
        // a supermarket is no nail salon
        let mean = |id: &str| Sizes::of(ind(id), "retail", LEAST_SF, 80_000.0).unwrap().mean();
        assert!(mean("grocers") > 2.0 * mean("otherservices"), "{} against {}", mean("grocers"), mean("otherservices"));
        // law offices of 20 to 49 staff: the Census counts 7,181 of them against 13,420 of 10 to 19
        let of = |a: f64, b: f64| (0..100_000).filter(|j| { let h = law.at((*j as f64 + 0.5) / 1e5) / law.sf_head; h >= a && h < b }).count() as f64;
        assert!((of(20.0, 50.0) / of(10.0, 20.0) / (7181.0 / 13420.0) - 1.0).abs() < 0.01);
        // a trade with little floor here has no company larger than itself
        assert!(Sizes::of(ind("film"), "office", LEAST_SF, 9_000.0).unwrap().at(1.0) <= 9_000.5);
        assert_eq!(Sizes::of(ind("film"), "office", LEAST_SF, 500.0).unwrap().at(0.7), LEAST_SF);
    }
}
