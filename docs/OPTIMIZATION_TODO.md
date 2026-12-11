# Optimization & Fix Plan — Sieg5e 2.4.x

Derived from the six-area audit of 2026-12-10. Each item lists the source location, the reason,
and the fix. Status is updated as work lands.

**Target platform: Foundry Virtual Tabletop V10 (minimum 10.303) only.** API choices in this plan
are validated against the bundled V10 reference (`docs/foundry.js`, `docs/commons.js`), not against
V11+ behaviour. Where V10 and later versions differ, the V10 behaviour wins.

`[x]` done · `[-]` deferred / deliberately not done (reason noted)

**Verification performed:** `npm run lint` clean (0 errors, 0 warnings) · `npm run build` succeeds
(code + css + 18 packs) · `python3 -m py_compile` + `pylint` clean · `make install` deploys · pack
build now runs incrementally (1.5 s when nothing changed). A live Foundry smoke test was **not**
possible in this session (dev server not running, no browser automation available).

---

## Batch A — Correctness (P0)

- [x] A1. `Item5e#rollFormula` passed `rollMode` and the flags object in the wrong slot of
      `Roll#toMessage`, so the `other` roll lost its `flags.dnd5e.roll` payload and ignored the
      user's roll mode. Now flags are a dotted top-level key and `rollMode` is the options argument.
      `module/documents/item.mjs:1611`
- [x] A2. `revertOriginalForm` cloned token data with the legacy global `duplicate()`, which is a
      `JSON.parse(JSON.stringify(...))` round-trip. Switched to `foundry.utils.deepClone`, which
      exists in V10 and is the supported (and faster) equivalent. Not a bug on V10 — a cleanup.
      `module/documents/actor/actor.mjs:2824`
- [x] A3. `flags.transformOptions` guarded with `?? {}` so a malformed polymorph flag no longer
      throws on every prepare. `module/documents/actor/actor.mjs:148`
- [x] A4. `applyDamage` treats a `null` `hp.max` as an uncapped pool (`Infinity` ceiling, fortitude
      threshold disabled) instead of clamping the actor's HP to 0. `actor.mjs:995-1012`
- [x] A5. Pack cleaner guard checked `uses.max` but wrote `duration.value` → now writes
      `uses.max`. `utils/packs.mjs:113`
- [x] A6. `_getRestResourceRecovery` / `_getRestSpellRecovery` return early when the actor has no
      `resources` / `spells` (vehicles, groups). `actor.mjs:2280`, `:2311`
- [x] A7. `_addDataset` keeps explicit falsy values (`dc=0`) instead of dropping them.
      `module/enrichers.mjs:332`
- [x] A8. D20 dialog submit warns and bails when the selected ability key is unknown instead of
      dereferencing `undefined.mod`. `module/dice/d20-roll.mjs:292`
- [x] A9. `_synchronizeActorSpells` no longer reads `save.dc` on spells without a saving throw.
      `module/utils.mjs:394`
- [-] A10. Roll evaluation calls are **unchanged** (`.roll({async: true})` / `.evaluate({async: true})`
      kept). In V10's `Roll#evaluate`, omitting the option logs a `logCompatibilityWarning` and
      defaults to async, so dropping `{async: true}` would spam the console on every roll. The
      explicit form is the correct V10 usage; the option only disappears after V10.

## Batch B — Data-layer performance

- [x] B1. `FormulaField._validateType` short-circuits blank formulas and memoizes successful
      validations (bounded at 1000 entries). Blank is the common case for ~30 field declarations.
      `module/data/fields.mjs:126`
- [x] B2. `_prepareArmorClass` now receives the `rollData` already built by `prepareDerivedData`
      (shallow `attributes` copy + numeric `prof`) instead of calling `getRollData()` a second time,
      and filters `this.items` instead of rebuilding the whole `itemTypes` map.
      `module/documents/actor/actor.mjs:466`
- [x] B3. `_prepareSkills` / `_prepareTools` reuse the ability check bonus computed by
      `_prepareAbilities` — removes 18+ `Roll` parses per prepare. `actor.mjs:403`, `:445`
- [x] B4. `Item5e#getRollData` serializes `this.system.toObject()` rather than the entire item
      document. `module/documents/item.mjs:1723`
- [x] B5. `Advancement.metadata` (and all 7 subclass overrides) memoized per class via a WeakMap,
      with `clearMetadataCache()` called on `i18nInit` so localized titles are not frozen from a
      pre-translation read. `module/documents/advancement/*.mjs`, `dnd5e.mjs:274`
- [x] B6. `getMigrationData()` memoizes its promise, so migrating N packs no longer fetches and
      parses the same two icon maps N+1 times. `module/migration.mjs:468`

## Batch C — UI & canvas performance

- [x] C1. Sheet `getData()` reads `this.actor.system.toObject()` instead of serializing the whole
      actor (items, effects, advancement) to reach `source.system`.
      `module/applications/actor/base-sheet.mjs:107`
- [x] C2. Class journal page runs its five independent preparations through `Promise.all`
      instead of five sequential `await`s. `module/applications/journal/class-sheet.mjs:54`
- [x] C3. Token re-sorts are coalesced to one per animation frame, so an N-token × M-segment ruler
      move no longer triggers N×M sorts of the whole primary group.
      `module/canvas/token.mjs:25`, `:165`
- [x] C4. Ruler redraws are coalesced per frame; `_computeDistance` stays synchronous so callers
      (and the test suite) still observe updated segment data. `module/canvas/ruler-elevation.mjs:59`
- [x] C5. `[[/damage … average]]` memoizes the computed average per resolved formula.
      `module/enrichers.mjs:12`, `:252`
- [x] C6. Attribution tooltips use `mouseenter` instead of the bubbling `mouseover`.
      `module/applications/actor/base-sheet.mjs:625`
- [x] C7. Canvas hooks: token mesh detection learns the real `TokenMesh` constructor from the first
      mesh it compares (`TokenMesh` is not a global in V10) and then uses `instanceof` so subclasses
      are recognised, and the three independent patch/init blocks are wrapped in `try/catch` so one
      failure cannot silently disable token sorting and ruler elevation together.
      `dnd5e.mjs:435`, `:478`, `:491`, `:507`
- [x] C8. `_disableOverriddenFields` builds the override set once and makes a single pass over the
      form instead of querying the whole sheet per override.
      `module/applications/actor/base-sheet.mjs:704`

## Batch D — Build, packs & CI

- [x] D1. Pack fetch uses `curl -fsSL --retry 3` and the recipes run under
      `-eu -o pipefail`; the generator validates the payload shape before writing.
      `Makefile:22`, `generate_ishiir_packs.py`
- [x] D2. Release CI runs `npm run lint` before `Build All`. `.github/workflows/release.yml:88`
- [x] D3. `systemVersion` is read from `system.json` (now `2.4.37` instead of the stale `2.4.9`);
      `coreVersion` is derived from `compatibility.minimum` (V10), not `verified`.
      `generate_ishiir_packs.py`
- [x] D4. `_stats.modifiedTime` is deterministic (equals `createdTime`), and the `Makefile` reset
      hack — whose `grep -v '^sieg5e-'` filter could never match — is deleted.
- [x] D5. `make install` targets an overridable `FOUNDRY_SYSTEM`, drops `--delete`, and excludes
      `tests`, `docs`, `utils`, `.github`, `packs/src`, caches and scratch files.
- [x] D6. Pack clean only rewrites changed files; pack compile skips up-to-date packs (destination
      newer than the source tree, directory mtimes included so deletions invalidate).
      `utils/packs.mjs:192`, `:213`
- [x] D7. Added `make check` (lint + build) and completed `.PHONY`.
- [x] D8. `system.json` `compatibility.verified` was `"11"` on a V10-only system (and was the only
      reason `coreVersion` came out as 11). Set to `"10.303"`, with the stale references in
      `AGENTS.md` and `docs/FEATURES.md` updated to match.

## Batch E — Dead code & structure

- [x] E1. Removed `DND5E.damageResistanceTypes` (deprecated, no readers). `module/config.mjs:1001`
- [-] E2. `indexFromUuid` / `synchronizeActorSpells` are unused internally but are part of the
      public `dnd5e.utils` namespace exposed to modules — kept, with the null-deref fixed (A9).
- [x] E3. Removed the stale `traits.toolProf` defaults (no matching schema field).
      `template.json:387`
- [x] E4. Removed the empty `tests/item/` directory.
- [-] E5. Consumption-target logic is still triplicated across `item-sheet`, `ability-use-dialog`
      and `item.mjs`. Extracting it is a behaviour-bearing refactor (the three copies already
      differ on hit-dice rounding) — it needs its own change with tests, not a drive-by edit.
- [x] E6. `_onToggleItemMasterworked` moved into `ActorSheet5e` and removed from the character and
      NPC sheets.

## Deferred / needs design review

- [-] F1. The sheet filter toggle still re-renders. Doing it in the DOM (the audit's recommendation)
      requires rendering filtered-out items and toggling them in the template, which changes the
      template contract — separate change.
- [-] F2. `AdvancementManager` still calls `clone.reset()` on delete steps. Deleting an item does
      change derived data (AC/HP), so the "skip" needs a correctness review first.
- [-] F3. ApplicationV1 `getData()` → `_prepareContext` (75 overrides). Not applicable while the
      system targets V10 — recorded only so the scale of a future core upgrade is known.
- [-] F4. `Math.clamped` → `Math.clamp`. Keep `Math.clamped`: it is the correct V10 API. Revisit
      only if the target core version changes.
- [-] F5. `GroupActor.members` holds `Actor` instances in a field declared as IDs.
- [-] F6. Rest / final-attribute writes could be batched (`Promise.all`, `updateDocuments`).
- [-] F7. Tests: dedupe `runTest`/mock helpers, replace bundle-regex assertions with behavioural
      tests, refresh `TESTS.md`.
- [-] F8. `setupRulerElevation` re-assigns `grid.measureDistances` and `Ruler.prototype
      ._computeDistance` on every `canvasReady` (outside the idempotency guard). Left as-is on
      purpose: the replacement closure captures the current canvas, and guarding it would cache a
      potentially stale canvas reference.
