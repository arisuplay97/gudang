import assert from "node:assert/strict";
import test from "node:test";
import { evidenceLocation } from "./evidence-location.ts";

test("pin and directions use the selected evidence's latitude and longitude without rounding", () => {
  for (const [lat, lng] of [[-8.7123456, 116.2012345], [-8.65, 116.32], [0, 116], [20, 0]]) {
    const location = evidenceLocation(String(lat), lng)!;
    assert.deepEqual(location.center, [lat, lng]);
    const pin = new URL(location.pin);
    const directions = new URL(location.directions);
    assert.equal(pin.searchParams.get("query"), `${lat},${lng}`);
    assert.equal(directions.origin + directions.pathname, "https://www.google.com/maps/dir/");
    assert.equal(directions.searchParams.get("api"), "1");
    assert.equal(directions.searchParams.get("destination"), `${lat},${lng}`);
    assert.equal(directions.searchParams.has("origin"), false);
  }
});

test("missing or impossible coordinates never route to a fallback location", () => {
  for (const value of [undefined, null, NaN, "", " ", "1x", Infinity, "0x10", 181, -181]) {
    assert.equal(evidenceLocation(value, 116), null);
    assert.equal(evidenceLocation(-8, value), null);
  }
  assert.equal(evidenceLocation("0.000", 0), null);
  assert.equal(evidenceLocation(91, 115), null);
  assert.equal(evidenceLocation(116, -8), null);
});
