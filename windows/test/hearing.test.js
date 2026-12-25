import test from "node:test";
import assert from "node:assert/strict";
import { isForeign } from "../hearing.mjs";

test("Italian or French in another alphabet is not taken for speech that was understood", () => {
  assert.ok(isForeign("документу", "it"));
  assert.ok(isForeign("un документ", "fr"));
  assert.ok(!isForeign("Perché no? È già l'una, 18 €.", "it"));
  assert.ok(!isForeign("Où est l’œuvre, s'il te plaît ?", "fr"));
  assert.ok(!isForeign("我吃了面条", "zh"));
});
