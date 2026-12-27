# Foundry Virtual Tabletop - DnD5e Game System (Sieg5e Fork)

![Sieg5e Banner](https://github.com/foundryvtt/dnd5e/blob/v10-dev/media/repo-dnd5e.jpg?raw=true)

This game system for [Foundry Virtual Tabletop](https://foundryvtt.com) provides character sheet and game system
support for the Fifth Edition of the world's most popular roleplaying game.

## Overview

This system provides character sheet support for Actors and Items, mechanical support for dice and rules necessary to
play games of 5th Edition, and compendium content for Monsters, Heroes, Items, Spells, Class Features, Monster
Features, and more!

## Sieg5e Fork Changes

This is a fork of the official [`foundryvtt/dnd5e`](https://github.com/foundryvtt/dnd5e) system with the following customizations:

### Custom Compendium Packs

| Pack | Description |
|------|-------------|
| **Custom Classes** | Additional classes, including Artificer with custom progression and infusions |
| **Custom Subclasses** | House-specific subclass options |
| **Custom Class Features** | Additional class features tied to custom classes |
| **Optional Features** | Additional feats and options (infusions, fighting styles, etc.) |
| **Custom Races** | Additional race options for the Ishiir and Arkaeos settings |

### Custom Code Features

#### Ruler Elevation
- Mouse wheel scroll to adjust vertical elevation while measuring distance
- Supports all three diagonal movement rules:
  - **555**: `max(groundDistance, elevationDistance)`
  - **5105**: ground and elevation steps paired as diagonals (alternating 5-10-5 cost per pair), remaining single-axis steps at grid distance
  - **EUCL**: `sqrt(ground² + elevation²)`
- Displays cumulative elevation in ruler labels (e.g., "25.0ft | ↑15.0ft")
- After movement (SPACEBAR), token elevation is updated (rounded up to nearest 5ft)
- **Elevation syncs to other connected clients** — when you adjust elevation, other players see the adjusted distance on their screen

#### Token Sorting
- Modified token sorting so smaller tokens render on top
- Player tokens render on top of NPC tokens
- More recently moved tokens render on top

#### Armor Mastery & Fortitude Points
- Characters and NPCs gain a separate Armor HP pool (`system.attributes.hp.armor`) that absorbs damage before regular HP
- An armor mastery flag can be set to allow recovery of Armor HP during rests, with rest dialog toggles (`recoverArmorMastery` is also available programmatically, default off)
- High-CR NPCs can spend legendary resistances as Fortitude Points once HP falls below a configurable percentage threshold (default 50%)
- Token HP bars show the combined HP + temporary HP + Armor Mastery + Fortitude Points total and maxima, and render an armor overlay

#### Group Check
- GM-initiated group skill checks with automatic roll capture
- Live tally window with inline result editing and retry-safe open/close/refresh handling
- Averaged result posted to chat on completion

#### Effect Durations in Rests
- Effects can carry a custom duration measured in rests (`flags.dnd5e.durationRests`)
- Choose **At Dawn** to disable the effect on the rest that brings the counter to 0, or **At Dusk** to let it survive that rest and expire on the following one
- Expired effects are reported in the rest summary chat message

#### Damage & Update Integration
- HP-changing actor updates include signed `deltas` metadata for temporary HP, rests, critical death-save revival and advancement completion, allowing modules such as Better Combat Damage to show consistent feedback on every client
- Skill formulas preserve custom d20 modifiers and combine formula advantage/disadvantage with roll options without duplicate modifiers

#### Masterworked Items
- Added `masterworked` property to physical items
- Toggle button on character sheet to mark items as masterworked
- Items can be visually distinguished as masterworked

#### Other Changes
- HP preservation during polymorph (keep original HP by default, revert preserves current HP)
- Optional polymorph temp HP modes: target's HP as temp HP, or druid-level-based temp HP for Wild Shape
- Wild Shape now retains feats, spells, and items
- Font Awesome star icon for marking items as masterworked on character sheet
- Various bug fixes merged from upstream


Images present under the `icons/` directory are distributed under various terms, please see the `icons/LICENSE` file for full details.

The software component of this system is distributed under the MIT license.

## Installation Instructions

To install and use the DnD5e system for Foundry Virtual Tabletop, paste the following URL into the
**Install System** dialog on the Setup menu:

```
https://raw.githubusercontent.com/Regateiro/foundry-dnd5e-ishiir/2.4.x/system.json
```

For manual installation, clone or extract the repository into the `Data/systems/dnd5e` folder.
You may do this by cloning the repository or downloading a zip archive from the
[Releases Page](https://github.com/Regateiro/foundry-dnd5e-ishiir/releases).

## Development

This repository contains the Sieg5e system plus personal modules registered as
Git submodules under `personal_modules/`. Clone with submodules (or initialize
them in an existing checkout):

```bash
git clone --recurse-submodules <repository-url>
# Existing checkout:
git submodule update --init --recursive
```

Install the development dependencies, build, lint, and run the runtime tests:

```bash
npm install
make build             # code + CSS + compendium packs (or npm run build)
make lint              # JavaScript + Python lint
make format            # auto-fix formatting
make check             # lint + build
make test              # runtime suites + visual/socket smoke checks (uses PrivateRules.mak)
make test SUITES="actor ruler"  # selected runtime suites only
# or: npm test         # runtime suites only
```

Run `make help` for the full list of development targets, including `clean`,
`test-manual`, `watch`, `install`, and `release`. Local-only settings such as
`AUTH_TOKEN`, `FOUNDRY_GM_USER`, `FOUNDRY_GM_PASSWORD`, `FOUNDRY_PLAYER_USER`,
and `FOUNDRY_PLAYER_PASSWORD` can be placed in the ignored `PrivateRules.mak`
file; that file exports them to the Make environment for test/smoke recipes.

Runtime tests require a live Foundry VTT client connected to the development
world with the **Dev Bridge** module enabled. Make targets authenticate DevBridge
and the visual check with the GM credentials from `PrivateRules.mak`, and use
both GM and player credentials for the two-client socket check. Direct CLI
invocations can use `FOUNDRY_PASSWORD`/`--password` or an existing session
cookie; see [`personal_modules/DevBridge/README.md`](personal_modules/DevBridge/README.md)
and [`TESTS.md`](TESTS.md). Selected suites can be run with
`make test SUITES="actor ruler"` or `npm test -- actor ruler`.

Deploy the built system and personal modules to the local Foundry data directory
with `make install`. Browser-driven checks are available through
`npm run test:manual -- --mode visual|sockets|harness|suite`; `suite`/`harness`
delegate to DevBridge, while `visual`/`sockets` use `agent-browser` and need the
corresponding browser sessions. The visual mode also requires Python 3 with Pillow
for screenshot pixel validation. `make test-manual` supplies the GM and player
credentials from `PrivateRules.mak` to the browser logins.

Pack generation (`make regenerate-packs-ishiir`) requires `AUTH_TOKEN` and Python
3. Generated files are tracked per source so pruning one source does not remove
entries from another. See [`AGENTS.md`](AGENTS.md) for detailed architecture,
testing, and deployment guidance.

## FAQ

Check the [Wiki](../../wiki) for answers to our most [frequently asked questions](../../wiki/faq).

## Contributing

See the [CONTRIBUTING](/CONTRIBUTING.md) file for information about how you can help this project.

## License & Credits

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

Images present under the `icons/` directory are distributed under various terms — see the `icons/LICENSE` file for full details.

The software component of this system is distributed under the MIT license.
