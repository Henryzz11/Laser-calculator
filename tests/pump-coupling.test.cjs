const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const context = vm.createContext({});
const read = name => readFileSync(join(__dirname, "..", name), "utf8");
vm.runInContext(read("lp-cutoffs.js"), context);
const app = read("app.js");
vm.runInContext(app.slice(0, app.lastIndexOf("\nbindEvents();")), context);
const solve = changes => context.pumpCoupling({
  wave: 976, core: 200, na: 0.22, f1: 11, f2: 11, spacing: 22, a1: 25.4, a2: 25.4, clad: 250, accept: 0.46,
  ...changes,
});
const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-9, `${value} ≠ ${expected}`);

test("1:1 relay preserves diameter and NA, with finite source footprints", () => {
  const r = solve();
  near(r.beam, 4.84);
  near(r.divergence, 18.1818181818);
  near(r.spot, 200);
  near(r.focusNA, 0.22);
  near(r.need1, 5.04);
  near(r.need2, 5.04);
  near(r.efficiency, 1);
  assert.ok(r.feasible && r.sizeOK && r.naOK && r.lens1OK && r.lens2OK);
});

test("inverse limits work without f2 and agree with forward checks on both sides", () => {
  const r = solve({ f2: null });
  near(r.minF, 5.3720930232558);
  assert.equal(r.efficiency, undefined);
  near(r.maxF, 13.75);
  near(solve({ f2: r.minF }).focusNA, 0.46);
  near(solve({ f2: r.maxF }).spot, 250);
  assert.ok(solve({ f2: r.minF }).naOK && solve({ f2: r.maxF }).sizeOK);
  assert.equal(solve({ f2: 5 }).naOK, false);
  assert.equal(solve({ f2: 15 }).sizeOK, false);
});

test("pump formulas convert µm and W to MW/(cm² sr) and kW/cm²", () => {
  const p = { core: 200, na: 0.22, clad: 250 };
  const power = context.pumpPowerMetrics(100, p, solve());
  near(power.brightness, 2.09341288517);
  near(power.coupled, 100);
  near(power.irradiance, 318.309886184);

  const clipped = context.pumpPowerMetrics(100, { ...p, clad: 100 }, solve({ clad: 100, accept: 0.11 }));
  near(clipped.brightness, power.brightness);
  near(clipped.coupled, 6.25);
  near(clipped.irradiance, 79.577471546);

  const overfilled = context.pumpPowerMetrics(100, p, solve({ f2: 15 }));
  near(overfilled.coupled, 100 * (13.75 / 15) ** 2);
  near(overfilled.irradiance, power.irradiance * (11 / 15) ** 2);
});

test("source brightness is independent of the relay and needs a valid power", () => {
  const p = { core: 200, na: 0.22, clad: 250 };
  for (const power of [NaN, -1]) {
    assert.deepEqual(Object.keys(context.pumpPowerMetrics(power, p, solve())), []);
  }
  for (const r of [null, solve({ f2: null })]) {
    const result = context.pumpPowerMetrics(100, p, r);
    near(result.brightness, 2.09341288517);
    assert.equal(result.coupled, undefined);
    assert.equal(result.irradiance, undefined);
  }
  near(context.pumpPowerMetrics(0, p, solve()).coupled, 0);
});

test("a smaller cladding can leave one possible focal length or none", () => {
  const exact = solve({ clad: 100, accept: 0.44, f2: 5.5, spacing: 16.5 });
  assert.ok(exact.feasible && exact.naOK && exact.sizeOK);
  near(exact.minF, exact.maxF);
  assert.equal(solve({ clad: 100, accept: 0.43 }).feasible, false);
});

test("each clear aperture can rule out full throughput independently", () => {
  assert.equal(solve({ a1: 5 }).feasible, false);
  assert.equal(solve({ a2: 4.9 }).feasible, false);
  const limited = solve({ a2: 5 });
  assert.ok(!limited.feasible && !limited.lens2OK);
  assert.ok(solve({ a1: 5.04, a2: 5.04, f2: 8.8 }).feasible);
  assert.equal(solve({ a2: 5, f2: 8.8 }).lens2OK, false);
});

test("uniform core and angular disks give the expected accepted power at L = f1 + f2", () => {
  near(solve({ clad: 100 }).efficiency, 0.25);
  near(solve({ accept: 0.11 }).efficiency, 0.25);
  near(solve({ clad: 100, accept: 0.11 }).efficiency, 0.0625);
  near(solve({ f2: 15 }).efficiency, (13.75 / 15) ** 2);
});

test("overlapping stops reject each ray only once", () => {
  // At L = f1, L2 passes the central half-radius cone, entirely inside the NA stop.
  near(solve({ spacing: 11, a2: 2.42, accept: 0.15 }).efficiency, 0.25);
  near(solve({ a1: 2.42, accept: 0.15 }).efficiency, 0.25);
});

test("spacing changes the accepted power even without lens clipping", () => {
  const r = solve({ spacing: 300, accept: 0.22 });
  assert.ok(r.lens1OK && r.lens2OK);
  near(r.spot, 200);
  assert.ok(r.efficiency < solve({ spacing: 100, accept: 0.22 }).efficiency);
  assert.ok(r.efficiency > 0 && r.efficiency < 1);
  // At an offset of one angular disk radius, integrate the overlap of equal disks.
  const spacing = 22 + 11 * 11 * 0.22 / 0.1;
  const expected = 1 - 3 * Math.sqrt(3) / (4 * Math.PI);
  assert.ok(Math.abs(solve({ spacing, accept: 0.22 }).efficiency - expected) < 0.0001);
});

test("fixed spacing agrees with tracing the extreme rays through both lenses", () => {
  for (const spacing of [5, 11, 19, 100, 500]) {
    const r = solve({ spacing, f2: 8 });
    const heights = [], angles = [];
    for (const y of [-0.1, 0.1]) {
      for (const u of [-0.22, 0.22]) {
        const atL1 = y + 11 * u;
        const slope = u - atL1 / 11;
        const atL2 = atL1 + slope * spacing;
        const launch = slope - atL2 / 8;
        heights.push(atL2);
        angles.push(Math.abs(launch));
        near(Math.abs(atL2 + 8 * launch) * 2000, r.spot);
      }
    }
    near(r.need2, Math.max(...heights) - Math.min(...heights));
    near(r.focusNA, Math.max(...angles));
  }
});

test("fixed spacing changes the inverse NA limit even without a selected lens", () => {
  const r = solve({ spacing: 100, f2: null });
  near(r.minF, 6.88372093023);
  near(r.maxF, 13.75);
  assert.ok(solve({ spacing: 100, f2: r.minF }).naOK);
  assert.equal(solve({ spacing: 100, f2: 6.88 }).naOK, false);
  assert.equal(solve({ spacing: 100, a2: 6, f2: null }).feasible, false);
  assert.equal(solve({ spacing: 100, a2: 6, f2: 7 }).lens2OK, false);
  assert.ok(solve({ spacing: 11, a2: 4.84, f2: 11 }).feasible);
});

test("a narrow acceptance can bound both sides of the NA interval", () => {
  const p = { core: 1000, na: 0.02, f1: 10, spacing: 30, accept: 0.02, clad: 4000 };
  const r = solve(p);
  near(r.minF, 1.2 / 0.07);
  near(r.maxF, 0.8 / 0.03);
  assert.equal(solve({ ...p, f2: 27 }).naOK, false);
  assert.equal(solve({ ...p, spacing: 11, accept: 0.05 }).feasible, false);
});

test("rejects invalid dimensions or NAs in air", () => {
  for (const input of [{ na: 0 }, { accept: 1.1 }, { f2: 0 }, { f1: -1 }, { core: NaN }, { wave: 0 },
    { spacing: -1 }, { spacing: 0 }, { spacing: null }, { spacing: undefined }]) {
    assert.equal(solve(input), null);
  }
});

const capDefaults = {
  wave: 976, core: 200, na: 0.22, f1: 30, f2: 50, spacing: 22, a1: 25.4, a2: 25.4, clad: 250, accept: 0.46,
  cap: { length: 6, depth: 6, diameter: 400, polish: 12, tilt: null, transmission: null },
};
const withCap = (settings = {}, changes = {}) =>
  context.pumpCoupling({ ...capDefaults, ...changes, cap: { ...capDefaults.cap, ...settings } });
function checkBudget(result) {
  near(result.efficiency, result.trace.direct + result.trace.reflected);
  const shares = [result.efficiency, ...Object.values(result.trace.losses)];
  assert.ok(shares.every(x => x >= 0 && x <= 1 + 1e-12));
  near(shares.reduce((a, b) => a + b), 1);
}

test("12° polish uses wavelength-dependent Snell compensation and centered chief ray", () => {
  const g = context.pumpCapGeometry(capDefaults);
  near(g.n, 1.4507239504982627);
  near(context.radToDeg(g.required), 5.55507848878);
  const ray = context.tracePumpRay(capDefaults, g, 50, 0, 0, 0, 0);
  near(ray.sx, 0);
  near(ray.na, 0);
  near(ray.T, 0.96603322307);
  assert.notEqual(withCap({}, { wave: 1035, f2: null }).cap.required, g.required);
});

test("entrance focus uses the full glass path and recovers TIR power within the octagon", () => {
  const p = { clad: 400, octagonal: true };
  const face = withCap({ depth: 0 }, p);
  const t = face.trace;
  checkBudget(face);
  near(t.gap, capDefaults.f2);
  near(t.footprint, 357.33494612817714);
  near(t.losses.face, 0);
  near(t.geometric, 1);
  near(t.faceLoss, t.losses.reflection);
  near(t.faceLoss, 1 - face.efficiency);
  assert.equal(context.pumpPercent(t.faceLoss), "3.4%");
  assert.equal(context.pumpPercent(t.direct), "13.4%");
  assert.equal(context.pumpPercent(t.reflected), "83.2%");
  assert.equal(context.pumpPercent(face.efficiency), "96.6%");
  assert.ok(face.capRange.minF < 50 && face.capRange.maxF > 50);
  const flat = withCap({ depth: 0, polish: 0 }, p);
  near(flat.trace.footprint, capDefaults.core * capDefaults.f2 / capDefaults.f1);
  const noTIR = withCap({ depth: 0, wallIndex: 1.5 }, p);
  checkBudget(noTIR);
  near(noTIR.efficiency, t.direct);
  near(noTIR.trace.losses.wall, t.reflected);
});

test("default entrance focus at 50 cm spacing accepts both tilts with only bare-face Fresnel loss", () => {
  for (const tilt of [null, 0]) {
    const r = withCap({ depth: undefined, tilt }, { spacing: 500, clad: 400, octagonal: true });
    checkBudget(r);
    near(r.need2, 16 + 1 / 3);
    near(r.cap.depth, 0);
    near(r.trace.gap, 50);
    near(r.trace.geometric, 1);
    near(r.efficiency, 1 - r.trace.faceLoss);
    assert.ok(r.trace.maxNA < 0.46);
    assert.equal((100 * r.efficiency).toFixed(3), tilt === null ? "96.597" : "96.612");
  }
});

test("focus depth interpolates the L2 gap and preserves Fresnel normalization", () => {
  const p = { clad: 400, octagonal: true };
  const splice = withCap({ depth: 6 }, p);
  const mid = withCap({ depth: 3 }, p);
  checkBudget(mid);
  near(splice.trace.gap, 50 - splice.cap.advance);
  near(mid.trace.gap, (50 + splice.trace.gap) / 2);
  near(mid.cap.length, 6);
  assert.equal(context.pumpPercent(mid.efficiency), "47.8%");
  assert.equal(context.pumpPercent(splice.trace.faceLoss), "3.4%");
  assert.equal(context.pumpPercent(splice.trace.losses.reflection), "0.5%");
  near(splice.trace.faceLoss * (1 - splice.trace.losses.face), splice.trace.losses.reflection);
  const coated = withCap({ depth: 0, transmission: 99.5 }, p);
  checkBudget(coated);
  near(coated.efficiency, 0.995);
  near(coated.trace.faceLoss, 0.005);
  for (const depth of [-0.01, 6.01, NaN]) assert.equal(withCap({ depth }, p), null);
});

test("uncompensated chief ray reflects once and returns near the axis", () => {
  const g = context.pumpCapGeometry({ ...capDefaults, cap: { ...capDefaults.cap, tilt: 0 } });
  const ray = context.tracePumpRay(capDefaults, g, 50, 0, 0, 0, 0, true);
  assert.equal(ray.bounces, 1);
  near(ray.hits[0][0], -g.radius);
  near(ray.hits[0][1], 6 * g.radius / 0.3943372924);
  near(ray.sx, 0.3943372924 - 2 * g.radius);
  assert.equal(ray.stop, undefined);
  const r = withCap({ tilt: 0 }, { accept: 0.06 });
  checkBudget(r);
  near(r.trace.chief.sx, ray.sx);
  near(r.trace.direct, 0);
  near(r.trace.losses.wall, 0);
  assert.ok(r.trace.reflected > 0 && r.trace.losses.clad > 0 && r.trace.losses.na > 0);
});

test("skew ray closes an equilateral orbit after three wall reflections", () => {
  const dx = 0.2, dz = Math.sqrt(1 - dx**2), radius = 0.2;
  const chord = Math.sqrt(3) * radius / dx;
  const g = { radius, n: 1.45, wallIndex: 1, length: 3 * chord * dz };
  const ray = { fx: 0, fz: 0 };
  context.propagatePumpCap(ray, g, radius / 2, dx, 0, dz, true);
  assert.equal(ray.bounces, 3);
  assert.equal(ray.hits.length, 3);
  near(ray.hits[1][1], 1.5 * chord * dz);
  near(ray.sx, 0);
  near(ray.sy, radius / 2);
  near(ray.na, g.n * dx);
});

test("the local incidence angle determines TIR and an index-matched wall loses intercepted rays", () => {
  const dx = 0.2, dz = Math.sqrt(1 - dx**2);
  for (const delta of [-1e-6, 1e-6]) {
    const g = { radius: 0.2, n: 1.45, wallIndex: 1.45 * dz + delta, length: 2 };
    const ray = { fx: 0, fz: 0 };
    context.propagatePumpCap(ray, g, 0, dx, 0, dz, true);
    assert.equal(ray.stop, delta > 0 ? "wall" : undefined);
    assert.equal(ray.bounces, delta > 0 ? 0 : 1);
  }
  const lost = withCap({ tilt: 0, wallIndex: 1.5 });
  checkBudget(lost);
  near(lost.efficiency, 0);
  assert.ok(lost.trace.losses.wall > 0.13);
  assert.equal(lost.trace.chief.sx, undefined);
  assert.equal(lost.trace.maxNA, null);
});

test("direct and reflected power share the face transmission and retain entrance misses", () => {
  const params = { clad: 400, octagonal: true, f2: 75 };
  const r = withCap({}, params);
  checkBudget(r);
  assert.equal(context.pumpPercent(r.trace.direct), "18.6%");
  assert.equal(context.pumpPercent(r.trace.reflected), "9.9%");
  assert.equal(context.pumpPercent(r.efficiency), "28.5%");
  const absorbing = withCap({ wallIndex: 1.5 }, params);
  checkBudget(absorbing);
  near(r.trace.direct, absorbing.efficiency);
  near(r.trace.reflected, absorbing.trace.losses.wall);
  near(r.trace.losses.face, absorbing.trace.losses.face);
  for (const transmission of [0, 95]) {
    const coated = withCap({ transmission }, params);
    checkBudget(coated);
    near(coated.efficiency, coated.trace.geometric * transmission / 100);
    near(context.pumpPowerMetrics(100, { ...capDefaults, ...params }, coated).coupled, 100 * coated.efficiency);
  }
});

test("normal face reproduces t/n, Fresnel loss and the vector Snell invariant", () => {
  const r = withCap({ polish: 0, diameter: 2000 }, { clad: 400 });
  const g = r.cap;
  near(g.required, 0);
  near(r.trace.gap, 50 - 6 / g.n);
  const axial = context.tracePumpRay(capDefaults, g, 50, 0, 0, 0, 0);
  near(axial.T, 1 - ((g.n - 1) / (g.n + 1)) ** 2);
  const skew = context.tracePumpRay(capDefaults, g, 50, 0, 0, 0.12, -0.16);
  near(skew.na, Math.sin(Math.atan(30 * 0.2 / 50)));
  near(Math.hypot(skew.fx, 30 * 0.16 * g.advance / 50), 30 * 0.2 * g.advance / 50);
  checkBudget(r);
});

test("circular 250 µm cladding counts each rejected ray once and passes total efficiency to power", () => {
  const r = withCap();
  checkBudget(r);
  assert.equal(r.capRange, null);
  assert.ok(Math.abs(r.efficiency - 0.07308) < 0.001);
  assert.ok(r.trace.losses.face > 0.86 && r.trace.losses.clad > 0.05);
  near(r.trace.footprint, 1461.448669762504);
  const power = context.pumpPowerMetrics(100, capDefaults, r);
  near(power.coupled, 100 * r.efficiency);
  near(power.irradiance, power.coupled / (Math.PI * 0.0125 ** 2) / 1000);
  const wide = withCap({ diameter: 1500 });
  checkBudget(wide);
  near(wide.trace.losses.face, 0);
  assert.ok(wide.efficiency > 0.52 && wide.efficiency < 0.54);
});

test("coating transmission replaces Fresnel and the inverse range uses endcap geometry", () => {
  const cap = { diameter: 2000, transmission: 95 };
  const r = withCap(cap, { clad: 400, f2: 40 });
  checkBudget(r);
  near(r.efficiency, 0.95);
  near(r.trace.geometric, 1);
  near(r.trace.losses.reflection, 0.05);
  assert.ok(r.capRange.minF < 40 && r.capRange.maxF > 40);
  const inverse = withCap(cap, { clad: 400, f2: null });
  near(inverse.capRange.minF, r.capRange.minF);
  near(inverse.capRange.maxF, r.capRange.maxF);
  assert.equal(inverse.efficiency, undefined);
  const restricted = withCap(cap, { f2: 40, clad: 400, a1: 9, accept: 0.06 });
  checkBudget(restricted);
  assert.ok(restricted.trace.losses.lenses > 0 && restricted.trace.losses.na > 0);
});

test("invalid endcap, impossible focus and disabled endcap are separate cases", () => {
  for (const changes of [{ length: 0 }, { diameter: 0 }, { polish: 50 }, { polish: -2 },
    { diameter: 10000, length: 0.01 }, { tilt: 90 }, { wallIndex: 0.9 }, { transmission: 102 }, { transmission: -1 }]) {
    assert.equal(withCap(changes), null);
  }
  assert.equal(withCap({}, { wave: 100 }), null);
  const close = withCap({}, { f2: 2 });
  assert.ok(close.tooClose);
  assert.equal(close.efficiency, undefined);
  const bare = context.pumpCoupling({ ...capDefaults, cap: null });
  near(bare.efficiency, (250 * 30 / (200 * 50)) ** 2);
});

test("400 µm flat-to-flat octagon accepts corners and rejects rays past each flat", () => {
  const p = { ...capDefaults, octagonal: true, clad: 400 };
  const inside = (x, y) => context.inPumpCladding(p, x, y);
  assert.ok(inside(0.2, 0));
  assert.ok(inside(-0.2, 0.08));
  assert.ok(!inside(0.201, 0));
  assert.ok(!inside(0, -0.201));
  assert.ok(!inside(-0.15, 0.15));
  assert.ok(!context.inPumpCladding({ ...p, octagonal: false }, -0.2, 0.08));
});

test("round endcap limits direct rays before the 400 µm octagonal cladding", () => {
  const params = { clad: 400, octagonal: true };
  const r = withCap({}, params);
  checkBudget(r);
  near(r.trace.reflected, 0);
  near(r.trace.losses.wall, 0);
  assert.equal(context.pumpPercent(r.trace.losses.face), "86.2%");
  near(r.trace.losses.clad, 0);
  near(r.efficiency, withCap({}, { clad: 400 }).efficiency);
  assert.ok(r.efficiency > 0.13 && r.efficiency < 0.14);
  const power = context.pumpPowerMetrics(100, { ...capDefaults, ...params }, r);
  near(power.irradiance, power.coupled / (2 * (Math.SQRT2 - 1) * 0.04 ** 2) / 1000);
  const wide = { diameter: 2000 };
  assert.ok(withCap(wide, { ...params, f2: 68 }).efficiency > withCap(wide, { clad: 400, f2: 68 }).efficiency);
});

test("without endcap the overlap uses all eight flats and the full-capture bound uses the inradius", () => {
  const p = { clad: 400, octagonal: true, core: 500, na: 0.22 };
  const r = solve(p);
  const fill = 2 * Math.tan(Math.PI / 8) * 400 ** 2 / (Math.PI * 250 ** 2);
  near(r.efficiency, fill);
  near(r.maxF, 8.8);
  near(context.pumpPowerMetrics(100, p, r).irradiance, 0.1 / (Math.PI * 0.025 ** 2));
  near(solve({ ...p, core: 400 }).efficiency, 1);
  const partial = solve({ ...p, core: 420 });
  assert.ok(partial.efficiency > (400 / 420) ** 2 && partial.efficiency < 1);
  near(solve({ ...p, core: 420, accept: 0.11 }).efficiency, partial.efficiency / 4);
});
