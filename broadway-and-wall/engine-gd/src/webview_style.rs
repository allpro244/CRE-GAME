// godot_wry 1.0.2 clears this once at WebView creation. Godot 4.8's
// DisplayServerWindows::_update_window_style adds it back on a mode change.
// The transparent child spans the entire client, so clipping it excludes
// the very pixels where the city must be presented.
const WS_CLIPCHILDREN: u32 = 0x0200_0000;

fn repair(read: impl Fn() -> u32, write: impl Fn(u32) -> bool) -> i64 {
    let style = read();
    if style == 0 {
        return -1;
    }
    if style & WS_CLIPCHILDREN == 0 {
        return 0;
    }
    if !write(style & !WS_CLIPCHILDREN) {
        return -1;
    }
    let after = read();
    if after == 0 || after & WS_CLIPCHILDREN != 0 { -1 } else { 1 }
}

#[cfg(windows)]
pub fn restore() -> i64 {
    use godot::classes::{display_server::HandleType, DisplayServer};
    use godot::obj::Singleton;
    const GWL_STYLE: i32 = -16;
    #[link(name = "user32")]
    extern "system" {
        fn GetWindowLongW(hwnd: isize, index: i32) -> i32;
        fn SetWindowLongW(hwnd: isize, index: i32, value: i32) -> i32;
    }

    let hwnd = DisplayServer::singleton().window_get_native_handle(HandleType::WINDOW_HANDLE) as isize;
    if hwnd == 0 {
        return -1;
    }
    // Only the game's own main HWND, synchronously on Godot's UI thread.
    // Window styles are 32-bit even on x64.
    repair(
        || unsafe { GetWindowLongW(hwnd, GWL_STYLE) as u32 },
        |style| unsafe { SetWindowLongW(hwnd, GWL_STYLE, style as i32) != 0 },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn mode_changes_keep_the_city_visible_and_preserve_other_flags() {
        for style in [0x16cf0000, 0x96000000, 0x17cf0000u32] {
            let current = Cell::new(style);
            assert_eq!(repair(|| current.get(), |s| { current.set(s); true }), 1);
            assert_eq!(current.get() ^ style, WS_CLIPCHILDREN);
            assert_eq!(repair(|| current.get(), |_| panic!("redundant style write")), 0);
        }
    }

    #[test]
    fn failed_or_ignored_updates_are_reported() {
        assert_eq!(repair(|| 0, |_| panic!("invalid window")), -1);
        assert_eq!(repair(|| 0x96000000, |_| false), -1);
        assert_eq!(repair(|| 0x96000000, |_| true), -1);
    }
}
