# Who is doing what (coordination board, 2026-12-22)

The owner appointed the session "Game polish and optimization plan" (session_01BSvUYSDcNPQAZVVUhdGhCC) to coordinate.
It writes no game code and does not merge other sessions' PRs. This file lives only on its branch,
`claude/realestate-game-claude-code-32bppd`: read it with
`git show origin/claude/realestate-game-claude-code-32bppd:broadway-and-wall/COORDINATION.md`. Do not merge that branch.

| Job | Session | Branch | Owns | Month results |
|---|---|---|---|---|
| Months | session_01BSvUYUxZb8WtAu7WEpb4yr | claude/faster-months | speed in engine-rs/src/month/, engine-gd/src/lib.rs, engine_link.gd, simClient.ts, engineClient.ts, nativeMonth.ts, bridge.ts, the state transfer in iface/runtime.ts, set_dyn and cell queue in world.gd | same |
| Checks | session_01BSvUYSFZwpj6QL9YZfQcZD | claude/repair-checks | test/, nightly, workflows, regress/, money-audit | same |
| Memory | session_01BSvUYUFFf6HwugaSGNwJvs | claude/memory-cut | size of Godot's city data, mem.gd | same |
| Load time | session_01BSvUYQQwCrGGAemUuFEBi6 | claude/faster-new-city | engine-rs/src/creation/, heldviews.rs, engine-rs/Cargo.toml with the pkg/ rebuild, then the city build in shell.gd and world.gd | same |
| Responsiveness | session_01BSvUYShXAEKroBsBxhYRLk | claude/ui-clicks | click test, bench*.ts, bench.gd, bench.ps1, how panels fetch and draw (shared hooks, the screen-read cache in iface/runtime.ts) | same |
| UI clarity | session_01BSvUYUA1e4YpMZvn4e6eo3 | claude/clear-screens | wording, numbers and layout inside src/ui panels | same |
| Economy realism | session_01BSvUYUB4tP7RnPUcayQFEj | claude/economy-realism-audit | economy rules | CHANGES |
| Long games | session_01BSvUYURWJe5waXvHt4B7VF | claude/long-game-harness | qa:campaign, qa:journal-parity, qa:save, conserve:full, bugs over decades | may change |
| Rival lot combining | session_01BSvUYRafcxMwrzuSkd8aBo | merged as PR 1743 (0b58d46d9) | nothing now | CHANGES |
| Cars (done: 1790, 1791, 1793) | session_01BSvUYTkfSndcKCnoUAmnHU | claude/cars-steady | life.gd, traffic.gd, flow.gd, life_flow/life_car shaders, blender/car_*.py, life_kit.py | none |
| One benchmark | session_01BSvUYTKEzBgCivPc4LCrMN | claude/one-benchmark | bench*.ts, bench.gd, bench.ps1, *.cmd in the package: one file to click, one results zip | none |
| Facades and rooftops | session_01BSvUYTgrVdkyh8GENFm6SV | its own small batches | full authority from the owner (2026-12-22) to merge and replace: 12 signature towers out, then the drawing library `mason/` (`mason.gd`, `mason.gdshader`, hooks in world.gd), rooftops, 16 designs, 11 towers, the Build desk's pictures. Looks only | none |
| Land value | session_01BSvUYUz5NfDP9t2ea1u2cc | claude/land-value | two approved fixes: opening land prices without the made-up start number, and one sum for contracts at signing and start. land/, creation/surveys_open.rs, the land queue in devfeas.rs, the start sum in devplan.rs. Then, in order: costs by height (the owner picks the flats figure), FAR and height limits off, FAR and variances out of the screens (approved 2026-12-22, landmark protection stays). Row 9 and car parks stay findings only | none |
| Ultra frame rate | session_01BSvUYR5vFGny43MQEE1qrg | claude/ultra-fps | atmosphere.gd, the quality levels in city.gd, lighting and post shaders. The look must not change | none |
| Handmade Manhattan | session_01BSvUYUWUCb3ibAkaz2qhgR | claude/handmade-manhattan | src/citygen/, the Manhattan data, the map part of the New Game screen. A new drawn island at 12 to 15 thousand lots; existing towns unchanged to the byte | none |
| Codex | (outside Claude) | codex/* | facades and visuals only: facade functions in world.gd, shaders, materials | none |

## PC results
The owner's latest benchmark: `broadway-and-wall/bench-results/pc-b53cb6dc5.md` on this branch. The owner plays at Ultra.

## Landing order
0. (Done: lost months, PR 1752.)
1. Checks: repair the regress comparison. (Done: main's check runs finish, PR 1748; dead scripts removed, PR 1750.)
2. Months, Load time, Memory, Responsiveness, UI clarity: as each proves out, small PRs.
3. Results-changing fixes (Economy, Long games): in batches, after the speed PRs open at that time have landed.

world.gd and shell.gd: Memory's first PRs, then Load time's city build. Codex edits facade functions there daily, so
merge main right before editing and stay out of those functions.

## Rules between jobs
- FAR and height limits: the owner wants them out, with height decided by physics and cost only. The coordinating session
  has studied how: `broadway-and-wall/far-study/PLAN.md` on this branch. Nobody builds on or fixes FAR limits, variances or
  the height cost curve until the owner has approved the order.
  How land is priced (land_read, residual schemes, envelope_realisation) is held with it.
- Long games: 1756, 1757 and 1758 are in; 1774 and 1775 next. Then Checks re-records the fingerprints once, then Economy's
  fixes (the owner approved them), with Long games' 1794, 1795 and 1796 in between as they pass.
- Each session merges its own PR once `smoke` is green. GitHub enforces that on main since 2026-12-21. Use the exact merge
  command in AGENTS.md (merge main in to get it): that form needs no permission prompt. Small PRs, one cause each.
- A PR that changes what a month computes says "CHANGES RESULTS" in its title and re-records regress in the same PR.
- Speed PRs prove "same" against the main commit they branched from, not against the recorded regress hashes, until
  Checks says the recording is repaired (all five recorded months differ on unchanged main 2ad32db).
- A bug in someone else's files: tell that session, with the measurement. Do not fix it there.
- `src/engine-rs/pkg/STAMP` counts engine-rs/Cargo.toml and examples/ (not src/month or src/bin). A PR that edits those must
  run `pnpm engine:rs` and commit pkg/, or smoke fails. Load time goes first.
- PR 1743 is in and changed month results: re-make any reference taken before 0b58d46d9.
- HANDOFF.md is now short and checked against the Rust engine (PR 1751). Engine sessions: merge main and read it again;
  the old one described the deleted TypeScript engine.
- The game has one interface, the one src/App.tsx mounts. Do not build on PropertyPage.tsx or the ParcelPanel drawer.
