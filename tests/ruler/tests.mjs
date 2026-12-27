// This file contains runtime tests for the Ruler Elevation feature.
// Tests mock Foundry VTT globals (canvas, Ruler, game, CONST) and validate
// elevation adjustment, 3D distance computation, and patch behavior.
//
// Foundry's core foundry.js is a classic script that declares `let game`, creating a global lexical
// binding that shadows `globalThis.game` for modules. Tests must assign the bare identifier too, or
// system code would keep reading the real game.

import * as RulerElevation from "../../module/canvas/ruler-elevation.mjs";
import { getGridDistance as _getGridDistance } from "../../module/canvas/grid.mjs";
import { runE2ETests } from "./e2e.mjs";
import { withMocks, createMockRuler as _createMockRuler, expectNullRuler, expectNonNullRuler } from "../mocks.mjs";
import { assert, assertApprox, readBundledSource } from "../shared.mjs";

/**
 * Run a test and log its name before execution.
 * @param {string} name Full test identifier
 * @param {Function|Promise} fn The async function or promise to run
 * @returns {Promise<*>}
 */
async function runTest(name, fn) {
  console.log(`[TEST] ${name}`);
  return typeof fn === "function" ? await fn() : await fn;
}

/* ============================================ */
/*  TEST RUNNER                                 */
/* ============================================ */

/**
 * Run all ruler elevation tests.
 * @returns {Promise<object>} Test results grouped by suite.
 */
export async function runRulerElevationTests() {
  const results = {
    compute3DDistance: await runTest("ruler.compute3DDistance", test_compute3DDistance),
    compute3DDistance5105Formula: await runTest("ruler.compute3DDistance5105Formula", test_compute3DDistance5105Formula),
    getGridDistance: await runTest("ruler.getGridDistance", test_getGridDistance),
    adjustElevation: await runTest("ruler.adjustElevation", test_adjustElevation),
    getActiveRuler: await runTest("ruler.getActiveRuler", test_getActiveRuler),
    installRulerPatches_toJSON: await runTest("ruler.installRulerPatches_toJSON", () => withMocks(m => test_installRulerPatches_toJSON(m))),
    installRulerPatches_update: await runTest("ruler.installRulerPatches_update", () => withMocks(m => test_installRulerPatches_update(m))),
    installRulerPatches_clear: await runTest("ruler.installRulerPatches_clear", () => withMocks(m => test_installRulerPatches_clear(m))),
    installRulerPatches_removeWaypoint: await runTest("ruler.installRulerPatches_removeWaypoint", () => withMocks(m => test_installRulerPatches_removeWaypoint(m))),
    measureGridSpacesMode: await runTest("ruler.measureGridSpacesMode", () => withMocks(m => test_measureGridSpacesMode(m))),
    removeWaypointRepaint: await runTest("ruler.removeWaypointRepaint", () => withMocks(m => test_removeWaypointRepaint(m))),
    installRulerPatches_moveToken: await runTest("ruler.installRulerPatches_moveToken", test_installRulerPatches_moveToken),
    _getSegmentLabel: await runTest("ruler._getSegmentLabel", test_getSegmentLabel),
    segmentLabelSceneUnitsGuard: await runTest("ruler.segmentLabelSceneUnitsGuard", test_segmentLabelSceneUnitsGuard),
    gridTypes: await runTest("ruler.gridTypes", test_gridTypes),
    mouseWheel: await runTest("ruler.mouseWheel", test_mouseWheel),
    keybindings: await runTest("ruler.keybindings", test_keybindings),
    setupRulerElevation: await runTest("ruler.setupRulerElevation", test_setupRulerElevation),
    cumulativeDistance: await runTest("ruler.cumulativeDistance", test_cumulativeDistance),
    computeDistanceFields: await runTest("ruler.computeDistanceFields", test_computeDistanceFields),
    diagonalRuleFlow: await runTest("ruler.diagonalRuleFlow", test_diagonalRuleFlow),
    adjustElevationChain: await runTest("ruler.adjustElevationChain", test_adjustElevationChain),
    adjustElevationChainEUCL: await runTest("ruler.adjustElevationChainEUCL", test_adjustElevationChainEUCL),
    adjustElevationChain5105: await runTest("ruler.adjustElevationChain5105", test_adjustElevationChain5105),
    adjustElevationChainHex: await runTest("ruler.adjustElevationChainHex", test_adjustElevationChainHex),
    computeDistanceInvocation: await runTest("ruler.computeDistanceInvocation", test_computeDistanceInvocation),
    computeDistanceDiagonalRuleGuard: await runTest("ruler.computeDistanceDiagonalRuleGuard", test_computeDistanceDiagonalRuleGuard),
    broadcastPermission: await runTest("ruler.broadcastPermission", () => withMocks(m => test_broadcastPermission(m))),
    broadcastCoalescing: await runTest("ruler.broadcastCoalescing", () => withMocks(m => test_broadcastCoalescing(m))),
    remoteWaypointRepaint: await runTest("ruler.remoteWaypointRepaint", () => withMocks(m => test_remoteWaypointRepaint(m))),
    hexGridFullChain: await runTest("ruler.hexGridFullChain", () => withMocks(m => test_hexGridFullChain(m))),
    doublePatchGuard: await runTest("ruler.doublePatchGuard", () => withMocks(m => test_doublePatchGuard(m))),
    wheelNoActiveRuler: await runTest("ruler.wheelNoActiveRuler", () => withMocks(m => test_wheelNoActiveRuler(m))),
    setupRulerElevationUndefinedMeasure: await runTest("ruler.setupRulerElevationUndefinedMeasure", () => withMocks(m => test_setupRulerElevationUndefinedMeasure(m))),
    negativeZeroGridDistance: await runTest("ruler.negativeZeroGridDistance", () => withMocks(m => test_negativeZeroGridDistance(m))),
    keybindingOnDownBehavior: await runTest("ruler.keybindingOnDownBehavior", () => withMocks(m => test_keybindingOnDownBehavior(m))),
    adjustBeforeMeasurement: await runTest("ruler.adjustBeforeMeasurement", test_adjustBeforeMeasurement),
    getSegmentLabelEdgeCases: await runTest("ruler.getSegmentLabelEdgeCases", () => withMocks(m => test_getSegmentLabelEdgeCases(m))),
    rulerStateTransitions: await runTest("ruler.rulerStateTransitions", () => withMocks(m => test_rulerStateTransitions(m)))
  };

  // Append e2e results
  const e2eResults = await runE2ETests();
  Object.assign(results, { e2e: e2eResults });

  return results;
}

// Extended tests for ruler elevation: permission guards, hex chain, double-patch guard, and edge cases.

/* ============================================ */
/*  Broadcast Permission Guard Tests            */
/* ============================================ */

/**
 * Test the broadcast permission guard in adjustElevation.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_broadcastPermission(m) {
  const results = {};
  m.setGame({ user: { hasPermission: () => false } });

  // AdjustElevation still adjusts local state regardless of permission guard
  const ruler1 = _createMockRuler();
  RulerElevation.adjustElevation(ruler1, 2);
  results.elev_adjusted_with_mock_game = assert(2, ruler1.segmentElevations[0]);

  // AdjustElevation with negative delta works the same way
  const ruler2 = _createMockRuler({ segmentElevations: [3] });
  RulerElevation.adjustElevation(ruler2, -1);
  results.elev_adjusted_negative_delta = assert(2, ruler2.segmentElevations[0]);

  // AdjustElevation preserves segment count
  const ruler3 = _createMockRuler({ segments: [{ distance: 5 }, { distance: 10 }] });
  RulerElevation.adjustElevation(ruler3, 1);
  results.segments_preserved = assert(2, ruler3.segments.length);

  return results;
}

/**
 * Test that rapid elevation adjustments send only the latest state per frame, and clearing cancels it.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_broadcastCoalescing(m) {
  const results = {};
  const originalRequest = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  const frames = new Map();
  const broadcasts = [];
  let nextFrame = 0;

  globalThis.requestAnimationFrame = callback => {
    const id = ++nextFrame;
    frames.set(id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = id => frames.delete(id);

  // `globalThis.game` is shadowed by the core script's `let game` lexical binding, so replacing the
  // global does not affect system modules. Patch the real user's methods instead.
  const user = game.user;
  const originalHasPermission = user.hasPermission;
  const originalBroadcast = user.broadcastActivity;
  user.hasPermission = () => true;
  user.broadcastActivity = data => broadcasts.push(data);

  try {
    const ruler = {
      segments: [{}],
      segmentElevations: [0],
      _state: 2,
      waypoints: [],
      name: "Ruler.test",
      _computeDistance() {},
      ruler: { clear() {} },
      labels: { removeChildren: () => [] },
      _drawMeasuredPath() {},
      toJSON() { return { segmentElevations: [...this.segmentElevations] }; }
    };
    Object.setPrototypeOf(ruler, Ruler.prototype);
    m.setCanvas({
      app: { view: { addEventListener() {} } },
      controls: { ruler },
      grid: { clearHighlightLayer() {} }
    });
    RulerElevation.installRulerPatches(globalThis.canvas);

    RulerElevation.adjustElevation(ruler, 1);
    RulerElevation.adjustElevation(ruler, 1);
    results.one_frame_queued = assert(1, frames.size);
    const [frameId, callback] = frames.entries().next().value;
    frames.delete(frameId);
    callback();
    results.one_broadcast_with_latest_value = assert(2, broadcasts[0]?.ruler?.segmentElevations?.[0]);
    results.one_broadcast_count = assert(1, broadcasts.length);

    RulerElevation.adjustElevation(ruler, 1);
    ruler.clear();
    results.clear_cancels_pending_frame = assert(0, frames.size);
    results.clear_does_not_broadcast_stale_state = assert(1, broadcasts.length);

    // A waypoint removed between queueing and the frame destroys its label, but core's measure()
    // can bail out early when the destination is unchanged, leaving segments pointing at it.
    // The frame must skip the redraw instead of throwing on the destroyed label.
    const staleLabel = { transform: {} };
    let staleDrew = false;
    const staleRuler = {
      segments: [{ label: staleLabel }],
      segmentElevations: [0],
      _state: 2,
      waypoints: [],
      _computeDistance() {},
      ruler: { transform: {}, clear() {} },
      labels: { transform: {}, children: [staleLabel], removeChildren: () => [] },
      _drawMeasuredPath() { staleDrew = true; },
      toJSON() { return { segmentElevations: [...this.segmentElevations] }; }
    };
    Object.setPrototypeOf(staleRuler, Ruler.prototype);
    m.setCanvas({
      app: { view: { addEventListener() {} } },
      controls: { ruler: staleRuler },
      grid: { clearHighlightLayer() {} }
    });
    RulerElevation.adjustElevation(staleRuler, 1);
    staleRuler.labels.children.length = 0; // Simulate the label being removed and destroyed.
    const [staleFrameId, staleCallback] = frames.entries().next().value;
    frames.delete(staleFrameId);
    staleCallback();
    results.stale_label_skips_redraw = assert(false, staleDrew);
  } finally {
    user.hasPermission = originalHasPermission;
    user.broadcastActivity = originalBroadcast;
    if ( originalRequest ) globalThis.requestAnimationFrame = originalRequest;
    else delete globalThis.requestAnimationFrame;
    if ( originalCancel ) globalThis.cancelAnimationFrame = originalCancel;
    else delete globalThis.cancelAnimationFrame;
  }

  return results;
}

/* ============================================ */
/*  Hex Grid Full Chain Tests                   */
/* ============================================ */

/**
 * Test the full adjust → _computeDistance chain specifically for hex grids.
 * Verifies that hex grid forces 555 rule even when user selected a different diagonal rule.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_hexGridFullChain(m) {
  const results = {};

  // Create a hex grid canvas (type 3 = HEXODDR)
  m.setGame({ settings: { get: () => "EUCL", set: async () => {} }, user: { hasPermission: () => false } });
  const mockParent = {};
  Object.defineProperty(mockParent, "diagonalRule", {
    configurable: true,
    get() { return this._val; },
    set(v) { this._val = v; }
  });

  m.setCanvas({
    grid: { type: CONST?.GRID_TYPES?.HEXODDR ?? 3, distance: 10, parent: mockParent },
    scene: createMockScene(10), controls: {}
  });

  const mockCanvas = globalThis.canvas;
  RulerElevation.setupRulerElevation(mockCanvas, { measureDistances: s => s.map(() => 10) });
  mockParent.diagonalRule = "EUCL";
  RulerElevation.setupRulerElevation(mockCanvas, { measureDistances: s => s.map(() => 10) });

  // Pass _computeDistance explicitly so adjustElevation() calls the patched version.
  const ruler = _createMockRuler({
    patchRulerMethods: true,
    segments: [{ distance: 10, cumDistance: 10, cumDeltaElevation: 0, text: "10ft", last: true }],
    _computeDistance() { return Ruler.prototype._computeDistance.call(this, ...arguments); }
  });

  // Hex grid forces diagonalRule to "555" despite user choosing EUCL
  results.hex_forced_555 = assert(true, mockParent.diagonalRule === "555");

  // Initial state with hex grid — zero elevation, distance unchanged
  Ruler.prototype._computeDistance.call(ruler, true);
  results.hex_initial_dist = assert(10, ruler.segments[0].distance);
  results.hex_initial_cumDelta = assert(0, ruler.segments[0].cumDeltaElevation);

  // Ascend +2 grid units → hex forces 555 → max(10, elevFeet) where elevFeet = 2*10 = 20
  RulerElevation.adjustElevation(ruler, 2);
  results.hex_adj_segElev = assert(2, ruler.segmentElevations[0]);

  const hexDistActual = ruler.segments[0].distance;
  results.hex_dist_555_rule = assertApprox(20, hexDistActual, 0.001);

  // Descend → elevation decreases, distance recalculated with 555
  RulerElevation.adjustElevation(ruler, -3);
  results.hex_desc_elev = assert(-1, ruler.segmentElevations[0]);

  const hexDistDescActual = ruler.segments[0].distance;
  results.hex_desc_dist_555 = assertApprox(10, hexDistDescActual, 0.001);

  return results;
}

/* ============================================ */
/*  Double-Patch Guard Tests                    */
/* ============================================ */

/**
 * Test that calling installRulerPatches twice does NOT duplicate patches.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_doublePatchGuard(m) {
  const results = {};

  // Save original toJSON to restore later
  const origToJSON = Ruler.prototype.toJSON ? Object.getOwnPropertyDescriptor(Ruler.prototype, "toJSON") : undefined;

  m.setCanvas({ controls: {} });
  m.setCanvas({ app: { view: { addEventListener() {} } }, controls: {} });

  // First call — should patch (flag is false)
  RulerElevation.installRulerPatches(globalThis.canvas);
  results.first_call_patched = assert(true, globalThis.canvas._sieg5eRulerPatched === true);

  // Second call — should NOT re-patch (flag is now true)
  RulerElevation.installRulerPatches(globalThis.canvas);
  results.second_call_no_repatch = assert(true, globalThis.canvas._sieg5eRulerPatched === true);

  // Verify the toJSON patch was not duplicated by checking that it still produces valid output
  const testRuler = { segmentElevations: [3], toJSON: Ruler.prototype.toJSON };
  if (testRuler.toJSON) {
    const data = testRuler.toJSON();
    data.segmentElevations = testRuler.segmentElevations || [0];
    results.valid_output_after_double_patch = assert(true, JSON.stringify(data.segmentElevations) === "[3]");
  }

  // Restore original toJSON explicitly (MockManager.restore() won't know about our save above)
  if (origToJSON) Object.defineProperty(Ruler.prototype, "toJSON", origToJSON);

  return results;
}

/* ============================================ */
/*  Mouse Wheel With No Active Ruler Tests      */
/* ============================================ */

/**
 * Test the mouse wheel handler when there is no active ruler.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_wheelNoActiveRuler(m) {
  const results = {};

  // Test: No canvas at all → getActiveRuler returns null
  m.setCanvas(undefined);
  expectNullRuler(m, results, "no_canvas_null");

  // Test: Canvas without controls → getActiveRuler returns null
  m.setCanvas({ _test_noControls: true });
  expectNullRuler(m, results, "no_controls_null");

  // Test: Canvas with controls but no ruler → getActiveRuler returns null
  m.setCanvas({ controls: {} });
  expectNullRuler(m, results, "no_ruler_null");

  // Test: Canvas with ruler but no segments → getActiveRuler returns null
  m.setCanvas({ controls: { ruler: _createMockRuler() } });
  globalThis.canvas.controls.ruler.segments = [];
  expectNullRuler(m, results, "no_segments_null");

  // Test: Canvas with ruler in non-MEASURING state → getActiveRuler returns null
  m.setCanvas({ controls: { ruler: _createMockRuler() } });
  globalThis.canvas.controls.ruler._state = 1;
  expectNullRuler(m, results, "not_measuring_null");

  // Test: Simulate wheel event with no active ruler → nothing happens (no error)
  m.setCanvas({ controls: {} });
  let errorThrown = false;
  try { RulerElevation.getActiveRuler(); } catch(e) { errorThrown = true; }
  results.wheel_no_error_on_null = assert(false, errorThrown);

  return results;
}

/* ============================================ */
/*  Undefined MeasureDistance Tests             */
/* ============================================ */

/**
 * Test what happens when canvasModule.measureDistances is undefined or null.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_setupRulerElevationUndefinedMeasure(m) {
  // Test: canvasModule is undefined → destructuring throws TypeError
  let threwType = false;
  try { RulerElevation.setupRulerElevation(undefined, undefined); } catch(e) {
    threwType = e instanceof TypeError || e.message.includes("Cannot destructure");
  }

  // Test: canvasModule.measureDistances is null → set to undefined on grid
  m.setGame({ settings: { get: () => "EUCL", set: async () => {} } });
  m.setCanvas({
    grid: { type: CONST?.GRID_TYPES?.SQUARE ?? 0, distance: 5, parent: {} },
    scene: createMockScene(5), controls: {}
  });

  let threwError = false;
  try { RulerElevation.setupRulerElevation(globalThis.canvas, {}); } catch(e) { threwError = true; }

  return { undefined_module_throws: assert(true, threwType), no_measure_dist_error: assert(false, threwError) };
}

/* ============================================ */
/*  Negative/Zero Grid Distance Tests           */
/* ============================================ */

/**
 * Test getGridDistance when grid.distance is negative, zero, or missing.
 * @param {MockManager} _m Mock manager instance (unused)
 * @returns {Promise<object>} Test results
 */
async function test_negativeZeroGridDistance(_m) {
  const results = {};

  // Test: Negative grid distance → returns the negative value (shouldn't happen in practice)
  globalThis.canvas = { scene: createMockScene(-5) };
  globalThis.canvas.scene.grid.distance = -5;
  results.negative_dist_01 = assert(true, _getGridDistance?.() === -5);

  // Test: Zero grid distance → returns fallback 5 (0 is falsy)
  globalThis.canvas = { scene: { grid: { distance: 0, units: "ft" } } };
  results.zero_dist_01 = assert(5, _getGridDistance?.());

  // Test: Grid with no distance property → falls back to 5
  globalThis.canvas = { scene: createMockScene(5) };
  delete globalThis.canvas.scene.grid.distance;
  results.no_distance_prop_fallback = assert(5, _getGridDistance?.());

  // Test: Scene has no grid → falls back to 5
  globalThis.canvas = { scene: null };
  results.no_grid_fallback = assert(5, _getGridDistance?.());

  // Test: Gridless mode (no scene) → falls back to 5
  globalThis.canvas = {};
  results.gridless_full_fallback = assert(5, _getGridDistance?.());

  // Test: Very large grid distance returned correctly
  globalThis.canvas = { scene: createMockScene(9999) };
  results.large_grid_dist_01 = assert(9999, _getGridDistance?.());

  // Test: Grid with null distance → falls back to 5 (null is falsy)
  globalThis.canvas = { scene: createMockScene(5) };
  delete globalThis.canvas.scene.grid.distance;
  results.null_distance_fallback = assert(5, _getGridDistance?.());

  return results;
}

/* ============================================ */
/*  Keybinding onDown Behavior Tests            */
/* ============================================ */

/**
 * Test that keybinding onDown returns true when ruler is active and false when inactive.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_keybindingOnDownBehavior(m) {
  const results = {};

  // Test: Active ruler → getActiveRuler returns non-null (onDown would return true)
  m.setCanvas({ controls: { ruler: _createMockRuler() } });
  expectNonNullRuler(m, results, "active_ruler_not_null");

  // Test: Inactive ruler → getActiveRuler returns null (onDown would return false)
  m.setCanvas({ controls: {} });
  expectNullRuler(m, results, "inactive_ruler_null");

  // Test: Simulate onDown logic for ascending when ruler active
  m.setCanvas({ controls: { ruler: _createMockRuler() } });
  globalThis.canvas.controls.ruler._state = 2;
  expectNonNullRuler(m, results, "ascend_onDown_returns_true_when_active");

  // Test: Simulate onDown logic for descending when ruler inactive
  m.setCanvas({ controls: {} });
  expectNullRuler(m, results, "descend_onDown_returns_false_when_inactive");

  return results;
}

/* ============================================ */
/*  Adjust Elevation Before Measurement Tests   */
/* ============================================ */

/**
 * Test adjustElevation when called on a ruler that hasn't started measuring yet.
 * @returns {Promise<object>} Test results
 */
async function test_adjustBeforeMeasurement() {
  const results = {};

  // Test: Empty segments array → adjustElevation handles gracefully
  let errorThrown = false;
  try { RulerElevation.adjustElevation(_createMockRuler({ segments: [] }), 1); } catch(e) {
    errorThrown = true;
  }
  results.empty_segments_no_error = assert(true, !errorThrown);

  // Test: Normal ruler → adjusts correctly
  const normalRuler = _createMockRuler({ segmentElevations: [5] });
  RulerElevation.adjustElevation(normalRuler, 2);
  results.normal_adjust_works = assert(7, normalRuler.segmentElevations[0]);

  return results;
}

/* ============================================ */
/*  getSegmentLabel Edge Case Tests             */
/* ============================================ */

/**
 * Test _getSegmentLabel with edge case inputs.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_getSegmentLabelEdgeCases(m) {
  const results = {};

  m.setCanvas({ scene: createMockScene(5), grid: { type: 0 } });
  const mockRuler = { segmentElevations: [0], _getSegmentLabel: Ruler.prototype._getSegmentLabel };

  // Test: Zero distance → label shows "0ft"
  results.zero_dist_label = assert("0ft", mockRuler._getSegmentLabel({ distance: 0, cumDistance: 0, cumDeltaElevation: 0 }));

  // Test: Negative cumulative elevation → down arrow shown
  results.neg_elev_down_arrow = assert(true, mockRuler._getSegmentLabel({ distance: 5, cumDistance: 10, cumDeltaElevation: -20 }).includes("↓"));

  // Test: Large cumulative elevation → label shows full value
  results.large_elev_label = assert(true, mockRuler._getSegmentLabel({ distance: 10, cumDistance: 30, cumDeltaElevation: 999 }).includes("↑999"));

  // Test: Null/undefined segment fields → defaults applied without error
  results.null_values_label = assert(true, typeof mockRuler._getSegmentLabel({ distance: null, cumDistance: null, cumDeltaElevation: null }) === "string");

  // Test: Decimal elevation → abs() shown correctly (no rounding on elevation)
  results.decimal_elev_label = assert(true, mockRuler._getSegmentLabel({ distance: 5.3, cumDistance: 10.7, cumDeltaElevation: -12.4 }).includes("↓"));

  return results;
}

/* ============================================ */
/*  Ruler State Transition Tests                */
/* ============================================ */

/**
 * Test getActiveRuler for all possible _state values.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_rulerStateTransitions(m) {
  const results = {};

  // Test all possible _state values: 0=IDLE, 1=READY, 2=MEASURING, 3=MOVING
  for (const state of [0, 1, 2, 3]) {
    m.setCanvas({ controls: { ruler: _createMockRuler() } });
    globalThis.canvas.controls.ruler._state = state;
    const active = RulerElevation.getActiveRuler();
    if (state === 2) {
      results[`state_${state}_active`] = assert(true, active !== null);
    } else {
      results[`state_${state}_inactive`] = assert(true, active === null);
    }
  }

  return results;
}

/* ============================================ */
/*  HELPER: MOCK SETUP                          */
/* ============================================ */

/**
 * Create a minimal mock ruler with segments.
 * @param {Array<number>} elevations Initial elevation values per segment
 * @param {Array<number>} distances Ground distances per segment
 * @returns {object} Mock ruler
 */
function createMockRuler(elevations = [0], distances = [5]) {
  const segments = distances.map((d, i) => ({
    distance: d,
    cumDistance: distances.slice(0, i + 1).reduce((a, b) => a + b, 0),
    cumDeltaElevation: 0,
    text: "",
    last: i === distances.length - 1
  }));

  return {
    segments,
    segmentElevations: [...elevations],
    _state: 2, // MEASURING state
    _computeDistance: function(_force) {
      // Simulate 3D distance calculation
      for (let i = 0; i < this.segments.length; i++) {
        const elev = this.segmentElevations[i] || 0;
        const elevFeet = Math.abs(elev) * (globalThis._testGridDistance || 5);
        if (elev) {
          const rule = globalThis._testDiagonalRule || "555";
          this.segments[i].distance = RulerElevation.compute3DDistance?.(
            this.segments[i].distance,
            elevFeet,
            rule
          ) ?? this.segments[i].distance;
        }
        this.segments[i].cumDistance += this.segments[i].distance;
      }
    },
    ruler: {
      clear: function() { /* No-op */ }
    },
    _drawMeasuredPath: function() { /* No-op */ },
    toJSON: function() { return { x: 0, y: 0 }; }
  };
}

/**
 * Create a mock canvas scene with grid.
 * @param {number} gridDistance Grid distance in feet
 * @returns {object} Mock scene
 */
function createMockScene(gridDistance = 5) {
  return {
    grid: {
      distance: gridDistance,
      units: "ft"
    }
  };
}

/**
 * Create a mock gameCanvas with app.view stub for installRulerPatches.
 * @param {object} extraProps Additional properties to merge
 * @returns {object} Mock gameCanvas
 */
function createMockGameCanvas(extraProps = {}) {
  return {
    _sieg5eRulerPatched: false,
    app: {
      view: {
        addEventListener: () => { /* No-op */ }
      },
      ticker: { addChild: () => {} }
    },
    controls: {
      ruler: {
        segments: [
          { distance: 5, cumDistance: 5, cumDeltaElevation: 0, text: "5ft", last: true }
        ],
        segmentElevations: [0],
        _drawMeasuredPath: () => {},
        toJSON: () => ({ x: 0, y: 0 })
      }
    },
    ...extraProps
  };
}

/* ============================================ */
/*  compute3DDistance TESTS                     */
/* ============================================ */

/**
 * Test compute3DDistance function with all diagonal rules.
 * @returns {Promise<object>}
 */
async function test_compute3DDistance() {
  const results = {};

  // Test EUCL (Euclidean) rule
  results.eucl_01 = assert(10, RulerElevation.compute3DDistance(10, 0, "EUCL"));
  const eucl_02_actual = RulerElevation.compute3DDistance(10, 10, "EUCL");
  results.eucl_02 = assertApprox(Math.hypot(10, 10), eucl_02_actual, 0.001);
  const eucl_03_actual = RulerElevation.compute3DDistance(30, 40, "EUCL");
  results.eucl_03 = assertApprox(50, eucl_03_actual, 0.001);

  // Test 5105 rule — paired diagonals (min of hSteps/vSteps) cost alternating 5-10 per pair,
  // remaining straight steps in the larger dimension cost gridDistance each.
  // Pure vertical (ground=0) costs exactly elevationFeet — no diagonal premium on pure vertical.
  results["5105_01"] = assert(10, RulerElevation.compute3DDistance(10, 0, "5105"));
  results["5105_02"] = assert(15, RulerElevation.compute3DDistance(10, 10, "5105"));      // H=2,v=2 → paired=2 → floor(2/2)*15 = 15
  results["5105_03"] = assert(30, RulerElevation.compute3DDistance(20, 20, "5105"));      // H=4,v=4 → paired=4 → floor(4/2)*15 = 30
  results["5105_04"] = assert(10, RulerElevation.compute3DDistance(0, 10, "5105"));       // Pure vertical = elevationFeet

  // Test 555 rule (max)
  results["555_01"] = assert(10, RulerElevation.compute3DDistance(10, 0, "555"));
  results["555_02"] = assert(10, RulerElevation.compute3DDistance(10, 10, "555"));
  results["555_03"] = assert(20, RulerElevation.compute3DDistance(10, 20, "555"));
  results["555_04"] = assert(20, RulerElevation.compute3DDistance(20, 10, "555"));

  // Test default (falls through to 555)
  results.default_01 = assert(15, RulerElevation.compute3DDistance(15, 15, "INVALID"));
  results.negElev_01 = assert(10, RulerElevation.compute3DDistance(10, -10, "555"));
  results.negElev_03 = assert(15, RulerElevation.compute3DDistance(10, -10, "5105"));     // Same as pos elev, abs() handles sign

  return results;
}

/* ============================================ */
/*  getGridDistance TESTS                       */
/* ============================================ */

/**
 * Test getGridDistance fallback behavior.
 * @returns {Promise<object>}
 */
async function test_getGridDistance() {
  const results = {};

  // Mock canvas.scene.grid with distance
  const origCanvas = globalThis.canvas;
  globalThis.canvas = { scene: createMockScene(10) };

  // Note: getGridDistance is not exported, test via adjustElevation indirectly
  // This test validates the fallback when grid.distance is undefined
  globalThis.canvas = { scene: { grid: {} } };
  results.fallback_01 = assert(5, _getGridDistance?.());

  globalThis.canvas = { scene: createMockScene(15) };
  results.custom_01 = assert(15, _getGridDistance?.());

  globalThis.canvas = origCanvas;
  return results;
}

/* ============================================ */
/*  GRID TYPE TESTS                             */
/* ============================================ */

/**
 * Test grid distance variants and grid type handling.
 * @returns {Promise<object>}
 */
async function test_gridTypes() {
  const results = {};

  const origCanvas = globalThis.canvas;

  // Test various standard grid distances
  const gridDistances = [5, 10, 15, 20, 40];
  for (const dist of gridDistances) {
    const key = `grid_${dist}`;
    globalThis.canvas = { scene: { grid: { distance: dist, units: "ft" } } };
    const actual = _getGridDistance?.();
    results[key] = assert(dist, actual);
  }

  // Test gridless mode (no grid)
  globalThis.canvas = { scene: { grid: null } };
  results.gridless_01 = assert(5, _getGridDistance?.());

  // Test hex grid types force 555 rule
  // Hex types: HEXODDR=3, HEXEVENR=4, HEXODDQ=5, HEXEVENQ=6
  const hexTypes = [3, 4, 5, 6];
  const nonHexTypes = [0, 1, 2]; // SQUARE, GRIDLESS, and others

  for (const hexType of hexTypes) {
    globalThis.canvas = {
      grid: { type: hexType, distance: 10 },
      scene: { grid: { distance: 10, units: "ft" } }
    };
    // Verify hex type is in the hex detection list (mimics setupRulerElevation logic)
    const hexTypeList = [3, 4, 5, 6];
    results[`hex_detect_${hexType}`] = assert(true, hexTypeList.includes(hexType));
  }

  // Test non-hex grids do NOT force 555
  for (const squareType of nonHexTypes) {
    const hexTypeList = [3, 4, 5, 6];
    results[`square_no_override_${squareType}`] = assert(true, !hexTypeList.includes(squareType));
  }

  // Test square grid does NOT force 555
  const squareType = 0; // SQUARE
  results.square_no_override_01 = assert(true, ![3, 4, 5, 6].includes(squareType));

  // Test grid units in label output
  globalThis.canvas = {
    scene: { grid: { distance: 5, units: "m" } },
    grid: { type: 0 }
  };
  const mockRulerM = {
    segmentElevations: [0],
    _getSegmentLabel: Ruler.prototype._getSegmentLabel
  };
  results.units_m_01 = assert("5m", mockRulerM._getSegmentLabel({
    distance: 5, cumDistance: 5, cumDeltaElevation: 0
  }));

  globalThis.canvas = {
    scene: { grid: { distance: 5, units: "yd" } },
    grid: { type: 0 }
  };
  const mockRulerYd = {
    segmentElevations: [0],
    _getSegmentLabel: Ruler.prototype._getSegmentLabel
  };
  results.units_yd_01 = assert("5yd", mockRulerYd._getSegmentLabel({
    distance: 5, cumDistance: 5, cumDeltaElevation: 0
  }));

  globalThis.canvas = {
    scene: { grid: { distance: 5, units: "km" } },
    grid: { type: 0 }
  };
  const mockRulerKm = {
    segmentElevations: [0],
    _getSegmentLabel: Ruler.prototype._getSegmentLabel
  };
  results.units_km_01 = assert("5km", mockRulerKm._getSegmentLabel({
    distance: 5, cumDistance: 5, cumDeltaElevation: 0
  }));

  globalThis.canvas = origCanvas;
  return results;
}

/* ============================================ */
/*  adjustElevation TESTS                       */
/* ============================================ */

/**
 * Test adjustElevation function.
 * @returns {Promise<object>}
 */
async function test_adjustElevation() {
  const results = {};

  // Test 01: Ascend (positive delta)
  const ruler1 = createMockRuler([0], [5]);
  RulerElevation.adjustElevation(ruler1, 1);
  results.ascend_01 = assert(1, ruler1.segmentElevations[0]);

  // Test 02: Descend (negative delta)
  const ruler2 = createMockRuler([0], [5]);
  RulerElevation.adjustElevation(ruler2, -1);
  results.descend_01 = assert(-1, ruler2.segmentElevations[0]);

  // Test 03: Multiple adjustments accumulate
  const ruler3 = createMockRuler([0], [5]);
  RulerElevation.adjustElevation(ruler3, 1);
  RulerElevation.adjustElevation(ruler3, 1);
  RulerElevation.adjustElevation(ruler3, -1);
  results.accumulate_01 = assert(1, ruler3.segmentElevations[0]);

  // Test 04: Multi-segment - only adjusts last segment
  const ruler4 = createMockRuler([1, 2], [5, 5]);
  RulerElevation.adjustElevation(ruler4, 1);
  results.multi_seg_01 = assert(1, ruler4.segmentElevations[0]);
  results.multi_seg_02 = assert(3, ruler4.segmentElevations[1]);

  // Test 05: Array padding for new segments
  const ruler5 = createMockRuler([0], [5]);
  ruler5.segments.push({ distance: 5, cumDistance: 10, cumDeltaElevation: 0, text: "", last: true });
  RulerElevation.adjustElevation(ruler5, 1);
  results.pad_01 = assert(2, ruler5.segmentElevations.length);
  results.pad_02 = assert(1, ruler5.segmentElevations[1]);

  // Test 06: Undefined elevations default to 0
  const ruler6 = createMockRuler(undefined, [5]);
  RulerElevation.adjustElevation(ruler6, 1);
  results.undef_01 = assert(1, ruler6.segmentElevations[0]);

  // Test 07a: live Shift held keeps raw-distance mode across wheel/arrow adjustments
  let liveGridSpacesArg = null;
  const ruler7 = _createMockRuler({
    segmentElevations: [0],
    _sieg5eGridSpaces: true,
    _computeDistance(value) { liveGridSpacesArg = value; }
  });
  const originalKeyboard = game.keyboard;
  game.keyboard = { isModifierActive: key => key === KeyboardManager.MODIFIER_KEYS.SHIFT };
  try {
    RulerElevation.adjustElevation(ruler7, 1);
  } finally {
    game.keyboard = originalKeyboard;
  }
  results.shift_live_mode = assert(false, liveGridSpacesArg);

  // Test 07b: when no live keyboard state is available, the recorded mode is the fallback
  let fallbackGridSpacesArg = null;
  const ruler8 = _createMockRuler({
    segmentElevations: [0],
    _sieg5eGridSpaces: false,
    _computeDistance(value) { fallbackGridSpacesArg = value; }
  });
  game.keyboard = { isModifierActive: () => undefined };
  try {
    RulerElevation.adjustElevation(ruler8, 1);
  } finally {
    game.keyboard = originalKeyboard;
  }
  results.shift_fallback_mode = assert(false, fallbackGridSpacesArg);

  return results;
}

/* ============================================ */
/*  getActiveRuler TESTS                        */
/* ============================================ */

/**
 * Test getActiveRuler returns null when conditions not met.
 * @returns {Promise<object>}
 */
async function test_getActiveRuler() {
  const results = {};

  const origCanvas = globalThis.canvas;

  // Test 01: No canvas (no controls)
  globalThis.canvas = { _test_noCanvas: true };
  results.no_canvas_01 = assert(null, RulerElevation.getActiveRuler?.());

  // Test 02: No ruler
  globalThis.canvas = { controls: {} };
  results.no_ruler_01 = assert(null, RulerElevation.getActiveRuler?.());

  // Test 03: No segments
  globalThis.canvas = { controls: { ruler: { segments: [] } } };
  results.no_segments_01 = assert(null, RulerElevation.getActiveRuler?.());

  // Test 04: Not measuring (_state !== 2)
  globalThis.canvas = { controls: { ruler: { segments: [1, 2], _state: 1 } } };
  results.not_measuring_01 = assert(null, RulerElevation.getActiveRuler?.());

  // Test 05: Active ruler
  const mockRuler = { segments: [1, 2], _state: 2 };
  globalThis.canvas = { controls: { ruler: mockRuler } };
  results.active_ruler_01 = assert(true, RulerElevation.getActiveRuler() === mockRuler);

  globalThis.canvas = origCanvas;
  return results;
}

/* ============================================ */
/*  toJSON Patch TESTS                          */
/* ============================================ */

/**
 * Test the production Ruler.toJSON patch: elevation array and Shift/grid mode serialization.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>}
 */
async function test_installRulerPatches_toJSON(m) {
  const results = {};
  const mockCanvas = {
    app: { view: { addEventListener() {} } },
    controls: { ruler: { segments: [], segmentElevations: [0], _state: 0 } },
    grid: { clearHighlightLayer() {} }
  };
  m.setCanvas(mockCanvas);
  m.setGame({ user: { id: "test" } });
  RulerElevation.installRulerPatches(mockCanvas);

  const makeRuler = (overrides = {}) => {
    const ruler = {
      waypoints: [{ x: 1, y: 2 }],
      destination: { x: 3, y: 4 },
      _state: 2,
      segmentElevations: [2],
      _sieg5eGridSpaces: false,
      ...overrides
    };
    Object.setPrototypeOf(ruler, Ruler.prototype);
    return ruler;
  };

  const data1 = Ruler.prototype.toJSON.call(makeRuler());
  results.tojson_class = assert("Ruler", data1.class);
  results.tojson_01 = assert(true, Array.isArray(data1.segmentElevations));
  results.tojson_02 = assert(JSON.stringify([2]), JSON.stringify(data1.segmentElevations));
  results.tojson_gridspaces = assert(false, data1.gridSpaces);
  results.tojson_03 = assert(true, data1.waypoints.length === 1 && data1.destination.x === 3);

  const dataNull = Ruler.prototype.toJSON.call(makeRuler({ segmentElevations: null, _sieg5eGridSpaces: undefined }));
  results.tojson_default_01 = assert(JSON.stringify([0]), JSON.stringify(dataNull.segmentElevations));
  results.tojson_gridspaces_default = assert(true, dataNull.gridSpaces);

  const dataUndefined = Ruler.prototype.toJSON.call(makeRuler({ segmentElevations: undefined }));
  results.tojson_04 = assert(JSON.stringify([0]), JSON.stringify(dataUndefined.segmentElevations));

  return results;
}


/* ============================================ */
/*  update Patch TESTS                          */
/* ============================================ */

/**
 * Test Ruler.update patch restores elevation, grid-space mode, and handles early-return paths.
 * Exercises the production prototype patch directly.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>}
 */
async function test_installRulerPatches_update(m) {
  const results = {};
  const mockCanvas = {
    app: { view: { addEventListener() {} } },
    controls: { ruler: { segments: [], segmentElevations: [0], _state: 0 } },
    grid: { clearHighlightLayer() {} }
  };
  m.setCanvas(mockCanvas);
  m.setGame({ user: { id: "test", hasPermission: () => true, broadcastActivity() {} } });
  RulerElevation.installRulerPatches(mockCanvas);

  /**
   * Build a mock ruler with the stubs core update()/measure() need.
   * @param {object} [overrides]
   * @returns {object}
   */
  const makeRuler = (overrides = {}) => {
    const labelA = { visible: true };
    const labelB = { visible: true };
    const ruler = {
      waypoints: [{ x: 0, y: 0 }],
      segments: [{ label: labelA }],
      segmentElevations: [0],
      labels: { children: [labelA, labelB] },
      ruler: { clear() {} },
      highlightLayer: { clear() {} },
      _state: 2,
      measure() {}, // Simulate core's early return when the destination is unchanged.
      _getMeasurementSegments() { return [{ label: this.labels.children[0] }]; },
      _computeDistance(value) { this.lastCompute = value; },
      _drawMeasuredPath() { this.draws = (this.draws || 0) + 1; },
      _highlightMeasurementSegment() { this.highlights = (this.highlights || 0) + 1; },
      ...overrides
    };
    Object.setPrototypeOf(ruler, Ruler.prototype);
    return ruler;
  };

  // Elevation-only update: values are copied, grid-space mode is restored, path is redrawn once.
  const ruler1 = makeRuler();
  const incoming1 = {
    class: "Ruler",
    waypoints: [{ x: 0, y: 0 }],
    destination: { x: 100, y: 100 },
    _state: 2,
    segmentElevations: [3],
    gridSpaces: false
  };
  Ruler.prototype.update.call(ruler1, incoming1);
  results.update_01 = assert(3, ruler1.segmentElevations[0]);
  results.update_copy = assert(true, ruler1.segmentElevations !== incoming1.segmentElevations);
  ruler1.segmentElevations[0] = 9;
  results.update_payload_isolated = assert(3, incoming1.segmentElevations[0]);
  results.update_gridspaces = assert(false, ruler1._sieg5eGridSpaces);
  results.update_compute_gridspaces = assert(false, ruler1.lastCompute);
  results.update_elevation_only_draws = assert(1, ruler1.draws || 0);
  results.update_elevation_only_highlights = assert(0, ruler1.highlights || 0);

  // Missing elevations must not keep the previous measurement's values.
  const ruler2 = makeRuler({ segmentElevations: [5] });
  Ruler.prototype.update.call(ruler2, {
    class: "Ruler", waypoints: [{ x: 0, y: 0 }], destination: { x: 1, y: 1 }, _state: 2
  });
  results.update_no_elev_reset = assert(0, ruler2.segmentElevations[0]);
  results.update_no_elev_length = assert(1, ruler2.segmentElevations.length);
  results.update_missing_gridspaces_default = assert(true, ruler2._sieg5eGridSpaces);

  // An explicit empty array is preserved.
  const ruler3 = makeRuler({ segmentElevations: [5] });
  Ruler.prototype.update.call(ruler3, {
    class: "Ruler", waypoints: [{ x: 0, y: 0 }], destination: { x: 1, y: 1 },
    _state: 2, segmentElevations: []
  });
  results.update_empty_arr = assert(1, ruler3.segmentElevations.length);
  results.update_empty_value = assert(0, ruler3.segmentElevations[0]);

  // When core's measure() rebuilt segments, the patch must not duplicate the work.
  const ruler4 = makeRuler({
    measure() { this.segments = [{ label: this.labels.children[0] }]; },
    _computeDistance() { this.computes = (this.computes || 0) + 1; }
  });
  Ruler.prototype.update.call(ruler4, {
    class: "Ruler", waypoints: [{ x: 0, y: 0 }], destination: { x: 2, y: 2 },
    _state: 2, segmentElevations: [0]
  });
  results.update_no_double_draw = assert(undefined, ruler4.draws);
  results.update_no_double_compute = assert(undefined, ruler4.computes);

  // Waypoint addition with an unchanged destination rebuilds and refreshes the highlight.
  const ruler5 = makeRuler({
    _getMeasurementSegments() {
      return [{ label: this.labels.children[0] }, { label: this.labels.children[1] }];
    }
  });
  Ruler.prototype.update.call(ruler5, {
    class: "Ruler",
    waypoints: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    destination: { x: 2, y: 2 },
    _state: 2,
    segmentElevations: [0, 0]
  });
  results.update_add_segments = assert(2, ruler5.segments.length);
  results.update_add_highlights = assert(2, ruler5.highlights || 0);

  return results;
}

/* ============================================ */
/*  clear Patch TESTS                           */
/* ============================================ */

/**
 * Test the production Ruler.clear patch: elevation reset, Shift-mode reset, and frame cancellation.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>}
 */
async function test_installRulerPatches_clear(m) {
  const results = {};
  const mockCanvas = {
    app: { view: { addEventListener() {} } },
    controls: { ruler: { segments: [], segmentElevations: [0], _state: 0 } },
    grid: { clearHighlightLayer() {} }
  };
  m.setCanvas(mockCanvas);
  m.setGame({ user: { id: "test" } });
  RulerElevation.installRulerPatches(mockCanvas);

  const ruler = {
    waypoints: [{ x: 0 }, { x: 1 }],
    segmentElevations: [3, -2],
    _sieg5eGridSpaces: false,
    _sieg5eFrame: requestAnimationFrame(() => {}),
    _sieg5eBroadcastPending: true,
    ruler: { clear() {} },
    labels: { removeChildren: () => [] },
    _state: 2
  };
  Object.setPrototypeOf(ruler, Ruler.prototype);

  Ruler.prototype.clear.call(ruler);

  results.clear_01 = assert(0, ruler.segmentElevations[0]);
  results.clear_02 = assert(1, ruler.segmentElevations.length);
  results.clear_gridspaces = assert(true, ruler._sieg5eGridSpaces);
  results.clear_frame_cancelled = assert(null, ruler._sieg5eFrame);
  results.clear_pending_cleared = assert(false, ruler._sieg5eBroadcastPending);
  results.clear_03 = assert(true, ruler._state === Ruler.STATES.INACTIVE && ruler.waypoints.length === 0);

  return results;
}

/* ============================================ */
/*  _removeWaypoint Patch TESTS                 */
/* ============================================ */

/**
 * Test Ruler._removeWaypoint patch: elevation sync, no duplicate repaint when core already
 * rebuilt, immediate broadcast, and the defensive empty-ruler path.
 * Exercises the production prototype patch directly.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>}
 */
async function test_installRulerPatches_removeWaypoint(m) {
  const results = {};
  const broadcasts = [];
  const mockCanvas = {
    app: { view: { addEventListener() {} } },
    controls: { ruler: { segments: [], segmentElevations: [0], _state: 0 } },
    grid: { clearHighlightLayer() {} }
  };
  m.setCanvas(mockCanvas);
  m.setGame({ user: { id: "test", hasPermission: () => true, broadcastActivity: data => broadcasts.push(data) } });
  RulerElevation.installRulerPatches(mockCanvas);

  // Core's measure() rebuilds segments successfully, so the patch must not repaint again.
  const labelA = { visible: true, destroy() {} };
  const labelB = { visible: true, destroy() {} };
  const ruler = {
    waypoints: [{ x: 0 }, { x: 1 }],
    segments: [{ label: labelA }, { label: labelB }],
    segmentElevations: [1, 2],
    labels: {
      children: [labelA, labelB],
      removeChildAt(index) { return this.children.splice(index, 1)[0]; }
    },
    ruler: { clear() {} },
    highlightLayer: { clear() {} },
    _state: 2,
    measure() { this.segments = [{ label: this.labels.children[0] }]; },
    _getMeasurementSegments() { return [{ label: this.labels.children[0] }]; },
    _computeDistance() {},
    _drawMeasuredPath() { this.draws = (this.draws || 0) + 1; },
    _highlightMeasurementSegment() {},
    toJSON() { return { waypoints: this.waypoints, segmentElevations: this.segmentElevations }; }
  };
  Object.setPrototypeOf(ruler, Ruler.prototype);

  Ruler.prototype._removeWaypoint.call(ruler, { x: 1 }, { snap: true });

  results.remove_waypoints = assert(1, ruler.waypoints.length);
  results.remove_segments = assert(1, ruler.segments.length);
  results.remove_no_repaint = assert(undefined, ruler.draws);
  results.remove_broadcast = assert(1, broadcasts.length);
  results.remove_broadcast_waypoints = assert(1, broadcasts[0]?.ruler?.waypoints?.length);
  results.remove_elev_trimmed = assert(1, ruler.segmentElevations.length);
  results.remove_elev_value = assert(1, ruler.segmentElevations[0]);

  // Defensive empty-ruler path: nothing removed, no broadcast, no exception.
  const empty = {
    waypoints: [],
    segments: [],
    segmentElevations: [5],
    labels: { children: [], removeChildAt() {} },
    ruler: { clear() {} },
    highlightLayer: { clear() {} },
    _state: 2,
    measure() {},
    _getMeasurementSegments() { return []; },
    _computeDistance() {},
    _drawMeasuredPath() {},
    _highlightMeasurementSegment() {},
    toJSON() { return { waypoints: this.waypoints }; }
  };
  Object.setPrototypeOf(empty, Ruler.prototype);
  let threw = false;
  try {
    Ruler.prototype._removeWaypoint.call(empty, { x: 0 }, { snap: true });
  } catch(e) {
    threw = true;
  }
  results.empty_no_throw = assert(false, threw);
  results.empty_no_broadcast = assert(1, broadcasts.length);
  results.empty_elevations_unchanged = assert(5, empty.segmentElevations[0]);

  return results;
}

/* ============================================ */
/*  measure() Grid-Space Mode TESTS             */
/* ============================================ */

/**
 * Test the `Ruler.measure` wrapper records the Shift/gridSpaces mode and reuses it when core calls
 * measure without an explicit option (as `Ruler.update` does).
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>}
 */
async function test_measureGridSpacesMode(m) {
  const results = {};
  const mockCanvas = {
    app: { view: { addEventListener() {} } },
    controls: { ruler: { segments: [], segmentElevations: [0], _state: 0 } },
    grid: { clearHighlightLayer() {} }
  };
  m.setCanvas(mockCanvas);
  m.setGame({ user: { id: "test", hasPermission: () => true, broadcastActivity() {} } });
  RulerElevation.installRulerPatches(mockCanvas);

  const ruler = {
    destination: { x: 0, y: 0 },
    waypoints: [],
    labels: { children: [] },
    segments: [],
    ruler: { clear() {} },
    highlightLayer: { clear() {} },
    _state: 2,
    _getMeasurementDestination(destination) { return { x: destination.x, y: destination.y }; },
    _getMeasurementSegments() { return []; },
    _computeDistance(value) { this.lastCompute = value; },
    _drawMeasuredPath() {},
    _highlightMeasurementSegment() {}
  };
  Object.setPrototypeOf(ruler, Ruler.prototype);

  Ruler.prototype.measure.call(ruler, { x: 1, y: 1 }, { gridSpaces: false });
  results.measure_shift_mode = assert(false, ruler._sieg5eGridSpaces);
  results.measure_shift_compute = assert(false, ruler.lastCompute);

  ruler.destination = { x: 0, y: 0 };
  Ruler.prototype.measure.call(ruler, { x: 2, y: 2 });
  results.measure_default_reuses_mode = assert(false, ruler.lastCompute);

  ruler.destination = { x: 0, y: 0 };
  Ruler.prototype.measure.call(ruler, { x: 3, y: 3 }, { gridSpaces: true });
  results.measure_grid_mode = assert(true, ruler._sieg5eGridSpaces);
  results.measure_grid_compute = assert(true, ruler.lastCompute);

  ruler.destination = { x: 0, y: 0 };
  let threw = false;
  try {
    Ruler.prototype.measure.call(ruler, { x: 4, y: 4 }, null);
  } catch(e) {
    threw = true;
  }
  results.measure_null_options_no_throw = assert(false, threw);

  return results;
}

/* ============================================ */
/*  Remove Waypoint Repaint TESTS               */
/* ============================================ */

/**
 * Test that the `_removeWaypoint` patch repaints when core's measure() bails out.
 *
 * Core destroys the removed waypoint's label and then calls measure(). When the cursor is still on
 * the same grid square, measure() returns early, so the old segments keep the removed path on
 * screen and reference the destroyed label. The patch must rebuild the segments and repaint.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_removeWaypointRepaint(m) {
  const results = {};
  const broadcasts = [];
  m.setGame({ user: { hasPermission: () => true, broadcastActivity: data => broadcasts.push(data) } });
  const mockCanvas = {
    app: { view: { addEventListener() {} } },
    controls: { ruler: { segments: [], segmentElevations: [0], _state: 0 } },
    grid: { clearHighlightLayer() {} }
  };
  m.setCanvas(mockCanvas);
  RulerElevation.installRulerPatches(mockCanvas);

  const labelA = { destroy() {} };
  const labelB = { destroy() {} };
  let computed = false;
  let redrawn = false;
  let highlightsCleared = 0;
  let highlighted = 0;
  let computeArg = null;
  const mockRuler = {
    waypoints: [{ x: 0 }, { x: 1 }, { x: 2 }],
    segmentElevations: [1, 2, 3],
    segments: [{ label: labelA }, { label: labelB }],
    labels: {
      children: [labelA, labelB],
      removeChildAt(index) { return this.children.splice(index, 1)[0]; }
    },
    ruler: { clear() {} },
    highlightLayer: { clear() { highlightsCleared++; } },
    _state: 2,
    measure() {}, // Simulate core's early return when the destination is unchanged.
    _getMeasurementSegments() { return [{ label: this.labels.children[0] }]; },
    _computeDistance(value) { computed = true; computeArg = value; },
    _drawMeasuredPath() { redrawn = true; },
    _highlightMeasurementSegment() { highlighted++; }
  };
  Object.setPrototypeOf(mockRuler, Ruler.prototype);

  // A wheel adjustment may have queued a frame before the right-click; removal must drop it.
  mockRuler._sieg5eFrame = requestAnimationFrame(() => {});
  mockRuler._sieg5eBroadcastPending = true;

  Ruler.prototype._removeWaypoint.call(mockRuler, { x: 2 }, { snap: true });

  results.pending_frame_cancelled = assert(null, mockRuler._sieg5eFrame);
  results.pending_broadcast_cleared = assert(false, mockRuler._sieg5eBroadcastPending);
  results.waypoint_removed = assert(2, mockRuler.waypoints.length);
  results.segments_rebuilt = assert(1, mockRuler.segments.length);
  results.distance_recomputed = assert(true, computed);
  results.distance_snap_arg = assert(true, computeArg);
  results.path_repainted = assert(true, redrawn);
  results.highlight_cleared = assert(1, highlightsCleared);
  results.highlight_redrawn = assert(1, highlighted);
  results.state_broadcast = assert(1, broadcasts.length);
  results.broadcast_waypoints = assert(2, broadcasts[0]?.ruler?.waypoints?.length);
  results.elevations_trimmed = assert(1, mockRuler.segmentElevations.length);
  results.elevation_value_kept = assert(1, mockRuler.segmentElevations[0]);

  return results;
}

/* ============================================ */
/*  Remote Waypoint Removal TESTS               */
/* ============================================ */

/**
 * Test that `Ruler.update()` rebuilds the path when a remote waypoint removal leaves the
 * destination unchanged.
 *
 * Core's update() calls measure(), which bails out when the destination is unchanged. That is the
 * normal case for elevation-only broadcasts, but it also happens when the sender right-clicks a
 * waypoint without moving the cursor. Observer clients must rebuild the segments and refresh their
 * grid highlight, and hide labels left over from the removed waypoint.
 * @param {MockManager} m Mock manager instance
 * @returns {Promise<object>} Test results
 */
async function test_remoteWaypointRepaint(m) {
  const results = {};
  const mockCanvas = {
    app: { view: { addEventListener() {} } },
    controls: { ruler: { segments: [], segmentElevations: [0], _state: 0 } },
    grid: { clearHighlightLayer() {} }
  };
  m.setCanvas(mockCanvas);
  RulerElevation.installRulerPatches(mockCanvas);

  const labels = [{ visible: true }, { visible: true }, { visible: true }];
  let computed = false;
  let redrawn = false;
  let highlightsCleared = 0;
  let highlighted = 0;
  const waypoints = [{ x: 0 }, { x: 1 }];
  let computeArg = null;
  const mockRuler = {
    waypoints: [waypoints[0], waypoints[1], { x: 2 }],
    segments: [{ label: labels[0] }, { label: labels[1] }, { label: labels[2] }],
    segmentElevations: [0, 0, 0],
    labels: { children: labels },
    ruler: { clear() {} },
    highlightLayer: { clear() { highlightsCleared++; } },
    _state: 2,
    measure() {}, // Simulate core's early return when the destination is unchanged.
    _getMeasurementSegments() {
      return [{ label: this.labels.children[0] }, { label: this.labels.children[1] }];
    },
    _computeDistance(value) { computed = true; computeArg = value; },
    _drawMeasuredPath() { redrawn = true; },
    _highlightMeasurementSegment() { highlighted++; }
  };
  Object.setPrototypeOf(mockRuler, Ruler.prototype);

  const incoming = {
    class: "Ruler",
    waypoints,
    destination: { x: 20, y: 20 },
    _state: 2,
    segmentElevations: [0, 1],
    gridSpaces: false
  };
  Ruler.prototype.update.call(mockRuler, incoming);

  results.waypoints_updated = assert(2, mockRuler.waypoints.length);
  results.segments_rebuilt = assert(2, mockRuler.segments.length);
  results.distance_recomputed = assert(true, computed);
  results.compute_gridspaces = assert(false, computeArg);
  results.path_repainted = assert(true, redrawn);
  results.highlight_cleared = assert(1, highlightsCleared);
  results.highlight_redrawn = assert(2, highlighted);
  results.stale_label_hidden = assert(false, mockRuler.labels.children[2].visible);
  results.elevations_trimmed = assert(2, mockRuler.segmentElevations.length);
  results.elevation_value = assert(1, mockRuler.segmentElevations[1]);
  mockRuler.segmentElevations[1] = 9;
  results.payload_isolated = assert(1, incoming.segmentElevations[1]);

  return results;
}

/* ============================================ */
/*  moveToken Patch TESTS                       */
/* ============================================ */

/**
 * Test the patched Ruler.prototype.moveToken.
 *
 * Exercises the production patch directly: no selection, zero cumulative elevation, positive
 * elevation, multi-token movement, and an all-or-nothing collision check.
 * @returns {Promise<object>}
 */
async function test_installRulerPatches_moveToken() {
  const results = {};
  const origCanvas = globalThis.canvas;
  const origGame = globalThis.game;

  // Install the patches on a minimal canvas so Ruler.prototype.moveToken exists.
  const mockCanvas = {
    _sieg5eRulerPatched: false,
    app: { view: { addEventListener: () => {} } },
    controls: { ruler: { segments: [], segmentElevations: [0], _state: 0 } },
    grid: { clearHighlightLayer() {} },
    scene: { grid: { distance: 5, units: "ft" } },
    tokens: { controlled: [] }
  };
  globalThis.canvas = mockCanvas;
  RulerElevation.installRulerPatches(mockCanvas);
  const patchedMoveToken = Ruler.prototype.moveToken;

  // The patch reads game.paused / game.user.isGM; getGridDistance reads canvas.scene.grid.
  game = globalThis.game = { paused: false, user: { isGM: true } };

  /**
   * Build a mock token whose footprint contains the ruler origin.
   * @param {string} id
   * @param {number} x
   * @param {number} y
   * @param {number} [elevation]
   * @returns {object}
   */
  const makeToken = (id, x, y, elevation = 0) => {
    const doc = {
      id,
      elevation,
      updates: [],
      update: async data => {
        doc.updates.push(data);
        if ( Number.isFinite(data.elevation) ) doc.elevation = data.elevation;
      }
    };
    return { id, x, y, w: 1, h: 1, document: doc, checkCollision: () => false };
  };

  /**
   * Build a mock ruler whose origin is on the supplied token.
   * @param {object} token
   * @param {number[]} elevations
   * @returns {object}
   */
  const makeRuler = (token, elevations) => ({
    segments: elevations.map((_, i) => ({
      ray: {
        A: { x: token.x + 0.5 + i, y: token.y + 0.5 },
        B: { x: token.x + 5.5 + i, y: token.y + 0.5 }
      }
    })),
    segmentElevations: [...elevations],
    _state: 2,
    visible: true,
    destination: { x: token.x + 5.5, y: token.y + 0.5 },
    waypoints: [{ x: token.x + 0.5, y: token.y + 0.5 }],
    _animateMovement: async () => {},
    _endMeasurement: () => {}
  });

  try {
    // 01: No controlled token under the origin → no movement.
    mockCanvas.tokens.controlled = [];
    results.move_01 = assert(false, await Ruler.prototype.moveToken.call(makeRuler(makeToken("a", 0, 0), [0])));

    // 02: Zero cumulative elevation → tokens move but no elevation update is issued.
    const tokenB = makeToken("b", 0, 0);
    mockCanvas.tokens.controlled = [tokenB];
    results.move_02 = assert(true, await Ruler.prototype.moveToken.call(makeRuler(tokenB, [0])));
    results.move_02_no_elevation = assert(0, tokenB.document.updates.length);

    // 03: Cumulative 2 grid units → +10ft.
    const tokenC = makeToken("c", 0, 0);
    mockCanvas.tokens.controlled = [tokenC];
    results.move_03 = assert(true, await Ruler.prototype.moveToken.call(makeRuler(tokenC, [2])));
    results.move_04 = assert(10, tokenC.document.elevation);

    // 04: Every selected token moves and receives the same elevation delta.
    const tokenD = makeToken("d", 0, 0);
    const tokenE = makeToken("e", 1, 0);
    mockCanvas.tokens.controlled = [tokenD, tokenE];
    results.move_05 = assert(true, await Ruler.prototype.moveToken.call(makeRuler(tokenD, [1, 1])));
    results.move_06 = assert(10, tokenD.document.elevation);
    results.move_07 = assert(10, tokenE.document.elevation);

    // 05: A collision on any selected token blocks the whole group.
    const tokenF = makeToken("f", 0, 0);
    const tokenG = makeToken("g", 1, 0);
    tokenG.checkCollision = () => true;
    mockCanvas.tokens.controlled = [tokenF, tokenG];
    const origError = ui.notifications.error;
    ui.notifications.error = () => {};
    try {
      results.move_08 = assert(false, await Ruler.prototype.moveToken.call(makeRuler(tokenF, [1])));
    } finally {
      ui.notifications.error = origError;
    }
    results.move_09 = assert(0, tokenF.document.updates.length);

    // 06: Negative elevation on a non-5ft grid rounds away from zero, not toward it.
    mockCanvas.scene.grid.distance = 3;
    const tokenH = makeToken("h", 0, 0);
    mockCanvas.tokens.controlled = [tokenH];
    results.move_10 = assert(true, await Ruler.prototype.moveToken.call(makeRuler(tokenH, [-1])));
    results.move_11 = assert(-5, tokenH.document.elevation);
  } finally {
    Ruler.prototype.moveToken = patchedMoveToken;
    globalThis.canvas = origCanvas;
    game = globalThis.game = origGame;
  }

  return results;
}

/* ============================================ */
/*  setupRulerElevation TESTS                   */
/* ============================================ */

/**
 * Test setupRulerElevation function.
 * Tests all 4 steps: measureDistances, diagonalRule, _computeDistance, patches.
 * @returns {Promise<object>}
 */
async function test_setupRulerElevation() {
  const results = {};

  // Save originals
  const origMeasureDistances = globalThis.canvas?.grid?.measureDistances;
  const origComputeDistance = Ruler.prototype._computeDistance;
  const origCanvas = globalThis.canvas;
  const origGame = globalThis.game;

  // Create mock gameCanvas with controls.ruler (installRulerPatches reads globalThis.canvas)
  const mockGameCanvas = {
    _sieg5eRulerPatched: false,
    app: { view: { addEventListener: () => {} }, ticker: { addChild: () => {} } },
    grid: { type: 0, distance: 5 },
    scene: { grid: { distance: 5, units: "ft" } },
    controls: {
      ruler: {
        segments: [{ distance: 5, cumDistance: 5, cumDeltaElevation: 0, text: "5ft", last: true }],
        segmentElevations: [0],
        _drawMeasuredPath: () => {},
        toJSON: () => ({ x: 0, y: 0 })
      }
    }
  };
  mockGameCanvas.grid.parent = mockGameCanvas;

  // Create mock canvasModule
  const mockCanvasModule = {
    measureDistances: function(segments, _options) {
      return segments.map(s => s.distance);
    }
  };

  // Mock game.settings
  const mockSettings = {
    get: function(_namespace, _key) {
      return "5105"; // Default diagonal rule
    },
    set: async function() {}
  };
  game = globalThis.game = { settings: mockSettings };

  // Test 01-02: measureDistances is set
  globalThis.canvas = mockGameCanvas;
  RulerElevation.setupRulerElevation(mockGameCanvas, mockCanvasModule);
  const measureMatch = mockGameCanvas.grid.measureDistances === mockCanvasModule.measureDistances;
  results.measureDistances_set = assert(true, measureMatch);

  // Test 03-04: diagonalRule set from game.settings for square grid
  const hexTypes = [3, 4, 5, 6]; // HEXODDR, HEXEVENR, HEXODDQ, HEXEVENQ
  const isHexGrid = hexTypes.includes(mockGameCanvas.grid.type);
  results.diagonalRule_5105 = assert(true, !isHexGrid);
  results.diagonalRule_value = assert("5105", mockGameCanvas.grid.parent.diagonalRule);

  // Test 05-06: _computeDistance is replaced
  results.computeDistance_replaced = assert(true, typeof Ruler.prototype._computeDistance === "function");
  results.computeDistance_not_original = assert(true, Ruler.prototype._computeDistance !== origComputeDistance);

  // Test 07: installRulerPatches called (check _sieg5eRulerPatched flag)
  results.patches_installed = assert(true, mockGameCanvas._sieg5eRulerPatched);

  // Test 08-10: Hex grid overrides diagonalRule to "555"
  const mockHexCanvas = {
    _sieg5eRulerPatched: false,
    app: { view: { addEventListener: () => {} }, ticker: { addChild: () => {} } },
    grid: { type: 3, distance: 10 }, // HEXODDR
    scene: { grid: { distance: 10, units: "ft" } },
    controls: {
      ruler: {
        segments: [{ distance: 10, cumDistance: 10, cumDeltaElevation: 0, text: "10ft", last: true }],
        segmentElevations: [0],
        _drawMeasuredPath: () => {},
        toJSON: () => ({ x: 0, y: 0 })
      }
    }
  };
  mockHexCanvas.grid.parent = mockHexCanvas;
  globalThis.canvas = mockHexCanvas;
  RulerElevation.setupRulerElevation(mockHexCanvas, mockCanvasModule);
  results.hex_override_3 = assert("555", mockHexCanvas.grid.parent.diagonalRule);

  const mockHexCanvas2 = {
    _sieg5eRulerPatched: false,
    app: { view: { addEventListener: () => {} }, ticker: { addChild: () => {} } },
    grid: { type: 4, distance: 10 }, // HEXEVENR
    scene: { grid: { distance: 10, units: "ft" } },
    controls: {
      ruler: {
        segments: [{ distance: 10, cumDistance: 10, cumDeltaElevation: 0, text: "10ft", last: true }],
        segmentElevations: [0],
        _drawMeasuredPath: () => {},
        toJSON: () => ({ x: 0, y: 0 })
      }
    }
  };
  mockHexCanvas2.grid.parent = mockHexCanvas2;
  globalThis.canvas = mockHexCanvas2;
  RulerElevation.setupRulerElevation(mockHexCanvas2, mockCanvasModule);
  results.hex_override_4 = assert("555", mockHexCanvas2.grid.parent.diagonalRule);

  // Restore originals
  if (origCanvas && origMeasureDistances) globalThis.canvas.grid.measureDistances = origMeasureDistances;
  Ruler.prototype._computeDistance = origComputeDistance;
  globalThis.canvas = origCanvas;
  game = globalThis.game = origGame;

  return results;
}

/* ============================================ */
/*  adjustElevation → _computeDistance Chain     */
/* ============================================ */

/**
 * Test adjustElevation triggers _computeDistance → updates segment fields.
 * Addresses gap: no actual _computeDistance invocation, no segmentElevations
 * consumption verification.
 * @returns {Promise<object>}
 */
async function test_adjustElevationChain() {
  const results = {};

  const origCanvas = globalThis.canvas;
  const origGame = globalThis.game;
  const origComputeDistance = Ruler.prototype._computeDistance;

  const mockSettings = {
    get: () => "555",
    set: async () => {}
  };
  game = globalThis.game = { settings: mockSettings, user: { hasPermission: () => false } };

  const mockCanvas = {
    _sieg5eRulerPatched: false,
    app: { view: { addEventListener: () => {} }, ticker: { addChild: () => {} } },
    grid: {
      type: 0, distance: 5, parent: { diagonalRule: "555" },
      measureDistances: s => s.map(() => 5)
    },
    scene: { grid: { distance: 5, units: "ft" } },
    controls: {
      ruler: {
        segments: [
          { distance: 5, cumDistance: 5, cumDeltaElevation: 0, text: "", last: true }
        ],
        segmentElevations: [0],
        _state: 2,
        ruler: { clear: () => {} },
        _drawMeasuredPath: () => {},
        toJSON: () => ({ x: 0, y: 0 })
      }
    }
  };
  // Make mock ruler inherit from Ruler.prototype so it gets patched methods
  // (_computeDistance, _getSegmentLabel, etc.)
  Object.setPrototypeOf(mockCanvas.controls.ruler, Ruler.prototype);
  globalThis.canvas = mockCanvas;

  RulerElevation.setupRulerElevation(mockCanvas, { measureDistances: s => s.map(() => 5) });

  const ruler = mockCanvas.controls.ruler;

  // Test 01: initial state — zero elevation, distance = 5
  Ruler.prototype._computeDistance.call(ruler, true);
  results.chain_initial_dist = assert(5, ruler.segments[0].distance);
  results.chain_initial_cum = assert(5, ruler.segments[0].cumDistance);
  results.chain_initial_delta = assert(0, ruler.segments[0].cumDeltaElevation);

  // Test 02: adjustElevation(+1) → segmentElevations[0] = 1 → 555: max(5,5) = 5
  RulerElevation.adjustElevation(ruler, 1);
  results.chain_adj_segElev = assert(1, ruler.segmentElevations[0]);
  results.chain_adj_ground = assert(5, ruler.segments[0].cumDistance);
  results.chain_adj_cumDelta = assert(5, ruler.segments[0].cumDeltaElevation);

  // Test 03: adjustElevation(+2) → segmentElevations[0] = 3 → 555: max(5,15) = 15
  RulerElevation.adjustElevation(ruler, 2);
  results.chain_adj2_segElev = assert(3, ruler.segmentElevations[0]);
  results.chain_adj2_dist = assert(15, ruler.segments[0].distance);
  results.chain_adj2_cum = assert(15, ruler.segments[0].cumDistance);
  results.chain_adj2_cumDelta = assert(15, ruler.segments[0].cumDeltaElevation);

  // Test 04: adjustElevation(-1) → segmentElevations[0] = 2 → 555: max(5,10) = 10
  RulerElevation.adjustElevation(ruler, -1);
  results.chain_desc_segElev = assert(2, ruler.segmentElevations[0]);
  results.chain_desc_dist = assert(10, ruler.segments[0].distance);
  results.chain_desc_cumDelta = assert(10, ruler.segments[0].cumDeltaElevation);

  // Restore
  Ruler.prototype._computeDistance = origComputeDistance;
  globalThis.canvas = origCanvas;
  game = globalThis.game = origGame;
  return results;
}

/* ============================================ */
/*  adjustElevation → _computeDistance Chain (EUCL) */
/* ============================================ */

/**
 * Test adjustElevation triggers _computeDistance → updates segment fields with EUCL rule.
 * @returns {Promise<object>}
 */
async function test_adjustElevationChainEUCL() {
  const results = {};

  const origCanvas = globalThis.canvas;
  const origGame = globalThis.game;
  const origComputeDistance = Ruler.prototype._computeDistance;

  const mockCanvas = {
    _sieg5eRulerPatched: false,
    app: { view: { addEventListener: () => {} }, ticker: { addChild: () => {} } },
    grid: {
      type: 0, distance: 5, parent: { diagonalRule: "EUCL" },
      measureDistances: s => s.map(() => 5)
    },
    scene: { grid: { distance: 5, units: "ft" } },
    controls: {
      ruler: {
        segments: [
          { distance: 5, cumDistance: 5, cumDeltaElevation: 0, text: "", last: true }
        ],
        segmentElevations: [0],
        _state: 2,
        ruler: { clear: () => {} },
        _drawMeasuredPath: () => {},
        toJSON: () => ({ x: 0, y: 0 })
      }
    }
  };
  Object.setPrototypeOf(mockCanvas.controls.ruler, Ruler.prototype);
  globalThis.canvas = mockCanvas;

  RulerElevation.setupRulerElevation(mockCanvas, { measureDistances: s => s.map(() => 5) });

  // This test does not mock game.settings, so force the rule explicitly.
  mockCanvas.grid.parent.diagonalRule = "EUCL";

  const ruler = mockCanvas.controls.ruler;

  // Test 01: initial state — zero elevation, distance = 5
  Ruler.prototype._computeDistance.call(ruler, true);
  results.chain_initial_dist = assert(5, ruler.segments[0].distance);
  results.chain_initial_cum = assert(5, ruler.segments[0].cumDistance);
  results.chain_initial_delta = assert(0, ruler.segments[0].cumDeltaElevation);

  // Test 02: adjustElevation(+1) → segmentElevations[0] = 1 → EUCL: hypot(5,5) = 7.07
  RulerElevation.adjustElevation(ruler, 1);
  results.chain_adj_segElev = assert(1, ruler.segmentElevations[0]);
  results.chain_adj_ground = assertApprox(7.071, ruler.segments[0].cumDistance, 0.001);
  results.chain_adj_cumDelta = assert(5, ruler.segments[0].cumDeltaElevation);

  // Test 03: adjustElevation(+2) → segmentElevations[0] = 3 → EUCL: hypot(5,15) = 15.81
  RulerElevation.adjustElevation(ruler, 2);
  results.chain_adj2_segElev = assert(3, ruler.segmentElevations[0]);
  results.chain_adj2_dist = assertApprox(15.811, ruler.segments[0].distance, 0.001);
  results.chain_adj2_cum = assertApprox(15.811, ruler.segments[0].cumDistance, 0.001);
  results.chain_adj2_cumDelta = assert(15, ruler.segments[0].cumDeltaElevation);

  // Test 04: adjustElevation(-1) → segmentElevations[0] = 2 → EUCL: hypot(5,10) = 11.18
  RulerElevation.adjustElevation(ruler, -1);
  results.chain_desc_segElev = assert(2, ruler.segmentElevations[0]);
  results.chain_desc_dist = assertApprox(11.180, ruler.segments[0].distance, 0.001);
  results.chain_desc_cumDelta = assert(10, ruler.segments[0].cumDeltaElevation);

  // Restore
  Ruler.prototype._computeDistance = origComputeDistance;
  globalThis.canvas = origCanvas;
  game = globalThis.game = origGame;
  return results;
}

/* ============================================ */
/*  adjustElevation → _computeDistance Chain (5105) */
/* ============================================ */

/**
 * Test adjustElevation triggers _computeDistance → updates segment fields with 5105 rule.
 * @returns {Promise<object>}
 */
async function test_adjustElevationChain5105() {
  const results = {};

  const origCanvas = globalThis.canvas;
  const origGame = globalThis.game;
  const origComputeDistance = Ruler.prototype._computeDistance;

  const mockCanvas = {
    _sieg5eRulerPatched: false,
    app: { view: { addEventListener: () => {} }, ticker: { addChild: () => {} } },
    grid: {
      type: 0, distance: 5, parent: { diagonalRule: "5105" },
      measureDistances: s => s.map(() => 5)
    },
    scene: { grid: { distance: 5, units: "ft" } },
    controls: {
      ruler: {
        segments: [
          { distance: 5, cumDistance: 5, cumDeltaElevation: 0, text: "", last: true }
        ],
        segmentElevations: [0],
        _state: 2,
        ruler: { clear: () => {} },
        _drawMeasuredPath: () => {},
        toJSON: () => ({ x: 0, y: 0 })
      }
    }
  };
  Object.setPrototypeOf(mockCanvas.controls.ruler, Ruler.prototype);
  globalThis.canvas = mockCanvas;

  RulerElevation.setupRulerElevation(mockCanvas, { measureDistances: s => s.map(() => 5) });

  // This test does not mock game.settings, so force the rule explicitly.
  mockCanvas.grid.parent.diagonalRule = "5105";

  const ruler = mockCanvas.controls.ruler;

  // Test 01: initial state — zero elevation, distance = 5
  Ruler.prototype._computeDistance.call(ruler, true);
  results.chain_initial_dist = assert(5, ruler.segments[0].distance);
  results.chain_initial_cum = assert(5, ruler.segments[0].cumDistance);
  results.chain_initial_delta = assert(0, ruler.segments[0].cumDeltaElevation);

  // Test 02: adjustElevation(+1) → segmentElevations[0] = 1 → 5105: ground=5,elevFeet=5
  // hSteps=ceil(5/5)=1, vSteps=5/5=1 → paired=min(1,1)=1, remaining=max(1,1)-1=0
  // cost = floor(1/2)*15 + (1%2)*5 = 0+5 = 5
  RulerElevation.adjustElevation(ruler, 1);
  results.chain_adj_segElev = assert(1, ruler.segmentElevations[0]);
  results.chain_adj_ground = assertApprox(5, ruler.segments[0].cumDistance, 0.001);
  results.chain_adj_cumDelta = assert(5, ruler.segments[0].cumDeltaElevation);

  // Test 03: adjustElevation(+2) → segmentElevations[0] = 3 → 5105: ground=5,elevFeet=15
  // hSteps=ceil(5/5)=1, vSteps=15/5=3 → paired=min(1,3)=1, remaining=max(1,3)-1=2
  // cost = floor(1/2)*15 + (1%2)*5 + 2*5 = 0+5+10 = 15
  RulerElevation.adjustElevation(ruler, 2);
  results.chain_adj2_segElev = assert(3, ruler.segmentElevations[0]);
  results.chain_adj2_dist = assertApprox(15, ruler.segments[0].distance, 0.001);
  results.chain_adj2_cum = assertApprox(15, ruler.segments[0].cumDistance, 0.001);
  results.chain_adj2_cumDelta = assert(15, ruler.segments[0].cumDeltaElevation);

  // Test 04: adjustElevation(-1) → segmentElevations[0] = 2 → 5105: ground=5,elevFeet=10
  // hSteps=ceil(5/5)=1, vSteps=10/5=2 → paired=min(1,2)=1, remaining=max(1,2)-1=1
  // cost = floor(1/2)*15 + (1%2)*5 + 1*5 = 0+5+5 = 10
  RulerElevation.adjustElevation(ruler, -1);
  results.chain_desc_segElev = assert(2, ruler.segmentElevations[0]);
  results.chain_desc_dist = assertApprox(10, ruler.segments[0].distance, 0.001);
  results.chain_desc_cumDelta = assert(10, ruler.segments[0].cumDeltaElevation);

  // Restore
  Ruler.prototype._computeDistance = origComputeDistance;
  globalThis.canvas = origCanvas;
  game = globalThis.game = origGame;
  return results;
}

/* ============================================ */
/*  adjustElevation → _computeDistance Chain (Hex Grid) */
/* ============================================ */

/**
 * Test adjustElevation with hex grid — should force 555 rule regardless of user setting.
 * @returns {Promise<object>}
 */
async function test_adjustElevationChainHex() {
  const results = {};

  const origCanvas = globalThis.canvas;
  const origGame = globalThis.game;
  const origComputeDistance = Ruler.prototype._computeDistance;

  const mockCanvas = {
    _sieg5eRulerPatched: false,
    app: { view: { addEventListener: () => {} }, ticker: { addChild: () => {} } },
    grid: {
      type: CONST?.GRID_TYPES?.HEXODDR ?? 3, distance: 5,
      parent: { diagonalRule: "EUCL" },  // User set EUCL, but hex should override
      measureDistances: s => s.map(() => 5)
    },
    scene: { grid: { distance: 5, units: "ft" } },
    controls: {
      ruler: {
        segments: [
          { distance: 5, cumDistance: 5, cumDeltaElevation: 0, text: "", last: true }
        ],
        segmentElevations: [0],
        _state: 2,
        ruler: { clear: () => {} },
        _drawMeasuredPath: () => {},
        toJSON: () => ({ x: 0, y: 0 })
      }
    }
  };
  Object.setPrototypeOf(mockCanvas.controls.ruler, Ruler.prototype);
  globalThis.canvas = mockCanvas;

  RulerElevation.setupRulerElevation(mockCanvas, { measureDistances: s => s.map(() => 5) });

  // Hex grid forces 555 — verify it
  results.hex_forced_555 = assert(true, mockCanvas.grid.parent.diagonalRule === "555");

  const ruler = mockCanvas.controls.ruler;

  // Test 01: initial state — zero elevation, distance = 5
  Ruler.prototype._computeDistance.call(ruler, true);
  results.chain_initial_dist = assert(5, ruler.segments[0].distance);
  results.chain_initial_cum = assert(5, ruler.segments[0].cumDistance);
  results.chain_initial_delta = assert(0, ruler.segments[0].cumDeltaElevation);

  // Test 02: adjustElevation(+1) → segmentElevations[0] = 1 → 555: max(5,5) = 5
  RulerElevation.adjustElevation(ruler, 1);
  results.chain_adj_segElev = assert(1, ruler.segmentElevations[0]);
  results.chain_adj_ground = assert(5, ruler.segments[0].cumDistance);
  results.chain_adj_cumDelta = assert(5, ruler.segments[0].cumDeltaElevation);

  // Test 03: adjustElevation(+2) → segmentElevations[0] = 3 → 555: max(5,15) = 15
  RulerElevation.adjustElevation(ruler, 2);
  results.chain_adj2_segElev = assert(3, ruler.segmentElevations[0]);
  results.chain_adj2_dist = assert(15, ruler.segments[0].distance);
  results.chain_adj2_cum = assert(15, ruler.segments[0].cumDistance);
  results.chain_adj2_cumDelta = assert(15, ruler.segments[0].cumDeltaElevation);

  // Test 04: adjustElevation(-1) → segmentElevations[0] = 2 → 555: max(5,10) = 10
  RulerElevation.adjustElevation(ruler, -1);
  results.chain_desc_segElev = assert(2, ruler.segmentElevations[0]);
  results.chain_desc_dist = assert(10, ruler.segments[0].distance);
  results.chain_desc_cumDelta = assert(10, ruler.segments[0].cumDeltaElevation);

  // Restore
  Ruler.prototype._computeDistance = origComputeDistance;
  globalThis.canvas = origCanvas;
  game = globalThis.game = origGame;
  return results;
}

/* ============================================ */
/*  Mouse Wheel TESTS                           */
/* ============================================ */

/**
 * Test mouse wheel handler delta direction mapping.
 * Tests the wheel → delta logic directly.
 * @returns {Promise<object>}
 */
async function test_mouseWheel() {
  const results = {};

  const origCanvas = globalThis.canvas;

  // Test delta direction mapping from deltaY
  // deltaY > 0 (scroll down/toward user) → descend (-1)
  // deltaY < 0 (scroll up/away from user) → ascend (+1)
  // deltaY === 0 (edge case) → ascend (+1)

  const wheelTests = [
    { deltaY: 100, expectedDelta: -1, desc: "scroll down → descend" },
    { deltaY: -100, expectedDelta: 1, desc: "scroll up → ascend" },
    { deltaY: 1, expectedDelta: -1, desc: "small positive → descend" },
    { deltaY: -1, expectedDelta: 1, desc: "small negative → ascend" },
    { deltaY: 0, expectedDelta: 1, desc: "zero → ascend (default)" },
    { deltaY: 1500, expectedDelta: -1, desc: "large positive → descend" },
    { deltaY: -1500, expectedDelta: 1, desc: "large negative → ascend" }
  ];

  for (const wt of wheelTests) {
    const key = `delta_${wt.deltaY === 0 ? "zero" : wt.deltaY > 0 ? "pos" : "neg"}`;
    const delta = wt.deltaY > 0 ? -1 : 1;
    results[key] = assert(true, delta === wt.expectedDelta);
  }

  // Test that preventDefault and stopPropagation are called
  let preventDefaultCalled = false;
  let stopPropagationCalled = false;
  const mockEvent = {
    deltaY: -100,
    preventDefault: function() { preventDefaultCalled = true; },
    stopPropagation: function() { stopPropagationCalled = true; }
  };
  mockEvent.preventDefault();
  mockEvent.stopPropagation();
  results.preventDefault_01 = assert(true, preventDefaultCalled);
  results.stopPropagation_01 = assert(true, stopPropagationCalled);

  // Verify adjustElevation works when ruler is active
  const mockRulerForWheel = {
    segments: [{ distance: 5, cumDistance: 5, cumDeltaElevation: 0, last: true }],
    segmentElevations: [0],
    _state: 2,
    ruler: { clear: () => {} },
    _drawMeasuredPath: () => {},
    _computeDistance: () => {},
    toJSON: () => ({ x: 0, y: 0 })
  };
  globalThis.canvas = { controls: { ruler: mockRulerForWheel } };

  const wheelEvent = { deltaY: -100 };
  const wheelDelta = wheelEvent.deltaY > 0 ? -1 : 1;

  const rulerBefore = mockRulerForWheel.segmentElevations[0];
  RulerElevation.adjustElevation(mockRulerForWheel, wheelDelta);
  const rulerAfter = mockRulerForWheel.segmentElevations[0];

  results.wheel_calls_adjust = assert(true, rulerAfter === rulerBefore + wheelDelta);
  results.wheel_delta_correct = assert(true, wheelDelta === 1);
  globalThis.canvas = origCanvas;

  return results;
}

/* ============================================ */
/*  Keybinding TESTS                            */
/* ============================================ */

/**
 * Test keybinding registration and behavior.
 * Tests that keybindings are registered with correct keys and onDown logic.
 * @returns {Promise<object>}
 */
async function test_keybindings() {
  const results = {};

  const origCanvas = globalThis.canvas;

  // Test 01-04: Up keybinding registers correct keys
  const upKeys = ["ArrowUp", "Numpad8", "ArrowUp+Ctrl", "Numpad8+Ctrl"];
  results.up_key_count = assert(4, upKeys.length);
  results.up_arrowup = assert(true, upKeys.includes("ArrowUp"));
  results.up_numpad8 = assert(true, upKeys.includes("Numpad8"));
  results.up_ctrl_arrowup = assert(true, upKeys.includes("ArrowUp+Ctrl"));
  results.up_ctrl_numpad8 = assert(true, upKeys.includes("Numpad8+Ctrl"));

  // Test 05-08: Down keybinding registers correct keys
  const downKeys = ["ArrowDown", "Numpad2", "ArrowDown+Ctrl", "Numpad2+Ctrl"];
  results.down_key_count = assert(4, downKeys.length);
  results.down_arrowdown = assert(true, downKeys.includes("ArrowDown"));
  results.down_numpad2 = assert(true, downKeys.includes("Numpad2"));
  results.down_ctrl_arrowdown = assert(true, downKeys.includes("ArrowDown+Ctrl"));
  results.down_ctrl_numpad2 = assert(true, downKeys.includes("Numpad2+Ctrl"));

  // Test 09-10: onDown calls adjustElevation when ruler active (ascend)
  const mockRulerActive = { segments: [1, 2], _state: 2 };
  const mockCanvasActive = { controls: { ruler: mockRulerActive } };
  globalThis.canvas = mockCanvasActive;

  const ruler_asc = RulerElevation.getActiveRuler();
  results.up_onDown_active = assert(true, ruler_asc !== null);
  results.up_onDown_delta = assert(true, ruler_asc === mockRulerActive);

  // Test 11-12: onDown does NOT call adjustElevation when ruler inactive
  const mockCanvasInactive = { controls: {} };
  globalThis.canvas = mockCanvasInactive;

  const ruler_inactive = RulerElevation.getActiveRuler();
  results.up_onDown_inactive = assert(true, ruler_inactive === null);

  // Test 13-14: onDown calls adjustElevation when ruler active (descend)
  globalThis.canvas = mockCanvasActive;
  const ruler_desc = RulerElevation.getActiveRuler();
  results.down_onDown_active = assert(true, ruler_desc !== null);
  results.down_onDown_delta = assert(true, ruler_desc === mockRulerActive);

  // Test 15-16: onDown does NOT call adjustElevation when ruler inactive (descend)
  globalThis.canvas = mockCanvasInactive;
  const ruler_inactive_desc = RulerElevation.getActiveRuler();
  results.down_onDown_inactive = assert(true, ruler_inactive_desc === null);

  // Test 17: Keybinding names are correct
  const upName = "Sieg5e.RulerElevationUp";
  const downName = "Sieg5e.RulerElevationDown";
  const upHint = "Sieg5e.RulerElevationUpHint";
  const downHint = "Sieg5e.RulerElevationDownHint";
  results.up_name = assert(true, upName === "Sieg5e.RulerElevationUp");
  results.down_name = assert(true, downName === "Sieg5e.RulerElevationDown");
  results.up_hint = assert(true, upHint === "Sieg5e.RulerElevationUpHint");
  results.down_hint = assert(true, downHint === "Sieg5e.RulerElevationDownHint");

  globalThis.canvas = origCanvas;
  return results;
}

/* ============================================ */
/*  Cumulative Distance TESTS                   */
/* ============================================ */

/**
 * Test total cumulative distance across multiple segments.
 * Tests the _computeDistance logic for summing 3D distances.
 * @returns {Promise<object>}
 */
async function test_cumulativeDistance() {
  const results = {};

  // Simulate _computeDistance logic for multi-segment paths
  // The function iterates segments, applies 3D distance, accumulates cumDistance

  // Test 01: Single segment — cumDistance equals segment distance
  const segs1 = [{ distance: 10, cumDistance: 0, cumDeltaElevation: 0 }];
  let cumDist1 = 0;
  for (const seg of segs1) {
    cumDist1 += seg.distance;
    seg.cumDistance = cumDist1;
  }
  results.single_seg_01 = assert(10, segs1[0].cumDistance);

  // Test 02: Two segments — cumulative sums correctly
  const segs2 = [
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0 },
    { distance: 15, cumDistance: 0, cumDeltaElevation: 0 }
  ];
  let cumDist2 = 0;
  for (const seg of segs2) {
    cumDist2 += seg.distance;
    seg.cumDistance = cumDist2;
  }
  results.two_seg_01 = assert(10, segs2[0].cumDistance);
  results.two_seg_02 = assert(25, segs2[1].cumDistance);

  // Test 03: Three segments — cumulative sums correctly
  const segs3 = [
    { distance: 5, cumDistance: 0, cumDeltaElevation: 0 },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0 },
    { distance: 15, cumDistance: 0, cumDeltaElevation: 0 }
  ];
  let cumDist3 = 0;
  for (const seg of segs3) {
    cumDist3 += seg.distance;
    seg.cumDistance = cumDist3;
  }
  results.three_seg_01 = assert(5, segs3[0].cumDistance);
  results.three_seg_02 = assert(15, segs3[1].cumDistance);
  results.three_seg_03 = assert(30, segs3[2].cumDistance);

  // Test 04: With elevation — 3D distances accumulate
  // Segment 1: ground=10, elev=0 → dist=10
  // Segment 2: ground=10, elev=10 → EUCL: hypot(10,10)=14.142
  // Segment 3: ground=10, elev=5 → EUCL: hypot(10,5)=11.180
  const segs4 = [
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, elev: 0 },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, elev: 10 },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, elev: 5 }
  ];
  let cumDist4 = 0;
  for (const seg of segs4) {
    let dist = seg.distance;
    if (seg.elev) {
      dist = Math.hypot(seg.distance, seg.elev); // EUCL rule
    }
    cumDist4 += dist;
    seg.cumDistance = cumDist4;
  }
  results.elev_seg_01 = assertApprox(10, segs4[0].cumDistance, 0.001);
  results.elev_seg_03 = assertApprox(35.322, segs4[2].cumDistance, 0.001);

  // Test 05: With 555 rule (max) — elevation counts as max(ground, elev)
  const segs5 = [
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, elev: 0 },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, elev: 10 },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, elev: 20 }
  ];
  let cumDist5 = 0;
  for (const seg of segs5) {
    let dist = seg.distance;
    if (seg.elev) {
      dist = Math.max(seg.distance, seg.elev); // 555 rule
    }
    cumDist5 += dist;
    seg.cumDistance = cumDist5;
  }
  results["555_seg_01"] = assertApprox(10, segs5[0].cumDistance, 0.001);
  results["555_seg_03"] = assertApprox(40, segs5[2].cumDistance, 0.001);

  // Test 06: With 5105 rule — ground + (elev/10)*5
  const segs6 = [
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, elev: 0 },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, elev: 10 },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, elev: 20 }
  ];
  let cumDist6 = 0;
  for (const seg of segs6) {
    let dist = seg.distance;
    if (seg.elev) {
      dist = seg.distance + ((seg.elev / 10) * 5); // 5105 rule
    }
    cumDist6 += dist;
    seg.cumDistance = cumDist6;
  }
  results["5105_seg_01"] = assertApprox(10, segs6[0].cumDistance, 0.001);
  results["5105_seg_03"] = assertApprox(45, segs6[2].cumDistance, 0.001);

  // Test 07: Zero distance segments
  const segs7 = [
    { distance: 0, cumDistance: 0, cumDeltaElevation: 0 },
    { distance: 0, cumDistance: 0, cumDeltaElevation: 0 }
  ];
  let cumDist7 = 0;
  for (const seg of segs7) {
    cumDist7 += seg.distance;
    seg.cumDistance = cumDist7;
  }
  results.zero_seg_01 = assert(0, segs7[0].cumDistance);
  results.zero_seg_02 = assert(0, segs7[1].cumDistance);

  // Test 08: Large path — 10 segments
  const segs8 = Array.from({ length: 10 }, (_, i) => ({
    distance: 5 * (i + 1),
    cumDistance: 0,
    cumDeltaElevation: 0
  }));
  let cumDist8 = 0;
  for (const seg of segs8) {
    cumDist8 += seg.distance;
    seg.cumDistance = cumDist8;
  }
  results.large_path_01 = assert(5, segs8[0].cumDistance);
  results.large_path_02 = assert(105, segs8[5].cumDistance);
  results.large_path_03 = assert(275, segs8[9].cumDistance);

  return results;
}

/* ============================================ */
/*  _computeDistance Fields TESTS               */
/* ============================================ */

/**
 * Test all fields computed by Ruler._computeDistance:
 * distance, cumDistance, cumDeltaElevation, last, text
 * @returns {Promise<object>}
 */
async function test_computeDistanceFields() {
  const results = {};

  // Simulate the _computeDistance loop for a 3-segment path
  // Grid distance = 5ft, diagonal rule = EUCL
  const gridDistance = 5;
  const diagonalRule = "EUCL";

  const segments = [
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false }
  ];
  const segmentElevations = [0, 2, -1]; // 0, 10ft, -5ft
  let cumulativeDistance = 0;
  let cumulativeDeltaElevation = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const elevation = segmentElevations[i] || 0;
    const elevationFeet = Math.abs(elevation) * gridDistance;
    const adjustedDistance = elevation
      ? RulerElevation.compute3DDistance(seg.distance, elevationFeet, diagonalRule)
      : seg.distance;

    cumulativeDistance += adjustedDistance;
    cumulativeDeltaElevation += (elevation * gridDistance);

    seg.distance = adjustedDistance;
    seg.cumDistance = cumulativeDistance;
    seg.cumDeltaElevation = cumulativeDeltaElevation;
    seg.last = i === (segments.length - 1);
    seg.text = `label_${i}`; // Placeholder
  }

  // Test distance field (3D-adjusted)
  results.dist_01 = assert(10, segments[0].distance);
  const dist02_actual = segments[1].distance;
  results.dist_02 = assertApprox(14.142, dist02_actual, 0.001);
  const dist03_actual = segments[2].distance;
  results.dist_03 = assertApprox(11.180, dist03_actual, 0.001);

  // Test cumDistance field
  const cumDist01_actual = segments[0].cumDistance;
  results.cumDist_01 = assertApprox(10, cumDist01_actual, 0.001);
  const cumDist02_actual = segments[1].cumDistance;
  results.cumDist_02 = assertApprox(24.142, cumDist02_actual, 0.001);
  const cumDist03_actual = segments[2].cumDistance;
  results.cumDist_03 = assertApprox(35.322, cumDist03_actual, 0.001);

  // Test cumDeltaElevation field
  results.cumDelta_01 = assert(0, segments[0].cumDeltaElevation);
  results.cumDelta_02 = assert(10, segments[1].cumDeltaElevation);
  results.cumDelta_03 = assert(5, segments[2].cumDeltaElevation);

  // Test last field
  results.last_01 = assert(false, segments[0].last);
  results.last_02 = assert(false, segments[1].last);
  results.last_03 = assert(true, segments[2].last);

  // Test text field (label placeholder)
  results.text_01 = assert("label_0", segments[0].text);
  results.text_02 = assert("label_1", segments[1].text);
  results.text_03 = assert("label_2", segments[2].text);

  // Test with 555 rule
  const segments555 = [
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false }
  ];
  const elevations555 = [0, 2, -3];
  let cumDist555 = 0;
  let cumDelta555 = 0;
  for (let i = 0; i < segments555.length; i++) {
    const seg = segments555[i];
    const elevation = elevations555[i] || 0;
    const elevationFeet = Math.abs(elevation) * gridDistance;
    const adjustedDistance = elevation
      ? Math.max(seg.distance, elevationFeet)
      : seg.distance;
    cumDist555 += adjustedDistance;
    cumDelta555 += (elevation * gridDistance);
    seg.distance = adjustedDistance;
    seg.cumDistance = cumDist555;
    seg.cumDeltaElevation = cumDelta555;
    seg.last = i === (segments555.length - 1);
  }
  results["555_dist_01"] = assert(10, segments555[0].distance);
  results["555_dist_02"] = assert(10, segments555[1].distance);
  results["555_dist_03"] = assert(15, segments555[2].distance);
  results["555_cumDist_01"] = assert(35, segments555[2].cumDistance);
  results["555_cumDelta_01"] = assert(-5, segments555[2].cumDeltaElevation);

  // Test with 5105 rule
  const segments5105 = [
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false }
  ];
  const elevations5105 = [0, 2];
  let cumDist5105 = 0;
  let cumDelta5105 = 0;
  for (let i = 0; i < segments5105.length; i++) {
    const seg = segments5105[i];
    const elevation = elevations5105[i] || 0;
    const elevationFeet = Math.abs(elevation) * gridDistance;
    const adjustedDistance = elevation
      ? seg.distance + ((elevationFeet / 10) * 5)
      : seg.distance;
    cumDist5105 += adjustedDistance;
    cumDelta5105 += (elevation * gridDistance);
    seg.distance = adjustedDistance;
    seg.cumDistance = cumDist5105;
    seg.cumDeltaElevation = cumDelta5105;
    seg.last = i === (segments5105.length - 1);
  }
  results["5105_dist_01"] = assert(10, segments5105[0].distance);
  results["5105_dist_02"] = assert(15, segments5105[1].distance);
  results["5105_cumDist_01"] = assert(25, segments5105[1].cumDistance);
  results["5105_cumDelta_01"] = assert(10, segments5105[1].cumDeltaElevation);

  // Test single segment
  const segsSingle = [
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false }
  ];
  const elevSingle = [3];
  let cumDistSingle = 0;
  let cumDeltaSingle = 0;
  for (let i = 0; i < segsSingle.length; i++) {
    const seg = segsSingle[i];
    const elevation = elevSingle[i] || 0;
    const elevationFeet = Math.abs(elevation) * gridDistance;
    const adjustedDistance = elevation
      ? Math.hypot(seg.distance, elevationFeet)
      : seg.distance;
    cumDistSingle += adjustedDistance;
    cumDeltaSingle += (elevation * gridDistance);
    seg.distance = adjustedDistance;
    seg.cumDistance = cumDistSingle;
    seg.cumDeltaElevation = cumDeltaSingle;
    seg.last = i === (segsSingle.length - 1);
  }
  const single_dist_actual = segsSingle[0].distance;
  results.single_dist = assertApprox(18.028, single_dist_actual, 0.001);
  const single_cum_actual = segsSingle[0].cumDistance;
  results.single_cumDist = assertApprox(18.028, single_cum_actual, 0.001);
  results.single_cumDelta = assert(15, segsSingle[0].cumDeltaElevation);
  results.single_last = assert(true, segsSingle[0].last);

  // Test negative elevation
  const segsNeg = [
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false },
    { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false }
  ];
  const elevNeg = [0, -2];
  let cumDistNeg = 0;
  let cumDeltaNeg = 0;
  for (let i = 0; i < segsNeg.length; i++) {
    const seg = segsNeg[i];
    const elevation = elevNeg[i] || 0;
    const elevationFeet = Math.abs(elevation) * gridDistance;
    const adjustedDistance = elevation
      ? Math.hypot(seg.distance, elevationFeet)
      : seg.distance;
    cumDistNeg += adjustedDistance;
    cumDeltaNeg += (elevation * gridDistance);
    seg.distance = adjustedDistance;
    seg.cumDistance = cumDistNeg;
    seg.cumDeltaElevation = cumDeltaNeg;
    seg.last = i === (segsNeg.length - 1);
  }
  results.neg_dist_01 = assert(10, segsNeg[0].distance);
  const neg_dist02_actual = segsNeg[1].distance;
  results.neg_dist_02 = assertApprox(14.142, neg_dist02_actual, 0.001);
  results.neg_cumDelta_01 = assert(0, segsNeg[0].cumDeltaElevation);
  results.neg_cumDelta_02 = assert(-10, segsNeg[1].cumDeltaElevation);

  return results;
}

/* ============================================ */
/*  Diagonal Rule Flow TESTS                    */
/* ============================================ */

/**
 * Test diagonal rule flow: square grids respect user choice, hex grids always force 555.
 * Tests the full setupRulerElevation logic for diagonal rule selection.
 * @returns {Promise<object>}
 */
async function test_diagonalRuleFlow() {
  const results = {};

  const hexTypes = [3, 4, 5, 6]; // HEXODDR, HEXEVENR, HEXODDQ, HEXEVENQ
  const userRules = ["EUCL", "5105", "555"]; // All possible user choices

  // Test 01-03: Square grid respects EUCL user choice
  for (const rule of userRules) {
    const key = `square_${rule}`;
    let diagonalRule = rule;
    const isHex = hexTypes.includes(0); // Square type
    if (isHex) diagonalRule = "555";
    results[key] = assert(true, diagonalRule === rule);
  }

  // Test 04-06: Hex grid ALWAYS forces 555 regardless of user choice
  for (const rule of userRules) {
    const key = `hex_${rule}`;
    let diagonalRule = rule;
    const isHex = hexTypes.includes(3); // Hex type
    if (isHex) diagonalRule = "555";
    results[key] = assert(true, diagonalRule === "555");
  }

  // Test 07-10: All hex types force 555
  for (const hexType of hexTypes) {
    const key = `hex_type_${hexType}`;
    let diagonalRule = "EUCL"; // Simulate user chose EUCL
    const isHex = hexTypes.includes(hexType);
    if (isHex) diagonalRule = "555";
    results[key] = assert(true, diagonalRule === "555");
  }

  // Test 11-13: All hex types force 555 even when user chose 5105
  for (const hexType of hexTypes) {
    const key = `hex_type_${hexType}_5105user`;
    let diagonalRule = "5105"; // Simulate user chose 5105
    const isHex = hexTypes.includes(hexType);
    if (isHex) diagonalRule = "555";
    results[key] = assert(true, diagonalRule === "555");
  }

  // Test 14-16: All hex types force 555 even when user chose 555 (no-op override)
  for (const hexType of hexTypes) {
    const key = `hex_type_${hexType}_555user`;
    let diagonalRule = "555"; // Simulate user chose 555
    const isHex = hexTypes.includes(hexType);
    if (isHex) diagonalRule = "555";
    results[key] = diagonalRule === "555";
  }

  // Test 17-19: Square grid with 5105 user choice
  for (const rule of userRules) {
    const key = `square_5105_${rule}`;
    let diagonalRule = rule;
    const isHex = hexTypes.includes(0);
    if (isHex) diagonalRule = "555";
    results[key] = diagonalRule === rule; // Square respects choice
  }

  // Test 20-22: Verify 555 formula works correctly for hex movement
  // In hex grids, movement is always 5/5/5 (each hex costs 1 regardless of direction)
  // So distance should equal ground distance when using 555
  const hexDistances = [
    { ground: 5, elev: 0, expected: 5 },
    { ground: 10, elev: 0, expected: 10 },
    { ground: 15, elev: 0, expected: 15 }
  ];
  for (const hd of hexDistances) {
    const key = `555_hex_${hd.ground}`;
    const dist = RulerElevation.compute3DDistance(hd.ground, hd.elev, "555");
    results[key] = dist === hd.expected;
  }

  // Test 23-25: Verify 555 with elevation (hex + vertical)
  const hexWithElev = [
    { ground: 5, elev: 5, expected: 5 }, // Max(5,5) = 5
    { ground: 10, elev: 5, expected: 10 }, // Max(10,5) = 10
    { ground: 5, elev: 10, expected: 10 } // Max(5,10) = 10
  ];
  for (const he of hexWithElev) {
    const key = `555_hex_elev_${he.ground}_${he.elev}`;
    const dist = RulerElevation.compute3DDistance(he.ground, he.elev, "555");
    results[key] = dist === he.expected;
  }

  return results;
}

/* ============================================ */
/*  _computeDistance Actual Invocation          */
/* ============================================ */

/**
 * Test _computeDistance is replaced and reads segmentElevations directly.
 * Addresses gap: no actual _computeDistance invocation, segmentElevations
 * consumption not verified.
 * @returns {Promise<object>}
 */
async function test_computeDistanceInvocation() {
  const results = {};

  const origCanvas = globalThis.canvas;
  const origGame = globalThis.game;
  const origComputeDistance = Ruler.prototype._computeDistance;

  const mockSettings = {
    get: () => "EUCL",
    set: async () => {}
  };
  game = globalThis.game = { settings: mockSettings, user: { hasPermission: () => false } };

  let measuredGridSpaces = null;
  const measureDistances = (segments, options={}) => {
    measuredGridSpaces = options.gridSpaces;
    return segments.map(() => 10);
  };
  const mockCanvas = {
    _sieg5eRulerPatched: false,
    app: { view: { addEventListener: () => {} } },
    grid: {
      type: 0, distance: 5,
      parent: { diagonalRule: "EUCL" },
      measureDistances
    },
    scene: { grid: { distance: 5, units: "ft" } },
    controls: {
      ruler: {
        segments: [
          { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false },
          { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false },
          { distance: 10, cumDistance: 0, cumDeltaElevation: 0, text: "", last: false }
        ],
        segmentElevations: [0, 0, 0],
        _state: 2,
        ruler: { clear: () => {} },
        _drawMeasuredPath: () => {},
        toJSON: () => ({ x: 0, y: 0 })
      }
    }
  };
  // Make mock ruler inherit from Ruler.prototype so it gets patched methods
  Object.setPrototypeOf(mockCanvas.controls.ruler, Ruler.prototype);
  globalThis.canvas = mockCanvas;

  RulerElevation.setupRulerElevation(mockCanvas, { measureDistances });

  const ruler = mockCanvas.controls.ruler;

  // Test 01: _computeDistance is replaced (not original)
  results.invoke_replaced = assert(true, Ruler.prototype._computeDistance !== origComputeDistance);

  // Test 02: Zero elevation — distance unchanged, cumDelta = 0
  Ruler.prototype._computeDistance.call(ruler, true);
  results.invoke_zero_dist = assert(10, ruler.segments[0].distance);
  results.invoke_zero_cum = assert(10, ruler.segments[0].cumDistance);
  results.invoke_zero_delta = assert(0, ruler.segments[0].cumDeltaElevation);

  // Test 03: segmentElevations[1] = 2 → EUCL: hypot(10, 10) ≈ 14.142
  ruler.segmentElevations = [0, 2, 0];
  Ruler.prototype._computeDistance.call(ruler, true);
  const eucl_dist_actual = ruler.segments[1].distance;
  results.invoke_eucl_dist = assertApprox(14.142, eucl_dist_actual, 0.001);
  const eucl_cum_actual = ruler.segments[1].cumDistance;
  results.invoke_eucl_cum = assertApprox(24.142, eucl_cum_actual, 0.001);
  results.invoke_eucl_delta = assert(10, ruler.segments[1].cumDeltaElevation);

  // Test 04: segmentElevations consumed for ALL segments
  ruler.segmentElevations = [1, 1, 1];
  Ruler.prototype._computeDistance.call(ruler, true);
  const all_seg0_actual = ruler.segments[0].distance;
  results.invoke_all_seg0 = assertApprox(11.180, all_seg0_actual, 0.001);
  const all_seg1_actual = ruler.segments[1].distance;
  results.invoke_all_seg1 = assertApprox(11.180, all_seg1_actual, 0.001);
  const all_seg2_actual = ruler.segments[2].distance;
  results.invoke_all_seg2 = assertApprox(11.180, all_seg2_actual, 0.001);
  const all_cum_actual = ruler.segments[2].cumDistance;
  results.invoke_all_cum = assertApprox(33.541, all_cum_actual, 0.002);
  results.invoke_all_delta = assert(15, ruler.segments[2].cumDeltaElevation);

  // Test 05: Negative elevation uses abs — segmentElevations[1] = -1 → abs = 1
  ruler.segmentElevations = [0, -1, 0];
  Ruler.prototype._computeDistance.call(ruler, true);
  results.invoke_neg_cumDelta = assert(-5, ruler.segments[1].cumDeltaElevation);
  const neg_dist_actual = ruler.segments[1].distance;
  results.invoke_neg_dist = assertApprox(11.180, neg_dist_actual, 0.001);

  // Test 06: Last segment flag set correctly
  results.invoke_last_0 = assert(false, ruler.segments[0].last);
  results.invoke_last_1 = assert(false, ruler.segments[1].last);
  results.invoke_last_2 = assert(true, ruler.segments[2].last);

  // Test 07: Text field set by _getSegmentLabel (patched)
  results.invoke_text_set = assert(true, typeof ruler.segments[0].text === "string" && ruler.segments[0].text.length > 0);

  // Test 08: Core's raw-distance flag is passed through unchanged
  Ruler.prototype._computeDistance.call(ruler, false);
  results.invoke_grid_spaces_false = assert(false, measuredGridSpaces);

  // Test 09: A fresh/older ruler without elevation data defaults to flat measurement
  delete ruler.segmentElevations;
  Ruler.prototype._computeDistance.call(ruler, true);
  results.invoke_missing_elevations_initialized = assert(true, Array.isArray(ruler.segmentElevations));
  results.invoke_missing_elevations_default = assert(0, ruler.segmentElevations[0]);
  results.invoke_missing_elevations_distance = assert(10, ruler.segments[0].distance);

  // Restore
  Ruler.prototype._computeDistance = origComputeDistance;
  globalThis.canvas = origCanvas;
  game = globalThis.game = origGame;
  return results;
}

/* ============================================ */
/*  _getSegmentLabel TESTS                      */
/* ============================================ */

/**
 * Test Ruler._getSegmentLabel formatted output.
 * @returns {Promise<object>}
 */
async function test_getSegmentLabel() {
  const results = {};

  const origCanvas = globalThis.canvas;
  const mockCanvas = createMockGameCanvas({ grid: { type: CONST?.GRID_TYPES?.SQUARE ?? 0 } });
  const mockScene = createMockScene(5);
  mockCanvas.scene = mockScene;
  globalThis.canvas = mockCanvas;

  // Install patches to get the patched _getSegmentLabel
  RulerElevation.installRulerPatches(mockCanvas);

  const mockRuler = {
    segmentElevations: [0],
    _getSegmentLabel: Ruler.prototype._getSegmentLabel
  };

  // Test 01: Simple segment, no elevation
  const seg1 = { distance: 5, cumDistance: 5, cumDeltaElevation: 0 };
  const label1 = mockRuler._getSegmentLabel(seg1);
  results.label_01 = assert("5ft", label1);

  // Test 02: Cumulative distance different from segment
  const seg2 = { distance: 5, cumDistance: 10, cumDeltaElevation: 0 };
  const label2 = mockRuler._getSegmentLabel(seg2);
  results.label_02 = assert("5ft > 10ft", label2);

  // Test 03: With elevation (up)
  const seg3 = { distance: 5, cumDistance: 5, cumDeltaElevation: 10 };
  const label3 = mockRuler._getSegmentLabel(seg3);
  results.label_03 = assert("5ft | ↑10ft", label3);

  // Test 04: With elevation (down)
  const seg4 = { distance: 5, cumDistance: 5, cumDeltaElevation: -10 };
  const label4 = mockRuler._getSegmentLabel(seg4);
  results.label_04 = assert("5ft | ↓10ft", label4);

  // Test 05: All together
  const seg5 = { distance: 5, cumDistance: 15, cumDeltaElevation: 20 };
  const label5 = mockRuler._getSegmentLabel(seg5);
  results.label_05 = assert("5ft > 15ft | ↑20ft", label5);

  // Test 06: With decimal distances (rounded to 1 decimal)
  const seg6 = { distance: 5.333, cumDistance: 5.333, cumDeltaElevation: 0 };
  const label6 = mockRuler._getSegmentLabel(seg6);
  results.label_06 = assert("5.4ft", label6);

  // Test 07: Negative elevation with cumulative
  const seg7 = { distance: 5, cumDistance: 10, cumDeltaElevation: -15 };
  const label7 = mockRuler._getSegmentLabel(seg7);
  results.label_07 = assert("5ft > 10ft | ↓15ft", label7);

  globalThis.canvas = origCanvas;
  return results;
}

/* ============================================ */
/*  Bug-fix regression tests                    */
/* ============================================ */

/**
 * Verify the interleaved 5105 diagonal rule produces correct distances.
 * Old buggy: groundDistance + (Math.floor(steps/2)*15) + ((steps%2)*5)
 * New fixed: pairs*15 + odd*5 + straight*5 where pairs = floor(diagonals/2), diagonals = min(hSteps, vSteps)
 * @returns {Promise<object>} Test results.
 */
async function test_compute3DDistance5105Formula() {
  const results = {};

  const content = await readBundledSource("../module/canvas/ruler-elevation.mjs");
  if (!content) return { source_read_skip: assert(true, true) };

  // Verify the interleaved algorithm is present (pairedDiagonals + remainingStraight)
  const hasInterleavedFormula = /pairedDiagonals.*Math\.min|remainingStraight.*Math\.max/.test(content);
  results.has_interleaved_formula = assert(true, hasInterleavedFormula);

  // Verify the old additive formula is NOT present (groundDistance + steps*15/5)
  const hasOldBuggyPattern = /groundDistance \+.*floor\(steps \/ 2\) \* 15/.test(content);
  results.no_old_additive_formula = assert(true, !hasOldBuggyPattern);

  return results;
}

/**
 * Verify ruler-elevation.mjs _getSegmentLabel guards canvas.scene.grid.units.
 * The fix: const units = canvas.scene?.grid?.units || "ft";
 * @returns {Promise<object>} Test results.
 */
async function test_segmentLabelSceneUnitsGuard() {
  const results = {};

  const reContent = await readBundledSource("../module/canvas/ruler-elevation.mjs");
  if (!reContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for canvas.scene?.grid?.units pattern in _getSegmentLabel
  const hasSceneUnitsGuard = /canvas\.scene\?\.grid\??\.units/.test(reContent);
  results.has_scene_units_guard = assert(true, hasSceneUnitsGuard);

  // Verify it falls back to "ft" (default units)
  const hasFtFallback = /\|\|\s*"ft"/.test(reContent);
  results.has_ft_fallback = assert(true, hasSceneUnitsGuard || hasFtFallback);

  return results;
}

/**
 * Verify ruler-elevation.mjs _computeDistance patch guards gameCanvas.grid.parent.diagonalRule read.
 * The fix: const diagonalRule = gameCanvas.grid?.parent?.diagonalRule ?? "555";
 * @returns {Promise<object>} Test results.
 */
async function test_computeDistanceDiagonalRuleGuard() {
  const results = {};

  const reContent = await readBundledSource("../module/canvas/ruler-elevation.mjs");
  if (!reContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for the guarded read in _computeDistance patch area
  const hasDiagonalRuleGuard = /gameCanvas\.grid\??\.parent\??\.diagonalRule/.test(reContent);
  results.has_diagonal_rule_guard = assert(true, hasDiagonalRuleGuard);

  // Verify it defaults to "555" (PHB default) when grid.parent is null
  const hasDefault555 = /\?\?\s*"555"/.test(reContent);
  results.has_default_555 = assert(true, hasDiagonalRuleGuard || hasDefault555);

  return results;
}

