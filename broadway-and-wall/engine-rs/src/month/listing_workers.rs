//! Parallelize pure listing and financing calculations only. The caller owns the game, all
//! thread-local market IDs and the ordered reduction. Scoped helpers borrow
//! the numeric market directly and cannot outlive the native engine DLL.

/// Includes the simulation thread. Leave two logical CPUs for the desktop.
/// BW_LISTING_THREADS opts in at process start. Default to one until
/// a second lane consistently improves full listing reviews on desktop.
fn lanes(variable: &str, default: usize) -> usize {
    if cfg!(target_arch = "wasm32") { return 1; }
    let cpus = std::thread::available_parallelism().map_or(1, usize::from);
    let limit = std::env::var(variable).ok().and_then(|s| s.parse::<usize>().ok())
        .filter(|n| *n > 0).unwrap_or(default);
    cpus.saturating_sub(2).max(1).min(limit).min(8)
}

pub(super) fn ordered<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    static LANES: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    let count = *LANES.get_or_init(|| lanes("BW_LISTING_THREADS", 1));
    chunks(items, count.min(items.len() / 32), "bw-listing", f)
}

pub(super) fn financing<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    static LANES: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    let count = *LANES.get_or_init(|| lanes("BW_FINANCE_THREADS", 4));
    chunks(items, count.min(items.len() / 32), "bw-finance", f)
}

/// A batch needs enough kernel calls to cover thread startup. Each chunk
/// returns in input order, even if a busy OS refuses a helper thread.
fn chunks<T: Sync, R: Send>(items: &[T], count: usize, name: &str, f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let evaluate = |chunk: &[T]| chunk.iter().map(&f).collect::<Vec<_>>();
    if count < 2 || crate::land::TRACE.with(|t| t.borrow().is_some()) {
        return evaluate(items);
    }
    std::thread::scope(|scope| {
        let width = items.len().div_ceil(count);
        let mut chunks = items.chunks(width);
        let first = chunks.next().unwrap();
        let evaluate = &evaluate;
        let handles: Vec<_> = chunks
            .map(|slice| {
                let worker = std::thread::Builder::new()
                    .name(name.into())
                    .spawn_scoped(scope, move || evaluate(slice));
                (slice, worker)
            })
            .collect();
        let mut result = evaluate(first);
        result.reserve(items.len() - first.len());
        for (slice, worker) in handles {
            result.extend(match worker {
                Ok(h) => h
                    .join()
                    .unwrap_or_else(|err| std::panic::resume_unwind(err)),
                Err(_) => evaluate(slice),
            });
        }
        result
    })
}
