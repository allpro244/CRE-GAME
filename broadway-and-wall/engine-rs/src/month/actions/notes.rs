//! The player's paper: the loan requests firms bring it and the private quotes it is offered, passed on
//! (privateCredit.ts `declinePrivateAsk`, `declinePrivateBorrowQuote`).
use serde_json::Value;
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::super::privatecredit::{self as pc, firm_short};
use super::{arg_str, Answer};

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
/// The refusal with the state as it was handed (the arm has not written yet).
fn no(e: impl Into<String>) -> Option<Answer> { Some(Answer::err(e)) }

pub fn run(name: &str, a: &[Value], s: &mut GameState) -> Option<Option<Answer>> {
    let id = arg_str(a, 0).to_string();
    Some(match name {
        // privateCredit.ts declinePrivateAsk(s, id): passed; the firm does not ask again for a year
        "declinePrivateAsk" => {
            let Some(ask) = s.privateAsks.as_deref().unwrap_or(&[]).iter().find(|x| x.id == id).cloned() else { return Some(no("That loan request is no longer open.")) };
            s.privateAsks = Some(s.privateAsks.take().unwrap_or_default().into_iter().filter(|x| x.id != id).collect());
            let cool = s.month.0 + pc::PRIVATE_QUOTE_COOL_M;
            s.privateQuoteCool.get_or_insert_with(JsMap::new).set(&format!("ask:{}", ask.rivalId), JsNum(cool));
            let text = format!("{} declined {}'s loan request on {}.", firm_short(s), ask.rivalName, ask.address);
            news(s, NewsItemKind::Info, text);
            Some(Answer::msg("Passed."))
        }
        // privateCredit.ts declinePrivateBorrowQuote(s, id): passed; the deed is not quoted again for a year
        "declinePrivateBorrowQuote" => {
            let Some(q) = s.privateBorrowQuotes.as_deref().unwrap_or(&[]).iter().find(|x| x.id == id).cloned() else { return Some(no("That quote is no longer open.")) };
            s.privateBorrowQuotes = Some(s.privateBorrowQuotes.take().unwrap_or_default().into_iter().filter(|x| x.id != id).collect());
            let cool = s.month.0 + pc::PRIVATE_QUOTE_COOL_M;
            s.privateQuoteCool.get_or_insert_with(JsMap::new).set(&q.bbl, JsNum(cool));
            let text = format!("{} passed on {}'s private quote against {}. Remaining options: banks, Cordage, or a cure payment.", firm_short(s), q.lenderName, q.address);
            news(s, NewsItemKind::Info, text);
            Some(Answer::msg("Passed."))
        }
        _ => return None,
    })
}
