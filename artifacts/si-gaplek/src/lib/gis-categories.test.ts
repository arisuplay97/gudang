import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { CATEGORY_CONFIG, getAccessoryCategory, groupByLocation, markerColor, markerUnits } from "./gis-categories.ts";

function fieldApp() {
  const html = readFileSync(new URL("../../public/app-cabang/index.html", import.meta.url), "utf8");
  const script = html.split("<script>").at(-1)!.split("</script>")[0];
  const elements = new Map<string, { replaceChildren(): void }>();
  const context = createContext({
    document: {
      addEventListener() {},
      getElementById(id: string) {
        if (!elements.has(id)) elements.set(id, { replaceChildren() {} });
        return elements.get(id);
      },
    },
    window: { addEventListener() {} },
    matchMedia: () => ({ addEventListener() {} }),
    navigator: { onLine: true },
  });
  runInContext(script.replace(/\bboot\(\);\s*$/, ""), context);
  return (source: string) => runInContext(source, context);
}

test("unit badges count installations, not evidence rows", () => {
  const groups = groupByLocation([
    { coordinates: [116.27, -8.71], quantity: 2 }, { coordinates: [116.27, -8.71], quantity: 1 },
    { coordinates: [116.27, -8.7100001], quantity: 1 },
  ], p => p.coordinates);
  assert.deepEqual(groups.map(markerUnits), [3, 1]);
  assert.equal(markerUnits([{ quantity: 2 }]), 2);
  assert.equal(markerUnits([{ quantity: 2 }, { quantity: 1 }]), 3);
  assert.equal(markerUnits([{ quantity: 0 }, { quantity: NaN }, { quantity: -1 }]), 0);
  assert.equal(markerColor(["pipa", "pipa"]), CATEGORY_CONFIG.pipa.color);
  assert.equal(markerColor(["valve", "pipa"]), markerColor(["pipa", "valve", "valve"]));
});

test("field and desktop maps use identical categories and colors", () => {
  const app = fieldApp();
  const { categoryOf, mapTypes } = app("({ categoryOf, mapTypes })");
  for (const [name, category, expected] of [
    ["Gate Valve", "Aksesoris", "valve"],
    ["Kran", "Pipa", "valve"],
    ["Pipa HDPE", "Pipa & Fitting", "pipa"],
    ["Elbow PVC", "Pipa & Fitting", "fitting"],
    ["Meter Air", "Alat Ukur", "meter"],
    ["Kabel", null, "other"],
  ] as const) {
    assert.equal(getAccessoryCategory(category, name), expected);
    assert.equal(categoryOf(name, category), expected);
    assert.equal(mapTypes[expected][1], CATEGORY_CONFIG[expected].color);
  }
});

test("field map keeps both categories at one GPS and clears removed points", async () => {
  const app = fieldApp();
  const load = app(`features => {
    me = { role: "CABANG", branchId: 4 };
    api = async () => ({ features });
    render = () => {};
    return loadGis();
  }`);
  const feature = (evidenceUuid: string, itemName: string, quantity: number, lat: number, branchId = 4) => ({
    geometry: { coordinates: [116.27, lat] },
    properties: { evidenceUuid, branchId, quantity, itemName, status: evidenceUuid === "A" ? "PENDING" : "TERVERIFIKASI" },
  });
  const a = feature("A", "Gate Valve", 2, -8.71);
  const b = feature("B", "Pipa PVC", 1, -8.72);
  const same = feature("C", "Pipa HDPE", 1, -8.71);
  const markers = () => Array.from<string>(app("[...mapGroups.values()].map(points => mapMarker(points))"));
  await load([a, b, feature("invalid", "Valve", 4, 110), feature("other", "Pipa", 2, -8.7, 5), feature("return", "Pipa", 0, -8.7)]);
  const split = markers();
  assert.equal(split.length, 2);
  assert.match(split[0], /pending.*map-count">2</);
  assert.doesNotMatch(split[1], /pending|map-count/);
  await load([a, same]);
  const grouped = markers();
  assert.equal(grouped.length, 1);
  assert.ok(grouped[0].includes(markerColor(["valve", "pipa"])));
  assert.match(grouped[0], /map-count">3</);
  await load([]);
  await app("initMap()");
  assert.deepEqual(markers(), []);
  assert.equal(app("$('map').hidden"), true);
  assert.match(app("$('map-message').textContent"), /Belum ada titik/);
});
