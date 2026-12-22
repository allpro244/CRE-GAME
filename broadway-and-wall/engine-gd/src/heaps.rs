//! TEMPORARY (claude/memory-shader-proof): what stands in each Windows heap, block by block.
//! re-spirv's own arrays are told by their first words: `instructions` starts {5, MAX}, {7, MAX}, ... (word index of
//! each SPIR-V instruction, and no block yet), `listNodes` holds {instruction, an earlier node or MAX}.

#[repr(C)]
struct Entry { data: *const u32, bytes: u32, overhead: u8, region: u8, flags: u16, rest: [usize; 3] }
#[link(name = "kernel32")]
extern "system" {
    fn HeapLock(h: isize) -> i32;
    fn HeapUnlock(h: isize) -> i32;
    fn HeapWalk(h: isize, e: *mut Entry) -> i32;
    fn GetProcessHeaps(n: u32, heaps: *mut isize) -> u32;
}

#[derive(Default, Clone, Copy)]
pub struct Census {
    pub blocks: usize, pub bytes: usize,
    pub hist: [(usize, usize); 9],           // under 64 B, 1K, 4K, 16K, 64K, 256K, 1M, 16M, more: count, bytes
    pub words: (usize, usize), pub bound: usize,   // blocks that start with SPIR-V's magic number; their id bounds
    pub instr: (usize, usize), pub lists: (usize, usize),
    pub magic: [[(usize, usize); 5]; 4],     // spirv, DXBC, SMOL, zstd at byte 0, 8, 16, 24, 32
    pub ended: bool,
}
const MAGIC: [u32; 4] = [0x0723_0203, 0x4342_5844, 0x534D_4F4C, 0xFD2F_B528];
const TOP: [usize; 8] = [64, 1 << 10, 4 << 10, 16 << 10, 64 << 10, 256 << 10, 1 << 20, 16 << 20];

/// Allocates nothing: the heap is locked while it is read.
pub fn walk(h: isize, limit: std::time::Duration) -> Census {
    let mut c = Census::default();
    let t0 = std::time::Instant::now();
    unsafe {
        if HeapLock(h) == 0 { return c; }
        let mut e: Entry = std::mem::zeroed();
        loop {
            if HeapWalk(h, &mut e) == 0 { c.ended = true; break; }
            if e.flags & 4 == 0 { continue; }
            let n = e.bytes as usize;
            c.blocks += 1; c.bytes += n;
            let k = TOP.iter().position(|t| n < *t).unwrap_or(8);
            c.hist[k].0 += 1; c.hist[k].1 += n;
            if n >= 256 {
                let w = |i: usize| std::ptr::read_volatile(e.data.add(i));
                for (m, magic) in MAGIC.iter().enumerate() { for at in 0..5 { if w(at * 2) == *magic { c.magic[m][at].0 += 1; c.magic[m][at].1 += n; } } }
                if w(0) == MAGIC[0] && w(1) >= 0x10000 && w(1) <= 0x10700 { c.words.0 += 1; c.words.1 += n; c.bound += w(3) as usize; }
                else if n % 8 == 0 {
                    if w(0) == 5 && w(1) == u32::MAX && w(3) == u32::MAX && w(2) > 5 && w(2) < 64 { c.instr.0 += 1; c.instr.1 += n; }
                    else if (0..16u32).all(|i| w(i as usize * 2) < 1 << 20 && (w(i as usize * 2 + 1) == u32::MAX || w(i as usize * 2 + 1) < i)) && (0..16).any(|i| w(i * 2 + 1) == u32::MAX) && (0..16).any(|i| w(i * 2) != 0) { c.lists.0 += 1; c.lists.1 += n; }
                }
            }
            if c.blocks % 4096 == 0 && t0.elapsed() > limit { break; }
        }
        HeapUnlock(h);
    }
    c
}

/// Every heap: its totals and its census, as JSON (MB).
pub fn all() -> serde_json::Value {
    let mut hs = [0isize; 256];
    let n = (unsafe { GetProcessHeaps(256, hs.as_mut_ptr()) } as usize).min(256);
    let mb = |n: usize| ((n as f64) / 104857.6).round() / 10.0;
    let pair = |p: (usize, usize)| serde_json::json!([p.0, mb(p.1)]);
    hs[..n].iter().enumerate().map(|(i, h)| {
        let t = std::time::Instant::now();
        let c = walk(*h, std::time::Duration::from_secs(8));
        // re-spirv: the words, 8 bytes an instruction, four more arrays of 4, a result an id, the list nodes
        let respv = if c.instr.0 > 0 { c.words.1 + c.instr.1 * 3 + c.bound * 4 + c.lists.1 } else { 0 };
        serde_json::json!({ "heap": i, "used": mb(c.bytes), "walk_ms": t.elapsed().as_millis() as u64, "whole": c.ended, "blocks": c.blocks,
            "respv": mb(respv), "words": pair(c.words), "bound4": mb(c.bound * 4), "instr": pair(c.instr), "lists": pair(c.lists),
            "hist": c.hist.iter().map(|p| pair(*p)).collect::<Vec<_>>(),
            "spirv_at": c.magic[0].iter().map(|p| pair(*p)).collect::<Vec<_>>(), "dxbc_at": c.magic[1].iter().map(|p| pair(*p)).collect::<Vec<_>>(),
            "smol_at": c.magic[2].iter().map(|p| pair(*p)).collect::<Vec<_>>(), "zstd_at": c.magic[3].iter().map(|p| pair(*p)).collect::<Vec<_>>() })
    }).collect()
}

/// A line every ten seconds in the file BW_HEAPLOG names.
pub fn log_thread() {
    let Ok(path) = std::env::var("BW_HEAPLOG") else { return };
    std::thread::spawn(move || {
        use std::io::Write;
        let t0 = std::time::Instant::now();
        loop {
            std::thread::sleep(std::time::Duration::from_secs(10));
            let at = t0.elapsed().as_secs();
            let t = std::time::Instant::now();
            let s = crate::memory::split();
            let ms = t.elapsed().as_millis();
            let heaps = all();
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) { let _ = writeln!(f, "{{\"t\":{at},\"split_ms\":{ms},\"split\":{s},\"heaps\":{heaps}}}"); }
        }
    });
}
