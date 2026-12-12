# Design panel plan: the studio's design, in one place

2026-12-12. Owner: "How can we make the design portion only of the build desk
more intuitive ... It's a bit overwhelming, some categories should merge into
others maybe." Then: "Create a plan and execute."

This follows `BUILD_DESK_PLAN.md` (all six phases landed) and keeps its rules
(§3): height changes only on a drag; no verdict; every option the engine has
stays reachable; seven levers or fewer, one open at a time; every figure is
the engine's own; Classic only.

## 1. What was seen (studio bot, 1600×1000, main `7076629`)

Design was in four places that overlapped:

| Where | What | Priced? |
|---|---|---|
| The drawing | roof, side, step lines, tier sides | yes |
| Shape row under it | up to 36 form cards in a sideways scroller; Straight up · Pyramid · −5 steps+ · Wedding cake · Tower on base · Add a step; a tier row | yes |
| Use lever | use, product, ground floor shops (street decides / shops / no shops), mixed split | yes |
| Look lever (316 px card) | 8 sections open at once: Facade (7 families, 40 cards, colourways), Ground floor, Depth, Second material, Corners, Roof and crown, Landmark tower (19), Trim: ~100 buttons | no (a landmark with steps is) |

Findings:

1. Step presets "Tower on base", "Wedding cake", "Pyramid" sit beside forms
   called "Tower on a base", "Setbacks (wedding cake)", "Deco ziggurat". One is
   a fixed form, the other the player's own steps; nothing says which.
2. A landmark changes the shape (it hides the form row) but lives in Look,
   whose note says "nothing here changes the price".
3. The ground floor is in two levers: shops or not in Use (priced), lobby /
   stone / arcade in Look (greyed by the Use choice).
4. Look is the widest picker in the narrowest card, while the stage column
   has empty room under the drawing.
5. Form cards are near-identical side views in a row cut off at the edge; a
   courtyard, an L or an H looks like the plain block from the side.
6. The "5 steps" counter belongs to Pyramid but sits between two other chips;
   the tier row reads "TOP − 3 fl + − back 11 ft + … Remove".
7. The drawing is scaled to the zoning envelope: a 7-floor scheme on a
   37-floor lot is a sliver at the bottom, and the tier label sits on the
   footprint label.
8. The Look note says "switch the stage to 3D model": that toggle is gone.
9. The default is "Auto", "Fits the street", "Shopfronts", "Matches the
   facade" depending on the section.

## 2. Where it ends up

The right-hand card is the deal; the stage column is the design.

- Card levers: Use · Quality · Market study · Contract and loan · Tenant and
  partners · Pro forma (six). Look leaves the card.
- Under the drawing, one **Design** panel with four tabs:
  - **Shape**: the forms grouped (Setbacks · Plan shapes · Sculpted ·
    Landmarks), each card drawn from its own geometry (plan shapes from above),
    wrapping, not scrolling; then **Your own steps**, labelled as yours, with
    its starting points (Even steps ×n, Terraces, Base and tower), Add a step,
    and the picked tier set exactly.
  - **Facade**: the street's choice or a family, then a colourway.
  - **Street and sky**: the ground floor in one place (shops or not, priced,
    then its look) and the roof or crown.
  - **Details**: depth, second material, corners, trim.
- A small **"priced"** mark on every choice that moves cost or floor area;
  the rest says "looks only".
- One word for the default: **"Street's choice"** where the street decides.

## 3. The work, in order

| Row | What | Done when |
|---|---|---|
| D1 | Quick fixes: the stale "switch the stage" note and the price claim; the Pyramid count inside its own control; the defaults named alike. | text check in the bot |
| D2 | The drawing fits the building: scaled to the taller of the scheme and about 1.6× it, the envelope clipped with "zoning allows N floors ↑" where it runs off; the tier label never sits on the footprint label. | a 7-floor scheme on a 37-floor lot fills more than a third of the drawing's height |
| D3 | The Design panel under the drawing with its four tabs; the Look lever leaves the card. | the card has six levers; every Look section is reachable from a tab |
| D4 | One ground floor: the priced shops choice moves from Use into Street and sky, above the base styles. | Use has no ground-floor choice; Street and sky has both |
| D5 | The Shape tab: forms in groups, plan shapes drawn from above (the form's mid-height plan from `formsOn`), landmarks as a group of the gallery; the steps as "Your own steps" with renamed starting points. | no step preset shares a name with a form; a landmark is picked from Shape |
| D6 | "Priced" and "looks only" marks. | every tab says which it is |

Each row: `tsc`, `node tools/playtest.mjs --only studio`, a screenshot.

## 4. Progress

- [x] D1 the stale Look note went with the Look lever; "Street's choice" is
  the one default (`LookPicker.tsx STREETS`); the even-steps count sits on its
  own chip ("5 even steps", − +).
- [x] D2 the drawing is scaled to the scheme (to half again its height, at
  least four floors over it), held while a handle is in the hand, and says
  "zoning goes on to N floors ↑" where the envelope runs off the top. The 3D
  model re-frames when the building changes height by a quarter
  (`SchemeViewer.tsx framedH`): a scheme dragged from 37 floors to 7 had kept
  the tall one's camera.
- [x] D3 the Design panel (`Build.tsx DesignPanel`): Shape, Facade, Street and
  sky, Details; `LookPicker` takes `part` and draws only that part. The card
  has six levers. The shelved shell's desk still draws every part.
- [x] D4 shops or not (`GroundShops`) heads Street and sky's Ground floor;
  the Use lever points there.
- [x] D5 the forms in four groups (Setbacks, Plan shapes, Sculpted,
  Landmarks); plan shapes drawn from above (`RealCity.formsOn` now returns each
  form's plan at six tenths of its height and the footprint); the landmarks
  are picked here, each drawn dry on the lot, greyed with the reason where it
  will not stand; the gallery wraps. Your own steps are headed as yours; the
  starting points are "N even steps", "Street wall, then terraces" and "Slim
  top", none sharing a name with a form.
- [x] D6 every tab opens with "priced" or "looks only" and what that means.
