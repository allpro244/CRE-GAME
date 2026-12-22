//! WHERE THE GAME'S PRIVATE MEMORY IS (CPU_USE_REPORT.md, memory). Windows counts one number for the process; the
//! video driver's share of it is as big as the game's own. This splits it, in MB, for the PC benchmark and `--mem`:
//!   private     what Windows charges the process for (bench.ps1's game_private_mb)
//!   heap_used / heap_held   allocated by code (Godot, the engine, the driver's own malloc) / held by the heaps for it
//!   combined    write-combined pages: buffers the driver shares with the card
//!   big / mid / small   the rest of the private pages, by the size of the allocation (64 MB and up, 1 MB and up, less),
//!               the heaps' own segments among them
//!   mapped / image      shared and file-backed pages, programs and libraries (not part of private)
//!   unseen      private less every private page in the address space: what Windows charges for video memory
//! Reads only; one call walks the address space (some thousand regions), so it is never made during play.

#[cfg(windows)]
pub fn split() -> String {
    use std::ffi::c_void;
    #[repr(C)]
    #[derive(Default)]
    struct Counters { cb: u32, faults: u32, peak_ws: usize, ws: usize, q0: usize, q1: usize, q2: usize, q3: usize, pagefile: usize, peak_pagefile: usize, private: usize }
    #[repr(C)]
    struct Region { base: *mut c_void, alloc_base: *mut c_void, alloc_protect: u32, partition: u16, size: usize, state: u32, protect: u32, kind: u32 }
    #[repr(C)]
    #[derive(Default)]
    struct Heap { cb: u32, allocated: usize, committed: usize, reserved: usize, max_reserve: usize }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn K32GetProcessMemoryInfo(p: isize, c: *mut Counters, cb: u32) -> i32;
        fn VirtualQuery(at: *const c_void, r: *mut Region, len: usize) -> usize;
        fn GetProcessHeaps(n: u32, heaps: *mut isize) -> u32;
        fn GetModuleHandleA(name: *const u8) -> isize;
        fn GetProcAddress(module: isize, name: *const u8) -> *const c_void;
    }
    const COMMIT: u32 = 0x1000;
    const PRIVATE: u32 = 0x20000;
    const MAPPED: u32 = 0x40000;
    const WRITECOMBINE: u32 = 0x400;
    let mut c = Counters { cb: std::mem::size_of::<Counters>() as u32, ..Default::default() };
    let cb = c.cb;
    unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut c, cb) };
    // every committed page, by kind; private ones by the size of the allocation they belong to
    let (mut combined, mut mapped, mut image, mut regions) = (0usize, 0usize, 0usize, 0usize);
    let mut allocs: Vec<(usize, usize)> = Vec::new();   // allocation base, committed private bytes
    let mut at = 0usize;
    loop {
        let mut r: Region = unsafe { std::mem::zeroed() };
        if unsafe { VirtualQuery(at as *const c_void, &mut r, std::mem::size_of::<Region>()) } == 0 || r.size == 0 { break; }
        if r.state == COMMIT {
            regions += 1;
            match r.kind {
                PRIVATE if r.protect & WRITECOMBINE != 0 => combined += r.size,
                PRIVATE => match allocs.last_mut() {
                    Some(l) if l.0 == r.alloc_base as usize => l.1 += r.size,
                    _ => allocs.push((r.alloc_base as usize, r.size)),
                },
                MAPPED => mapped += r.size,
                _ => image += r.size,
            }
        }
        match (r.base as usize).checked_add(r.size) { Some(next) if next > at => at = next, _ => break }
    }
    let of = |lo: usize, hi: usize| allocs.iter().filter(|a| a.1 >= lo && a.1 < hi).map(|a| a.1).sum::<usize>();
    let (big, mid, small) = (of(64 << 20, usize::MAX), of(1 << 20, 64 << 20), of(0, 1 << 20));
    // the heaps' own totals; HeapSummary is looked up, since not every import library lists it
    let (mut used, mut held) = (0usize, 0usize);
    let mut each: Vec<(isize, usize, usize)> = Vec::new();
    let find = unsafe { GetProcAddress(GetModuleHandleA(b"kernel32.dll\0".as_ptr()), b"HeapSummary\0".as_ptr()) };
    if !find.is_null() {
        let summary: extern "system" fn(isize, u32, *mut Heap) -> i32 = unsafe { std::mem::transmute(find) };
        let mut heaps = [0isize; 256];
        let n = (unsafe { GetProcessHeaps(256, heaps.as_mut_ptr()) } as usize).min(256);
        for h in &heaps[..n] {
            let mut s = Heap { cb: std::mem::size_of::<Heap>() as u32, ..Default::default() };
            if summary(*h, 0, &mut s) != 0 { used += s.allocated; held += s.committed; each.push((*h, s.allocated, s.committed)); }
        }
    }
    let private = c.private.max(c.pagefile);   // the same number on Windows; Wine fills only the second
    let unseen = private.saturating_sub(combined + big + mid + small);
    line(&[("private", private), ("heap_used", used), ("heap_held", held), ("combined", combined), ("big", big), ("mid", mid),
        ("small", small), ("mapped", mapped), ("image", image), ("unseen", unseen), ("working_set", c.ws)], regions, Some(crate::heaps::all(&each)))
}

/// Linux (the cloud's test): what the kernel counts for the process.
#[cfg(not(windows))]
pub fn split() -> String {
    let text = std::fs::read_to_string("/proc/self/smaps_rollup").unwrap_or_default();
    let kb = |name: &str| text.lines().find_map(|l| l.strip_prefix(name)).and_then(|v| v.trim().trim_end_matches(" kB").trim().parse::<usize>().ok()).unwrap_or(0) << 10;
    line(&[("private", kb("Private_Dirty:") + kb("Private_Clean:")), ("anon", kb("Anonymous:")), ("working_set", kb("Rss:"))], text.lines().count(), None)
}

fn line(parts: &[(&str, usize)], regions: usize, heaps: Option<serde_json::Value>) -> String {
    let mut out: serde_json::Map<String, serde_json::Value> = parts.iter().map(|(k, v)| (format!("{k}_mb"), (((*v as f64) / 104857.6).round() / 10.0).into())).collect();
    out.insert("regions".into(), regions.into());
    if let Some(h) = heaps { out.insert("heaps".into(), h); }
    serde_json::Value::Object(out).to_string()
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_split_reads_this_process() {
        let v: serde_json::Value = serde_json::from_str(&super::split()).unwrap();
        assert!(v["private_mb"].as_f64().unwrap() > 0.0, "{v}");
        assert!(v["working_set_mb"].as_f64().unwrap() > 0.0, "{v}");
    }
}
