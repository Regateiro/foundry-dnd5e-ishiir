/**
 * The DnD5e game system for Foundry Virtual Tabletop
 * A system for playing the fifth edition of the world's most popular role-playing game.
 * Author: Atropos
 * Software License: MIT
 * Content License: https://www.dndbeyond.com/attachments/39j2li89/SRD5.1-CCBY4.0License.pdf
 * Repository: https://github.com/foundryvtt/dnd5e
 * Issue Tracker: https://github.com/foundryvtt/dnd5e/issues
 */

// Import Configuration
import DND5E from "./module/config.mjs";
import registerSystemSettings from "./module/settings.mjs";

// Import Submodules
import * as applications from "./module/applications/_module.mjs";
import * as canvas from "./module/canvas/_module.mjs";
import * as dataModels from "./module/data/_module.mjs";
import * as dice from "./module/dice/_module.mjs";
import * as documents from "./module/documents/_module.mjs";
import * as enrichers from "./module/enrichers.mjs";
import * as migrations from "./module/migration.mjs";
import * as utils from "./module/utils.mjs";
import {ModuleArt} from "./module/module-art.mjs";
import {GroupCheckManager} from "./module/canvas/group-check.mjs";
import GroupCheckApplication from "./module/applications/group-check.mjs";

/* -------------------------------------------- */
/*  Define Module Structure                     */
/* -------------------------------------------- */

globalThis.dnd5e = {
  applications,
  canvas,
  config: DND5E,
  dataModels,
  dice,
  documents,
  enrichers,
  migrations,
  utils
};

/* -------------------------------------------- */
/*  Foundry VTT Initialization                  */
/* -------------------------------------------- */

Hooks.once("init", function() {
  globalThis.dnd5e = game.dnd5e = Object.assign(game.system, globalThis.dnd5e);
  console.log(`DnD5e | Initializing the DnD5e Game System - Version ${dnd5e.version}\n${DND5E.ASCII}`);

  // Record Configuration Values
  CONFIG.DND5E = DND5E;
  CONFIG.ActiveEffect.documentClass = documents.ActiveEffect5e;
  CONFIG.Actor.documentClass = documents.Actor5e;
  CONFIG.Item.documentClass = documents.Item5e;
  CONFIG.Token.documentClass = documents.TokenDocument5e;
  CONFIG.Token.objectClass = canvas.Token5e;
  CONFIG.time.roundTime = 6;
  CONFIG.Dice.DamageRoll = dice.DamageRoll;
  CONFIG.Dice.D20Roll = dice.D20Roll;
  CONFIG.MeasuredTemplate.defaults.angle = 53.13; // 5e cone RAW should be 53.13 degrees
  CONFIG.ui.combat = applications.combat.CombatTracker5e;
  game.dnd5e.isV10 = game.release.generation < 11;

  // Register System Settings
  registerSystemSettings();

  // Validation strictness.
  if ( game.dnd5e.isV10 ) _determineValidationStrictness();

  // Configure module art.
  game.dnd5e.moduleArt = new ModuleArt();

  // Remove honor & sanity from configuration if they aren't enabled
  if ( !game.settings.get("dnd5e", "honorScore") ) delete DND5E.abilities.hon;
  if ( !game.settings.get("dnd5e", "sanityScore") ) delete DND5E.abilities.san;

  // Configure trackable & consumable attributes.
  _configureTrackableAttributes();
  _configureConsumableAttributes();

  // Patch Core Functions
  Combatant.prototype.getInitiativeRoll = documents.combat.getInitiativeRoll;

  // Register Roll Extensions
  CONFIG.Dice.rolls.push(dice.D20Roll);
  CONFIG.Dice.rolls.push(dice.DamageRoll);

  // Hook up system data types
  const modelType = game.dnd5e.isV10 ? "systemDataModels" : "dataModels";
  CONFIG.Actor[modelType] = dataModels.actor.config;
  CONFIG.Item[modelType] = dataModels.item.config;
  CONFIG.JournalEntryPage[modelType] = dataModels.journal.config;

  // Register sheet application classes
  Actors.unregisterSheet("core", ActorSheet);
  Actors.registerSheet("dnd5e", applications.actor.ActorSheet5eCharacter, {
    types: ["character"],
    makeDefault: true,
    label: "DND5E.SheetClassCharacter"
  });
  Actors.registerSheet("dnd5e", applications.actor.ActorSheet5eNPC, {
    types: ["npc"],
    makeDefault: true,
    label: "DND5E.SheetClassNPC"
  });
  Actors.registerSheet("dnd5e", applications.actor.ActorSheet5eVehicle, {
    types: ["vehicle"],
    makeDefault: true,
    label: "DND5E.SheetClassVehicle"
  });
  Actors.registerSheet("dnd5e", applications.actor.GroupActorSheet, {
    types: ["group"],
    makeDefault: true,
    label: "DND5E.SheetClassGroup"
  });

  Items.unregisterSheet("core", ItemSheet);
  Items.registerSheet("dnd5e", applications.item.ItemSheet5e, {
    makeDefault: true,
    label: "DND5E.SheetClassItem"
  });
  DocumentSheetConfig.registerSheet(JournalEntryPage, "dnd5e", applications.journal.JournalClassPageSheet, {
    label: "DND5E.SheetClassClassSummary",
    types: ["class"]
  });

  // Inject the rest-based duration controls into the effect config sheet. This uses a render
  // hook rather than a default sheet subclass so module-provided effect sheets (e.g. DAE) keep
  // working and still receive the fields.
  applications.registerEffectDurationFields();

  // Preload Handlebars helpers & partials
  utils.registerHandlebarsHelpers();
  utils.preloadHandlebarsTemplates();

  // Register arrow key bindings for ruler elevation adjustment
  // These PRIORITY keybindings override the core pan keybindings when the ruler is measuring
  canvas.registerElevationKeybindings("dnd5e");

  enrichers.registerCustomEnrichers();

  // Register group check UI hooks and socket listener
  applications.GroupCheckApplication.initialize();
  game.socket.on("system.dnd5e", GroupCheckManager._onSocketMessage);
});

/**
 * Determine if this is a 'legacy' world with permissive validation, or one where strict validation is enabled.
 * @internal
 */
function _determineValidationStrictness() {
  dataModels.SystemDataModel._enableV10Validation = game.settings.get("dnd5e", "strictValidation");
}

/**
 * Update the world's validation strictness setting based on whether validation errors were encountered.
 * @internal
 */
async function _configureValidationStrictness() {
  if ( !game.user.isGM ) return;
  const invalidDocuments = game.actors.invalidDocumentIds.size + game.items.invalidDocumentIds.size
    + game.scenes.invalidDocumentIds.size;
  const strictValidation = game.settings.get("dnd5e", "strictValidation");
  if ( invalidDocuments && strictValidation ) {
    await game.settings.set("dnd5e", "strictValidation", false);
    game.socket.emit("reload");
    foundry.utils.debouncedReload();
  }
}

/**
 * Configure explicit lists of attributes that are trackable on the token HUD and in the combat tracker.
 * @internal
 */
function _configureTrackableAttributes() {
  const common = {
    bar: [],
    value: [
      ...Object.keys(DND5E.abilities).map(ability => `abilities.${ability}.value`),
      ...Object.keys(DND5E.movementTypes).map(movement => `attributes.movement.${movement}`),
      "attributes.ac.value", "attributes.init.total"
    ]
  };

  const creature = {
    bar: [...common.bar, "attributes.hp", "spells.pact"],
    value: [
      ...common.value,
      ...Object.keys(DND5E.skills).map(skill => `skills.${skill}.passive`),
      ...Object.keys(DND5E.senses).map(sense => `attributes.senses.${sense}`),
      "attributes.spelldc"
    ]
  };

  CONFIG.Actor.trackableAttributes = {
    character: {
      bar: [...creature.bar, "resources.primary", "resources.secondary", "resources.tertiary", "details.xp"],
      value: [...creature.value]
    },
    npc: {
      bar: [...creature.bar, "resources.legact", "resources.legres"],
      value: [...creature.value, "details.cr", "details.spellLevel", "details.xp.value"]
    },
    vehicle: {
      bar: [...common.bar, "attributes.hp"],
      value: [...common.value]
    },
    group: {
      bar: [],
      value: []
    }
  };
}

/**
 * Configure which attributes are available for item consumption.
 * @internal
 */
function _configureConsumableAttributes() {
  CONFIG.DND5E.consumableResources = [
    ...Object.keys(DND5E.abilities).map(ability => `abilities.${ability}.value`),
    "attributes.ac.flat",
    "attributes.hp.value",
    ...Object.keys(DND5E.senses).map(sense => `attributes.senses.${sense}`),
    ...Object.keys(DND5E.movementTypes).map(type => `attributes.movement.${type}`),
    ...Object.keys(DND5E.currencies).map(denom => `currency.${denom}`),
    "details.xp.value",
    "resources.primary.value", "resources.secondary.value", "resources.tertiary.value",
    "resources.legact.value", "resources.legres.value",
    "spells.pact.value",
    ...Array.fromRange(Object.keys(DND5E.spellLevels).length - 1, 1).map(level => `spells.spell${level}.value`)
  ];
}

/* -------------------------------------------- */
/*  Foundry VTT Setup                           */
/* -------------------------------------------- */

/**
 * Prepare attribute lists.
 */
Hooks.once("setup", function() {
  CONFIG.DND5E.trackableAttributes = expandAttributeList(CONFIG.DND5E.trackableAttributes);
  game.dnd5e.moduleArt.registerModuleArt();

  // Apply custom compendium styles to the SRD rules compendium.
  if ( !game.dnd5e.isV10 ) {
    const rules = game.packs.get("dnd5e.rules");
    rules.applicationClass = applications.journal.SRDCompendium;
  }
});

/* --------------------------------------------- */

/**
 * Expand a list of attribute paths into an object that can be traversed.
 * @param {string[]} attributes  The initial attributes configuration.
 * @returns {object}  The expanded object structure.
 */
function expandAttributeList(attributes) {
  return attributes.reduce((obj, attr) => {
    foundry.utils.setProperty(obj, attr, true);
    return obj;
  }, {});
}

/* --------------------------------------------- */

/**
 * Perform one-time pre-localization and sorting of some configuration objects
 */
Hooks.once("i18nInit", () => {
  utils.performPreLocalization(CONFIG.DND5E);
  // Advancement metadata caches localized titles/hints, so drop anything built before translations
  // were available.
  documents.advancement.clearMetadataCache();
});

/* -------------------------------------------- */
/*  Foundry VTT Ready                           */
/* -------------------------------------------- */

/**
 * Check whether the runtime test suite is deployed alongside the system.
 *
 * `make install` ships the `tests/` directory for the development world, but
 * release packages and minimal deployments do not include it. Importing a
 * missing file makes the browser log a blocked-module (HTML MIME) error, so
 * probe the URL first and let the runner skip quietly when it is absent.
 * @returns {Promise<boolean>}  Is `tests/tests.mjs` servable as a module?
 */
async function isTestSuiteDeployed() {
  try {
    const response = await fetch(new URL("./tests/tests.mjs", import.meta.url), {
      method: "HEAD",
      cache: "no-store"
    });
    // Some static servers do not implement HEAD; fall back to attempting the import.
    if ( response.status === 405 ) return true;
    if ( !response.ok ) return false;
    return !String(response.headers.get("content-type") ?? "").includes("text/html");
  } catch(err) {
    return false;
  }
}

/**
 * Read the version from a package manifest on disk.
 *
 * Foundry caches package metadata when the server starts, so `game.system.version`
 * and `module.version` can lag behind the files the client actually loaded. The
 * report should describe what is really installed, not the cached metadata.
 * @param {string} path      Manifest URL.
 * @param {string} fallback  Version used when the manifest cannot be read.
 * @returns {Promise<string>}  Version string.
 */
async function readManifestVersion(path, fallback) {
  try {
    const response = await fetch(path, { cache: "no-store" });
    if ( !response.ok ) return fallback;
    const data = await response.json();
    return data.version ?? fallback;
  } catch(err) {
    return fallback;
  }
}

/**
 * Describe the environment in which the test suite ran.
 *
 * The report is meant to be copied verbatim into a bug report, so it includes
 * the versions of the system, core, and every active module.
 * @returns {Promise<string>}  Multi-line environment description.
 */
async function testEnvironmentReport() {
  const activeModules = [...game.modules.values()].filter(module => module.active);
  const [systemVersion, ...moduleVersions] = await Promise.all([
    readManifestVersion(`/systems/${game.system.id}/system.json`, game.system.version),
    ...activeModules.map(module => readManifestVersion(`/modules/${module.id}/module.json`, module.version))
  ]);
  const modules = activeModules
    .map((module, index) => `${module.id}@${moduleVersions[index]}`)
    .sort()
    .join(", ");
  return [
    `Time: ${new Date().toISOString()}`,
    `Foundry: ${game.version}`,
    `System: ${game.system.id} ${systemVersion}`,
    `World: ${game.world.id} (${game.world.title})`,
    `User: ${game.user.name}`,
    `Active modules: ${modules || "none"}`
  ].join("\n");
}

/**
 * Format an expected/actual value for the plain-text failure report.
 * @param {*} value  Value to format.
 * @returns {string}
 */
function formatFailureValue(value) {
  try {
    const json = JSON.stringify(value);
    return json === undefined ? String(value) : json;
  } catch(err) {
    return String(value);
  }
}

/**
 * Build the plain-text report shown when tests fail.
 * @param {Array<{path: string, expected: *, actual: *}>} failures  Collected failures.
 * @returns {Promise<string>}
 */
async function buildFailureReport(failures) {
  const lines = [
    "DND5E Test Failure Report",
    "=========================",
    await testEnvironmentReport(),
    "",
    `Total failures: ${failures.length}`,
    ""
  ];
  for ( const failure of failures ) {
    lines.push(`--- ${failure.path}`);
    lines.push(`expected: ${formatFailureValue(failure.expected)}`);
    lines.push(`actual:   ${formatFailureValue(failure.actual)}`);
    if ( failure.detail ) lines.push(`detail:   ${failure.detail}`);
    if ( failure.stack ) lines.push(`stack:\n${failure.stack}`);
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * Build the plain-text report shown when the test runner itself throws.
 * @param {Error} err  The uncaught error.
 * @returns {Promise<string>}
 */
async function buildErrorReport(err) {
  return [
    "DND5E Test Runner Error",
    "=======================",
    await testEnvironmentReport(),
    "",
    `message: ${err?.message ?? err}`,
    "",
    "stack:",
    err?.stack ?? "(no stack)"
  ].join("\n");
}

/**
 * Show a copyable report window.
 *
 * The textarea holds the report verbatim so it can be pasted into a chat or an
 * issue. The Copy button uses the core clipboard helper and falls back to a
 * manual-copy notification when the browser blocks clipboard access.
 * @param {string} title   Dialog title.
 * @param {string} report  Plain-text report.
 * @returns {Dialog}
 */
function showTestReportDialog(title, report) {
  // Keep a console copy so the report survives a failed clipboard write.
  console.log(`${title}\n${report}`);
  const dialog = new Dialog({
    title,
    content: `
      <div class="dnd5e-test-report">
        <p>Copy this report and paste it into the chat or an issue.</p>
        <textarea readonly style="width: 100%; height: 360px; font-family: monospace; font-size: 12px; white-space: pre; resize: vertical;"></textarea>
      </div>`,
    buttons: {
      copy: {
        icon: '<i class="fas fa-copy"></i>',
        label: "Copy Report",
        callback: async html => {
          const text = html.find("textarea").val() ?? report;
          try {
            await game.clipboard.copyPlainText(text);
            ui.notifications.info("Test report copied to the clipboard.");
          } catch(err) {
            console.error("dnd5e | Could not copy the test report", err);
            ui.notifications.warn("Copy failed; select the report text and copy it manually.");
          }
        }
      },
      close: {
        icon: '<i class="fas fa-times"></i>',
        label: "Close"
      }
    },
    default: "copy",
    render: html => {
      html.find("textarea").val(report);
    }
  }, {
    width: 680,
    resizable: true
  });
  dialog.render(true);
  return dialog;
}

/**
 * Execute the bundled runtime test suite and report the results.
 *
 * The dedicated TestRunner account runs this automatically on every load — that account exists
 * solely to execute the suite, so no opt-in setting is required. Failures are logged per suite to
 * the console, summarized with a notification, and shown in a copyable report window.
 * @returns {Promise<void>}
 */
async function runSystemTests() {
  let tests;
  if ( !(await isTestSuiteDeployed()) ) {
    console.warn("dnd5e | System tests are not deployed; skipping the TestRunner suite. "
      + "Run `make install` from the system repository to deploy the tests/ directory.");
    return;
  }

  try {
    tests = await import("./tests/tests.mjs");
  } catch(err) {
    ui.notifications.error(`Failed to load test suite: ${err.message}`);
    console.error("[BUG-FIXES] Import error:", err);
    showTestReportDialog("DND5E Test Suite Import Error", await buildErrorReport(err));
    return;
  }

  try {
    const results = await tests.runAllTests();

    // Collect all failures with expected/actual values
    const allFailures = [];
    for ( const [moduleName, moduleResult] of Object.entries(results) ) {
      const failures = tests.collectFailures(moduleResult, moduleName);
      allFailures.push(...failures);
    }

    // Print per-suite results for visibility
    for ( const [moduleName, moduleResult] of Object.entries(results) ) {
      const failures = tests.collectFailures(moduleResult, moduleName);
      if ( failures.length > 0 ) {
        console.error(`\n📊 ${moduleName}: ${failures.length} failure(s)`);
        console.error(tests.formatFailures(failures));
      }
    }

    // Overall summary notification
    if ( allFailures.length === 0 ) {
      ui.notifications.info("All tests passed successfully!");
    } else {
      ui.notifications.error(`Test failures: ${allFailures.length} test(s) failed. Check the report window.`);
      console.error(`\n📊 Total: ${allFailures.length} failure(s)`);
      showTestReportDialog("DND5E Test Failures", await buildFailureReport(allFailures));
    }
  } catch(err) {
    ui.notifications.error(`Test runner error: ${err.message}`);
    console.error("[BUG-FIXES] Test run failed:", err);
    showTestReportDialog("DND5E Test Runner Error", await buildErrorReport(err));
  }
}

/**
 * Once the entire VTT framework is initialized, check to see if we should perform a data migration.
 */
Hooks.once("ready", async function() {
  if ( game.dnd5e.isV10 ) {
    // Configure validation strictness.
    _configureValidationStrictness();

    // Apply custom compendium styles to the SRD rules compendium.
    const rules = game.packs.get("dnd5e.rules");
    if ( rules ) rules.apps = [new applications.journal.SRDCompendium(rules)];
  }

  // Wait to register hotbar drop hook on ready so that modules could register earlier if they want to
  Hooks.on("hotbarDrop", (_bar, data, slot) => {
    if ( ["Item", "ActiveEffect"].includes(data.type) ) {
      documents.macro.create5eMacro(data, slot);
      return false;
    }
  });

  // Determine whether a system migration is required and feasible
  // Restore active group check state (all clients — non-GM may have disconnected mid-check)
  const savedCheck = game.settings.get("dnd5e", "activeGroupCheck");
  if ( savedCheck ) {
    GroupCheckManager.restoreFromSetting(savedCheck);
  }

  // The TestRunner account always runs the bundled test suite. Run it after the rest of the ready
  // initialisation so core hooks and client state are in place before the (world-mutating) suite.
  if ( game.user.name === "TestRunner" ) await runSystemTests();

  if ( !game.user.isGM ) return;
  const cv = game.settings.get("dnd5e", "systemMigrationVersion") || game.world.flags.dnd5e?.version;
  const totalDocuments = game.actors.size + game.scenes.size + game.items.size;
  if ( !cv && totalDocuments === 0 ) return game.settings.set("dnd5e", "systemMigrationVersion", game.system.version)
    .catch(err => console.error("Failed to persist migration version:", err));
  if ( cv && !isNewerVersion(game.system.flags.needsMigrationVersion, cv) ) return;

  // Perform the migration
  if ( cv && isNewerVersion(game.system.flags.compatibleMigrationVersion, cv) ) {
    ui.notifications.error("MIGRATION.5eVersionTooOldWarning", {localize: true, permanent: true});
  }
  await migrations.migrateWorld();
});

/* -------------------------------------------- */
/*  Canvas Initialization                       */
/* -------------------------------------------- */

/**
 * Hook that runs when the canvas is fully initialized.
 * Patches the canvas's _sortObjects method to use our custom token sorting logic,
 * then triggers an initial sort of all tokens on the canvas.
 * Also sets up ruler elevation support.
 */
Hooks.on("canvasReady", gameCanvas => {
/**
 * CanvasReady Hook: Custom Token Sorting Override
 *
 * PURPOSE: Replace Foundry's default canvas object sorting with Sieg5e's multi-criteria token
 * ordering system. Two separate overrides are installed:
 *
 *   (1) PrimaryCanvasGroup._sortObjects — intercepts every pairwise comparison during z-ordering.
 *       If both objects are TokenMesh instances, delegates to Token5e.sortTokens(). Otherwise,
 *       falls back to Foundry's original sort for non-token objects (walls, tokens not yet loaded).
 *
 *   (2) TokenLayer.objects.sortChildren — replaces the container-level sort so that when
 *       elevation sorting is enabled by core, same-elevation siblings are still ordered by our
 *       custom rules rather than Foundry's generic document.sort field.
 *
 * WHY NEEDED: Standard Foundry sorts tokens purely by a single numeric field (usually elevation or
 * creation time). D&D 5e combat requires nuanced visual layering:
 *   - Higher-elevation tokens must appear ON TOP of lower ones (taller creatures block shorter)
 *   - Smaller tokens need to be visible — tiny creatures would be invisible under large ogre tokens
 *     without overriding by size
 *   - Player characters should visually override NPCs so the GM can easily track who's whose
 *   - Recently moved tokens briefly go on top for visual feedback during movement
 *
 * Without this, combat becomes confusing: a Tiny Fey hiding behind a Huge Dragon would be completely
 * occluded, and players wouldn't know which of their characters are currently active.
 */
  // Override (1) must be installed exactly once per page.
  //
  // `_sortObjects` is a *static* on the PrimaryCanvasGroup class, and that class outlives any
  // individual scene draw: groups are constructed once in Canvas#initialize() and bound
  // non-writable onto the canvas, and Canvas#tearDown() only clears their children.
  //
  // canvasReady, by contrast, fires from Canvas#draw() — i.e. once per scene navigation, once
  // per Scene update touching grid/dimensions/embedded collections, and on several core setting
  // changes. Re-running this block would capture our own wrapper as `originalSort`, adding one
  // comparison layer per redraw for every non-token pair (walls, tiles, lights, drawings), and
  // would permanently clobber any other module's patch of this static.
  if ( !gameCanvas._sieg5eTokenSortPatched ) {
    gameCanvas._sieg5eTokenSortPatched = true;
    const PrimaryCanvasGroup = globalThis.canvas.primary.constructor;

    // Store the original Foundry sort function so we can fall back to it for non-tokens.
    const originalSort = PrimaryCanvasGroup._sortObjects;

    // Resolve the TokenMesh class from the first mesh that is compared rather than by class name
    // alone: core does not expose `TokenMesh` on `globalThis`, and a name check misses subclasses
    // created by other modules. Falls back to name matching until a real mesh has been seen.
    let TokenMeshClass = globalThis.TokenMesh ?? null;
    const isTokenMesh = obj => {
      if ( TokenMeshClass ) return obj instanceof TokenMeshClass;
      if ( obj?.constructor?.name === "TokenMesh" ) {
        TokenMeshClass = obj.constructor;
        return true;
      }
      return false;
    };

    // Override _sortObjects to intercept token sorting and use our custom logic.
    // This method is called by Foundry whenever objects on the canvas need to be sorted
    // (e.g., for z-index ordering). We check if both objects are TokenMesh instances
    // and if they have valid documents before applying our custom sort order.
    PrimaryCanvasGroup._sortObjects = (a, b) => {
      // Only apply custom sorting when both objects are tokens with valid documents.
      // Otherwise, fall back to the original Foundry sorting behavior.
      if ( isTokenMesh(a) && isTokenMesh(b) && a.document && b.document ) {
        return dnd5e.canvas.Token5e.sortTokens(a.document.object, b.document.object);
      }

      return originalSort.call(PrimaryCanvasGroup, a, b);
    };
  }

  // --- TokenLayer objects container sorting override ---
  //
  // Unlike the static above, this one IS re-installed on every canvasReady, and deliberately so:
  // PlaceableObjectLayer._draw() creates a fresh `objects` container on each draw and assigns
  // core's `_sortObjectsByElevation` to it, and _draw() runs before canvasReady. So the freshly
  // created container always needs re-overriding. The old container is discarded and collected.
  //
  // Purpose: Override _sortObjectsByElevation (set by core when elevationSorting is true)
  // so that same-elevation tokens are sorted by our custom z-order rules instead of
  // the generic document.sort field.
  //
  // Sort order (Token5e.sortTokens): higher elevation on top > smaller tokens > player chars > recently moved.
  const tokensObjects = globalThis.canvas.tokens?.objects;
  if (tokensObjects) {
    tokensObjects.sortChildren = function() {
      this.children.sort((a, b) => dnd5e.canvas.Token5e.sortTokens(a, b));
      this.sortDirty = false;
    };
  }

  // Force an immediate sort of all objects on the canvas (cascades through children).
  try {
    globalThis.canvas.primary.sortChildren();
  } catch(err) {
    console.error("Sieg5e | Failed to sort canvas objects on ready", err);
  }

  // Drop movement timestamps for tokens belonging to scenes that are no longer rendered, so the
  // static map stays bounded across scene navigation.
  try {
    dnd5e.canvas.Token5e.pruneLastMoved();
  } catch(err) {
    console.error("Sieg5e | Failed to prune token movement timestamps", err);
  }

  /**
   * CanvasReady Hook: Ruler Elevation Support Setup
   *
   * PURPOSE: Initialize the full 3D ruler system by calling setupRulerElevation(), which:
   *   (1) Replaces grid.measureDistances with Sieg5e's diagonal-rule-aware implementation
   *   (2) Sets the scene's diagonalRule from game settings (forced to "555" for hex grids)
   *   (3) Patches Ruler._computeDistance to calculate 3D hypotenuse distances per segment
   *   (4) Installs all Ruler prototype patches (toJSON, update, clear, moveToken, etc.)
   *
   * WHY NEEDED: Foundry's ruler can only measure flat ground distance. Without this setup,
   * flying creatures climbing buildings or fighting in multi-level dungeons would get incorrect
   * movement costs. The 3D elevation system lets GMs draw measurement paths that include
   * vertical components, with the ruler computing proper hypotenuse distances using the scene's
   * diagonal rule (PHB/5-5-5, DMG/5/10/5, or Euclidean).
   */
  try {
    const { setupRulerElevation } = canvas;
    setupRulerElevation(gameCanvas, canvas);
  } catch(err) {
    console.error("Sieg5e | Failed to initialize ruler elevation support", err);
  }
});

/* -------------------------------------------- */
/*  Other Hooks                                 */
/* -------------------------------------------- */

Hooks.on("renderChatMessage", documents.chat.onRenderChatMessage);
Hooks.on("getChatLogEntryContext", documents.chat.addChatMessageContextOptions);

Hooks.on("renderChatLog", (_app, html, _data) => documents.Item5e.chatListeners(html));
Hooks.on("renderChatPopout", (_app, html, _data) => documents.Item5e.chatListeners(html));
Hooks.on("getActorDirectoryEntryContext", documents.Actor5e.addDirectoryContextOptions);

// Group check roll capture
Hooks.on("dnd5e.rollSkill", GroupCheckManager._onRollSkill);

// Canvas control button
Hooks.on("getSceneControlButtons", controls => {
  const tokenControls = controls.find(c => c.name === "token");
  if ( !tokenControls ) return;
  tokenControls.tools.push({
    name: "groupcheck",
    title: game.i18n.localize("DND5E.GroupCheck"),
    icon: "fas fa-users",
    button: true,
    visible: game.user.isGM,
    onClick: () => {
      const app = GroupCheckApplication.getInstance();
      if ( app.rendered ) app.close();
      else app.render(true);
    }
  });
});

/* -------------------------------------------- */
/*  Bundled Module Exports                      */
/* -------------------------------------------- */

export {
  applications,
  canvas,
  dataModels,
  dice,
  documents,
  enrichers,
  migrations,
  utils,
  DND5E
};
