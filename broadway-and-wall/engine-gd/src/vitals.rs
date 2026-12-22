//! THE GAME'S VITALS, ONCE A MINUTE (the crash report's session file): how much memory the game, its web view and the PC
//! have left, and the video card's. Sampled on two threads of their own, one for memory and one for the card, whose
//! driver can take its time to answer when it is in trouble; Godot's thread only reads the last line. In MB:
//!   game_mb / game_ws_mb        the game's private memory / its working set
//!   web_mb / web_max_mb         the web view's processes' private memory, all of them / the biggest one
//!   free_mb / total_mb          the PC's memory
//!   video_game_mb               the video memory the game holds on the card it draws with
//!   video_card_mb / video_total_mb   what every program holds on that card / what it has
//! What is not known is null. Every call is checked; the libraries a PC might lack are looked up, never linked.
use serde_json::json;
use std::sync::{mpsc::channel, Mutex, Once};
use std::time::Duration;

const EVERY: Duration = Duration::from_secs(60);

#[derive(Default)]
struct Pc { game: Option<u64>, game_ws: Option<u64>, web: Option<u64>, web_max: Option<u64>, free: Option<u64>, total: Option<u64>, elevated: bool }
#[derive(Default)]
struct Card { game: Option<u64>, used: Option<u64>, total: Option<u64>, driver: Option<String>, name: Option<String> }

/// The last sample, written whole once a minute.
static LAST: Mutex<String> = Mutex::new(String::new());
/// The last sample as JSON, "" before the first.
pub fn last() -> String { LAST.lock().unwrap_or_else(|e| e.into_inner()).clone() }

/// The PC's free memory in that sample, in MB.
pub fn free_mb() -> Option<u64> { serde_json::from_str::<serde_json::Value>(&last()).ok()?["free_mb"].as_u64() }

/// Starts the two threads; a second call does nothing.
pub fn start() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        os::keep_loaded();
        let ((ask, asked), (tell, told)) = (channel::<()>(), channel::<Card>());
        let run = |name: &str, f: Box<dyn FnOnce() + Send>| { let _ = std::thread::Builder::new().name(name.into()).spawn(move || { os::yield_to_the_game(); f() }); };
        run("bw-vitals-card", Box::new(move || for () in asked { if tell.send(os::card()).is_err() { break; } }));
        run("bw-vitals", Box::new(move || {
            let (mut card, mut waiting) = (Card::default(), false);
            loop {
                let pc = os::pc();
                // An answer that comes too late, or not at all, leaves what the card is and not what it held.
                for late in told.try_iter() { (card, waiting) = (late, false); }
                if !waiting { waiting = ask.send(()).is_ok(); }
                match told.recv_timeout(Duration::from_secs(5)) { Ok(c) => (card, waiting) = (c, false), Err(_) => (card.game, card.used) = (None, None) }
                let line = written(&pc, &card);
                *LAST.lock().unwrap_or_else(|e| e.into_inner()) = line;
                std::thread::sleep(EVERY);
            }
        }));
    });
}
fn written(p: &Pc, c: &Card) -> String {
    let mb = |v: Option<u64>| v.map(|b| (b as f64 / 1048576.0).round() as u64);
    json!({
        "game_mb": mb(p.game), "game_ws_mb": mb(p.game_ws), "web_mb": mb(p.web), "web_max_mb": mb(p.web_max), "free_mb": mb(p.free), "total_mb": mb(p.total),
        "video_game_mb": mb(c.game), "video_card_mb": mb(c.used), "video_total_mb": mb(c.total), "elevated": p.elevated, "driver": c.driver, "gpu": c.name,
    }).to_string()
}

/// Whether process `pid` runs and is this same program, and not this very process (whose number a game that crashed may
/// have had before it).
pub fn another_runs(pid: i64) -> bool {
    let me = std::process::id();
    match u32::try_from(pid) { Ok(pid) if pid != 0 && pid != me => os::same_program(pid, me), _ => false }
}

#[cfg(windows)]
mod os {
    use super::{Card, Pc};
    use std::ffi::c_void;

    #[repr(C)]
    struct Entry { size: u32, usage: u32, pid: u32, heap: usize, module: u32, threads: u32, parent: u32, priority: i32, flags: u32, exe: [u16; 260] }
    #[repr(C)]
    #[derive(Default)]
    struct Counters { cb: u32, faults: u32, peak_ws: usize, ws: usize, q0: usize, q1: usize, q2: usize, q3: usize, pagefile: usize, peak_pagefile: usize, private: usize }
    #[repr(C)]
    #[derive(Default)]
    struct Memory { len: u32, load: u32, total: u64, free: u64, page_total: u64, page_free: u64, virtual_total: u64, virtual_free: u64, extended: u64 }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn GetCurrentThread() -> isize;
        fn SetThreadPriority(h: isize, p: i32) -> i32;
        fn CloseHandle(h: isize) -> i32;
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> isize;
        fn GetProcessTimes(p: isize, made: *mut u64, ended: *mut u64, kernel: *mut u64, user: *mut u64) -> i32;
        fn K32GetProcessMemoryInfo(p: isize, c: *mut Counters, cb: u32) -> i32;
        fn GlobalMemoryStatusEx(m: *mut Memory) -> i32;
        fn CreateToolhelp32Snapshot(what: u32, pid: u32) -> isize;
        fn Process32FirstW(h: isize, e: *mut Entry) -> i32;
        fn Process32NextW(h: isize, e: *mut Entry) -> i32;
        fn GetModuleHandleExW(flags: u32, at: *const c_void, module: *mut isize) -> i32;
        fn LoadLibraryExW(name: *const u16, file: isize, flags: u32) -> isize;
        fn GetProcAddress(module: isize, name: *const u8) -> *const c_void;
    }
    #[link(name = "advapi32")]
    extern "system" {
        fn OpenProcessToken(p: isize, access: u32, token: *mut isize) -> i32;
        fn GetTokenInformation(token: isize, class: u32, out: *mut c_void, len: u32, needs: *mut u32) -> i32;
    }

    /// The library stays loaded until the process ends: Godot lets go of it on its way out, and a thread that wakes in
    /// code no longer there would be a crash of its own.
    pub fn keep_loaded() {
        let mut module = 0isize;
        // GET_MODULE_HANDLE_EX_FLAG_PIN | GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS
        unsafe { GetModuleHandleExW(0x1 | 0x4, keep_loaded as fn() as *const c_void, &mut module) };
    }
    /// THREAD_PRIORITY_BELOW_NORMAL
    pub fn yield_to_the_game() { unsafe { SetThreadPriority(GetCurrentThread(), -1) }; }

    /// Every process: its number, its parent's, and its program's file name in lower case.
    fn processes() -> Vec<(u32, u32, String)> {
        let mut out = Vec::new();
        // TH32CS_SNAPPROCESS
        let h = unsafe { CreateToolhelp32Snapshot(0x2, 0) };
        if h == -1 || h == 0 { return out; }
        let mut e: Entry = unsafe { std::mem::zeroed() };
        e.size = std::mem::size_of::<Entry>() as u32;
        let mut more = unsafe { Process32FirstW(h, &mut e) };
        while more != 0 {
            if e.threads > 0 { out.push((e.pid, e.parent, text(&e.exe).to_lowercase())); }
            more = unsafe { Process32NextW(h, &mut e) };
        }
        unsafe { CloseHandle(h) };
        out
    }
    fn text(w: &[u16]) -> String { String::from_utf16_lossy(&w[..w.iter().position(|c| *c == 0).unwrap_or(w.len())]) }
    fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain([0]).collect() }

    pub fn same_program(pid: u32, me: u32) -> bool {
        let all = processes();
        let name = |id: u32| all.iter().find(|p| p.0 == id).map(|p| &p.2);
        name(pid).is_some_and(|n| Some(n) == name(me))
    }

    /// When a process started.
    fn made(h: isize) -> Option<u64> {
        let (mut at, mut a, mut b, mut c) = (0u64, 0u64, 0u64, 0u64);
        (unsafe { GetProcessTimes(h, &mut at, &mut a, &mut b, &mut c) } != 0).then_some(at)
    }
    fn memory(h: isize) -> Option<Counters> {
        let mut c = Counters { cb: std::mem::size_of::<Counters>() as u32, ..Default::default() };
        let cb = c.cb;
        (unsafe { K32GetProcessMemoryInfo(h, &mut c, cb) } != 0).then_some(c)
    }
    fn private(c: &Counters) -> u64 { c.private.max(c.pagefile) as u64 }

    pub fn pc() -> Pc {
        let me = unsafe { GetCurrentProcess() };
        let mine = memory(me);
        // the web view's processes: the msedgewebview2 the game started, and those they started. A process outlives its
        // parent's number, so one older than the game is another program's.
        let all = processes();
        let since = made(me).unwrap_or(0);
        let mut family = vec![std::process::id()];
        let mut web: Vec<u64> = Vec::new();
        let mut at = 0;
        while let Some(&parent) = family.get(at) {
            for p in all.iter().filter(|p| p.1 == parent && p.2 == "msedgewebview2.exe") {
                if family.contains(&p.0) { continue; }
                // PROCESS_QUERY_LIMITED_INFORMATION
                let h = unsafe { OpenProcess(0x1000, 0, p.0) };
                if h == 0 { continue; }
                if made(h).is_some_and(|t| t >= since) {
                    family.push(p.0);
                    if let Some(c) = memory(h) { web.push(private(&c)); }
                }
                unsafe { CloseHandle(h) };
            }
            at += 1;
        }
        let mut m = Memory { len: std::mem::size_of::<Memory>() as u32, ..Default::default() };
        let pc = unsafe { GlobalMemoryStatusEx(&mut m) } != 0;
        Pc {
            game: mine.as_ref().map(private), game_ws: mine.as_ref().map(|c| c.ws as u64),
            web: (!all.is_empty()).then(|| web.iter().sum()), web_max: (!all.is_empty()).then(|| web.iter().copied().max().unwrap_or(0)),
            free: pc.then_some(m.free), total: pc.then_some(m.total), elevated: elevated(me),
        }
    }
    fn elevated(me: isize) -> bool {
        let (mut token, mut yes, mut got) = (0isize, 0u32, 0u32);
        unsafe {
            // TOKEN_QUERY, then TokenElevation
            if OpenProcessToken(me, 0x8, &mut token) == 0 { return false; }
            let ok = GetTokenInformation(token, 20, &mut yes as *mut u32 as *mut c_void, 4, &mut got) != 0;
            CloseHandle(token);
            ok && yes != 0
        }
    }

    /// A function of one of Windows' own libraries, or None where this PC has not got it.
    fn find(module: isize, name: &[u8]) -> Option<*const c_void> {
        debug_assert_eq!(name.last(), Some(&0));
        let f = unsafe { GetProcAddress(module, name.as_ptr()) };
        (!f.is_null()).then_some(f)
    }
    /// LOAD_LIBRARY_SEARCH_SYSTEM32: Windows' own, never one lying beside the game.
    fn library(name: &str) -> Option<isize> { Some(unsafe { LoadLibraryExW(wide(name).as_ptr(), 0, 0x800) }).filter(|m| *m != 0) }

    /// What the cards hold: Windows' own counters, whose English names every language of Windows knows. The game's use
    /// and everyone's, each by the card's number ("luid_0x..._0x...").
    fn counted(pid: u32) -> Option<(Vec<(String, u64)>, Vec<(String, u64)>)> {
        type Open = unsafe extern "system" fn(*const u16, usize, *mut isize) -> i32;
        type Add = unsafe extern "system" fn(isize, *const u16, usize, *mut isize) -> i32;
        type One = unsafe extern "system" fn(isize) -> i32;
        type Read = unsafe extern "system" fn(isize, u32, *mut u32, *mut u32, *mut c_void) -> i32;
        #[repr(C)]
        struct Item { name: *const u16, status: u32, value: i64 }
        let dll = library("pdh.dll")?;
        // SAFETY: the functions' own signatures (pdh.h).
        let (open, add, collect, read, close) = unsafe { (
            std::mem::transmute::<*const c_void, Open>(find(dll, b"PdhOpenQueryW\0")?),
            std::mem::transmute::<*const c_void, Add>(find(dll, b"PdhAddEnglishCounterW\0")?),
            std::mem::transmute::<*const c_void, One>(find(dll, b"PdhCollectQueryData\0")?),
            std::mem::transmute::<*const c_void, Read>(find(dll, b"PdhGetFormattedCounterArrayW\0")?),
            std::mem::transmute::<*const c_void, One>(find(dll, b"PdhCloseQuery\0")?),
        ) };
        let mut query = 0isize;
        if unsafe { open(std::ptr::null(), 0, &mut query) } != 0 { return None; }
        let counter = |path: &str| { let mut c = 0isize; (unsafe { add(query, wide(path).as_ptr(), 0, &mut c) } == 0).then_some(c) };
        let game = counter("\\GPU Process Memory(*)\\Dedicated Usage");
        let card = counter("\\GPU Adapter Memory(*)\\Dedicated Usage");
        let got = unsafe { collect(query) } == 0;
        let values = |c: Option<isize>, whose: &str| -> Vec<(String, u64)> {
            let (Some(c), true) = (c, got) else { return Vec::new() };
            let (mut size, mut n) = (0u32, 0u32);
            // PDH_FMT_LARGE; the first call says how much room it wants (PDH_MORE_DATA)
            if unsafe { read(c, 0x400, &mut size, &mut n, std::ptr::null_mut()) } as u32 != 0x8000_07D2 || size == 0 { return Vec::new(); }
            let mut room = vec![0u64; size as usize / 8 + 1];
            size = (room.len() * 8) as u32;
            if unsafe { read(c, 0x400, &mut size, &mut n, room.as_mut_ptr() as *mut c_void) } != 0 { return Vec::new(); }
            if n as usize * std::mem::size_of::<Item>() > room.len() * 8 { return Vec::new(); }
            // SAFETY: Windows wrote `n` items at the start of `room`, and their names after them.
            let items = unsafe { std::slice::from_raw_parts(room.as_ptr() as *const Item, n as usize) };
            let mut out: Vec<(String, u64)> = Vec::new();
            for i in items.iter().filter(|i| i.status <= 1 && !i.name.is_null() && i.value >= 0) {
                let len = (0..256).find(|k| unsafe { *i.name.add(*k) } == 0).unwrap_or(256);
                let name = String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(i.name, len) });
                let Some(luid) = super::luid_of(&name).filter(|_| name.starts_with(whose)) else { continue };
                // (a card in more than one part has a line for each)
                match out.iter_mut().find(|o| o.0 == luid) { Some(o) => o.1 += i.value as u64, None => out.push((luid, i.value as u64)) }
            }
            out
        };
        let out = (values(game, &format!("pid_{pid}_")), values(card, ""));
        unsafe { close(query) };
        Some(out)
    }

    #[derive(Clone)]
    struct Adapter { luid: String, name: String, total: u64, driver: Option<String>, software: bool }
    /// The PC's cards as DirectX lists them.
    fn adapters() -> Option<Vec<Adapter>> {
        #[repr(C)]
        struct Desc { name: [u16; 128], ids: [u32; 4], video: usize, system: usize, shared: usize, low: u32, high: i32, flags: u32 }
        type Make = unsafe extern "system" fn(*const Guid, *mut *mut Com) -> i32;
        type Enum = unsafe extern "system" fn(*mut Com, u32, *mut *mut Com) -> i32;
        type Support = unsafe extern "system" fn(*mut Com, *const Guid, *mut u64) -> i32;
        type GetDesc = unsafe extern "system" fn(*mut Com, *mut Desc) -> i32;
        type Release = unsafe extern "system" fn(*mut Com) -> u32;
        #[repr(C)]
        struct Guid(u32, u16, u16, [u8; 8]);
        /// A COM object: its functions by their place in dxgi.h.
        #[repr(C)]
        struct Com { table: *const *const c_void }
        const FACTORY1: Guid = Guid(0x770aae78, 0xf26f, 0x4dba, [0xa8, 0x29, 0x25, 0x3c, 0x83, 0xd1, 0xb3, 0x87]);
        const DEVICE: Guid = Guid(0x54ec77fa, 0x1377, 0x44e6, [0x8c, 0x32, 0x88, 0xfd, 0x5f, 0x44, 0xc8, 0x4c]);
        let dll = library("dxgi.dll")?;
        let mut out = Vec::new();
        // SAFETY: the interfaces' own signatures and places (dxgi.h): IDXGIFactory1 EnumAdapters1 is 12, IDXGIAdapter1
        // CheckInterfaceSupport 9 and GetDesc1 10, every Release 2.
        unsafe {
            let at = |c: *mut Com, place: usize| *(*c).table.add(place);
            let release = |c: *mut Com| std::mem::transmute::<*const c_void, Release>(at(c, 2))(c);
            let make = std::mem::transmute::<*const c_void, Make>(find(dll, b"CreateDXGIFactory1\0")?);
            let mut factory: *mut Com = std::ptr::null_mut();
            if make(&FACTORY1, &mut factory) < 0 || factory.is_null() { return None; }
            for i in 0..16 {
                let mut card: *mut Com = std::ptr::null_mut();
                if std::mem::transmute::<*const c_void, Enum>(at(factory, 12))(factory, i, &mut card) < 0 || card.is_null() { break; }
                let mut d: Desc = std::mem::zeroed();
                if std::mem::transmute::<*const c_void, GetDesc>(at(card, 10))(card, &mut d) >= 0 {
                    let mut v = 0u64;
                    let told = std::mem::transmute::<*const c_void, Support>(at(card, 9))(card, &DEVICE, &mut v) >= 0 && v != 0;
                    out.push(Adapter {
                        luid: format!("luid_0x{:08x}_0x{:08x}", d.high, d.low), name: text(&d.name), total: d.video as u64,
                        driver: told.then(|| format!("{}.{}.{}.{}", v >> 48, v >> 32 & 0xffff, v >> 16 & 0xffff, v & 0xffff)),
                        // DXGI_ADAPTER_FLAG_SOFTWARE
                        software: d.flags & 2 != 0,
                    });
                }
                release(card);
            }
            release(factory);
        }
        Some(out)
    }

    pub fn card() -> Card {
        // The list is asked for once, and again when the game draws with a card that is not in it (a driver started
        // afresh numbers its cards anew).
        static CARDS: std::sync::Mutex<Vec<Adapter>> = std::sync::Mutex::new(Vec::new());
        let (game, cards) = counted(std::process::id()).unwrap_or_default();
        let on = game.iter().max_by_key(|g| g.1).map(|g| g.0.clone());
        let mut list = CARDS.lock().unwrap_or_else(|e| e.into_inner());
        if list.is_empty() || on.as_ref().is_some_and(|l| !list.iter().any(|a| a.luid == *l)) { *list = adapters().unwrap_or_default(); }
        // the card the game holds memory on; with none yet, the PC's biggest
        let a = on.as_ref().and_then(|l| list.iter().find(|a| a.luid == *l)).or_else(|| list.iter().filter(|a| !a.software).max_by_key(|a| a.total));
        let luid = on.or_else(|| a.map(|a| a.luid.clone()));
        let of = |v: &[(String, u64)]| v.iter().find(|x| Some(&x.0) == luid.as_ref()).map(|x| x.1);
        Card { game: of(&game), used: of(&cards), total: a.map(|a| a.total), driver: a.and_then(|a| a.driver.clone()), name: a.map(|a| a.name.clone()) }
    }
}

/// Linux (the cloud's test): what the kernel counts; it has no one place for the card's.
#[cfg(not(windows))]
mod os {
    use super::{Card, Pc};
    use std::fs;
    pub fn keep_loaded() {}
    pub fn yield_to_the_game() {}
    pub fn card() -> Card { Card::default() }
    /// "Name:  123 kB" of a /proc file, in bytes.
    fn kb(text: &str, name: &str) -> Option<u64> {
        text.lines().find_map(|l| l.strip_prefix(name)?.strip_prefix(':')).and_then(|v| v.trim().trim_end_matches("kB").trim().parse::<u64>().ok()).map(|k| k << 10)
    }
    fn status(pid: u32) -> String { fs::read_to_string(format!("/proc/{pid}/status")).unwrap_or_default() }
    fn private(status: &str) -> Option<u64> { Some(kb(status, "RssAnon")? + kb(status, "VmSwap").unwrap_or(0)) }
    pub fn pc() -> Pc {
        let me = std::process::id();
        let mine = status(me);
        let all: Vec<(u32, u32, String)> = fs::read_dir("/proc").into_iter().flatten().flatten()
            .filter_map(|e| e.file_name().to_str()?.parse::<u32>().ok())
            .filter_map(|pid| { let s = status(pid); let parent = s.lines().find_map(|l| l.strip_prefix("PPid:"))?.trim().parse().ok()?; Some((pid, parent, s)) }).collect();
        let (mut family, mut web, mut at) = (vec![me], Vec::new(), 0);
        while let Some(&parent) = family.get(at) {
            for p in all.iter().filter(|p| p.1 == parent) { if !family.contains(&p.0) { family.push(p.0); web.push(private(&p.2).unwrap_or(0)); } }
            at += 1;
        }
        let pc = fs::read_to_string("/proc/meminfo").unwrap_or_default();
        Pc {
            game: private(&mine), game_ws: kb(&mine, "VmRSS"), web: Some(web.iter().sum()), web_max: Some(web.iter().copied().max().unwrap_or(0)),
            free: kb(&pc, "MemAvailable"), total: kb(&pc, "MemTotal"),
            elevated: mine.lines().find_map(|l| l.strip_prefix("Uid:")).and_then(|u| u.split_whitespace().nth(1)) == Some("0"),
        }
    }
    pub fn same_program(pid: u32, me: u32) -> bool {
        let exe = |id: u32| fs::read_link(format!("/proc/{id}/exe")).ok().and_then(|p| p.file_name().map(|n| n.to_owned()));
        exe(pid).is_some_and(|n| Some(n) == exe(me))
    }
}

/// The card's number in one of Windows' names for it: "pid_12_luid_0x0_0xD3B1_phys_0" is on "luid_0x0_0xd3b1".
#[cfg(any(windows, test))]
fn luid_of(name: &str) -> Option<String> {
    let n = name.to_lowercase();
    let from = &n[n.find("luid_")?..];
    Some(from.split('_').take(3).collect::<Vec<_>>().join("_"))
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    #[test]
    fn a_sample_has_every_field_and_reads_this_process() {
        super::start();
        super::start();
        let end = std::time::Instant::now() + std::time::Duration::from_secs(60);
        while super::last().is_empty() && std::time::Instant::now() < end { std::thread::sleep(std::time::Duration::from_millis(20)); }
        let v: Value = serde_json::from_str(&super::last()).unwrap();
        let names = ["game_mb", "game_ws_mb", "web_mb", "web_max_mb", "free_mb", "total_mb", "video_game_mb", "video_card_mb", "video_total_mb", "elevated", "driver", "gpu"];
        assert!(v.as_object().unwrap().len() == names.len() && names.iter().all(|n| v.get(n).is_some()), "{v}");
        assert!(v["game_ws_mb"].as_u64().unwrap() > 0 && v["total_mb"].as_u64() > v["free_mb"].as_u64(), "{v}");
        assert!(v["elevated"].is_boolean(), "{v}");
        println!("{v}");
    }

    /// Runs only as the copy the test below starts.
    #[test]
    #[ignore]
    fn sleeper() { std::thread::sleep(std::time::Duration::from_secs(30)); }
    #[test]
    fn another_copy_is_known_while_it_runs() {
        let me = std::process::id() as i64;
        let mut copy = std::process::Command::new(std::env::current_exe().unwrap()).args(["--ignored", "sleeper"]).stdout(std::process::Stdio::null()).spawn().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let pid = copy.id() as i64;
        let while_up = super::another_runs(pid);
        copy.kill().unwrap();
        copy.wait().unwrap();
        assert!(while_up && !super::another_runs(pid));
        // not this very process, no process, and another program
        assert!(!super::another_runs(me) && !super::another_runs(0) && !super::another_runs(-5) && !super::another_runs(1 << 40) && !super::another_runs(1));
    }

    #[test]
    fn a_card_is_known_by_its_number_in_every_name() {
        for n in ["pid_1234_luid_0x00000000_0x0000D3B1_phys_0", "luid_0x00000000_0x0000d3b1_phys_1", "luid_0x00000000_0x0000d3b1"] {
            assert_eq!(super::luid_of(n).as_deref(), Some("luid_0x00000000_0x0000d3b1"));
        }
        assert_eq!(super::luid_of("_Total"), None);
    }
}
