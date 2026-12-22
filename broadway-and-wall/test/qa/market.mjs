// Engine functions the page never calls, answered for tests by test/qa/market.rs: rents, cap rates, comps and land prices.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
export default (E,{read,sync,step})=>({
});
