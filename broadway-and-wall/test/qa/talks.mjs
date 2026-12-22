// Engine functions the page never calls, answered for tests by test/qa/talks.rs: offers, bids, off-market talks and owners' answers.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
export default (E,{read,sync,step})=>({
});
