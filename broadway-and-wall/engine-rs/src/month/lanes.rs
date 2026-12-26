//! LANES: one pure calculation over a list, shared out over the machine's cores (CPU_SCALING_PLAN.md).
//!
//! `each(n, f)` is `(0..n).map(f).collect()`: the answers come back in the list's order whichever core worked them out
//! and however many there are, so a month plays the same on any PC. `f` may only read. It is handed a place of its own
//! on each lane (`C`) for anything it keeps between items.
//!
//! The lanes are threads kept from one batch to the next (a month has hundreds; starting threads for each would cost
//! more than many of them), one set for each thread that plays months. A lane waits a moment on the spot for the next
//! batch (`WAIT`), then sleeps. The caller works too, and never waits for a lane that has not started: a busy PC only
//! makes it do more of the batch itself.
use std::cell::{Cell, RefCell};
use std::mem::MaybeUninit;
use std::panic::{catch_unwind, resume_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::*};
use std::sync::Arc;
use crate::state::types::{GameState, ParcelRecord};
use crate::state::{JsMap, ADJACENCY, PARCELS};
use super::room::Recs;
use super::value::LandPx;

/// How many cores a batch may use, the caller's among them: two are left for the desktop and the drawing, and past
/// eight the batches are too short to gain. BW_LANES sets it (1: no lanes), as the checks that compare core counts do.
fn width() -> usize {
    static WIDTH: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    *WIDTH.get_or_init(|| {
        if cfg!(target_arch = "wasm32") { return 1; }
        if let Some(n) = std::env::var("BW_LANES").ok().and_then(|s| s.parse::<usize>().ok()).filter(|n| *n > 0) { return n.min(16); }
        std::thread::available_parallelism().map_or(1, usize::from).saturating_sub(2).clamp(1, 8)
    })
}

/// The batch on offer. `state` is its number, whether it is open, and the lanes inside: a lane reads `work` only after
/// it has counted itself in on an open batch, and the caller closes the batch and waits for the count to be nought
/// before the work it lent out goes.
struct Offer { state: AtomicU64, work: std::cell::UnsafeCell<Option<*const (dyn Fn() + Sync)>>, quit: AtomicBool }
unsafe impl Send for Offer {}
unsafe impl Sync for Offer {}
const OPEN: u64 = 1 << 15;
const NUMBER: u64 = 1 << 16;
/// Turns on the spot before the caller, waiting for the last lane, lets another thread have its core.
const WAIT_TURNS: u32 = 4000;
/// How long a lane waits awake for the next batch. Most follow within this: a lane that sleeps has to be woken, which
/// costs both threads more than many a batch. Between months the lanes sleep.
const WAIT: std::time::Duration = std::time::Duration::from_micros(300);

thread_local! {
    /// What a lane does first, set by the thread that plays the months (the desktop's: its place in the scheduler's order).
    static FIRST: Cell<Option<fn()>> = const { Cell::new(None) };
}
/// The lanes this thread's months start run `first` before anything else (engine-gd: they take its priority).
pub fn start_lanes_with(first: fn()) { FIRST.set(Some(first)); }
/// This thread plays no more months: its lanes end here. (Not left to the thread's own end, where waiting for another
/// thread can lock Windows' loader; there they are told to end and not waited for.)
pub fn end_lanes() { if let Some(p) = POOL.with(|p| p.borrow_mut().take()) { p.end(true); } }

struct Lane { thread: std::thread::JoinHandle<()>, asleep: Arc<AtomicBool> }
struct Pool { offer: Arc<Offer>, lanes: Vec<Lane> }
impl Pool {
    fn new(count: usize) -> Pool {
        let offer = Arc::new(Offer { state: AtomicU64::new(0), work: std::cell::UnsafeCell::new(None), quit: AtomicBool::new(false) });
        let lanes = (0..count).filter_map(|_| {
            let (o, asleep) = (offer.clone(), Arc::new(AtomicBool::new(false)));
            let (a, first) = (asleep.clone(), FIRST.get());
            // a PC that refuses the thread plays the month on the lanes it has
            std::thread::Builder::new().name("bw-lane".into()).stack_size(8 << 20).spawn(move || { if let Some(f) = first { f(); } lane(&o, &a) }).ok().map(|thread| Lane { thread, asleep })
        }).collect();
        Pool { offer, lanes }
    }
    fn run(&self, work: &(dyn Fn() + Sync)) {
        struct Close<'a>(&'a Offer);
        impl Drop for Close<'_> {
            fn drop(&mut self) {
                self.0.state.fetch_and(!OPEN, SeqCst);
                let mut turns = 0u32;
                while self.0.state.load(Acquire) & (OPEN - 1) != 0 { turns += 1; if turns > WAIT_TURNS { std::thread::yield_now(); } else { std::hint::spin_loop(); } }
            }
        }
        // SAFETY: the last batch is closed and empty (Close), so no lane reads `work`; and none will read this one
        // after Close, which runs before `work` goes out of scope, a panic here included.
        unsafe { *self.offer.work.get() = Some(std::mem::transmute::<*const (dyn Fn() + Sync), *const (dyn Fn() + Sync)>(work as *const _)); }
        let was = self.offer.state.load(Relaxed);
        self.offer.state.store((was & !(NUMBER - 1)) + NUMBER + OPEN, SeqCst);
        let _close = Close(&self.offer);
        for l in &self.lanes { if l.asleep.load(SeqCst) { l.thread.thread().unpark(); } }
        work();
    }
}
impl Pool {
    fn end(mut self, wait: bool) { self.quit(); if wait { for l in self.lanes.drain(..) { let _ = l.thread.join(); } } }
    fn quit(&self) { self.offer.quit.store(true, SeqCst); for l in &self.lanes { l.thread.thread().unpark(); } }
}
impl Drop for Pool { fn drop(&mut self) { self.quit(); } }
fn lane(o: &Offer, asleep: &AtomicBool) {
    BUSY.set(true);
    let (mut done, mut turns, mut since) = (0u64, 0u32, std::time::Instant::now());
    loop {
        let now = o.state.load(SeqCst);
        if now & OPEN != 0 && now / NUMBER != done {
            if o.state.compare_exchange(now, now + 1, SeqCst, Relaxed).is_err() { continue; }
            // SAFETY: counted in on an open batch, so its work is lent until this lane counts itself out.
            unsafe { (*(*o.work.get()).unwrap())(); }
            o.state.fetch_sub(1, SeqCst);
            (done, turns, since) = (now / NUMBER, 0, std::time::Instant::now());
            continue;
        }
        if o.quit.load(SeqCst) { return; }
        turns += 1;
        if turns % 128 != 0 || since.elapsed() < WAIT { std::hint::spin_loop(); continue; }
        // asleep before the last look, so a batch offered in between wakes it
        asleep.store(true, SeqCst);
        let now = o.state.load(SeqCst);
        if !(now & OPEN != 0 && now / NUMBER != done) && !o.quit.load(SeqCst) { std::thread::park(); }
        asleep.store(false, SeqCst);
        (turns, since) = (0, std::time::Instant::now());
    }
}

thread_local! {
    static POOL: RefCell<Option<Pool>> = const { RefCell::new(None) };
    /// A batch is running on this thread (or it is a lane): a batch inside it runs on the spot.
    static BUSY: Cell<bool> = const { Cell::new(false) };
    /// The most lanes this thread's batches may use just now (`at_most`).
    static MOST: Cell<usize> = const { Cell::new(usize::MAX) };
}
/// This thread's batches use `n` lanes at most, the thread's own among them, until the guard goes (None: as they do).
pub(crate) fn at_most(n: Option<usize>) -> AtMost { AtMost(MOST.replace(n.map_or(usize::MAX, |n| n.max(1)))) }
pub(crate) struct AtMost(usize);
impl Drop for AtMost { fn drop(&mut self) { MOST.set(self.0); } }

/// A bench's own clock, in ms. The engine reads none to work anything out (test/rng-discipline.mjs), so what times it brings its own.
pub type Clock = fn() -> f64;
thread_local! {
    /// The month-bench's count (None: off, as in the game): this thread's time inside batches, and what the same items,
    /// timed one by one on this one core, would take dealt to 2, 4 and 8 lanes as `each_with` deals them.
    static TIMED: Cell<Option<(Clock, [f64; 4])>> = const { Cell::new(None) };
}
/// Each batch's place in the code: how often it ran, its items' time, the same on 8 lanes, and its longest items'.
type Places = std::collections::BTreeMap<(&'static str, u32), (usize, usize, f64, f64, f64)>;
thread_local! { static PLACES: RefCell<Places> = const { RefCell::new(Places::new()) }; }
pub fn batch_places() -> Places { PLACES.take() }
pub fn time_batches(on: Option<Clock>) -> Option<[f64; 4]> { TIMED.replace(on.map(|clock| (clock, [0.0; 4]))).map(|t| t.1) }
/// Waking the lanes and gathering them in, ms a batch.
const DEAL: f64 = 0.005;
fn timed<R>(at: &'static std::panic::Location<'static>, n: usize, least: usize, mut f: impl FnMut(usize) -> R) -> Vec<R> {
    if BUSY.replace(true) { return (0..n).map(f).collect(); }
    let (clock, mut sums) = TIMED.get().unwrap();
    let mut took = Vec::with_capacity(n);
    let out: Vec<R> = (0..n).map(|i| { let t = clock(); let r = f(i); took.push(clock() - t); r }).collect();
    BUSY.set(false);
    let all: f64 = took.iter().sum();
    let was = sums[3];
    sums[0] += all;
    for (at, most) in [(1, 2), (2, 4), (3, 8)] {
        let lanes = most.min(n / least.max(1));
        if lanes < 2 { sums[at] += all; continue; }
        let mut ends = vec![0.0f64; lanes];
        for turn in took.chunks((n / (lanes * 8)).max(1)) {
            let first = (0..lanes).min_by(|a, b| ends[*a].total_cmp(&ends[*b])).unwrap();
            ends[first] += turn.iter().sum::<f64>();
        }
        sums[at] += DEAL + ends.into_iter().fold(0.0, f64::max);
    }
    TIMED.set(Some((clock, sums)));
    PLACES.with_borrow_mut(|p| { let e = p.entry((at.file(), at.line())).or_default(); e.0 += 1; e.1 += n; e.2 += all; e.3 += sums[3] - was; e.4 += took.iter().fold(0.0, |a, b| f64::max(a, *b)); });
    out
}

/// `(0..n).map(f)`, in order, on as many cores as are free; `mine` makes each lane's own place. `least` is the fewest
/// items worth a lane.
#[track_caller]
pub(crate) fn each_with<C, R: Send>(n: usize, least: usize, mine: impl Fn() -> C + Sync, f: impl Fn(&mut C, usize) -> R + Sync) -> Vec<R> {
    let lanes = width().min(MOST.get()).min(n / least.max(1));
    if lanes < 2 || BUSY.get() || crate::land::TRACE.with(|t| t.borrow().is_some()) {
        if n == 0 { return Vec::new(); }
        let mut c = mine();
        if TIMED.get().is_some() { return timed(std::panic::Location::caller(), n, least, |i| f(&mut c, i)); }
        return (0..n).map(|i| f(&mut c, i)).collect();
    }
    let mut out: Vec<MaybeUninit<R>> = Vec::with_capacity(n);
    out.resize_with(n, MaybeUninit::uninit);
    struct Slots<R>(*mut MaybeUninit<R>);
    unsafe impl<R: Send> Sync for Slots<R> {}
    let slots = Slots(out.as_mut_ptr());
    let (slots, next, entered) = (&slots, AtomicUsize::new(0), AtomicUsize::new(0));
    let failed: std::sync::Mutex<Option<Box<dyn std::any::Any + Send>>> = std::sync::Mutex::new(None);
    // a few turns a lane, so one slow item does not hold the batch
    let step = (n / (lanes * 8)).max(1);
    let work = || {
        if entered.fetch_add(1, Relaxed) >= lanes || next.load(Relaxed) >= n { return; }
        let run = catch_unwind(AssertUnwindSafe(|| {
            let mut c = mine();
            loop {
                let from = next.fetch_add(step, Relaxed);
                if from >= n { return; }
                for i in from..(from + step).min(n) {
                    let r = f(&mut c, i);
                    // SAFETY: `next` gives each place to one lane, and `out` outlives the batch.
                    unsafe { (*slots.0.add(i)).write(r); }
                }
            }
        }));
        if let Err(e) = run { next.store(n, Relaxed); *failed.lock().unwrap() = Some(e); }
    };
    BUSY.set(true);
    POOL.with(|p| p.borrow_mut().get_or_insert_with(|| Pool::new(width() - 1)).run(&work));
    BUSY.set(false);
    if let Some(e) = failed.into_inner().unwrap() { resume_unwind(e); }
    // SAFETY: every place was given out and written (a failure left above); Vec<MaybeUninit<R>> is laid out as Vec<R>.
    let mut out = std::mem::ManuallyDrop::new(out);
    unsafe { Vec::from_raw_parts(out.as_mut_ptr() as *mut R, n, out.capacity()) }
}
/// `(0..n).map(f)`, in order, on as many cores as are free.
#[track_caller]
pub(crate) fn each<R: Send>(n: usize, least: usize, f: impl Fn(usize) -> R + Sync) -> Vec<R> { each_with(n, least, || (), |_, i| f(i)) }


/// `f` on each of these, each written by one lane alone.
#[track_caller]
pub(crate) fn over<T: Send>(items: &mut [T], least: usize, f: impl Fn(&mut T) + Sync) {
    struct At<T>(*mut T);
    unsafe impl<T: Send> Sync for At<T> {}
    let at = At(items.as_mut_ptr());
    let at = &at;
    // SAFETY: a place is given to one lane, once, and the slice is lent to this call alone.
    each(items.len(), least, move |i| f(unsafe { &mut *at.0.add(i) }));
}
/// The items let go shared out: a long list of records takes as long to give back as many a pass over it takes to read.
#[track_caller]
pub(crate) fn let_go<T: Send>(items: Vec<T>) {
    let mut items: Vec<std::mem::ManuallyDrop<T>> = items.into_iter().map(std::mem::ManuallyDrop::new).collect();
    // SAFETY: each is let go once, here (one a failure leaves out is never let go at all).
    over(&mut items, 64, |x| unsafe { std::mem::ManuallyDrop::drop(x) });
}

/// What the calling thread knows that a lane has to read the same: the loaded town, which state is held and what the
/// month has already read of it, and the scopes it is in. A lane takes it for the length of a batch and gives it back.
#[derive(Clone)]
struct Lent {
    adjacency: Option<Arc<JsMap<Vec<String>>>>,
    views: super::heldviews::Lent, lots: super::lots::Lent, owners: super::owners::Lent,
    markets: super::land::Lent, demand: Option<Arc<super::demand::DemandModel>>, lives: super::holderlife::LivesMemo, rooms: Option<super::room::SharedMemo>, outside: u32,
}
impl Lent {
    fn of(s: &GameState) -> Lent {
        Lent {
            adjacency: ADJACENCY.with(|a| a.borrow().clone()),
            views: super::heldviews::lend(s), lots: super::lots::lend(), owners: super::owners::lend(),
            markets: super::land::lend(), demand: super::demand::lend(), lives: super::holderlife::lend(), rooms: super::room::lend(), outside: super::dealview::lend(),
        }
    }
    fn take(self, table: &JsMap<ParcelRecord>) -> Taken {
        ADJACENCY.with(|a| *a.borrow_mut() = self.adjacency);
        super::heldviews::borrow(self.views); super::lots::borrow(self.lots, Some(table)); super::owners::borrow(self.owners);
        super::land::borrow(self.markets); super::demand::borrow(self.demand); super::holderlife::borrow(self.lives); super::room::borrow(self.rooms); super::dealview::borrow(self.outside);
        Taken
    }
}
struct Taken;
impl Drop for Taken {
    fn drop(&mut self) {
        ADJACENCY.with(|a| *a.borrow_mut() = None);
        super::heldviews::give_back(); super::lots::borrow(Default::default(), None); super::owners::borrow(Default::default());
        super::demand::borrow(None); super::room::borrow(None); super::dealview::borrow(0);
    }
}

/// `(0..n).map(|i| f(lp, recs, i))`, in order, on as many cores as are free, for reads of the state as it stands: each
/// lane has its own reader of the land prices and of the lots, on the same market and the same month's town as `lp`
/// and `recs`. The state must be the held one (any other is read on the spot: its town is the caller's alone).
#[track_caller]
pub(crate) fn read<R: Send>(s: &GameState, lp: &LandPx, recs: Recs, n: usize, least: usize, f: impl Fn(&LandPx, Recs, usize) -> R + Sync) -> Vec<R> {
    let at = std::panic::Location::caller();
    let here = || { let _still = super::lendtape::still(s); if TIMED.get().is_some() { return timed(at, n, least, |i| f(lp, recs, i)); } (0..n).map(|i| f(lp, recs, i)).collect() };
    if n / least.max(1) < 2 || width().min(MOST.get()) < 2 || BUSY.get() || super::streetmonth::opening() { return here(); }
    let Some(snap) = super::lots::held_town(s) else { return here() };
    PARCELS.with(|table| {
        let table = table.borrow();
        let Some(p) = table.as_ref() else { return here() };
        let (lent, (e, m), home) = (Lent::of(s), lp.on(), std::thread::current().id());
        each_with(n, least,
            // the caller has all of it already
            || (if std::thread::current().id() == home { None } else { Some(lent.clone().take(p)) }, LandPx::new(e, m), std::cell::RefCell::new(snap.clone()), super::lendtape::still(s)),
            |(_, lp, snap, _), i| f(lp, &|b: &str| super::lots::resolve_rec(p, s, &mut snap.borrow_mut(), b), i))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn answers_come_back_in_order() {
        std::env::set_var("BW_LANES", "4");
        for round in 0..3000usize {
            let n = round % 97;
            let got = each_with(n, 2, || 0usize, |seen, i| { *seen += 1; (i, vec![round; i % 5], *seen > 0) });
            assert_eq!(got.len(), n);
            for (i, g) in got.iter().enumerate() { assert_eq!(*g, (i, vec![round; i % 5], true)); }
            if round % 500 == 0 { std::thread::sleep(std::time::Duration::from_millis(5)); }
        }
        // a batch inside a batch runs where it is asked
        assert_eq!(each(40, 1, |i| each(i, 1, |j| j).len()), (0..40).collect::<Vec<_>>());
        let failed = std::panic::catch_unwind(|| each(64, 1, |i| { if i == 40 { panic!("one"); } i }));
        assert!(failed.is_err());
        assert_eq!(each(64, 1, |i| i * 2)[63], 126);
    }
}
