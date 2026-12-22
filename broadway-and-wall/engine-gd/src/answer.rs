//! An engine answer as the message the page reads.

/// `{"t":"eng-r","id":..,"out":..}` for an answer. The page's browser stores a text at two bytes a letter as soon as one
/// letter is outside Latin-1, and its engine takes three bytes a letter for one outside ASCII: a few names doubled and
/// tripled a 35 MB state. An answer's letters outside ASCII (always inside its JSON's strings) go as JSON's own \uXXXX,
/// so the text is plain and reads back the same. An "error: ..." answer is no JSON and goes as it is.
pub fn message(id: &serde_json::Value, out: &str) -> String {
    use std::fmt::Write;
    let plain = !out.starts_with("error");
    let mut m = String::with_capacity(out.len() / 5 * 8 + 64);
    let _ = write!(m, "{{\"t\":\"eng-r\",\"id\":{id},\"out\":\"");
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
    m.push_str("\"}");
    m
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};
    fn sent(out: &str) -> Value { serde_json::from_str(&super::message(&json!(7), out)).unwrap() }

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
}
