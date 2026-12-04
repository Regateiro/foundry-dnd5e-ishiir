# Stability review — Sieg5e 2.4.35 (Foundry V10)

Review of the fork's own additions on top of upstream dnd5e, with implementation status recorded
at the end. Reference platform: Foundry VTT V10 (`docs/foundry.js` in this repo — confirmed V10 by
the presence of `CHAT_MESSAGE_TYPES` and absence of `CHAT_MESSAGE_STYLES`).

**Assumed load:** one world, one GM plus a handful of players, 1–3 scenes with a few hundred tokens,
all clients on V10. Not sized for dozens of clients or thousands of tokens.

## How each finding was verified

| Level | Meaning |
| --- | --- |
| **Proved by arithmetic** | The function was transcribed literally and replayed against the existing suite's data. Used for `applyDamage` only. |
| **Read from the V10 reference** | The core API the patch relies on was read in `docs/foundry.js` at the cited line. Expected to reproduce in game; not executed. |
| **Reasoned** | Follows from the code, but the failure needs a condition I could not construct (e.g. a missing compendium) or a load I could not measure. |

Findings 1–2 and 7–9 were traced against the V10 reference where they rely on core behavior;
finding 3's arithmetic is proved and its expected behavior is now confirmed by the user. Findings
4–6 and 8 are code-traced but need a missing-pack, live-permission, or performance check. No claim
below was executed inside Foundry.

---

## Must fix

### 1. Ruler ignores the "true distance" (Shift) flag — fixed

**Where:** `module/canvas/ruler-elevation.mjs:599-601`

```js
Ruler.prototype._computeDistance = function(_force) {
  const distances = canvas.grid.measureDistances(this.segments, { gridSpaces: true });
```

**Problem.** Core calls this method as `_computeDistance(gridSpaces)` and passes the Shift modifier
through: `measure(destination, {gridSpaces})` → `this._computeDistance(gridSpaces)`
(`docs/foundry.js:32455-32456`), with `gridSpaces: !originalEvent.shiftKey` from `_onMouseMove`.
The replacement names the parameter `_force` and hard-codes `true`, so the flag is dropped. Holding
Shift is supposed to measure raw distance; with the patch every distance is rounded up to whole grid
cells. A one-pixel drag reports a full 5 ft; under the default `555` rule, a one-square diagonal
reports 5 ft instead of its raw ~7.1 ft.

**Fix.** Pass the flag through. Both internal callers (`adjustElevation`, and the `update()` patch)
already pass `true`, so nothing else changes:

```diff
-  Ruler.prototype._computeDistance = function(_force) {
-    const distances = canvas.grid.measureDistances(this.segments, { gridSpaces: true });
+  Ruler.prototype._computeDistance = function(gridSpaces) {
+    const distances = canvas.grid.measureDistances(this.segments, { gridSpaces: gridSpaces ?? true });
```

Safe: the delegated `BaseGrid.prototype.measureDistances` (`docs/foundry.js:33968-33973`) reads only
`canvas.dimensions`, so calling it with the grid layer as `this` is fine.

**If we skip it:** one of the ruler's two documented measurement modes silently stops working.

**How to check:** hold Shift and drag one pixel with the ruler; the label jumps to a full grid cell.

---

### 2. Ruler throws when a synced ruler arrives without elevation data — fixed

**Where:** `module/canvas/ruler-elevation.mjs:189`, `305-306`, `612`

```js
if ( Ruler.prototype._sieg5eElevationPatched ) return;   // :189  (second and later canvasReady)
...
const rulerInstance = globalThis.canvas.controls?.ruler;  // :305  (first canvasReady only)
if ( rulerInstance ) rulerInstance.segmentElevations = [0];
...
const elevation = this.segmentElevations[i] || 0;         // :612  unguarded
```

**Problem.** The instance initialiser at `:305` sits *behind* the idempotency guard at `:189`, so it
runs once per page. Foundry destroys and recreates every `Ruler` object on each canvas draw
(`ControlsLayer#_tearDown` clears `this._rulers`, `_draw` → `drawRulers()` constructs `new cls(u)`
per user — `docs/foundry.js:31991-31994`, `32018-32025`). After the first scene change, every Ruler
is a fresh object with `segmentElevations === undefined`.

Local measurement survives because the patched `clear()` and `_addWaypoint()` recreate the array. The
gap is remote sync: `Ruler#update(data)` restores the array only `if (data.segmentElevations)`, then
calls core's `update()` → `measure()` → `_computeDistance()` → `this.segmentElevations[i]`, which
throws `TypeError` when the payload has no such field. That payload comes from any client running an
older cached bundle (normal in this project: JS changes need a hard refresh, so mixed clients are
routine during development) or from any module that calls `ruler.update()` with core-shaped data.

**Fix.** Make the invariant explicit where it is read; the recompute rewrites the array anyway:

```diff
   Ruler.prototype._computeDistance = function(gridSpaces) {
+    this.segmentElevations ??= [0];
     const distances = canvas.grid.measureDistances(this.segments, { gridSpaces: gridSpaces ?? true });
```

(Optionally also move `:305-306` above the `:189` guard so newly drawn rulers start initialised.)

**If we skip it:** a mixed-version client turns the GM's ruler sync into a console error with no
visual, and the cause is not discoverable from the symptom.

**How to check:** after a scene change, replay a valid core-shaped ruler update without the
`segmentElevations` field on a client with the patch. The patched receiver should throw in
`_computeDistance`; adding `this.segmentElevations ??= [0]` should make that same update render.

---

## Should fix

### 3. Below-threshold HP with FP remaining must take damage from FP first — fixed

**Where:** `module/documents/actor/actor.mjs:982-999`

```js
const hpThreshold = Math.max(Math.ceil(hp.max * game.settings.get("dnd5e", "fortitudePointsThreshold") / 100), 1);
...
const upperHP = Math.clamped(oldHP - damage, hpThreshold, Math.max(0, hp.max + tmpMax));
damage -= (oldHP - upperHP);
const newFP = Math.clamped(oldFP - damage, 0, oldFP);
```

`Math.clamped` is `Math.min(max, Math.max(num, min))` (`docs/commons.js:2685-2687`). If HP is
forced below threshold while FP remains, the current lower bound raises HP to the threshold and
spends FP to compensate. That state is not produced by normal damage flow, but can follow an increase
to the world threshold, a change to max HP, imported data, or a direct HP edit.

The user confirmed the rule: **even in this forced state, further damage must consume FP before
reducing HP**. The current function violates it. For HP 3/10, threshold 5, FP 5, and 2 damage, it
returns HP 5 / FP 1; the required result is HP 3 / FP 3. If HP is 3 with FP 1 and damage is 3, the
required result is HP 1 / FP 0 — only the damage left after FP is gone reaches HP.

**Fix applied.** Positive damage with current HP below threshold now bypasses the HP-to-threshold
step. After FP is consumed, only any remaining damage reaches HP; if none remains, HP is preserved
(even when a temporary maximum reduction is lower than current HP).

Regression cases added to `npcFortitude`:

```js
{ id: "43", desc: "Below-threshold HP takes damage from FP first",
  setup: { thp: 0, hp: 3, fp: 5 }, damage: 2, threshold: 50,
  expected: { thp: 0, hp: 3, fp: 3 } },
{ id: "44", desc: "Damage reaches HP only after FP is exhausted",
  setup: { thp: 0, hp: 3, fp: 1 }, damage: 3, threshold: 50,
  expected: { thp: 0, hp: 1, fp: 0 } },
{ id: "45", desc: "Below-threshold HP is preserved despite a reduced maximum",
  setup: { thp: 0, hp: 3, fp: 5, tempmax: -8 }, damage: 2, threshold: 50,
  expected: { thp: 0, hp: 3, fp: 3 } }
```

The existing scenarios remain unchanged; the new behavior is limited to positive damage when
`oldHP < hpThreshold`.

---

### 4. One throw in the `ready` hook silently skips world migration — guarded

**Where:** `dnd5e.mjs:277-352`

```js
Hooks.once("ready", async function() {
  if ( game.dnd5e.isV10 ) {
    ...
    const rules = game.packs.get("dnd5e.rules");           // :283  may be undefined
    rules.apps = [new applications.journal.SRDCompendium(rules)];
    ...
  await migrations.migrateWorld();                          // :352  same handler
```

**Problem.** The whole handler is one `async` function, so any thrown error before `:352` skips the
migration. If the `dnd5e.rules` pack entry is absent (for example, a broken or mismatched system
manifest), `game.packs.get(...)` is undefined and assigning `rules.apps` throws. This is a defensive
edge case: the pack is declared in this project's `system.json`, so it should exist in a normal
installation. The block runs on every client, including players, before the `!game.user.isGM` return.

**Fix.** Two characters:

```diff
-    const rules = game.packs.get("dnd5e.rules");
-    rules.apps = [new applications.journal.SRDCompendium(rules)];
+    const rules = game.packs.get("dnd5e.rules");
+    if ( rules ) rules.apps = [new applications.journal.SRDCompendium(rules)];
```

**If we skip it:** a schema migration is skipped; the console rejection identifies the startup
failure, while later sheet problems may be blamed on stale data.

---







### 5. The test suite ships in the release bundle and auto-runs on a name match — opt-in added

**Where:** `dnd5e.mjs:286-320`, `tests/actor/tests.mjs:23-24`, `659-684`, `.github/workflows/release.yml:93-95`

**Problem.** The release bundles `tests/tests.mjs` because Rollup uses `inlineDynamicImports`. Before
this change, any `TestRunner` account launched world-mutating tests at `ready`; a thrown setup or test
could leave actors or a changed threshold behind.

**Fix applied.** The suite now runs only when the `TestRunner` user enables the client setting
`runTestsOnReady`; that one-shot setting is reset before importing the suite. Actor deletion, hook
removal, and threshold restoration run in `finally` blocks. The documented TRUSTED test role remains
usable; its live permissions were not verified here.

**Updated.** The one-shot `runTestsOnReady` opt-in described above was later removed. The `TestRunner`
user now always runs the bundled suite automatically when the world finishes loading, with no setting
to enable. Per-suite failures are printed to the browser console and summarized in a notification.

---

## Nice to have

### 6. Multi-segment token movement can repeat expensive canvas sorts

**Where:** `module/canvas/token.mjs:133-145`

```js
_onUpdate(...args) {
  const [data] = args;
  if ( Object.hasOwn(data, "x") || Object.hasOwn(data, "y") ) {
    Token5e.lastMoved.set(this.document.id, Date.now());
    const primary = globalThis.canvas?.primary;
    if ( primary ) primary.sortChildren();
    globalThis.canvas?.tokens?.objects?.sortChildren();
  }
```

**Problem.** `_onUpdate` runs for persisted token position changes and re-sorts both containers. Core
token dragging moves preview clones and submits document updates on drop (`docs/foundry.js:47495-47511`,
`47456-47490`), so the earlier claim that an ordinary drag sorts on every mouse-move was wrong and is
withdrawn. The custom ruler movement does submit one update per token per waypoint segment, so a
multi-token path can trigger repeated full sorts; each sort is ~n·log n comparisons through
`sortTokens`.

**Fix.** This is an optimization, not a proven user-visible defect. Profile a large scene with a
multi-token, multi-waypoint ruler move first. If sorting is a measurable cost, coalesce the sort calls
to one per animation frame, while preserving the immediate sort after updates settle.

**If we skip it:** long multi-token ruler paths on large scenes may do redundant sorting and cause
visible stutter. Ordinary token dragging does not sort per mouse-move.

---

### 7. Token sort updates were ignored by custom z-order — tie-breaker added

**Where:** `dnd5e.mjs:413-424` → `module/canvas/token.mjs:105-134`

**Problem.** Core's comparator includes `TokenDocument#sort` (`docs/foundry.js:39889-39895`), but the
fork prioritizes elevation, size, actor type, and recent movement.

**Fix applied.** `document.sort` now breaks ties only after all Sieg5e criteria tie. This preserves
the existing visual order while allowing sort values to resolve otherwise-equal tokens. A regression
test covers both the tie-break and recent-movement priority.

---

### 8. Ruler elevation broadcasts on every wheel notch and key repeat — coalesced

**Where:** `module/canvas/ruler-elevation.mjs:99-103`

```js
if (game.user.hasPermission("SHOW_RULER")) {
  game.user.broadcastActivity({ ruler: ruler.toJSON() });
}
```

**Problem.** `adjustElevation` runs per wheel event and per key repeat (both bindings set
`repeat: true`), so a held arrow key sends tens of messages per second, each carrying the full
waypoint list, and each receiver recomputes and redraws its ruler. No throttle or coalescing.

**Fix applied.** Intermediate elevation updates are coalesced to one requestAnimationFrame broadcast,
using the latest state. Clearing the ruler cancels a queued broadcast, and the callback verifies the
ruler is still active; an old elevation payload cannot arrive after the end-of-measurement `null`.

**Remaining risk:** actual load impact was not measured, but repeated adjustments no longer emit one
socket event per input event. The Foundry V10 reference confirms each broadcast emits directly to the
socket (`docs/foundry.js:22790-22804).

---

### 9. Pooled HP can exceed base maximum in token HUD data (likely intentional)

**Where:** `module/documents/token.mjs:13-14` adds temporary HP and armor HP to `data.value`, but
only adds `tempmax` to `data.max`. Therefore an actor with 100/100 HP and 20 armor reports 120/100.
The custom `_drawHPBar` separately overlays temporary and armor HP, and `Actor5e.modifyTokenAttribute`
converts edits to damage/healing against those pools. This may be an intentional way to show extra
buffers, just as temporary HP can exceed base max; it is not proven to be a bug.

**Review decision.** Confirm the HUD's aggregate number is intended to include armor as well as
temporary HP. If armor is meant to be a separate bar, do not add it to `data.value`; if it is part of
an aggregate pool, maximum semantics should account for `armormax` and `tempmax`, not current armor.
Do not blindly add current armor to the maximum.

### 10. Ending a group check can fail on a stale skill key — guarded

**Where:** `module/canvas/group-check.mjs:125` — `CONFIG.DND5E.skills[activeCheck.skill].label`, no
optional chaining, while `getSkillLabel()` three methods below already uses `?.label ?? ""`. The
active check is persisted in a world setting and restored at `ready`; if the stored skill key is no
longer in the config, `end()` throws before posting/clearing the tally. The Cancel button still works,
so this is not impossible to end.
**Fix applied:** `end()` now reuses `getSkillLabel()`, which safely handles a missing skill label.

---

## Considered and cleared

Recorded so they are not re-investigated:

- **`Math.clamped` semantics** (`docs/commons.js:2685`): standard `min(max(...))`. The `applyDamage`
  transcription reproduces 54/54 declarative cases in `tests/actor/tests.mjs`, so the model is exact.
- **Negative `tempmax` (max-HP penalty) does not leak into FP.** Replayed: HP 10/10, `tempmax -8`,
  FP 3, 1 damage → HP 2, FP 3. The HP step absorbs the difference and `clamped` takes the max bound.
  `hpThreshold` is derived from `hp.max` only, so an effect cannot push the threshold above the
  effective max.
- **`diagonalRule` placement** (`module/canvas/grid.mjs`, `setupRulerElevation`): the writer
  (`gameCanvas.grid.parent.diagonalRule`) and the reader (`this.parent.diagonalRule`, `this` being
  the same grid layer) resolve to the same object, `InterfaceCanvasGroup`. Consistent.
- **`BaseGrid.prototype.measureDistances` called with the grid layer as `this`**: safe, it reads only
  `canvas.dimensions`.
- **Token bar totals above base max** are not automatically a defect: temporary HP is already an
  additional current pool, and the custom bar draws extra pools as overlays. Finding 9 is therefore
  a display-contract question, not a claim that the HUD is broken.
- **Source map package size** is a deployment-size trade-off, not a stability issue. The compiled
  bundle references `dnd5e-compiled.mjs.map` with `sourceMappingURL`, so it is used by developer tools.
- **`_sortObjects` guard** checks `a.document` but not `a.document.object`, which `sortTokens` then
  dereferences. No reachable case found (mesh and placeable are created and destroyed together), so
  not reported as a finding.

## Withdrawn from the first draft

The first pass claimed `applyDamage` could heal an NPC with damage, revive a downed NPC, and drain FP
through healing, as defects in normal combat. **Those claims are withdrawn for normal combat:** HP
cannot pass below threshold while FP remain through the ordinary damage flow. The user has now
confirmed the rule for an externally forced below-threshold state: FP must absorb further damage
before HP. Finding 3 is therefore a real edge-case defect, and its guard/tests are no longer
conditional.

## Not reviewed

- The ~100 upstream sheet / advancement / item application files under `module/applications/` and
  `module/data/`.
- `module/migration.mjs` (653 lines) line by line.
- Compendium data (`packs/`, `json/`), Handlebars templates, LESS.
- `tests/bug-fixes.mjs` and `tests/ruler/` were not scanned for `fp` assertions.
- Nothing was executed inside Foundry; the in-game suite, HUD display behavior and the `TestRunner`
  permission question in finding 5 are still open.

## Implementation status

**Applied:** findings 1–5, 7, 8, and 10. Added regressions for Shift distance forwarding, absent
ruler elevation data, below-threshold FP-first damage, token sort tie-breaking, and ruler broadcast
coalescing. Actor test actors, hook listeners, and the threshold setting are now cleaned up in
`finally`. The one-shot `runTestsOnReady` client opt-in was later removed; the `TestRunner` user now
always runs the bundled suite automatically on `ready`.

**Deferred:** finding 6's position-sort batching needs in-Foundry profiling before changing render
timing. Finding 9's pooled HP display is unchanged because temporary/armor HP may intentionally exceed
base maximum; a product decision is still needed.

**Checks:** `npm run lint`, full `npm run build`, and JSON parsing for `lang/en.json` and `system.json`
passed. The Foundry-only runtime suites were not run in this environment.
