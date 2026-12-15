// Run with node --experimental-strip-types --test scripts/harbor.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { currentAt, levelAt } from "../lib/water/noaa.ts";
import { fetchForWind } from "../lib/water/conditions.ts";

const time = Date.parse("2026-12-15T16:05:00Z");
const before = { Time: "2026-12-15 16:00", Direction: 350, Speed: "100.0" };
const after = { Time: "2026-12-15 16:10", Direction: 10, Speed: "100.0" };

test("metric current predictions cross north in m/s", () => {
  const { east, north } = currentAt([before, after], time);
  assert.ok(Math.abs(east) < 1e-8);
  assert.ok(Math.abs(north - Math.cos(Math.PI / 18)) < 1e-8);
});

test("a reversal passes through slack water", () => {
  const { east, north } = currentAt([before, { ...after, Direction: 170 }], time);
  assert.ok(Math.hypot(east, north) < 1e-8);
});

test("skip missing, stale and unbracketed station data", () => {
  assert.equal(currentAt([before], time), undefined);
  assert.equal(currentAt([after], time), undefined);
  assert.equal(currentAt([before, { ...after, Speed: "" }], time), undefined);
  assert.equal(currentAt([before, { ...after, Time: "2026-12-15 18:00" }], time), undefined);
  assert.equal(levelAt({ t: before.Time, v: "-0.423" }, time), -0.423);
  assert.equal(levelAt({ t: before.Time, v: "" }, time), undefined);
  assert.equal(levelAt({ t: before.Time, v: "0" }, time + 3600000), undefined);
});

test("fetch wraps and distinguishes onshore from sheltered winds", () => {
  assert.equal(fetchForWind(-5), fetchForWind(355));
  assert.equal(fetchForWind(360), fetchForWind(0));
  assert.ok(fetchForWind(250) > 3000);
  assert.ok(fetchForWind(90) < 50);
  assert.ok(fetchForWind(245) < fetchForWind(250));
});
