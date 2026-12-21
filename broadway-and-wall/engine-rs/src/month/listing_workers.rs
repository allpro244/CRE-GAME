//! Parallelize pure listing calculations only. The caller owns the game, all
//! thread-local market IDs and the ordered reduction. Scoped helpers borrow
//! the numeric market directly and cannot outlive the native engine DLL.

/// Includes the simulation thread. Leave two logical CPUs for the desktop.
/// BW_LISTING_THREADS opts in at process start. Default to one until
/// a second lane consistently improves full listing reviews on desktop.
fn lanes() -> usize {
    #[cfg(target_arch = "wasm32")]
    return 1;
    #[cfg(not(target_arch = "wasm32"))]
    {
        static LANES: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
        *LANES.get_or_init(|| {
            let cpus = std::thread::available_parallelism().map_or(1, usize::from);
            let limit = std::env::var("BW_LISTING_THREADS")
                .ok()
                .and_then(|s| s.parse::<usize>().ok())
                .filter(|n| *n > 0)
                .unwrap_or(1);
            cpus.saturating_sub(2).max(1).min(limit).min(8)
        })
    }
}

/// A batch needs enough kernel calls to cover thread startup. Each chunk
/// returns in input order, even if a busy OS refuses a helper thread.
pub(super) fn ordered<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let count = lanes().min(items.len() / 32);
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
                    .name("bw-listing".into())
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
