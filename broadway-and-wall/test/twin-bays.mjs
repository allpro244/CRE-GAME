import assert from "node:assert/strict";
import test from "node:test";
import { PLAYER_FORMS, formsFor, formTiers, floorSpans } from "../src/citygen/forms.mjs";

const footprint = [[0,0], [29,0], [29,15], [0,15]];
const site = { bbl: "123", footprint, lotRing: footprint, klass: "office", year: 2026, hM: 21.3, floors: 6 };

test("Retired shapes stay out of the picker but existing lofts still resolve", () => {
  const keys = PLAYER_FORMS.map(f => f.key);
  for (const key of "loft crest mech taper shifted skislope hourglass turned pedestal".split(" ")) {
    assert.ok(!keys.includes(key));
  }
  assert.ok(keys.includes("twinbays"));
  const [loft] = formsFor({ ...site, savedForm: "loft" });
  assert.deepEqual(loft.tiers, formTiers({ ...site, form: "loft" }));
});

test("Twin bays recess the center and charge the actual floor area in either winding", () => {
  for (const fp of [footprint, [...footprint].reverse()]) {
    const f = formsFor({ ...site, footprint: fp, lotRing: fp }).find(f => f.key === "twinbays");
    const ring = f.tiers[0].ring;
    assert.equal(ring.length, 12);
    assert.ok(ring.every(([x,y]) => x >= 0 && x <= 29 && y >= 0 && y <= 15));
    assert.equal(ring[2][1], ring[7][1]);
    assert.ok(Math.abs(ring[4][1] - ring[2][1]) > 2);
    assert.ok(f.retained < 1 && f.skin > 1);
    const block = floorSpans(fp, [{ring:fp, base:0, top:site.hM}], site.hM, 6);
    floorSpans(fp, f.tiers, site.hM, 6).forEach((s,i) => {
      assert.ok(Math.abs(s.sf / block[i].sf - f.retained) < 1e-8);
    });
  }
});

test("Twin bays accept a custom setback and skip concave sites", () => {
  const shape = { ...site, form: "twinbays" };
  const stack = [{ floors: 4, insetFt: 0 }, { floors: 2, insetFt: 3 }];
  assert.equal(formTiers({ ...shape, stack }).length, 2);
  assert.equal(formTiers({ ...shape, footprint: [[0,0],[29,0],[12,5],[29,15],[0,15]] }), null);
});
