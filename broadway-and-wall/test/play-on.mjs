// A PLAYER WHO GOES BROKE ENDS THE GAME, AND A FINISHED GAME DOES NOT MOVE: advanceMonth hands the same state back for
// ever (CLAUDE.md "Frozen world"). A long run that stops there, or calls on, tests nothing past it. So a harness records
// the bankruptcy and plays on: a new cheque, nothing owed on the credit line, the insolvency clocks at zero. The town, the
// firms, and whatever the player still holds are untouched. The cheque is the harness's, so it takes its cash baseline again.
export function playOn(g, cash) {
  if (!g.gameOver) throw Error("playOn: the game is not over");
  return { ...g, gameOver: null, cash, insolventMs: 0, underwaterMs: 0, locOverMs: 0, loc: { ...g.loc, balance: 0 } };
}
