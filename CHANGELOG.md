# Changelog

All notable player- and GM-facing changes to the Sieg5e system are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.4.42] - 2026-12-29

### Added
- Ishiir classes now include their spellcasting progression and class spell lists, granting their class spells automatically at the appropriate levels.

## [2.4.41] - 2026-12-27

### Fixed
- Closing the group check tally window while it is still opening now waits for the window to finish opening and closes it once. Repeated open/close actions no longer hang or play overlapping animations.
- Vehicles can now take damage and healing normally using their hit points and temporary hit points without needing Armor Mastery or Fortitude Points. Creatures without hit point data are left unchanged instead of causing an error.
- Invalid damage or healing amounts now show a warning and leave hit point pools unchanged.
- Custom d20 formulas that include minimum rolls or rerolls keep those modifiers. Formula-based advantage and disadvantage combine correctly with other sources: duplicate sources do not add extra dice, and opposing sources cancel to a normal single roll.
- The token HUD hit point bar now uses the combined maximum for HP, temporary HP, Armor Mastery and Fortitude Points, matching the combined value shown. Typing that displayed number back into the HUD leaves the pool unchanged.
- Short and long rests can now be configured to recover Armor Mastery; recovery remains off unless the rest is started with that option or the rest dialog's checkbox is ticked.
- Ending or cancelling a group check while it is already closing no longer runs the shutdown twice. Editing a participant's tally result now refreshes the window immediately.
- Cancelling or closing an area template preview now removes the preview controls cleanly and no longer interferes with other canvas right-click or mouse-wheel actions.
- Advancement choices no longer open the wrong type when their name matches an unrelated system name. Going back from a deleted advancement in the level-up window now restores it correctly.
- Grouped dropdown menus now show translated group labels.
- Rich-text commands continue to work after reloading and are no longer registered twice. Changing the diagonal movement setting before loading a scene no longer logs an error. Validation warnings during startup are logged cleanly. Closing a group sheet no longer keeps links to former members, and stacking consumables while dropping items onto a sheet now finishes the quantity update before continuing.

### Changed
- Temporary HP changes, rest recovery, critical death-save revival and level-up hit point changes now display as scrolling combat text to all connected players and GMs using Better Combat Damage, instead of only the player who triggered the change.
- Regenerating compendium content for one content source no longer deletes entries generated from other sources. Entries for the regenerated source are still added, refreshed or removed as needed, and outdated metadata is updated.
- The automated runtime checks now also cover vehicle damage, invalid damage values, combined token HUD totals, custom/advantage d20 rolls, and token movement/rendering behavior (sort priority, movement tracking, HP bar layers and token effect rendering).
- Runtime tests are now run on demand through the Dev Bridge development module instead of automatically when the TestRunner account logs in. Failures show expected and actual values plus environment details, and the test command exits with a failure status.
  - From the repository root, `make test` or `npm test` runs all test suites, and selected suites can be named in the command.
  - Local development has consistent Make targets for building, linting, formatting, testing, deploying and releasing, with separate GM and player credentials read from the private local rules file.
  - Manual smoke checks for the system and personal modules use Dev Bridge; visual and multi-client checks still use browser automation.
  - The visual smoke check now uses solid-color token textures, captures separate screenshots for size, player-vs-NPC, moved NPC under an equal-size PC, smaller moved NPC above a larger PC, elevation-over-both, and recently-moved combinations, and validates each expected top-token color by sampling the screenshot center pixel.
  - A browser automation session name is no longer confused with a Dev Bridge Foundry session.
- Better Combat Damage, Monster Blocks, Morby Active Effects and Dev Bridge are now available as submodules of the base repository so a clone with submodules can fetch all personal modules.

## [2.4.40] - 2026-12-16

### Fixed
- A GM who reloads while a group check is active sees the tally window reopen and can continue the check.
- Group checks ignore stale or malformed messages. A late end message from a previous check cannot close a newer check, unknown skills and malformed saved checks are discarded, and invalid participant totals are ignored.
- Compendium entries keep stable identities after cleanup, so existing compendium links and references continue to work.
- The SRD rules compendium now tolerates missing disclaimer, spell or magic-item pages and finds chapters reliably.
- Token HP bars no longer draw tiny or invalid temporary HP and Armor Mastery overlays when those pools are very small relative to the token's maximum HP.
- Lowering ruler elevation on grids whose cells are not 5-foot increments now changes the elevation by the expected distance.

### Changed
- Internal build, test and release tooling was updated; there are no player-facing changes in this release.

## [2.4.39] - 2026-12-14

### Added
- Effects can now define a **Duration (Rests)** in their Duration tab.
  - Every short or long rest consumes one rest; long rests behave the same as short rests for this purpose.
  - An effect that reaches 0 during a rest stays active until the next rest. When a rest begins while the counter is already 0, the effect is disabled and its rest-duration field is cleared.
  - The rest summary chat message lists effects that were disabled by that rest.
  - An **Effect Applied** timing selector offers **At Dawn** and **At Dusk**. At Dawn disables the effect on the rest that takes the counter to 0; At Dusk keeps it active for one grace rest and disables it on the following rest.

### Fixed
- Opening an active effect editor with modules such as Dynamic Active Effects installed no longer fails; compatibility with dnd5e effect editors has been restored.
- The token HUD hit-point total now includes Fortitude Points alongside HP, temporary HP and Armor Mastery.
  - Typing the displayed combined total back into the HUD leaves the pool unchanged, and entering a lower number deducts from the combined pool correctly.
  - Characters without a Fortitude Point pool are unchanged.

### Changed
- Rest-duration controls now appear in module-provided effect sheets as well as the standard effect sheet.
  - Dynamic Active Effects keeps its own editor and also shows the rest-duration fields.
  - The rest-duration fields appear once per sheet and are skipped when the sheet has no Duration tab.

## [2.4.31] - 2026-08-11

### Added
- New **Expertise Feat** character flag in the Feature Flags sheet. Characters with any proficiency level reroll natural 1s once on eligible ability checks.
  - Applies to skill checks, tool checks, raw ability tests and initiative.
  - Half-proficiency from Jack of All Trades or Remarkable Athlete counts as proficiency, so those checks also reroll 1s while the flag is active.
  - Saving throws, death saves and attacks are unaffected.

## [2.4.30] - 2026-08-10

### Fixed
- Selecting text in chat logs, windows and journal content works reliably again after using the chat input.
  - Text selection no longer becomes stuck or unexpectedly selects tokens after interacting with the chat box.
  - The entire chat log, application windows and journal content remain selectable.

## [2.4.29] - 2026-08-08

### Added
- Added the Path of Lament subclass and its class features to the Sieg5e compendium content.

## [2.4.28] - 2026-08-05

### Changed
- Effect icons and overlays on overlapping tokens now layer with their tokens. Effects belonging to tokens behind others no longer appear on top of tokens in front.
- Effect icons keep their intended size and alignment when token artwork is scaled.
- Updated compendium content and class feature data.

## [2.4.27] - 2026-06-26

### Added
- GMs can now remove individual actors from an active group check tally.
- Added dedicated styling for the group check window and result card.
- Added localized text for the new **Remove** action on group check entries.

### Changed
- Improved the layout and styling of the group check tally and chat result card.

## [2.4.26] - 2026-06-22

### Added
- Actors can now configure an actor-wide critical threshold and critical damage bonus for each attack type (melee weapon, ranged weapon, melee spell and ranged spell) in the flags and bonuses sheet.
  - Item critical thresholds work with actor-level bonuses, with a minimum threshold of 1.
  - Item critical damage combines actor-level and item-level bonuses.
- Character sheet active and passive feature lists now show a type column for Background, Class, Monster and Race features.

### Changed
- Feature type labels are shorter: "Class Feature" now displays as "Class", matching the other short labels.

## [2.4.25] - 2026-06-10

### Fixed
- NPCs with challenge ratings above 30 no longer cause errors when experience values are calculated.

## [2.4.24] - 2026-06-09

### Fixed
- Newly created temporary effects no longer start with an unwanted 1-round duration.
- The masterworked icon now appears on NPC sheets for items that have the masterworked property.

## [2.4.23] - 2026-06-08

### Added
- Added custom ability check formula support.

## [2.4.22] - 2026-06-08

### Changed
- Updated compendium pack content.

## [2.4.21] - 2026-06-07

### Fixed
- Fixed class features overlapping or replacing one another in compendium content.
- Improved the error message shown when a formula cannot be simplified.
- Corrected compendium tags.

## [2.4.20] - 2026-06-03

### Fixed
- Token hit-point change text now displays correctly.
- Various general bug fixes.

## [2.4.19] - 2026-06-01

### Added
- Added the Group Check system: a GM starts a skill check, players roll normally, and the averaged result is posted to chat when the GM ends the check.
- Added a Group Check button to the canvas controls.

### Changed
- Updated compendium content and grid-distance behavior.

## [2.4.18] - 2026-05-26

### Fixed
- Ruler elevation no longer jumps unexpectedly while moving.
- Token ordering remains consistent after movement.
- Corrected distance measurement on hex grids.
- Corrected 5-10-5 diagonal measurement and elevation handling, including distances when scene units change.
- Token sorting is no longer applied twice.

### Changed
- Cleaned up Fortitude Point threshold handling and sheet styling.
- A warning now appears when an actor has no hit points configured.

## [2.4.17] - 2026-05-24

### Added
- Recharge abilities now also recharge on short rests, not only long rests.

### Changed
- Updated compendium content, documentation and formatting.

## [2.4.16] - 2026-05-17

### Added
- Armor Mastery hit points now appear in the token bar.
- Default NPC sheets now include Armor Mastery fields.

### Changed
- Improved token layering.

## [2.4.15] - 2026-05-11

### Fixed
- Ruler elevation no longer resets or breaks when the ruler is activated again.

## [2.4.14] - 2026-05-09

### Fixed
- Hex grids now use 5-5-5 movement distance.

## [2.4.13] - 2026-05-09

### Fixed
- Grid distance measurements now use the scene's configured units instead of assuming feet.

## [2.4.12] - 2026-05-04

### Added
- Added 3D ruler measurement and elevation support.
  - Scroll the mouse wheel to adjust elevation for the current segment.
  - Use the arrow keys or keypad 8/2 to adjust elevation.
  - Segment labels show cumulative distance and elevation, for example "25ft › 75ft | ↑20ft".
  - Distances use the scene's diagonal movement rule.
  - Tokens move to the measured elevation after confirming movement, rounded to the nearest 5 feet.
  - Adjusted elevation is shared with other connected clients.
  - Cancelling the ruler resets elevation values.

### Fixed
- Fixed elevation values being incorrectly reset to 0.

## [2.4.11] - 2026-05-02

### Added
- Added multi-criteria token sorting: elevation first, then smaller tokens above larger tokens, then player characters above NPCs, then the most recently moved token on top.

### Changed
- Updated documentation and the compendium generation workflow.

## [2.4.10] - 2026-04-26

### Changed
- Updated Sieg5e compendium content and features.

## [2.4.9] - 2026-04-25

### Added
- Added Ishiir and Arkaeos compendium content: new classes, subclasses, class features, optional features and races.

### Changed
- Updated Sieg5e content and improved masterworked icon visibility.

## [2.4.8] - 2026-04-22

### Changed
- Adjusted Wild Shape behavior and option labels.

## [2.4.7] - 2026-04-21

### Changed
- Adjusted polymorph behavior.

## [2.4.6] - 2026-04-19

### Added
- Added an Armor Mastery recovery message on rests.

### Fixed
- Fixed the system download link.

## [2.4.5] - 2026-04-12

### Added
- Added an icon on the character sheet to mark items as masterworked.

## [2.4.4] - 2026-04-12

### Added
- **Fortitude Points** for high-challenge-rating NPCs: legendary resistances can absorb damage once HP falls below a configurable threshold (default 50%).
  - Damage is absorbed in order: Armor Mastery hit points, temporary hit points, regular hit points down to the threshold, Fortitude Points, then remaining hit points.
  - The threshold can be configured from 0% to 100%.
- **Armor Mastery hit points**: a separate hit point pool for NPCs that absorbs damage before regular hit points.
- Added Colossal size support.
- Added Blade Mastery and Triple Advantage roll options.
- Added the Masterworked property for items.
- Added missing weapons.

### Changed
- Damage is now applied consistently across Armor Mastery, temporary hit points, regular hit points and Fortitude Points.
- Scrolling damage text is capped at the target's hit point maximum.

## [2.4.3-1] - 2026-03-29

### Fixed
- Characters without an explicit creature type now derive it from their race and default to Humanoid.

## [2.4.3] - 2026-03-29

### Fixed
- Restored missing character detail display.

## [2.4.2] - 2026-03-28

### Added
- Renamed the system to **Sieg5e**.
- Added conditions and languages configuration.
- Added missing tool entries.
- Added the ability to select a save bonus.
- Added the mixed rest option for resource recovery.

### Changed
- Adjusted sheet widths so content fits correctly.

## Pre-release (Initial Sieg5e fork) - 2026-03-27

Forked from the official Foundry VTT D&D5e system.

Initial player- and GM-facing changes from upstream:
- Added the mixed rest option for resource recovery.
- Added conditions and languages configuration.
- Added missing tools.
- Added the ability to select a save bonus.
- Renamed the system to Sieg5e.

---

The Sieg5e fork builds upon the Foundry VTT D&D5e system by [Foundry VTT](https://foundryvtt.com) (used under license).
