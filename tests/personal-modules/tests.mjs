/**
 * Runtime validation for the personal modules installed alongside the system.
 *
 * The modules live in separate repositories and are installed under
 * `Data/modules`, so every group is skipped gracefully when its module is not
 * present or not active. Pure helpers are imported straight from the installed
 * module sources, which keeps the assertions deterministic and independent of
 * sheet rendering.
 */

import { assert, waitFor, withGM, withoutGM } from "../shared.mjs";

const BCD_ID = "bettercombatdamage";
const MONSTER_BLOCK_ID = "monsterblock";
const MORBY_ID = "morby-active-effects";

/* -------------------------------------------- */
/*  Helpers                                     */
/* -------------------------------------------- */

/**
 * Is a module installed and active in this world?
 * @param {string} id  Module id.
 * @returns {boolean}
 */
function isActive(id) {
  return Boolean(game.modules.get(id)?.active);
}

/**
 * Record a skipped module without failing the suite.
 * @param {string} id  Module id.
 * @returns {object}
 */
function skipped(id) {
  console.warn(`[TEST] personal-modules.${id} skipped: module is not installed or not active`);
  return { skipped: { expected: `${id} active`, actual: "not installed/active" } };
}

/**
 * Read the registered setting configuration (not the stored user value).
 * @param {string} key  Fully qualified setting key (`moduleId.settingKey`).
 * @returns {object|undefined}
 */
function settingConfig(key) {
  return game.settings.settings.get(key);
}

/**
 * Render a pre-update snapshot as `key:value,key:value` for assertions.
 * @param {object|undefined} snapshot  Snapshot returned by `consumePreUpdateValues`.
 * @returns {string}
 */
function snapshotEntries(snapshot) {
  return Object.entries(snapshot ?? {}).map(([key, value]) => `${key}:${value}`).join(",");
}

/**
 * Convert a Set/array-like value into a plain array.
 * @param {Iterable<string>|undefined} value  Source collection.
 * @returns {string[]}
 */
function toList(value) {
  if ( !value ) return [];
  return Array.from(value);
}

/**
 * Reject a promise that does not settle within a timeout.
 * @param {Promise} promise  Promise to guard.
 * @param {number} timeout   Timeout in milliseconds.
 * @param {string} label     Label used in the error message.
 * @returns {Promise<*>}
 */
function withTimeout(promise, timeout, label) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeout}ms`)), timeout);
    })
  ]).finally(() => {
    if ( timer ) clearTimeout(timer);
  });
}

/**
 * Import a module source file, reporting the failure as a test result instead
 * of rejecting the whole suite.
 * @param {string} path  Absolute URL of the module file.
 * @returns {Promise<{module?: object, failure?: object}>}
 */
async function loadModuleSource(path) {
  try {
    return { module: await import(path) };
  }
  catch(err) {
    console.error(`[TEST] Failed to import ${path}`, err);
    return { failure: assert(path, `import failed: ${err.message}`) };
  }
}

/* -------------------------------------------- */
/*  Better Combat Damage                        */
/* -------------------------------------------- */

/**
 * Validate the Better Combat Damage module.
 * @returns {Promise<object>} Test results.
 */
async function testBetterCombatDamage() {
  if ( !isActive(BCD_ID) ) return skipped(BCD_ID);

  const results = {};

  // Settings are registered with the expected defaults.
  const settingKeys = [
    "scrollTextEnabled",
    "scrollTextSizeMode",
    "scrollTextFixedSize",
    "scrollTextMinSize",
    "scrollTextMaxSize",
    "scrollTextMaxDamage",
    "hitPointsEnabled",
    "legendaryResistanceEnabled",
    "hitPointsDamageColor",
    "hitPointsHealingColor",
    "tempHitPointsColor",
    "armorMasteryPointsColor",
    "legendaryResistanceColor"
  ];
  for ( const key of settingKeys ) {
    results[`setting_${key}`] = assert(true, Boolean(settingConfig(`${BCD_ID}.${key}`)));
  }

  results.scroll_mode_default = assert("Enabled", settingConfig(`${BCD_ID}.scrollTextEnabled`)?.default);
  results.size_mode_default = assert("Fixed", settingConfig(`${BCD_ID}.scrollTextSizeMode`)?.default);
  results.fixed_size_default = assert(48, settingConfig(`${BCD_ID}.scrollTextFixedSize`)?.default);
  results.min_size_default = assert(28, settingConfig(`${BCD_ID}.scrollTextMinSize`)?.default);
  results.max_size_default = assert(48, settingConfig(`${BCD_ID}.scrollTextMaxSize`)?.default);
  results.max_damage_default = assert(50, settingConfig(`${BCD_ID}.scrollTextMaxDamage`)?.default);
  results.hit_points_enabled_default = assert(true, settingConfig(`${BCD_ID}.hitPointsEnabled`)?.default);
  results.legendary_resistance_default = assert(
    true, settingConfig(`${BCD_ID}.legendaryResistanceEnabled`)?.default
  );
  results.scroll_mode_choices = assert(true, ["Enabled", "Combat", "Disabled"].every(
    mode => settingConfig(`${BCD_ID}.scrollTextEnabled`)?.choices?.[mode]
  ));
  results.size_mode_choices = assert(true, ["Fixed", "Dynamic"].every(
    mode => settingConfig(`${BCD_ID}.scrollTextSizeMode`)?.choices?.[mode]
  ));

  // Color defaults survive the ColorPicker registration path.
  results.damage_color_default = assert("#FF0000FF", settingConfig(`${BCD_ID}.hitPointsDamageColor`)?.default);
  results.healing_color_default = assert("#00FF00FF", settingConfig(`${BCD_ID}.hitPointsHealingColor`)?.default);
  results.temp_color_default = assert("#00FFFFFF", settingConfig(`${BCD_ID}.tempHitPointsColor`)?.default);
  results.armor_color_default = assert("#888888FF", settingConfig(`${BCD_ID}.armorMasteryPointsColor`)?.default);
  results.legendary_color_default = assert("#FFB300FF", settingConfig(`${BCD_ID}.legendaryResistanceColor`)?.default);

  // The lib-wrapper module is required to replace the system's default scrolling text.
  results.lib_wrapper_active = assert(true, isActive("lib-wrapper"));
  if ( results.lib_wrapper_active.passed ) {
    let threw = false;
    try {
      // The override must be a no-op: the system method would throw on this bare object.
      CONFIG.Actor.documentClass.prototype._displayScrollingDamage.call({}, -5);
    }
    catch(err) {
      threw = true;
    }
    results.default_scrolling_text_overridden = assert(false, threw);
  }

  // Pure helpers from the installed module source.
  const { module: utils, failure } = await loadModuleSource(`/modules/${BCD_ID}/scripts/utils.js`);
  if ( failure ) {
    results.utils_import = failure;
    return results;
  }

  results.resource_order = assert("ahp,thp,hp,fp", utils.RESOURCES.map(r => r.key).join(","));
  results.resource_paths = assert(
    "system.attributes.hp.armor|system.attributes.hp.temp|system.attributes.hp.value|system.resources.legres.value",
    utils.RESOURCES.map(r => r.path).join("|")
  );
  results.hp_damage_color = assert("red", utils.RESOURCES[2].color(
    { hitPointsDamageColor: "red", hitPointsHealingColor: "green" }, -3
  ));
  results.hp_healing_color = assert("green", utils.RESOURCES[2].color(
    { hitPointsDamageColor: "red", hitPointsHealingColor: "green" }, 3
  ));

  results.displayable_zero = assert(false, utils.isDisplayable(0));
  results.displayable_damage = assert(true, utils.isDisplayable(-5));
  results.displayable_healing = assert(true, utils.isDisplayable(7));
  results.displayable_undefined = assert(false, utils.isDisplayable(undefined));
  results.displayable_nan = assert(false, utils.isDisplayable(Number.NaN));

  results.fixed_default_size = assert(48, utils.fontSizeFor(12));
  results.fixed_custom_size = assert(32, utils.fontSizeFor(-12, { fixedSize: 32 }));
  results.fixed_invalid_size = assert(48, utils.fontSizeFor(12, { fixedSize: "huge" }));
  results.fixed_min_clamp = assert(1, utils.fontSizeFor(12, { fixedSize: 0 }));
  results.fixed_max_clamp = assert(200, utils.fontSizeFor(12, { fixedSize: 1000 }));

  results.dynamic_min = assert(20, utils.fontSizeFor(0, {
    dynamic: true, minSize: 20, maxSize: 60, maxDamage: 50
  }));
  results.dynamic_mid = assert(40, utils.fontSizeFor(25, {
    dynamic: true, minSize: 20, maxSize: 60, maxDamage: 50
  }));
  results.dynamic_max = assert(60, utils.fontSizeFor(50, {
    dynamic: true, minSize: 20, maxSize: 60, maxDamage: 50
  }));
  results.dynamic_overshoot = assert(60, utils.fontSizeFor(500, {
    dynamic: true, minSize: 20, maxSize: 60, maxDamage: 50
  }));
  results.dynamic_negative_uses_absolute = assert(40, utils.fontSizeFor(-25, {
    dynamic: true, minSize: 20, maxSize: 60, maxDamage: 50
  }));
  results.dynamic_swapped_bounds = assert(20, utils.fontSizeFor(0, {
    dynamic: true, minSize: 60, maxSize: 20, maxDamage: 50
  }));
  results.dynamic_zero_threshold = assert(48, utils.fontSizeFor(5, {
    dynamic: true, minSize: 16, maxSize: 48, maxDamage: 0
  }));

  // Persisted enum values and the settings getters must stay stable.
  const { module: settings, failure: settingsFailure } = await loadModuleSource(
    `/modules/${BCD_ID}/scripts/settings.js`
  );
  if ( settingsFailure ) {
    results.settings_import = settingsFailure;
    return results;
  }
  results.module_id = assert(BCD_ID, settings.MODULE_ID);
  results.scroll_mode_values = assert("Enabled,Combat,Disabled", [
    settings.ScrollTextMode.ALWAYS,
    settings.ScrollTextMode.COMBAT,
    settings.ScrollTextMode.DISABLED
  ].join(","));
  results.size_mode_values = assert("Fixed,Dynamic", [
    settings.ScrollTextSizeMode.FIXED,
    settings.ScrollTextSizeMode.DYNAMIC
  ].join(","));
  results.setting_getter_count = assert(13, Object.keys(settings.BCDSettings).length);
  results.setting_getter_value = assert(
    game.settings.get(BCD_ID, "scrollTextFixedSize"),
    settings.BCDSettings.scrollTextFixedSize
  );

  // ActorUtils powers the update hook: path reads, snapshots, deltas, and text.
  const { ActorUtils } = utils;
  results.get_data_nested = assert(7, ActorUtils.getDataValue({ a: { b: { c: 7 } } }, "a.b.c"));
  results.get_data_flat_key = assert(10, ActorUtils.getDataValue({
    "system.attributes.hp.value": 10,
    system: { attributes: { hp: { value: 3 } } }
  }, "system.attributes.hp.value"));
  results.get_data_missing = assert(undefined, ActorUtils.getDataValue({ a: 1 }, "b.c"));

  const fakeActor = {
    id: "bcd-actorutils-test",
    system: {
      attributes: { hp: { value: 10, armor: 5, temp: 2 } },
      resources: { legres: { value: 3 } }
    }
  };
  try {
    ActorUtils.capturePreUpdateValues(fakeActor, { "system.attributes.hp.value": 7 });
    results.snapshot_only_touched = assert("hp:10", snapshotEntries(ActorUtils.consumePreUpdateValues(fakeActor)));
    results.snapshot_consumed = assert(undefined, ActorUtils.consumePreUpdateValues(fakeActor));

    ActorUtils.capturePreUpdateValues(fakeActor, { "system.attributes.hp.value": 7 });
    ActorUtils.capturePreUpdateValues(fakeActor, { "system.attributes.prof": 3 });
    results.snapshot_cleared_unrelated = assert(undefined, ActorUtils.consumePreUpdateValues(fakeActor));

    ActorUtils.capturePreUpdateValues(fakeActor, {
      "system.attributes.hp.armor": 1,
      "system.resources.legres.value": 1
    });
    results.snapshot_multiple = assert("ahp:5,fp:3", snapshotEntries(ActorUtils.consumePreUpdateValues(fakeActor)));
  }
  finally {
    ActorUtils._preUpdateValues.delete(fakeActor.id);
  }

  const deltas = ActorUtils.computeDeltas(
    { ahp: 5, thp: 2, hp: 10, fp: 3 },
    { "system.attributes.hp.armor": 5, "system.attributes.hp.value": 7 }
  );
  results.delta_hp = assert(-3, deltas?.hp);
  results.delta_ahp = assert(0, deltas?.ahp);
  results.delta_untouched = assert(undefined, deltas?.thp);
  results.deltas_null_snapshot = assert(null, ActorUtils.computeDeltas(null, {}));
  results.has_delta_none = assert(false, ActorUtils.hasAnyDelta({ hp: 0, ahp: 0, thp: 0, fp: 0 }));
  results.has_delta_some = assert(true, ActorUtils.hasAnyDelta({ hp: 0, ahp: -2 }));
  results.has_delta_null = assert(false, ActorUtils.hasAnyDelta(null));

  let scrollingThrew = false;
  try {
    ActorUtils.displayScrollingText(null, -5);
    ActorUtils.displayScrollingText({ getActiveTokens: () => [] }, 0);
    ActorUtils.displayScrollingText({ getActiveTokens: () => [{ visible: false, renderable: true }] }, -5);
    ActorUtils.displayScrollingText({ getActiveTokens: () => [{ visible: true, renderable: false }] }, -5);
  }
  catch(err) {
    scrollingThrew = true;
  }
  results.scrolling_text_noops = assert(false, scrollingThrew);

  results.resources_enabled = assert("true,true,true,true", utils.RESOURCES.map(
    resource => resource.enabled({ hitPointsEnabled: true, legendaryResistanceEnabled: true })
  ).join(","));
  results.resources_disabled = assert("false,false,false,false", utils.RESOURCES.map(
    resource => resource.enabled({ hitPointsEnabled: false, legendaryResistanceEnabled: false })
  ).join(","));
  results.resource_ahp_color = assert("gray", utils.RESOURCES[0].color({ armorMasteryPointsColor: "gray" }));
  results.resource_thp_color = assert("cyan", utils.RESOURCES[1].color({ tempHitPointsColor: "cyan" }));
  results.resource_fp_color = assert("gold", utils.RESOURCES[3].color({ legendaryResistanceColor: "gold" }));

  // Update-hook integration: applyDamage must call the display helper once per resource in
  // AHP -> THP -> HP -> FP order, using the registered settings. Stub the display helper
  // instead of the canvas so the test stays independent of token rendering.
  const originalDisplay = ActorUtils.displayScrollingText;
  const originalMode = game.settings.get(BCD_ID, "scrollTextEnabled");
  const originalHPEnabled = game.settings.get(BCD_ID, "hitPointsEnabled");
  const originalFPEnabled = game.settings.get(BCD_ID, "legendaryResistanceEnabled");
  const captures = [];
  let scrollActor;
  try {
    await game.settings.set(BCD_ID, "scrollTextEnabled", "Enabled");
    await game.settings.set(BCD_ID, "hitPointsEnabled", true);
    await game.settings.set(BCD_ID, "legendaryResistanceEnabled", true);

    scrollActor = await Actor.create({
      name: "BCD Scroll Text Test NPC",
      type: "npc",
      system: {
        attributes: { hp: { value: 100, max: 100, temp: 10, armor: 30, armormax: 30 } },
        resources: { legres: { value: 3, max: 3 } }
      }
    });

    ActorUtils.displayScrollingText = (actor, delta, options) => {
      captures.push({ actor, delta, options });
    };

    // 200 damage always crosses the Fortitude threshold regardless of its configured
    // percentage: armor -30, temp -10, HP -100 (clamped at 0), FP -3.
    await scrollActor.applyDamage(200);
    await waitFor(() => captures.length >= 4, 2000);
    results.scroll_text_count = assert(4, captures.length);
    results.scroll_text_order = assert("-30,-10,-100,-3", captures.map(entry => entry.delta).join(","));

    const sizeOptions = {
      dynamic: settings.BCDSettings.scrollTextSizeMode === settings.ScrollTextSizeMode.DYNAMIC,
      fixedSize: settings.BCDSettings.scrollTextFixedSize,
      minSize: settings.BCDSettings.scrollTextMinSize,
      maxSize: settings.BCDSettings.scrollTextMaxSize,
      maxDamage: settings.BCDSettings.scrollTextMaxDamage
    };
    results.scroll_text_sizes = assert(
      [-30, -10, -100, -3].map(delta => utils.fontSizeFor(delta, sizeOptions)).join(","),
      captures.map(entry => entry.options?.fontSize).join(",")
    );
    results.scroll_text_colors = assert(
      [
        game.settings.get(BCD_ID, "armorMasteryPointsColor"),
        game.settings.get(BCD_ID, "tempHitPointsColor"),
        game.settings.get(BCD_ID, "hitPointsDamageColor"),
        game.settings.get(BCD_ID, "legendaryResistanceColor")
      ].join(","),
      captures.map(entry => entry.options?.color).join(",")
    );

    // "Disabled" suppresses scrolling text entirely.
    await game.settings.set(BCD_ID, "scrollTextEnabled", "Disabled");
    await scrollActor.update({
      "system.attributes.hp.value": 10,
      "system.attributes.hp.temp": 0,
      "system.attributes.hp.armor": 0,
      "system.resources.legres.value": 0
    });
    captures.length = 0;
    await scrollActor.applyDamage(1);
    await new Promise(resolve => { setTimeout(resolve, 200); });
    results.scroll_text_disabled = assert(0, captures.length);
  }
  finally {
    ActorUtils.displayScrollingText = originalDisplay;
    await game.settings.set(BCD_ID, "scrollTextEnabled", originalMode);
    await game.settings.set(BCD_ID, "hitPointsEnabled", originalHPEnabled);
    await game.settings.set(BCD_ID, "legendaryResistanceEnabled", originalFPEnabled);
    if ( scrollActor ) await Actor.deleteDocuments([scrollActor.id]);
  }

  return results;
}

/* -------------------------------------------- */
/*  Monster Blocks                              */
/* -------------------------------------------- */

/**
 * Validate the Monster Blocks module.
 * @returns {Promise<object>} Test results.
 */
async function testMonsterBlocks() {
  if ( !isActive(MONSTER_BLOCK_ID) ) return skipped(MONSTER_BLOCK_ID);

  const results = {};
  const registered = CONFIG.Actor.sheetClasses?.npc?.["dnd5e.MonsterBlock5e"];
  results.sheet_registered = assert(true, Boolean(registered?.cls));
  if ( !registered?.cls ) return results;

  const sheet = registered.cls;
  results.average_roll = assert(10, sheet.averageRoll("2d6+3", {}));
  results.average_roll_empty = assert(0, sheet.averageRoll("", {}));
  results.number_commas = assert("1,234", sheet.formatNumberCommas(1234));
  results.number_commas_large = assert("1,234,567", sheet.formatNumberCommas(1234567));
  results.number_commas_null = assert("", sheet.formatNumberCommas(null));

  results.is_legendary_resistance = assert(true, sheet.isLegendaryResistance({
    system: { consume: { target: "resources.legres.value" } }
  }));
  results.is_not_legendary_resistance = assert(false, sheet.isLegendaryResistance({
    system: { consume: { target: "resources.legact.value" } }
  }));
  results.is_legendary_action = assert(true, sheet.isLegendaryAction({
    system: { activation: { type: "legendary" } }
  }));
  results.is_lair_action = assert(true, sheet.isLairAction({
    system: { activation: { type: "lair" } }
  }));
  results.is_bonus_action = assert(true, sheet.isBonusAction({
    system: { activation: { type: "bonus" } }
  }));
  results.is_reaction = assert(true, sheet.isReaction({
    system: { activation: { type: "reaction" } }
  }));
  results.is_action = assert(true, sheet.isAction({
    system: { activation: { type: "action" } }
  }));
  results.is_not_action = assert(false, sheet.isAction({
    system: { activation: { type: "none" } }
  }));

  results.physical_bypasses = assert("ada,mgc,sil", Object.keys(sheet.physicalWeaponProperties).sort().join(","));
  results.weapon_property_fallback = assert("custom-bypass", sheet.prototype.getWeaponPropertyLabel("custom-bypass"));

  const helpers = sheet.handlebarsHelpers;
  results.handlebars_helpers = assert(true, [
    "moblok-hascontents",
    "moblok-split-clang",
    "moblok-enrichhtml",
    "expand-skill",
    "expand-abl",
    "prof-icon"
  ].every(key => typeof helpers[key] === "function"));
  results.hascontents_empty = assert(false, helpers["moblok-hascontents"]({ size: 0 }));
  results.hascontents_sized = assert(true, helpers["moblok-hascontents"]({ size: 2 }));
  results.hascontents_length = assert(true, helpers["moblok-hascontents"]({ length: 1 }));
  results.hascontents_null = assert(false, helpers["moblok-hascontents"](null));
  results.split_clang = assert("a,b,c", helpers["moblok-split-clang"](" a ; b ;; c ").join(","));
  results.prof_icon_half = assert("fa-adjust", helpers["prof-icon"](0.5));
  results.prof_icon_one = assert("fa-check", helpers["prof-icon"](1));
  results.prof_icon_two = assert("fa-check-double", helpers["prof-icon"](2));
  results.prof_icon_zero = assert("fa-circle", helpers["prof-icon"](0));
  results.expand_skill = assert(true, Boolean(helpers["expand-skill"]("prc")));
  results.expand_ability = assert(true, Boolean(helpers["expand-abl"]("str")));

  // Pure trait helpers from the installed module source.
  const { module: traits, failure } = await loadModuleSource(
    `/modules/${MONSTER_BLOCK_ID}/scripts/dnd5e/trait-utils.mjs`
  );
  if ( failure ) {
    results.trait_utils_import = failure;
    return results;
  }

  results.physical_types = assert("bludgeoning,piercing,slashing", traits.PHYSICAL_TYPES.join(","));
  results.split_custom = assert("a,b,c", traits.splitCustom(" a ; b ;; c ").join(","));
  results.split_custom_blank = assert("", traits.splitCustom(undefined).join(","));

  const legacyPhysical = traits.expandPhysical(["physical", "fire"]);
  results.expand_legacy_physical = assert(true, legacyPhysical.physical);
  results.expand_legacy_values = assert("fire", legacyPhysical.values.join(","));
  const canonicalPhysical = traits.expandPhysical(["bludgeoning", "piercing", "slashing", "fire"]);
  results.expand_canonical_physical = assert(true, canonicalPhysical.physical);
  results.expand_canonical_values = assert("fire", canonicalPhysical.values.join(","));
  const partialPhysical = traits.expandPhysical(["bludgeoning", "fire"]);
  results.expand_partial_physical = assert(false, partialPhysical.physical);
  results.expand_partial_values = assert("bludgeoning,fire", partialPhysical.values.join(","));

  results.expand_selected = assert(
    "bludgeoning,piercing,slashing,fire",
    traits.expandSelectedDamageTypes(["physical", "fire"]).join(",")
  );
  results.expand_selected_duplicates = assert(
    "bludgeoning,piercing,slashing",
    traits.expandSelectedDamageTypes(["physical", "bludgeoning"]).join(",")
  );
  results.sanitise_bypasses = assert(
    "mgc,sil", traits.sanitiseBypasses(["mgc", "special", "sil"], ["ada", "mgc", "sil"]).join(",")
  );
  results.merge_special = assert(
    "silver,magic,cold",
    traits.mergeSpecialBypasses("silver; magic", ["magic", " cold "]).join(",")
  );

  const normalised = traits.normaliseTraitData({
    value: ["physical"],
    bypasses: ["mgc", "custom"],
    custom: " a ;b"
  }, ["mgc"]);
  results.normalise_values = assert("bludgeoning,piercing,slashing", normalised?.value.join(","));
  results.normalise_bypasses = assert("mgc", normalised?.bypasses.join(","));
  results.normalise_special = assert("custom", normalised?.specialBypasses.join(","));
  results.normalise_custom = assert("a; b", normalised?.custom);
  results.normalise_idempotent = assert(true, traits.normaliseTraitData({
    value: ["bludgeoning", "piercing", "slashing"],
    bypasses: ["mgc"],
    custom: "a; b"
  }, ["mgc"]) === null);

  results.summarise_full_physical = assert("non-magic physical", traits.summariseTrait({
    value: ["bludgeoning", "piercing", "slashing"],
    bypasses: ["mgc"]
  }, {
    localizeBypass: key => ({ mgc: "magic" })[key] ?? key,
    nonBypass: bypass => `non-${bypass}`,
    physicalLabel: "physical"
  }).physical);
  results.summarise_full_physical_values = assert("", traits.summariseTrait({
    value: ["bludgeoning", "piercing", "slashing"],
    bypasses: ["mgc"]
  }, { physicalLabel: "physical" }).values.join(","));
  results.summarise_partial_physical = assert("non-sil bludgeoning", traits.summariseTrait({
    value: ["bludgeoning", "fire"],
    bypasses: ["sil"]
  }, {
    localizeValue: value => value,
    nonBypass: bypass => `non-${bypass}`,
    physicalLabel: "physical"
  }).physical);
  results.summarise_partial_values = assert("fire", traits.summariseTrait({
    value: ["bludgeoning", "fire"],
    bypasses: ["sil"]
  }, { physicalLabel: "physical" }).values.join(","));
  results.summarise_no_physical = assert(null, traits.summariseTrait({
    value: ["fire", "cold"],
    custom: "x;y"
  }).physical);
  results.summarise_values = assert("fire,cold", traits.summariseTrait({
    value: ["fire", "cold"],
    custom: "x;y"
  }).values.join(","));
  results.summarise_custom = assert("x,y", traits.summariseTrait({ custom: "x;y" }).custom.join(","));

  results.init_bonus_absent = assert(null, traits.resolveInitiativeBonus(4, undefined));
  results.init_bonus_zero = assert(0, traits.resolveInitiativeBonus(4, 0));
  results.init_bonus_half = assert(2, traits.resolveInitiativeBonus(4, 0.5));
  results.init_bonus_double = assert(8, traits.resolveInitiativeBonus(4, 2));
  results.init_bonus_invalid = assert(0, traits.resolveInitiativeBonus(4, "nope"));

  results.plan_absent = assert(null, traits.planInitiativeBonus(undefined, 4, 0));
  results.plan_unchanged = assert(null, traits.planInitiativeBonus(1, 4, 4));
  results.plan_write = assert(4, traits.planInitiativeBonus(1, 4, 0));
  results.plan_malformed = assert(4, traits.planInitiativeBonus(1, 4, "bad"));
  results.plan_clear = assert(0, traits.planInitiativeBonus(0, 4, 5));

  // Sheet helpers that drive the audit's trait and initiative changes.
  results.is_multiattack = assert(true, sheet.isMultiAttack({ name: "Multiattack" }));
  results.is_multiattack_spaced = assert(true, sheet.isMultiAttack({ name: "Multi Attack" }));
  results.is_multiattack_extra = assert(true, sheet.isMultiAttack({ name: "Extra Attack" }));
  results.is_not_multiattack = assert(false, sheet.isMultiAttack({ name: "Bite" }));
  results.weapon_property_known = assert(false, sheet.prototype.getWeaponPropertyLabel("mgc") === "mgc");
  results.trait_label_known = assert(false, sheet.prototype.getTraitLabel("fire", "dr") === "fire");

  // The prepInitiative hook owns system.attributes.init.bonus while the flag is present.
  const makeInitiativeActor = (flagValue, currentBonus) => {
    const actor = {
      isOwner: true,
      compendium: false,
      updated: null,
      getFlag: (scope, key) => scope === "monsterblock" && key === "initProfMult" ? flagValue : undefined,
      system: { attributes: { prof: 4, init: { bonus: currentBonus } } },
      update: async data => { actor.updated = data; }
    };
    return actor;
  };

  let initiativeActor = makeInitiativeActor(undefined, 0);
  await sheet.prototype.prepInitiative.call({ actor: initiativeActor });
  results.prep_initiative_absent = assert(null, initiativeActor.updated);

  initiativeActor = makeInitiativeActor("1", 0);
  await sheet.prototype.prepInitiative.call({ actor: initiativeActor });
  results.prep_initiative_write = assert(4, initiativeActor.updated?.["system.attributes.init.bonus"]);

  initiativeActor = makeInitiativeActor("1", 4);
  await sheet.prototype.prepInitiative.call({ actor: initiativeActor });
  results.prep_initiative_unchanged = assert(null, initiativeActor.updated);

  initiativeActor = makeInitiativeActor("0", 5);
  await sheet.prototype.prepInitiative.call({ actor: initiativeActor });
  results.prep_initiative_clear = assert(0, initiativeActor.updated?.["system.attributes.init.bonus"]);

  initiativeActor = makeInitiativeActor("1", 0);
  initiativeActor.isOwner = false;
  await sheet.prototype.prepInitiative.call({ actor: initiativeActor });
  results.prep_initiative_not_owner = assert(null, initiativeActor.updated);

  initiativeActor = makeInitiativeActor("1", 0);
  initiativeActor.compendium = true;
  await sheet.prototype.prepInitiative.call({ actor: initiativeActor });
  results.prep_initiative_compendium = assert(null, initiativeActor.updated);

  // The prepDamageTraits hook merges dnd5e bypasses with the module-owned special bypasses.
  const damageSheet = {
    actor: {
      getFlag: (scope, key) => scope === "monsterblock" && key === "bypasses" ? { dr: "silver" } : undefined
    },
    getTraitLabel: key => ({ fire: "Fire" })[key] ?? key,
    getWeaponPropertyLabel: key => ({ mgc: "Magical" })[key] ?? key
  };
  const damageData = {
    actor: {
      system: {
        traits: {
          dr: { value: ["bludgeoning", "piercing", "slashing"], bypasses: ["mgc"], custom: "" },
          di: { value: ["fire"], bypasses: [], custom: "holy" }
        }
      }
    }
  };
  sheet.prototype.prepDamageTraits.call(damageSheet, damageData);
  const physicalLabel = game.i18n.localize("MOBLOKS5E.physical");
  results.prep_dr_physical = assert(true, String(damageData.damageTraits.dr.physical).includes(physicalLabel));
  results.prep_dr_special = assert(true, String(damageData.damageTraits.dr.physical).includes("silver"));
  results.prep_dr_values = assert("", damageData.damageTraits.dr.values.join(","));
  results.prep_di_values = assert("Fire", damageData.damageTraits.di.values.join(","));
  results.prep_di_custom = assert("holy", damageData.damageTraits.di.custom.join(","));

  const languageSheet = { getTraitLabel: key => ({ common: "Common", elvish: "Elvish" })[key] ?? key };
  const languageData = {
    actor: { system: { traits: { languages: { value: ["common", "elvish"], custom: "sign; thieves" } } } }
  };
  sheet.prototype.prepLanguages.call(languageSheet, languageData);
  results.prep_languages_values = assert("Common,Elvish", languageData.languages.values.join(","));
  results.prep_languages_custom = assert("sign,thieves", languageData.languages.custom.join(","));

  // Migration helpers: the migration itself is GM-only, but collection and the
  // non-GM guard are safe to exercise here.
  const { module: migrations, failure: migrationFailure } = await loadModuleSource(
    `/modules/${MONSTER_BLOCK_ID}/scripts/dnd5e/migrations.js`
  );
  if ( migrationFailure ) {
    results.migrations_import = migrationFailure;
    return results;
  }
  let migrationActor; let migrationToken;
  try {
    migrationActor = await Actor.create({ name: "MB Migration Test NPC", type: "npc" });
    results.collect_trait_actors = assert(true, migrations.collectTraitActors().some(
      actor => actor.id === migrationActor.id
    ));
    results.migrate_requires_gm = assert(0, await withoutGM(() => migrations.migrateLegacyTraits()));

    await migrationActor.update({
      "system.traits.dr.value": ["physical"],
      "system.traits.dr.bypasses": ["mgc", "silver"],
      "system.traits.dr.custom": " holy ; "
    });
    const migratedCount = await withGM(() => migrations.migrateLegacyTraits());
    results.migrate_runs_as_gm = assert(true, migratedCount >= 1);
    const dr = migrationActor.system.traits.dr;
    results.migrate_expands_physical = assert("bludgeoning,piercing,slashing", toList(dr.value).join(","));
    results.migrate_keeps_known_bypass = assert("mgc", toList(dr.bypasses).join(","));
    results.migrate_moves_special_bypass = assert("silver", String(
      migrationActor.getFlag("monsterblock", "bypasses")?.dr ?? ""
    ).split(";").map(entry => entry.trim()).filter(Boolean).join(","));
    results.migrate_normalises_custom = assert("holy", dr.custom);
    results.migrate_idempotent = assert(0, await withGM(() => migrations.migrateLegacyTraits()));

    if ( canvas.ready && canvas.scene ) {
      try {
        [migrationToken] = await canvas.scene.createEmbeddedDocuments("Token", [{
          actorId: migrationActor.id,
          actorLink: false,
          name: "MB Migration Test Unlinked Token",
          x: 0,
          y: 0
        }]);
      }
      catch(err) {
        results.migrate_unlinked_skipped = { expected: "TOKEN_CREATE permission", actual: err.message };
      }
    }
    if ( migrationToken ) {
      await migrationToken.actor.update({
        "system.traits.di.value": ["physical"],
        "system.traits.di.bypasses": ["silver"]
      });
      results.migrate_unlinked_runs = assert(true,
        await withGM(() => migrations.migrateLegacyTraits()) >= 1);
      results.migrate_unlinked_expands = assert("bludgeoning,piercing,slashing",
        toList(migrationToken.actor.system.traits.di.value).join(","));
      results.migrate_unlinked_special = assert("silver", String(
        migrationToken.actor.getFlag("monsterblock", "bypasses")?.di ?? ""
      ).split(";").map(entry => entry.trim()).filter(Boolean).join(","));
    }
  }
  finally {
    if ( migrationToken && canvas.scene?.tokens.has(migrationToken.id) ) {
      await canvas.scene.deleteEmbeddedDocuments("Token", [migrationToken.id]);
    }
    if ( migrationActor ) await Actor.deleteDocuments([migrationActor.id]);
  }

  return results;
}

/* -------------------------------------------- */
/*  Morby Active Effects                        */
/* -------------------------------------------- */

/**
 * Validate the Morby Active Effects initiative integration.
 *
 * The bonus is stored in `flags.mae.initBonus` and appended by the module's
 * `getInitiativeRoll` wrapper. This covers the pure helpers, the shipped effect
 * definitions, and the live roll path.
 * @returns {Promise<object>} Test results.
 */
async function testMorbyActiveEffects() {
  if ( !isActive(MORBY_ID) ) return skipped(MORBY_ID);

  const results = {};

  const { module: utils, failure } = await loadModuleSource(`/modules/${MORBY_ID}/utils.js`);
  if ( failure ) {
    results.utils_import = failure;
    return results;
  }

  results.normalize_blank = assert("", utils.normalizeInitiativeBonus(""));
  results.normalize_null = assert("", utils.normalizeInitiativeBonus(null));
  results.normalize_signed = assert("+1d8", utils.normalizeInitiativeBonus("+1d8"));
  results.normalize_negative = assert("-2", utils.normalizeInitiativeBonus("-2"));
  results.normalize_bare_number = assert("+2", utils.normalizeInitiativeBonus(2));
  results.normalize_roll_data = assert(
    "+@abilities.dex.mod", utils.normalizeInitiativeBonus(" @abilities.dex.mod ")
  );
  results.escape_html = assert(
    "&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;",
    utils.escapeHtml("<a href=\"x\">Tom & Jerry's</a>")
  );

  const { module: data, failure: dataFailure } = await loadModuleSource(
    `/modules/${MORBY_ID}/effect-data.js`
  );
  if ( dataFailure ) {
    results.effect_data_import = dataFailure;
    return results;
  }

  const bonusEffect = data.EFFECTS["initiative-bonus"];
  results.effect_registered = assert(true, Boolean(bonusEffect));
  results.effect_aliases = assert(true, data.EFFECTS.ib === bonusEffect);
  results.effect_change_key = assert("flags.mae.initBonus", bonusEffect?.changes?.[0]?.key);
  results.effect_change_mode = assert(2, bonusEffect?.changes?.[0]?.mode);
  results.effect_change_value = assert("+1d8", bonusEffect?.changes?.[0]?.value);
  results.gift_of_alacrity_flag = assert(
    "flags.mae.initBonus", data.EFFECTS["gift-of-alacrity"]?.changes?.[0]?.key
  );
  results.no_legacy_initiative_key = assert(false, Object.values(data.EFFECTS).some(effect =>
    (effect.changes ?? []).some(change => change.key === "system.attributes.init.bonus")
  ));

  // Every shipped effect must be well-formed and every alias must resolve back
  // to its own definition (a duplicate alias silently shadows another effect).
  const effects = [...new Set(Object.values(data.EFFECTS))];
  results.effects_well_formed = assert(true, effects.every(effect =>
    Boolean(effect.id && effect.name && effect.icon && effect.commands)
    && Array.isArray(effect.changes)
    && Number.isFinite(effect.seconds)
  ));
  results.effects_aliases_resolve = assert(true, effects.every(effect =>
    effect.commands.split("|").map(alias => alias.trim()).every(alias => data.EFFECTS[alias] === effect)
  ));
  results.effects_change_keys_unique = assert(true, effects.every(effect => {
    const keys = effect.changes.map(change => change.key);
    return new Set(keys).size === keys.length;
  }));
  results.effects_change_modes_valid = assert(true, effects.every(effect => effect.changes.every(change =>
    typeof change.key === "string" && change.key.length > 0
    && Number.isInteger(change.mode) && (change.mode >= 0) && (change.mode <= 5)
    && (change.value == null || typeof change.value === "string")
  )));

  // Effect construction and lifecycle helpers.
  const { module: activeEffects, failure: activeEffectsFailure } = await loadModuleSource(
    `/modules/${MORBY_ID}/active-effects.js`
  );
  if ( activeEffectsFailure ) {
    results.active_effects_import = activeEffectsFailure;
    return results;
  }

  results.effect_mode_add = assert(2, activeEffects.EFFECT_MODE.ADD);
  results.duration_none = assert("{}", JSON.stringify(activeEffects.buildDuration(0)));
  const duration = activeEffects.buildDuration(60);
  if ( game.combat ) {
    results.duration_rounds = assert(true, Number.isInteger(duration.rounds) && duration.rounds > 0);
    results.duration_start_round = assert(game.combat.round, duration.startRound);
  }
  else {
    results.duration_seconds = assert(60, duration.seconds);
    results.duration_start_time = assert(game.time.worldTime, duration.startTime);
  }

  const builtEffect = activeEffects.buildEffect({
    name: "MAE Build Effect Test",
    changes: [
      { key: "flags.mae.initBonus", value: 5, mode: 2 },
      { key: "ATL.width", value: null, mode: 2 }
    ]
  });
  results.build_effect_label = assert("MAE Build Effect Test", builtEffect.label);
  results.build_effect_default_icon = assert("icons/svg/aura.svg", builtEffect.icon);
  results.build_effect_origin = assert("", builtEffect.origin);
  results.build_effect_change_value = assert("5", builtEffect.changes[0].value);
  results.build_effect_null_value = assert("", builtEffect.changes[1].value);
  results.build_effect_disabled = assert(false, builtEffect.disabled);
  results.build_effect_transfer = assert(false, builtEffect.transfer);

  let effectActor;
  try {
    effectActor = await Actor.create({ name: "MAE Effect Helpers NPC", type: "npc" });
    const added = await activeEffects.addEffect(effectActor, "MAE Helper Effect", activeEffects.buildEffect({
      name: "MAE Helper Effect",
      changes: [{ key: "flags.mae.initBonus", value: "+1d4", mode: 2 }]
    }));
    results.add_effect_created = assert(true, Boolean(added));
    results.add_effect_applied = assert(true, String(effectActor.flags?.mae?.initBonus ?? "").includes("1d4"));

    await activeEffects.addEffect(effectActor, "MAE Helper Effect", activeEffects.buildEffect({
      name: "MAE Helper Effect",
      changes: [{ key: "flags.mae.initBonus", value: "+1d6", mode: 2 }]
    }));
    results.add_effect_replaces = assert(1, [...effectActor.effects].filter(
      effect => effect.label === "MAE Helper Effect"
    ).length);
    results.add_effect_replaced_value = assert(true, String(effectActor.flags?.mae?.initBonus ?? "").includes("1d6"));

    const removed = await activeEffects.removeEffect(effectActor, "MAE Helper Effect");
    results.remove_effect_count = assert(1, removed.length);
    results.remove_effect_gone = assert(false, [...effectActor.effects].some(
      effect => effect.label === "MAE Helper Effect"
    ));
  }
  finally {
    if ( effectActor ) await Actor.deleteDocuments([effectActor.id]);
  }

  // Pure combat and chat-command helpers.
  const { module: effectHooks, failure: effectHooksFailure } = await loadModuleSource(
    `/modules/${MORBY_ID}/effects.js`
  );
  if ( effectHooksFailure ) {
    results.effects_import = effectHooksFailure;
    return results;
  }
  results.turn_change_null = assert(false, effectHooks.isTurnChange(null));
  results.turn_change_empty = assert(false, effectHooks.isTurnChange({}));
  results.turn_change_turn = assert(true, effectHooks.isTurnChange({ turn: 1 }));
  results.turn_change_round = assert(true, effectHooks.isTurnChange({ round: 2 }));
  results.turn_change_other = assert(false, effectHooks.isTurnChange({ combatants: [] }));
  const missingCombatant = effectHooks.getCombatant("missing-combatant");
  results.get_combatant_missing = assert(true, missingCombatant.combatant === null && missingCombatant.actor === null);

  const { module: chatCommands, failure: chatFailure } = await loadModuleSource(
    `/modules/${MORBY_ID}/chat-commands.js`
  );
  if ( chatFailure ) {
    results.chat_commands_import = chatFailure;
    return results;
  }
  let registeredCommand = null;
  chatCommands.cm_register({ register: config => { registeredCommand = config; } });
  results.chat_command_name = assert("/mae", registeredCommand?.name);
  results.chat_command_module = assert(MORBY_ID, registeredCommand?.module);
  results.chat_command_callbacks = assert(true,
    typeof registeredCommand?.callback === "function"
    && typeof registeredCommand?.autocompleteCallback === "function"
  );

  // Live roll path.
  let actor;
  try {
    actor = await Actor.create({ name: "MAE Initiative Test NPC", type: "npc" });

    const base = actor.getInitiativeRoll();
    results.base_formula_has_no_bonus = assert(false, /1d8/.test(base.formula));

    await actor.update({ "flags.mae.initBonus": "+1d8" });
    results.flag_bonus_in_formula = assert(true, /1d8/.test(actor.getInitiativeRoll().formula));

    // A cached roll was produced by the wrapper; a later clone must not add the bonus twice.
    actor._cachedInitiativeRoll = actor.getInitiativeRoll();
    const cached = actor.getInitiativeRoll();
    results.cached_roll_not_doubled = assert(1, (cached.formula.match(/1d8/g) ?? []).length);
    delete actor._cachedInitiativeRoll;

    // Invalid formulas are ignored instead of breaking the roll.
    // An unmatched opening parenthesis makes `Roll.parse` throw.
    await actor.update({ "flags.mae.initBonus": "(1d8" });
    let invalidThrew = false;
    let invalidFormula = "";
    try {
      invalidFormula = actor.getInitiativeRoll().formula;
    }
    catch(err) {
      invalidThrew = true;
    }
    results.invalid_bonus_does_not_throw = assert(false, invalidThrew);
    results.invalid_bonus_not_applied = assert(false, /1d8/.test(invalidFormula));

    // End-to-end: the shipped effect data reaches the roll through the prepared flags.
    await actor.update({ "flags.mae.initBonus": "" });
    const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [{
      label: "MAE Initiative Test Effect",
      icon: "icons/svg/aura.svg",
      changes: [{ key: "flags.mae.initBonus", mode: 2, value: "+1d4" }],
      disabled: false,
      transfer: false
    }]);
    results.effect_sets_flag = assert(true, String(actor.flags?.mae?.initBonus ?? "").includes("1d4"));
    results.effect_bonus_in_formula = assert(true, /1d4/.test(actor.getInitiativeRoll().formula));

    await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
    results.effect_removal_clears_flag = assert(false, String(actor.flags?.mae?.initBonus ?? "").includes("1d4"));

    // Two effects stack their formulas into one initiative bonus.
    await actor.createEmbeddedDocuments("ActiveEffect", [
      {
        label: "MAE Stack A",
        icon: "icons/svg/aura.svg",
        changes: [{ key: "flags.mae.initBonus", mode: 2, value: "+1d4" }],
        disabled: false,
        transfer: false
      },
      {
        label: "MAE Stack B",
        icon: "icons/svg/aura.svg",
        changes: [{ key: "flags.mae.initBonus", mode: 2, value: "+1d6" }],
        disabled: false,
        transfer: false
      }
    ]);
    const stacked = actor.getInitiativeRoll().formula;
    results.stacked_bonus_both = assert(true, /1d4/.test(stacked) && /1d6/.test(stacked));
  }
  finally {
    if ( actor ) await Actor.deleteDocuments([actor.id]);
  }

  // Real combat handlers and chat command flows.
  const { module: morbyModule, failure: morbyModuleFailure } = await loadModuleSource(
    `/modules/${MORBY_ID}/morby-active-effects.js`
  );
  if ( morbyModuleFailure ) {
    results.morby_module_import = morbyModuleFailure;
    return results;
  }

  const createdMessages = [];
  const onCreateMessage = message => { createdMessages.push(message); };
  Hooks.on("createChatMessage", onCreateMessage);

  let combatActor; let commandActor; let combatDoc; let previousViewed = null;
  try {
    combatActor = await Actor.create({
      name: "MAE Combat Test NPC",
      type: "npc",
      system: { attributes: { hp: { value: 50, max: 50 } } }
    });
    let handlerCombat = null;
    if ( ui.combat && canvas.scene ) {
      try {
        combatDoc = await Combat.create({ scene: canvas.scene.id, active: false });
        const [combatant] = await combatDoc.createEmbeddedDocuments("Combatant", [{ actorId: combatActor.id }]);
        previousViewed = ui.combat.viewed ?? null;
        ui.combat.viewed = combatDoc;
        handlerCombat = {
          current: { combatantId: combatant.id },
          previous: { combatantId: combatant.id }
        };
      }
      catch(err) {
        results.combat_setup_skipped = { expected: "combat creation", actual: err.message };
      }
    }

    if ( handlerCombat ) {
      // Turn-start damage effect
      await combatActor.update({ "flags.mae.acid": "1" });
      createdMessages.length = 0;
      await effectHooks.handleTurnStartEffects(handlerCombat);
      results.combat_turn_start_damage = assert(49, combatActor.system.attributes.hp.value);
      results.combat_turn_start_message = assert(true, createdMessages.some(message =>
        String(message?.flavor ?? message?.content ?? "").includes("acid")
      ));
      await combatActor.update({ "flags.mae.-=acid": null });

      // Turn-end save prompt and failure damage
      await combatActor.createEmbeddedDocuments("ActiveEffect", [activeEffects.buildEffect({
        name: "Immolation",
        changes: [{ key: "flags.mae.immolation", value: "1", mode: 2 }]
      })]);
      createdMessages.length = 0;
      await effectHooks.handleTurnEndEffects(handlerCombat);
      const saveMessage = createdMessages.find(message => String(message?.content).includes("mae-save-failure"));
      results.combat_save_prompt = assert(true, Boolean(saveMessage));
      results.combat_save_buttons = assert(true, String(saveMessage?.content).includes("mae-save-success")
        && String(saveMessage?.content).includes("mae-save-roll"));

      const $holder = $("<div>").html(String(saveMessage?.content ?? "")).appendTo(document.body);
      try {
        const beforeFailure = combatActor.system.attributes.hp.value;
        $holder.find(".mae-save-failure").trigger("click");
        await waitFor(() => combatActor.system.attributes.hp.value < beforeFailure, 2000);
        results.combat_save_failure_damage = assert(beforeFailure - 1, combatActor.system.attributes.hp.value);
      }
      finally {
        $holder.remove();
      }

      // Successful save removes the effect
      createdMessages.length = 0;
      await effectHooks.handleTurnEndEffects(handlerCombat);
      const successMessage = createdMessages.find(message => String(message?.content).includes("mae-save-success"));
      const $successHolder = $("<div>").html(String(successMessage?.content ?? "")).appendTo(document.body);
      try {
        $successHolder.find(".mae-save-success").trigger("click");
        await waitFor(() => ![...combatActor.effects].some(effect => effect.label === "Immolation"), 2000);
        results.combat_save_success_removes = assert(false,
          [...combatActor.effects].some(effect => effect.label === "Immolation"));
      }
      finally {
        $successHolder.remove();
      }
    }

    // /mae applies and clears effects on targeted tokens
    commandActor = await Actor.create({ name: "MAE Command Test NPC", type: "npc" });
    const fakeToken = { id: "mae-command-token", document: { actorId: commandActor.id }, actor: commandActor };
    const originalTargets = { ...morbyModule.targetedTokens };
    for ( const key of Object.keys(morbyModule.targetedTokens) ) delete morbyModule.targetedTokens[key];
    morbyModule.targetedTokens[fakeToken.id] = fakeToken;
    try {
      createdMessages.length = 0;
      await chatCommands.handleCommand({}, "bless", {});
      results.command_applies_effect = assert(true,
        [...commandActor.effects].some(effect => effect.label === "Bless"));
      results.command_chat_card = assert(true, createdMessages.some(message =>
        String(message?.content).includes("mae-apply-effect")
      ));
      await chatCommands.handleCommand({}, "clear bless", {});
      results.command_clears_effect = assert(false,
        [...commandActor.effects].some(effect => effect.label === "Bless"));
    }
    finally {
      for ( const key of Object.keys(morbyModule.targetedTokens) ) delete morbyModule.targetedTokens[key];
      Object.assign(morbyModule.targetedTokens, originalTargets);
    }
  }
  finally {
    Hooks.off("createChatMessage", onCreateMessage);
    const messageIds = createdMessages.map(message => message.id).filter(Boolean);
    if ( messageIds.length ) {
      try {
        await ChatMessage.deleteDocuments(messageIds);
      }
      catch(err) {
        console.warn("Failed to delete test chat messages", err);
      }
    }
    if ( combatDoc ) {
      try {
        if ( ui.combat ) ui.combat.viewed = previousViewed;
        await combatDoc.delete();
      }
      catch(err) {
        console.warn("Failed to clean up test combat", err);
      }
    }
    if ( commandActor ) await Actor.deleteDocuments([commandActor.id]);
    if ( combatActor ) await Actor.deleteDocuments([combatActor.id]);
  }

  return results;
}

/* -------------------------------------------- */
/*  Runner                                      */
/* -------------------------------------------- */

/**
 * Run every personal-module validation group.
 * @returns {Promise<object>} Results grouped by module.
 */
export async function runPersonalModuleTests() {
  const groups = {
    [BCD_ID]: testBetterCombatDamage,
    [MONSTER_BLOCK_ID]: testMonsterBlocks,
    [MORBY_ID]: testMorbyActiveEffects
  };
  const results = {};
  for ( const [id, test] of Object.entries(groups) ) {
    try {
      results[id] = await withTimeout(test(), 45000, `personal-modules.${id}`);
    }
    catch(err) {
      console.error(`[TEST] personal-modules.${id} threw`, err);
      results[id] = {
        error: assert(true, false),
        error_detail: `${err.name}: ${err.message}`,
        error_stack: err.stack ?? String(err)
      };
    }
  }
  return results;
}
