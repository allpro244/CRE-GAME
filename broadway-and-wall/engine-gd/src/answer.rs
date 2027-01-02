//! An engine answer as the message the page reads.

/// `{"t":"eng-r","id":..,"out":..}` for an answer. The page's browser stores a text at two bytes a letter as soon as one
/// letter is outside Latin-1, and its engine takes three bytes a letter for one outside ASCII: a few names doubled and
/// tripled a 35 MB state. An answer's letters outside ASCII (always inside its JSON's strings) go as JSON's own \uXXXX,
/// so the text is plain and reads back the same. An "error: ..." answer is no JSON and goes as it is.
pub fn message(id: &serde_json::Value, out: &str) -> String {
    let mut m = format!("{{\"t\":\"eng-r\",\"id\":{id},\"out\":\"");
    write(&mut m, out, plain(out));
    m.push_str("\"}");
    m
}

/// An answer longer than this goes in parts of this many bytes, to a page that says it can join them. The web view add-on
/// hands the page each message as a script holding it as one string, and the browser reads a string that long at worse
/// than linear cost: a 37 MB state took Chrome ~700 ms whole and ~180 ms in these parts.
pub const PART: usize = 1 << 20;

/// `{"t":"eng-part","id":..,"job":..,"k":..,"of":..,"s":..}`, one message a part, in order: the page joins the `of` parts
/// of `job` (the engine's own number, never used twice, where a reloaded page counts its ids from 1 again). `send` is told
/// whether more follow; false once it fails.
pub fn parts(id: &serde_json::Value, job: i64, out: &str, send: &mut dyn FnMut(String, bool) -> bool) -> bool {
    let mut cuts = vec![0];
    while cuts[cuts.len() - 1] < out.len() {
        let mut to = (cuts[cuts.len() - 1] + PART).min(out.len());
        while !out.is_char_boundary(to) { to += 1; }
        cuts.push(to);
    }
    let (of, plain) = (cuts.len() - 1, plain(out));
    (0..of).all(|k| {
        let mut m = format!("{{\"t\":\"eng-part\",\"id\":{id},\"job\":{job},\"k\":{k},\"of\":{of},\"s\":\"");
        write(&mut m, &out[cuts[k]..cuts[k + 1]], plain);
        m.push_str("\"}");
        send(m, k + 1 < of)
    })
}

fn plain(out: &str) -> bool { !out.starts_with("error") }
/// `out` inside a JSON string; `plain`, its letters outside ASCII as the \uXXXX of the JSON it holds.
fn write(m: &mut String, out: &str, plain: bool) {
    m.reserve(out.len() / 5 * 8 + 64);
    // A month's text is already ASCII (state::text_with_cuts). Find the quotes and backslashes
    // eight bytes at once. Stop before any control or UTF-8 character, including the cuts separator.
    const LOW: u64 = u64::from_le_bytes([0x7f; 8]);
    let (mut from, mut end) = (0, 0);
    for block in out.as_bytes().as_chunks::<8>().0 {
        let word = u64::from_le_bytes(*block);
        // A high bit means non-ASCII. Otherwise the first byte below space borrows
        // when we subtract space, setting that byte's high bit.
        if (word | word.wrapping_sub(u64::from_le_bytes([32; 8]))) & !LOW != 0 { break; }
        // Each XOR is 0..127, so adding 127 cannot carry into the next byte.
        // Only a match leaves the high bit clear.
        let matches = |c| !((word ^ u64::from_le_bytes([c; 8])) + LOW) & !LOW;
        let mut escapes = matches(b'"') | matches(b'\\');
        while escapes != 0 {
            let i = end + escapes.trailing_zeros() as usize / 8;
            m.push_str(&out[from..i]);
            m.push('\\');
            from = i; // the escaped byte begins the next run
            escapes &= escapes - 1;
        }
        end += 8;
    }
    m.push_str(&out[from..end]);
    write_chars(m, &out[end..], plain);
}

fn write_chars(m: &mut String, out: &str, plain: bool) {
    use std::fmt::Write;
    let mut from = 0;   // the start of the run not yet written: most of a state needs no escape
    for (i, c) in out.char_indices() {
        if c >= ' ' && c != '"' && c != '\\' && (c.is_ascii() || !plain) { continue; }
        m.push_str(&out[from..i]);
        from = i + c.len_utf8();
        match c {
            '"' => m.push_str("\\\""),
            '\\' => m.push_str("\\\\"),
            '\n' => m.push_str("\\n"),
            c if c < ' ' => { let _ = write!(m, "\\u{:04x}", c as u32); }
            c => for u in c.encode_utf16(&mut [0; 2]) { let _ = write!(m, "\\\\u{u:04x}"); },
        }
    }
    m.push_str(&out[from..]);
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};
    fn sent(out: &str) -> Value { serde_json::from_str(&super::message(&json!(7), out)).unwrap() }

    #[test]
    fn blocks_match_the_character_writer_at_every_offset() {
        for plain in [true, false] {
            for pad in 0..8 {
                for c in (0u8..=127).map(char::from).chain(['\u{e9}', '\u{2212}', '\u{1f3d9}']) {
                    // Adjacent escapes across block boundaries, then a short tail.
                    let s = format!("{}ab\\\"\"\\cd{c}\\\\\"efghijkl\"\\", "x".repeat(pad));
                    let (mut got, mut expected) = (String::new(), String::new());
                    super::write(&mut got, &s, plain);
                    super::write_chars(&mut expected, &s, plain);
                    assert_eq!(got, expected, "{s:?}, plain={plain}");
                }
            }
        }
    }

    #[test]
    fn a_state_goes_as_plain_text_and_reads_back_the_same() {
        let state = json!({ "caf\u{e9}": "Zo\u{eb} \u{2014} \u{1f3d9} \\\u{e9} \"q\"", "ctl": "a\u{0}\n\t\u{1}b", "n": [1.5, null], "end": "\u{2019}" });
        let text = state.to_string();
        let m = sent(&text);
        assert_eq!((&m["t"], &m["id"]), (&json!("eng-r"), &json!(7)));
        let out = m["out"].as_str().unwrap();
        assert!(out.is_ascii());
        assert_eq!(serde_json::from_str::<Value>(out).unwrap(), state);
        // three parts, as iface_call answers
        let three = sent(&format!("{{}}\u{1}{text}\u{1}"));
        let parts: Vec<&str> = three["out"].as_str().unwrap().split('\u{1}').collect();
        assert_eq!((parts.len(), parts[0], parts[1], parts[2]), (3, "{}", out, ""));
    }

    #[test]
    fn an_error_and_an_empty_answer_go_as_they_are() {
        for t in ["error: no caf\u{e9} \"here\"\n", "", "[]"] { assert_eq!(sent(t)["out"], json!(t)); }
    }

    #[test]
    fn a_long_answer_in_parts_is_the_same_answer() {
        let state = "x".repeat(super::PART / 2 - 1) + "\u{e9}\u{2212}\u{1f307}\"\\\n";
        for out in [state.repeat(5), format!("error: {}", state.repeat(5)), "short".into()] {
            let (mut got, mut seen) = (String::new(), Vec::new());
            assert!(super::parts(&json!(7), 41, &out, &mut |m, more| {
                let v: Value = serde_json::from_str(&m).unwrap();
                assert_eq!((&v["t"], &v["id"], &v["job"], &v["k"]), (&json!("eng-part"), &json!(7), &json!(41), &json!(seen.len())));
                got.push_str(v["s"].as_str().unwrap());
                seen.push((more, v["of"].as_u64().unwrap() as usize));
                true
            }));
            let n = seen.len();
            assert!(n == out.len().div_ceil(super::PART) && seen.iter().enumerate().all(|(k, f)| *f == (k + 1 < n, n)));
            assert_eq!(json!(got), sent(&out)["out"]);
        }
        let mut n = 0;
        assert!(!super::parts(&json!(1), 1, &"y".repeat(3 * super::PART), &mut |_, _| { n += 1; n < 2 }));
        assert_eq!(n, 2);
    }
}
