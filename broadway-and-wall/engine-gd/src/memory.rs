//! WHERE THE GAME'S PRIVATE MEMORY IS (CPU_USE_REPORT.md, memory). Windows counts one number for the process; the
//! video driver's share of it is as big as the game's own. This splits it, in MB, for the PC benchmark and `--mem`:
//!   private     what Windows charges the process for (bench.ps1's game_private_mb)
//!   heap_used / heap_held   allocated by code (Godot, the engine, the driver's own malloc) / held by the heaps for it
//!   heap_godot / heap_default   of heap_used: Godot's own heap (msvcrt.dll's) / the process's (system and driver)
//!   shader_copy of heap_godot: the unpacked copy of every shader Godot's Vulkan driver keeps (re-spirv)
//!   combined    write-combined pages: buffers the driver shares with the card
//!   big / mid / small   the rest of the private pages, by the size of the allocation (64 MB and up, 1 MB and up, less),
//!               the heaps' own segments among them, and in `big` this engine's memory (lib.rs HEAP)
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
        fn GetProcessHeap() -> isize;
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
    let (mut used, mut held, mut default, mut godot, mut copy) = (0usize, 0usize, 0usize, 0usize, 0usize);
    let own = unsafe { GetProcAddress(GetModuleHandleA(b"msvcrt.dll\0".as_ptr()), b"_get_heap_handle\0".as_ptr()) };
    let own = if own.is_null() { 0 } else { unsafe { std::mem::transmute::<*const c_void, extern "C" fn() -> isize>(own)() } };
    let find = unsafe { GetProcAddress(GetModuleHandleA(b"kernel32.dll\0".as_ptr()), b"HeapSummary\0".as_ptr()) };
    if !find.is_null() {
        let summary: extern "system" fn(isize, u32, *mut Heap) -> i32 = unsafe { std::mem::transmute(find) };
        let mut heaps = [0isize; 256];
        let n = (unsafe { GetProcessHeaps(256, heaps.as_mut_ptr()) } as usize).min(256);
        for h in &heaps[..n] {
            let mut s = Heap { cb: std::mem::size_of::<Heap>() as u32, ..Default::default() };
            if summary(*h, 0, &mut s) == 0 { continue; }
            used += s.allocated; held += s.committed;
            if *h == unsafe { GetProcessHeap() } { default = s.allocated; }
            if *h == own { godot = s.allocated; copy = shader_copy(*h); }
        }
    }
    let private = c.private.max(c.pagefile);   // the same number on Windows; Wine fills only the second
    let unseen = private.saturating_sub(combined + big + mid + small);
    line(&[("private", private), ("heap_used", used), ("heap_held", held), ("heap_godot", godot), ("heap_default", default),
        ("shader_copy", copy), ("combined", combined), ("big", big), ("mid", mid),
        ("small", small), ("mapped", mapped), ("image", image), ("unseen", unseen), ("working_set", c.ws)], regions)
}

/// re-spirv's copy of the shaders, by the first words of its lists: a shader's words start with SPIR-V's own number, its
/// list of instructions starts {5, none}, {n, none}; the others take four times its size, and four bytes an id.
/// Within 1% of a full count of the lists (Windows runner, 1,391 MB in a small town). Locks the heap while it walks it:
/// 0.07 to 0.25 s for 1.3 million blocks there, so never made during play.
#[cfg(windows)]
pub fn shader_copy(heap: isize) -> usize {
    #[repr(C)]
    struct Entry { data: *const u32, bytes: u32, overhead: u8, region: u8, flags: u16, rest: [usize; 3] }
    #[link(name = "kernel32")]
    extern "system" {
        fn HeapLock(h: isize) -> i32;
        fn HeapUnlock(h: isize) -> i32;
        fn HeapWalk(h: isize, e: *mut Entry) -> i32;
    }
    let mut sum = 0usize;
    unsafe {
        if HeapLock(heap) == 0 { return 0; }
        let mut e: Entry = std::mem::zeroed();
        while HeapWalk(heap, &mut e) != 0 {
            if e.flags & 4 == 0 || e.bytes < 256 { continue; }   // 4: a block in use
            let w = |i: usize| std::ptr::read_volatile(e.data.add(i));
            if w(0) == 0x0723_0203 { sum += e.bytes as usize + w(3) as usize * 4; }
            else if w(0) == 5 && w(1) == u32::MAX && w(2) < 64 && w(3) == u32::MAX { sum += e.bytes as usize * 5; }
        }
        HeapUnlock(heap);
    }
    sum
}

/// Linux (the cloud's test): what the kernel counts for the process.
#[cfg(not(windows))]
pub fn split() -> String {
    let text = std::fs::read_to_string("/proc/self/smaps_rollup").unwrap_or_default();
    let kb = |name: &str| text.lines().find_map(|l| l.strip_prefix(name)).and_then(|v| v.trim().trim_end_matches(" kB").trim().parse::<usize>().ok()).unwrap_or(0) << 10;
    line(&[("private", kb("Private_Dirty:") + kb("Private_Clean:")), ("anon", kb("Anonymous:")), ("working_set", kb("Rss:"))], text.lines().count())
}

fn line(parts: &[(&str, usize)], regions: usize) -> String {
    let mut out: serde_json::Map<String, serde_json::Value> = parts.iter().map(|(k, v)| (format!("{k}_mb"), (((*v as f64) / 104857.6).round() / 10.0).into())).collect();
    out.insert("regions".into(), regions.into());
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
