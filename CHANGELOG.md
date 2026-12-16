# Changelog

All notable changes to the Sieg5e system (forked from Foundry VTT D&D5e) are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [2.4.40] - 2026-12-16

### Fixed
- Group check now reopens the GM tally window after a reload when a check is still active
  - Tally UI hooks are registered during system initialization instead of waiting for the window to be created by the canvas button
- Group check socket messages reject stale and malformed data
  - `end` events must match the active check ID, so a late event from a previous check cannot clear a newer one
  - `start` events with an unknown skill are ignored, and saved checks with malformed results or unknown skills are discarded
  - Results with non-finite totals (`NaN`/`Infinity`) are ignored
- `npm run build:clean` now reuses an existing document `_id` and generates a new 16-character ID for entries without one, instead of writing a document object or `null` into `_id`; pack source writes are now awaited
- The SRD rules compendium safely handles missing disclaimer/spell/magic-item pages and locates chapters by their flags instead of assuming fixed array positions
- Token HP bars no longer draw zero or negative-width temporary HP and Armor Mastery overlays when those pools are very small relative to maximum HP
- Ruler movement now rounds negative elevation changes away from zero on grids whose cell size is not a multiple of 5 ft

### Changed
- Updated development dependencies and tooling
  - ESLint 10 with flat config and `@stylistic` formatting rules, plus Prettier lint/format checks for Better Combat Damage
  - Rollup 4, Vitest 5, Gulp 5, `@foundryvtt/foundryvtt-cli` 3 (verified with NeDB/v10 packs), and current `yargs`/`less`/`@babel` versions
  - CI workflows now use Node 22/24 and current GitHub Actions majors
- Added a `make build-db` target to rebuild the compendium database packs
- Cleared the remaining lint warnings in the root system and personal modules

## [2.4.39] - 2026-12-14

### Added
- Effects can now define a **Duration (Rests)** in their Duration tab (`flags.dnd5e.durationRests`)
  - Every short or long rest consumes one rest; long rests behave exactly like short rests
  - An effect that reaches 0 during a rest stays active until the next rest; when a rest begins with the counter at 0 the effect is disabled and the field is emptied
  - The rest summary chat message lists the effects disabled by that rest
  - An **Effect Applied** selector adds "At Dawn" / "At Dusk" anchoring: "At Dawn" disables the effect at the rest that takes the counter to 0, while "At Dusk" keeps it active for a grace day and disables it at the next rest

### Fixed
- Restored the deprecated `CONFIG.DND5E.damageResistanceTypes` alias (including the `physical` pseudo-type), which was removed from this fork
  - Modules built against dnd5e 2.4 (for example DAE 10.x) read this alias when building their effect editors; without it, opening an effect throws `can't convert undefined to object`
  - The system's own trait UI continues to use `damageTypes` plus the `bypasses` set
- The token HUD hit-point total now includes **Fortitude Points** alongside HP, temporary HP, and Armor Mastery
  - The same combined total is used when an absolute value is typed into the HUD, so entering the displayed number is a no-op and lower numbers damage the combined pool correctly
  - Characters without a Fortitude Point pool are unchanged

### Changed
- The effect duration (rests) controls are injected into the active effect configuration sheet through the `renderActiveEffectConfig` hook instead of replacing the default sheet
  - Module-provided effect sheets (for example Dynamic Active Effects) keep their own editor and now also show the rest-duration fields
  - When DAE's editor is active the rest fieldset is placed before its "Special Duration" block; other sheets receive it at the end of the Duration tab
  - The fieldset is only added once per render and is skipped when the sheet has no Duration tab
- `make install` now deploys the `tests/` directory so the `TestRunner` account can run the runtime suite
  - Deployments without tests (release packages, minimal installs) log a warning and skip the suite instead of failing the dynamic module import with a MIME error
- TestRunner failures now open a copyable report window with the installed system/module versions, the failing path, expected/actual values, and error stacks
- The runtime suite now covers system features (group check, token bars, rest-duration field injection, ability templates, dice helpers, consumables, token z-order) and the personal modules

## [2.4.31] - 2026-08-11

### Added
- New "Expertise Feat" character flag (Feature Flags sheet) that rerolls ones once (`r1=1`) on any ability check the actor has any level of proficiency in
  - Applies to skill checks, tool checks, raw ability tests, and initiative
  - Half-proficiency from Jack of All Trades or Remarkable Athlete counts as proficiency, so unskilled checks also reroll ones when those flags are active
  - Saving throws, death saves, and attacks are unaffected

## [2.4.30] - 2026-08-10

### Fixed
- Text selection in the chat log and UI no longer breaks after pasting into the chat input
  - Firefox produces an empty selection range when double-clicking text whose ancestor chain contains a `user-select: none` element after interacting with a `<textarea>` — Foundry then mistook the empty selection for a token copy
  - Fixed by overriding core's universal `user-select: none` with `html, body, body * { user-select: text }` in `less/dnd5e.less`, keeping the entire document selectable
- Chat log, app window, and journal content are now fully text-selectable (previously blocked by core's global `user-select: none`)

## [2.4.29] - 2026-08-08

### Added
- Path of Lament subclass and its class features to the Sieg5e compendia (`sieg5e-subclasses`, `sieg5e-classfeatures`)

## [2.4.28] - 2026-08-05

### Changed
- Token effect icons and overlays now respect the same z-ordering as the token texture: the effects container was moved from the Token (`InterfaceCanvasGroup`) to the `TokenMesh` (`PrimaryCanvasGroup`), so effects from "behind" tokens no longer render on top of "front" tokens
- Effect icon scale/position is counteracted against the token mesh scale so icons render at their intended size and alignment
- Updated compendium pack data (packs, classfeatures database)

## [2.4.27] - 2026-06-26

### Added
- Group check actor removal: GM can now remove individual actors from the active group check tally
- Dedicated `less/group-check.less` stylesheet for group check UI (compiled into `dnd5e.css`)
- Localization string for the new "Remove" action on group check entries

### Changed
- Group check result card and application template styling improvements
- Simplified `test_todo_28` and `test_todo_29` by replacing duplicated local `clamped()` functions with Foundry's built-in `Math.clamped()`

### Fixed
- Resolved Rollup circular dependency warnings across 6 import chains
  - Group-check: replaced direct `GroupCheckApplication` import from `canvas/group-check.mjs` with Hook-based communication, breaking the `canvas ↔ applications` cycle
  - Tests: extracted shared utilities (`assert`, `assertApprox`, `collectFailures`, `formatFailures`) into `tests/shared.mjs` to eliminate test → test circular imports
- Fixed `inlineDynamicImports` Rollup deprecation warning by using `output.inlineDynamicImports`
- Fixed `clamped is not defined` runtime error in `test_todo_28` — the local `function clamped` was block-scoped inside a `for` loop and inaccessible outside it

## [2.4.26] - 2026-06-22

### Added
- Actor-wide critical threshold and critical damage bonus configuration per attack type (melee weapon, ranged weapon, melee spell, ranged spell) via the flags/bonuses sheet
  - Item critical threshold now subtracts actor-level bonus (floor 1)
  - Item critical damage combines actor-level + item-level bonuses
- Feature type label column (Background, Class, Monster, Race) on character sheet active/passive feature lists

### Changed
- Simplified feature type localizations (removed "Feature" suffix: "Class Feature" → "Class")
- Rewrote bug-fix test suite: simplified source-inspection tests, removed redundant cases

### Fixed
- Resolved 50 lint warnings across `module/documents/actor/actor.mjs`, `tests/bug-fixes.mjs`, and `tests/ruler/tests.mjs`
  - Fixed JSDoc `@param` name mismatches (underscore-prefixed params)
  - Added missing `@returns` declarations on test functions
  - Fixed `catch` keyword spacing to match project style
  - Fixed line length, unnecessary escapes, self-compare, and comment capitalization issues

## [2.4.25] - 2026-06-10

### Fixed
- Clamp CR exponent lookup to max index 30 so NPCs with CR higher than 30 don't crash due to the lack of XP value.

## [2.4.24] - 2026-06-09

### Fixed
- Remove default 1-round duration on newly created temporary effects
- Ensure masterworked icon appears on NPC sheets for items that have it

## [2.4.23] - 2026-06-08

### Added
- Custom ability check formulas

## [2.4.22] - 2026-06-08

### Changed
- Compendium pack updates

## [2.4.21] - 2026-06-07

### Fixed
- Fix ID collision on class features
- Error message for formula simplification
- Tag fixes

## [2.4.20] - 2026-06-03

### Fixed
- Token HP delta display not working
- Various general bug fixes

## [2.4.19] - 2026-06-01

### Added
- Group Check system — real-time group skill check mechanism (GM initiates, players roll, averaged result posted to chat)
- Group Check canvas button

### Changed
- Tests and pack updates after moving `getGridDistance`

## [2.4.18] - 2026-05-26

### Fixed
- Elevation going crazy on ruler movement
- Relative container order on token movement
- Hex grid distance measurement
- 5-10-5 diagonal calculation (truncate and pad elevation array, fallback distance units)
- Prevent double-sorting of tokens

### Changed
- Use string references for `fortitudePointsThreshold` setting
- Cleanup files after pack regeneration
- Remove inline styling from sheets
- Warn if actor doesn't have HP set

## [2.4.17] - 2026-05-24

### Added
- Recharge abilities on a short rest as well (previously only long rest)

### Changed
- Compendium pack updates
- Documentation and formatting cleanup

## [2.4.16] - 2026-05-17

### Added
- Armor Mastery HP (AHP) display in token bar
- Armor mastery fields to default NPC sheet
- Ruler tests (run for TestRunner role only)

### Changed
- Token layering function improvements
- Tests overhaul and updates
- Linting pass

## [2.4.15] - 2026-05-11

### Fixed
- Guard against repatching ruler methods
- Reference fixes

## [2.4.14] - 2026-05-09

### Fixed
- Force 5-5-5 measuring distance for hex grids

## [2.4.13] - 2026-05-09

### Added
- Authentication to curl requests for pack regeneration

### Fixed
- Grid distance units being assumed as feet instead of using scene setting

## [2.4.12] - 2026-05-04

### Added
- Ruler elevation support (3D distance measurement)
  - Mouse wheel scroll to adjust per-segment elevation
  - Arrow key bindings (↑/↓, Numpad8/2) for elevation adjustment
  - Elevation-aware segment labels: "25ft › 75ft | ↑20ft"
  - 3D distance computation using scene diagonal rule
  - Token elevation update after movement (rounded to nearest 5ft)
  - Remote sync of elevation state between clients
  - Custom `_getSegmentLabel` replacement
  - `clear()` resets segment elevations
  - `_removeWaypoint()` pops corresponding elevation slot

### Fixed
- Elevation values being set to 0 incorrectly

## [2.4.11] - 2026-05-02

### Added
- Token sorting by multi-criteria z-order (elevation → size → player/NPC → recently moved)
  - `PrimaryCanvasGroup._sortObjects` override
  - `Container.sortChildren` override on `tokens.objects`
  - `Token5e.lastMoved` static Map for tracking move timestamps

### Changed
- AGENTS.md and documentation updates
- Script updates for pack generation

## [2.4.10] - 2026-04-26

### Changed
- Compendium updates for Sieg5e content
- Feature changes and additions
- Base files and scripts updated

## [2.4.9] - 2026-04-25

### Added
- Sieg5e features and data — Ishiir/Arkaeos compendium content
- New Sieg5e classes, subclasses, class features, optional features, and races

### Changed
- Feature updates for Sieg5e content
- Masterworked icon visibility improvements

## [2.4.8] - 2026-04-22

### Changed
- Wildshape behavior and option label adjustments

## [2.4.7] - 2026-04-21

### Changed
- Polymorphing behavior adjustments

## [2.4.6] - 2026-04-19

### Added
- Armor mastery recovery message on rests

### Fixed
- Download link in system.json

## [2.4.5] - 2026-04-12

### Added
- Icon to set masterworked on the character sheet

## [2.4.4] - 2026-04-12

### Added
- **Fortitude Points system** — High-CR NPCs can spend legendary resistances as damage buffer below configurable HP threshold (default 50%)
  - Multi-layer damage absorption: Armor Mastery HP → Temp HP → HP (down to threshold) → Fortitude Points → remaining HP
  - Configurable threshold via system setting (0-100%)
- **Armor Mastery HP** — Separate NPC hit point pool (`attributes.hp.armor/armormax`)
  - Absorbs damage before regular HP
  - Integrated into `Actor5e.applyDamage()` layer 1
- **Colossal size** support
- **Blade mastery** and **triple advantage** options
- **Masterworked** property for items
- Missing weapons added
- Tests for damage application and armor mastery

### Changed
- Refactored `applyDamage()` to be more extensible with modular damage layers
- Damage scrolling text maxes at target HP
- Delta parts set in common object instead of individual params

### Fixed
- Build process

## [2.4.3-1] - 2026-03-29

### Fixed
- Character creature type fallback: grab from race if exists, default to Humanoid

## [2.4.3] - 2026-03-29

### Fixed
- Missing character details display

## [2.4.2] - 2026-03-28

### Added
- System rename to **Sieg5e**
- Conditions and languages configuration
- Missing tools added to config
- Save bonus selection ability
- Mixed rest option for resource recovery
- Make target for dev deployment
- AGENTS.md documentation

### Changed
- Sheet width adjustments to ensure content fits

## Pre-release (Initial Sieg5e fork) - 2026-03-27

Forked from the official Foundry VTT D&D5e system (upstream commit `69080227`).

Initial changes from upstream:
- Added AGENTS.md guide with project structure and documentation
- Added mixed rest option for resource recovery
- Added conditions and languages configuration
- Added missing tools
- Added ability to select a save bonus
- Renamed system to Sieg5e

---

The Sieg5e fork builds upon the Foundry VTT D&D5e system by [Foundry VTT](https://foundryvtt.com) (used under license). See `system.json` for full version compatibility details.
