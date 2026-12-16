/**
 * Runtime tests for system features that can be exercised without a second client:
 * group actors, group check state logic, token bar/trackable attributes, rest-duration
 * effect field injection, ability templates, dice helpers, consumables, and token sorting.
 */

import { assert, waitFor, withGM, withoutGM } from "../shared.mjs";
import Token5e from "../../module/canvas/token.mjs";
import { GroupCheckManager } from "../../module/canvas/group-check.mjs";
import GroupCheckApplication from "../../module/applications/group-check.mjs";
import AbilityTemplate from "../../module/canvas/ability-template.mjs";
import TokenDocument5e from "../../module/documents/token.mjs";
import { getHPPoolValue } from "../../module/utils.mjs";
import { d20Roll, damageRoll } from "../../module/dice/dice.mjs";

/* -------------------------------------------- */
/*  Helpers                                     */
/* -------------------------------------------- */

/**
 * Run a named test, logging before execution.
 * @param {string} name  Test identifier.
 * @param {Function|Promise} fn  Test function or promise.
 * @param {number} [timeout=30000]  Maximum time to wait before reporting a timeout.
 * @returns {Promise<*>}
 */
async function runTest(name, fn, timeout = 30000) {
  console.log(`[TEST] ${name}`);
  let timer;
  try {
    const result = typeof fn === "function" ? fn() : fn;
    return await Promise.race([
      Promise.resolve(result),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${timeout}ms`)), timeout);
      })
    ]);
  }
  catch(err) {
    console.error(`[TEST] ${name} threw`, err);
    return {
      error: assert(true, false),
      error_detail: `${err.name}: ${err.message}`,
      error_stack: err.stack ?? String(err)
    };
  }
  finally {
    if ( timer ) clearTimeout(timer);
  }
}

/* -------------------------------------------- */
/*  Group Actor                                 */
/* -------------------------------------------- */

/**
 * Validate GroupActor membership management and movement fields.
 * @returns {Promise<object>}
 */
async function testGroupActor() {
  const results = {};
  let group; let member1; let member2;
  try {
    group = await Actor.create({ name: "DND5E Test Group Actor", type: "group" });
    member1 = await Actor.create({ name: "DND5E Test Group Member 1", type: "npc" });
    member2 = await Actor.create({ name: "DND5E Test Group Member 2", type: "npc" });

    results.starts_empty = assert(0, group.system.members.size);

    await group.system.addMember(member1);
    results.add_member = assert(true, [...group.system.members].some(actor => actor.id === member1.id));
    results.add_member_source = assert(true, group._source.system.members.includes(member1.id));

    await group.system.addMember(member1);
    results.add_duplicate_noop = assert(1, group._source.system.members.length);

    await group.system.addMember(member2);
    results.add_second = assert(2, group._source.system.members.length);

    let groupInGroupThrew = false;
    try {
      await group.system.addMember(group);
    }
    catch(err) {
      groupInGroupThrew = true;
    }
    results.reject_group_member = assert(true, groupInGroupThrew);

    await group.system.removeMember(member1);
    results.remove_member = assert(false, group._source.system.members.includes(member1.id));
    results.member_still_exists = assert(true, Boolean(game.actors.get(member1.id)));

    let missingRemoveThrew = false;
    try {
      await group.system.removeMember("missing-actor-id");
    }
    catch(err) {
      missingRemoveThrew = true;
    }
    results.reject_missing_member = assert(true, missingRemoveThrew);

    await group.update({
      "system.attributes.movement.land": 30,
      "system.attributes.movement.water": 10,
      "system.attributes.movement.air": 60
    });
    results.movement_land = assert(30, group.system.attributes.movement.land);
    results.movement_water = assert(10, group.system.attributes.movement.water);
    results.movement_air = assert(60, group.system.attributes.movement.air);
  }
  finally {
    const actors = [member1, member2, group].filter(Boolean);
    if ( actors.length ) await Actor.deleteDocuments(actors.map(actor => actor.id));
  }
  return results;
}

/* -------------------------------------------- */
/*  Group Check                                 */
/* -------------------------------------------- */

/**
 * Validate the GroupCheckManager state machine with stubbed socket/settings/chat.
 * @returns {Promise<object>}
 */
async function testGroupCheck() {
  const results = {};
  const originalEmit = game.socket?.emit;
  const originalSet = game.settings.set;
  const originalCreate = ChatMessage.create;
  const emitted = [];
  const settingsWrites = [];
  const messages = [];

  // UI hooks must be registered during system initialization, before any instance exists.
  const renderHookCount = Hooks.events?.["dnd5e.groupCheckRender"]?.length ?? 0;
  results.render_hook_registered = assert(true, renderHookCount > 0);
  GroupCheckApplication.initialize();
  results.render_hook_idempotent = assert(renderHookCount,
    Hooks.events?.["dnd5e.groupCheckRender"]?.length ?? 0);

  if ( game.socket && originalEmit ) {
    // Only swallow the system's own group-check channel; document operations use other
    // channels and must still reach the server or their promises never resolve.
    game.socket.emit = function(channel, ...emitArgs) {
      if ( channel === "system.dnd5e" ) {
        emitted.push({ channel, data: emitArgs[0] });
        return;
      }
      return originalEmit.apply(this, [channel, ...emitArgs]);
    };
  }
  game.settings.set = async (scope, key, value) => { settingsWrites.push({ scope, key, value }); };
  ChatMessage.create = async data => { messages.push(data); return null; };

  try {
    GroupCheckManager.activeCheck = null;

    await withGM(async () => {
      await GroupCheckManager.start("prc");
      const check = GroupCheckManager.getActiveCheck();
      results.start_creates_check = assert(true, Boolean(check?.id));
      results.start_skill = assert("prc", check?.skill);
      results.start_ability = assert("wis", check?.ability);
      results.start_emits = assert(true, emitted.some(entry => entry.data?.operation === "start"));
      results.start_persists = assert(true, settingsWrites.some(write =>
        write.key === "activeGroupCheck" && write.value?.id === check?.id
      ));

      await GroupCheckManager.submitResult("actor-1", "Actor One", 15);
      results.first_result = assert(15, GroupCheckManager.activeCheck.results["actor-1"]?.total);
      await GroupCheckManager.submitResult("actor-1", "Actor One", 20);
      results.first_roll_only = assert(15, GroupCheckManager.activeCheck.results["actor-1"]?.total);

      await GroupCheckManager.submitResult("actor-2", "Actor Two", 12);
      results.second_result = assert(12, GroupCheckManager.activeCheck.results["actor-2"]?.total);
      await GroupCheckManager.updateResult("actor-2", 13);
      results.update_result = assert(13, GroupCheckManager.activeCheck.results["actor-2"]?.total);
      await GroupCheckManager.removeResult("actor-1");
      results.remove_result = assert(undefined, GroupCheckManager.activeCheck.results["actor-1"]);
      await GroupCheckManager.submitResult("actor-1", "Actor One", 15);

      const beforeEnd = messages.length;
      await GroupCheckManager.end();
      results.end_creates_message = assert(1, messages.length - beforeEnd);
      const endMessage = messages[messages.length - 1];
      // Totals: 15 + 13 = 28, count 2 -> average 14
      results.end_average = assert(true, String(endMessage?.content).includes(">14<"));
      results.end_lists_entries = assert(true, String(endMessage?.content).includes("Actor One")
        && String(endMessage?.content).includes("Actor Two"));
      results.end_emits = assert(true, emitted.some(entry => entry.data?.operation === "end"));
      results.end_clears = assert(true, GroupCheckManager.getActiveCheck() === null);
      results.end_clears_setting = assert(true, settingsWrites.some(write =>
        write.key === "activeGroupCheck" && write.value === null
      ));

      // Zero participants guard
      await GroupCheckManager.start("ste");
      const beforeZero = messages.length;
      await GroupCheckManager.end();
      results.zero_participants_no_message = assert(0, messages.length - beforeZero);
      results.zero_participants_keeps_check = assert(true, GroupCheckManager.isActive());
      await GroupCheckManager.cancel();
      results.cancel_clears = assert(true, !GroupCheckManager.isActive());
      results.cancel_no_message = assert(0, messages.length - beforeZero);

      // Invalid skill names are ignored instead of throwing.
      await GroupCheckManager.start("not-a-skill");
      results.start_invalid_skill_ignored = assert(true, GroupCheckManager.getActiveCheck() === null);

      // Non-finite socket totals are ignored.
      await GroupCheckManager.start("ste");
      await GroupCheckManager._onSocketMessage({
        operation: "result",
        checkId: GroupCheckManager.activeCheck.id,
        actorId: "actor-nan",
        actorName: "NaN Actor",
        total: Number.NaN
      });
      results.non_finite_total_ignored = assert(true,
        !GroupCheckManager.activeCheck.results["actor-nan"]);
      await GroupCheckManager.cancel();

      // Restore validation
      GroupCheckManager.restoreFromSetting({ id: "restored", skill: "prc", ability: "wis", results: {} });
      results.restore_valid = assert("restored", GroupCheckManager.getActiveCheck()?.id);
      GroupCheckManager.restoreFromSetting("not-an-object");
      results.restore_invalid = assert(true, GroupCheckManager.getActiveCheck() === null);
      GroupCheckManager.restoreFromSetting({
        id: "bad-results", skill: "prc", ability: "wis", results: null
      });
      results.restore_invalid_results = assert(true, GroupCheckManager.getActiveCheck() === null);
      GroupCheckManager.restoreFromSetting({
        id: "bad-skill", skill: "not-a-skill", ability: "wis", results: {}
      });
      results.restore_invalid_skill = assert(true, GroupCheckManager.getActiveCheck() === null);

      // GM ignores socket start (it only matters for players)
      await GroupCheckManager._onSocketMessage({ operation: "start", checkId: "x", skill: "prc", ability: "wis" });
      results.gm_ignores_socket_start = assert(true, GroupCheckManager.getActiveCheck() === null);
    });

    // Player-side socket handling (TestRunner is an assistant GM, so force isGM false)
    await withoutGM(async () => {
      GroupCheckManager.activeCheck = null;
      await GroupCheckManager._onSocketMessage({
        operation: "start", checkId: "bad-skill", skill: "not-a-skill", ability: "wis"
      });
      results.player_socket_invalid_skill_ignored = assert(true, GroupCheckManager.getActiveCheck() === null);
      await GroupCheckManager._onSocketMessage({
        operation: "start", checkId: "player-check", skill: "prc", ability: "wis"
      });
      results.player_socket_start = assert("player-check", GroupCheckManager.getActiveCheck()?.id);
      await GroupCheckManager._onSocketMessage({ operation: "end", checkId: "stale-check" });
      results.player_socket_stale_end_ignored = assert("player-check",
        GroupCheckManager.getActiveCheck()?.id);
      await GroupCheckManager._onSocketMessage({ operation: "end" });
      results.player_socket_missing_id_end_ignored = assert("player-check",
        GroupCheckManager.getActiveCheck()?.id);
      await GroupCheckManager._onSocketMessage({ operation: "end", checkId: "player-check" });
      results.player_socket_end = assert(true, GroupCheckManager.getActiveCheck() === null);

      // Player roll capture emits a result message.
      GroupCheckManager.activeCheck = { id: "roll-check", skill: "prc", ability: "wis", results: {} };
      emitted.length = 0;
      let rollActor;
      try {
        rollActor = await Actor.create({ name: "DND5E Test Group Roll Actor", type: "character" });
        await GroupCheckManager._onRollSkill(rollActor, { total: 14 }, "prc");
        const resultMessage = emitted.find(entry => entry.data?.operation === "result");
        results.player_roll_emits = assert(true, Boolean(resultMessage));
        results.player_roll_payload = assert("roll-check", resultMessage?.data?.checkId);
        results.player_roll_total = assert(14, resultMessage?.data?.total);
      }
      finally {
        if ( rollActor ) await Actor.deleteDocuments([rollActor.id]);
        GroupCheckManager.activeCheck = null;
      }
    });
  }
  finally {
    GroupCheckManager.activeCheck = null;
    try {
      await GroupCheckApplication.getInstance().close({force: true});
    } catch(err) {
      console.warn("Failed to close group check test window", err);
    }
    if ( game.socket && originalEmit ) game.socket.emit = originalEmit;
    game.settings.set = originalSet;
    ChatMessage.create = originalCreate;
  }
  return results;
}

/* -------------------------------------------- */
/*  Token Bars & Trackable Attributes           */
/* -------------------------------------------- */

/**
 * Validate trackable config, schema attribute discovery, and the combined HP bar.
 * @returns {Promise<object>}
 */
async function testTokenBars() {
  const results = {};
  let actor; let tokenDoc;
  try {
    actor = await Actor.create({
      name: "DND5E Test Bar NPC",
      type: "npc",
      system: {
        attributes: { hp: { value: 50, max: 100, temp: 10, armor: 20, armormax: 20, tempmax: 5 } },
        resources: { legres: { value: 3, max: 3 } }
      }
    });

    const trackable = CONFIG.Actor.trackableAttributes;
    results.trackable_npc_hp = assert(true, trackable.npc.bar.includes("attributes.hp"));
    results.trackable_character_hp = assert(true, trackable.character.bar.includes("attributes.hp"));
    results.trackable_vehicle_hp = assert(true, trackable.vehicle.bar.includes("attributes.hp"));
    results.trackable_group_empty = assert(0, trackable.group.bar.length);

    results.consumable_resources = assert(true, Array.isArray(CONFIG.DND5E.consumableResources)
      && CONFIG.DND5E.consumableResources.includes("attributes.hp.value"));
    results.consumed_attributes = assert(true,
      TokenDocument5e.getConsumedAttributes(actor.system) === CONFIG.DND5E.consumableResources);

    const tracked = TokenDocument5e.getTrackedAttributes(actor.system);
    results.tracked_hp_bar = assert(true, tracked.bar.some(path => path.join(".") === "attributes.hp"));
    results.tracked_ac_value = assert(true, tracked.value.some(path => path.join(".") === "attributes.ac.flat"));
    results.hp_pool = assert(83, getHPPoolValue(actor.system));

    if ( !canvas.ready || !canvas.scene ) {
      results.canvas_skipped = assert(true, true);
      return results;
    }

    try {
      [tokenDoc] = await canvas.scene.createEmbeddedDocuments("Token", [{
        actorId: actor.id,
        actorLink: true,
        name: "DND5E Test Bar Token",
        x: 0,
        y: 0
      }]);
    }
    catch(err) {
      results.canvas_skipped = { expected: "TOKEN_CREATE permission", actual: err.message };
      return results;
    }

    const bar = tokenDoc.getBarAttribute("bar1", { alternative: "attributes.hp" });
    results.bar_type = assert("bar", bar?.type);
    results.bar_attribute = assert("attributes.hp", bar?.attribute);
    results.bar_value = assert(83, bar?.value);
    results.bar_max = assert(105, bar?.max);
  }
  finally {
    if ( tokenDoc && canvas.scene?.tokens.has(tokenDoc.id) ) {
      await canvas.scene.deleteEmbeddedDocuments("Token", [tokenDoc.id]);
    }
    if ( actor ) await Actor.deleteDocuments([actor.id]);
  }
  return results;
}

/* -------------------------------------------- */
/*  Rest Duration Field Injection               */
/* -------------------------------------------- */

/**
 * Validate the renderActiveEffectConfig hook adds the rest-duration fieldset in the right place.
 * @returns {Promise<object>}
 */
async function testRestDurationFields() {
  const results = {};
  let actor; let effect;
  try {
    actor = await Actor.create({ name: "DND5E Test Rest UI Actor", type: "character" });
    [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [{
      label: "DND5E Test Rest UI Effect",
      icon: "icons/svg/aura.svg",
      flags: { dnd5e: { durationRests: 2, durationRestsTiming: "dawn" } }
    }]);

    const handlers = (Hooks.events?.renderActiveEffectConfig ?? []).filter(entry =>
      entry.fn && String(entry.fn).includes("injectRestDurationFields")
    );
    results.rest_hook_registered = assert(true, handlers.length > 0);
    if ( !handlers.length ) return results;

    const fire = html => {
      const app = { object: effect };
      for ( const entry of handlers ) entry.fn(app, html);
    };

    // Appended to the duration tab
    const html = $('<form><div class="tab" data-tab="duration"></div></form>');
    fire(html);
    await waitFor(() => html.find(".effect-duration-rests").length > 0, 2000);
    results.fieldset_injected = assert(1, html.find(".effect-duration-rests").length);
    results.fieldset_in_duration_tab = assert(true, html.find('.tab[data-tab="duration"] .effect-duration-rests').length === 1);
    results.fieldset_value = assert("2", html.find('input[name="flags.dnd5e.durationRests"]').val());
    results.fieldset_timing = assert("dawn", html.find('select[name="flags.dnd5e.durationRestsTiming"]').val());

    // Idempotent on re-render
    fire(html);
    await new Promise(resolve => { setTimeout(resolve, 100); });
    results.fieldset_idempotent = assert(1, html.find(".effect-duration-rests").length);

    // Inserted before DAE's special-duration block when present
    const daeHtml = $('<form><div class="tab" data-tab="duration">'
      + '<div class="special-wrapper"><input class="effect-special-duration"/></div>'
      + "</div></form>");
    fire(daeHtml);
    await waitFor(() => daeHtml.find(".effect-duration-rests").length > 0, 2000);
    results.fieldset_before_dae = assert(true,
      daeHtml.find(".effect-duration-rests").next().hasClass("special-wrapper"));

    // No duration tab -> nothing injected
    const otherHtml = $('<form><div class="tab" data-tab="details"></div></form>');
    fire(otherHtml);
    await new Promise(resolve => { setTimeout(resolve, 100); });
    results.fieldset_absent_other_tab = assert(0, otherHtml.find(".effect-duration-rests").length);
  }
  finally {
    if ( actor ) await Actor.deleteDocuments([actor.id]);
  }
  return results;
}

/* -------------------------------------------- */
/*  Ability Template                            */
/* -------------------------------------------- */

/**
 * Validate AbilityTemplate.fromItem shape mapping.
 * @returns {Promise<object>}
 */
async function testAbilityTemplate() {
  const results = {};
  if ( !canvas.scene ) {
    results.canvas_skipped = assert(true, true);
    return results;
  }

  let actor;
  const originalGet = game.settings.get;
  try {
    actor = await Actor.create({ name: "DND5E Test Template Caster", type: "character" });
    const items = await actor.createEmbeddedDocuments("Item", [
      { name: "Test Cone", type: "spell", system: { level: 1, target: { type: "cone", value: 15 } } },
      { name: "Test Radius", type: "spell", system: { level: 1, target: { type: "radius", value: 20 } } },
      { name: "Test Square", type: "spell", system: { level: 1, target: { type: "square", value: 15 } } },
      { name: "Test Line", type: "spell", system: { level: 1, target: { type: "line", value: 30 } } },
      { name: "Test Creature", type: "spell", system: { level: 1, target: { type: "creature" } } }
    ]);
    const [coneItem, radiusItem, squareItem, lineItem, creatureItem] = items;

    const cone = AbilityTemplate.fromItem(coneItem);
    results.cone_shape = assert("cone", cone?.document?.t);
    results.cone_distance = assert(15, cone?.document?.distance);
    results.cone_direction = assert(0, cone?.document?.direction);
    results.cone_angle = assert(CONFIG.MeasuredTemplate.defaults.angle, cone?.document?.angle);
    results.cone_origin = assert(coneItem.uuid, cone?.document?.flags?.dnd5e?.origin);

    const radius = AbilityTemplate.fromItem(radiusItem);
    results.radius_shape = assert("circle", radius?.document?.t);
    results.radius_distance = assert(20, radius?.document?.distance);

    game.settings.get = function(scope, key, ...args) {
      if ( scope === "dnd5e" && key === "gridAlignedSquareTemplates" ) return true;
      return originalGet.call(this, scope, key, ...args);
    };
    const alignedSquare = AbilityTemplate.fromItem(squareItem);
    results.square_aligned_shape = assert("rect", alignedSquare?.document?.t);
    results.square_aligned_width = assert(15, alignedSquare?.document?.width);
    results.square_aligned_direction = assert(45, alignedSquare?.document?.direction);
    results.square_aligned_distance = assert(true,
      Math.abs(alignedSquare.document.distance - Math.hypot(15, 15)) < 0.001);

    game.settings.get = function(scope, key, ...args) {
      if ( scope === "dnd5e" && key === "gridAlignedSquareTemplates" ) return false;
      return originalGet.call(this, scope, key, ...args);
    };
    const freeSquare = AbilityTemplate.fromItem(squareItem);
    results.square_free_shape = assert("ray", freeSquare?.document?.t);
    results.square_free_width = assert(15, freeSquare?.document?.width);
    results.square_free_distance = assert(15, freeSquare?.document?.distance);

    game.settings.get = originalGet;
    const line = AbilityTemplate.fromItem(lineItem);
    results.line_shape = assert("ray", line?.document?.t);
    results.line_width = assert(canvas.dimensions?.distance ?? 5, line?.document?.width);
    results.line_distance = assert(30, line?.document?.distance);

    results.creature_no_template = assert(null, AbilityTemplate.fromItem(creatureItem));
  }
  finally {
    game.settings.get = originalGet;
    if ( actor ) await Actor.deleteDocuments([actor.id]);
  }
  return results;
}

/* -------------------------------------------- */
/*  Dice Helpers                                */
/* -------------------------------------------- */

/**
 * Validate d20/damage roll helpers for fast-forward, advantage, critical, and modifier keys.
 * @returns {Promise<object>}
 */
async function testDiceHelpers() {
  const results = {};
  const D20Roll = CONFIG.Dice.D20Roll;

  const shiftMode = D20Roll.determineAdvantageMode({ event: { shiftKey: true } });
  results.modifier_shift_ff = assert(true, shiftMode.isFF);
  results.modifier_shift_normal = assert(D20Roll.ADV_MODE.NORMAL, shiftMode.advantageMode);

  const altMode = D20Roll.determineAdvantageMode({ event: { altKey: true } });
  results.modifier_alt_ff = assert(true, altMode.isFF);
  results.modifier_alt_adv = assert(D20Roll.ADV_MODE.ADVANTAGE, altMode.advantageMode);

  const ctrlMode = D20Roll.determineAdvantageMode({ event: { ctrlKey: true } });
  results.modifier_ctrl_ff = assert(true, ctrlMode.isFF);
  results.modifier_ctrl_disadv = assert(D20Roll.ADV_MODE.DISADVANTAGE, ctrlMode.advantageMode);

  const plain = D20Roll.determineAdvantageMode({});
  results.modifier_plain_no_ff = assert(false, plain.isFF);
  results.modifier_plain_normal = assert(D20Roll.ADV_MODE.NORMAL, plain.advantageMode);

  const basic = await d20Roll({ parts: ["@mod"], data: { mod: 5 }, fastForward: true, chatMessage: false });
  results.d20_total_range = assert(true, basic.total >= 6 && basic.total <= 25);
  results.d20_face = assert(20, basic.terms[0]?.faces);
  results.d20_normal = assert(false, basic.hasAdvantage || basic.hasDisadvantage);

  const advantage = await d20Roll({
    parts: ["@mod"], data: { mod: 5 }, advantage: true, fastForward: true, chatMessage: false
  });
  results.d20_advantage = assert(true, advantage.hasAdvantage);
  results.d20_advantage_dice = assert(2, advantage.terms[0]?.number);

  const disadvantage = await d20Roll({
    parts: ["@mod"], data: { mod: 5 }, disadvantage: true, fastForward: true, chatMessage: false
  });
  results.d20_disadvantage = assert(true, disadvantage.hasDisadvantage);
  results.d20_disadvantage_dice = assert(2, disadvantage.terms[0]?.number);

  const normalDamage = await damageRoll({ parts: ["1d6"], fastForward: true, chatMessage: false });
  results.damage_normal_not_crit = assert(false, normalDamage.isCritical);
  results.damage_normal_dice = assert(1, normalDamage.dice[0]?.number);

  const critDamage = await damageRoll({
    parts: ["1d6"], critical: true, fastForward: true, chatMessage: false
  });
  results.damage_critical = assert(true, critDamage.isCritical);
  results.damage_critical_dice = assert(2, critDamage.dice[0]?.number);
  results.damage_critical_range = assert(true, critDamage.total >= 2 && critDamage.total <= 12);

  const altDamage = await damageRoll({
    parts: ["1d6"], event: { altKey: true }, fastForward: true, chatMessage: false
  });
  results.damage_alt_critical = assert(true, altDamage.isCritical);

  const shiftDamage = await damageRoll({
    parts: ["1d6"], event: { shiftKey: true }, fastForward: true, chatMessage: false
  });
  results.damage_shift_not_critical = assert(false, shiftDamage.isCritical);

  return results;
}

/* -------------------------------------------- */
/*  Consumable Resources                        */
/* -------------------------------------------- */

/**
 * Validate item usage consuming an attribute resource, invalid targets, and spell slots.
 * @returns {Promise<object>}
 */
async function testConsumables() {
  const results = {};
  let actor; let featItem; let invalidItem; let spellItem;
  const originalWarn = ui.notifications.warn;
  const warnings = [];
  try {
    ui.notifications.warn = (...args) => { warnings.push(args.join(" ")); };
    actor = await Actor.create({ name: "DND5E Test Consumable Hero", type: "character" });
    await actor.update({
      "system.attributes.hp.value": 10,
      "system.attributes.hp.max": 10,
      "system.spells.spell1.override": 2,
      "system.spells.spell1.value": 2
    });

    [featItem] = await actor.createEmbeddedDocuments("Item", [{
      name: "DND5E Test HP Feat",
      type: "feat",
      system: {
        activation: { type: "action" },
        target: { type: "", prompt: false },
        consume: { type: "attribute", target: "attributes.hp.value", amount: 1 }
      }
    }]);
    results.resource_usage_config = assert(true, Boolean(featItem._getUsageConfig().consumeResource));
    const resourceUsage = featItem._getUsageUpdates({ consumeResource: true });
    results.resource_usage_update = assert(9, resourceUsage?.actorUpdates?.["system.attributes.hp.value"]);
    if ( resourceUsage?.actorUpdates ) await actor.update(resourceUsage.actorUpdates);
    results.hp_consumed = assert(9, actor.system.attributes.hp.value);

    [invalidItem] = await actor.createEmbeddedDocuments("Item", [{
      name: "DND5E Test Invalid Feat",
      type: "feat",
      system: {
        activation: { type: "action" },
        target: { type: "", prompt: false },
        consume: { type: "attribute", target: "", amount: 1 }
      }
    }]);
    const invalidUsage = invalidItem._getUsageUpdates({ consumeResource: true });
    results.invalid_target_blocked = assert(false, invalidUsage);
    results.invalid_target_warns = assert(true, warnings.length > 0);
    results.invalid_target_no_update = assert(9, actor.system.attributes.hp.value);

    [spellItem] = await actor.createEmbeddedDocuments("Item", [{
      name: "DND5E Test Spell",
      type: "spell",
      system: {
        level: 1,
        preparation: { mode: "prepared" },
        activation: { type: "action" },
        target: { type: "", prompt: false }
      }
    }]);
    results.spell_usage_config = assert("spell1", spellItem._getUsageConfig().slotLevel);
    const spellUsage = spellItem._getUsageUpdates({ consumeSpellSlot: true, slotLevel: "spell1" });
    results.spell_slot_update = assert(1, spellUsage?.actorUpdates?.["system.spells.spell1.value"]);
    if ( spellUsage?.actorUpdates ) await actor.update(spellUsage.actorUpdates);
    results.slot_consumed = assert(1, actor.system.spells.spell1.value);
  }
  finally {
    ui.notifications.warn = originalWarn;
    if ( actor ) await Actor.deleteDocuments([actor.id]);
  }
  return results;
}

/* -------------------------------------------- */
/*  Token Z-Ordering                            */
/* -------------------------------------------- */

/**
 * Validate the canvas token sorting overrides with real tokens on the active scene.
 * @returns {Promise<object>}
 */
async function testTokenZOrder() {
  const results = {};
  if ( !canvas.ready || !canvas.scene ) {
    results.canvas_skipped = assert(true, true);
    return results;
  }

  let hero; let npc;
  const tokenIds = [];
  try {
    hero = await Actor.create({ name: "DND5E Test Z Hero", type: "character" });
    npc = await Actor.create({ name: "DND5E Test Z NPC", type: "npc" });

    let tokens;
    try {
      tokens = await canvas.scene.createEmbeddedDocuments("Token", [
        { actorId: npc.id, actorLink: true, name: "Z Low", x: 100, y: 100, elevation: 0, width: 1, height: 1 },
        { actorId: npc.id, actorLink: true, name: "Z High", x: 100, y: 100, elevation: 10, width: 1, height: 1 },
        { actorId: npc.id, actorLink: true, name: "Z Tiny", x: 200, y: 100, elevation: 0, width: 0.5, height: 0.5 },
        { actorId: npc.id, actorLink: true, name: "Z Huge", x: 200, y: 100, elevation: 0, width: 3, height: 3 },
        { actorId: hero.id, actorLink: true, name: "Z Player", x: 300, y: 100, elevation: 0, width: 1, height: 1 },
        { actorId: npc.id, actorLink: true, name: "Z NPC", x: 300, y: 100, elevation: 0, width: 1, height: 1 },
        { actorId: npc.id, actorLink: true, name: "Z Move A", x: 400, y: 100, elevation: 0, width: 1, height: 1 },
        { actorId: npc.id, actorLink: true, name: "Z Move B", x: 400, y: 100, elevation: 0, width: 1, height: 1 }
      ]);
    }
    catch(err) {
      results.token_create_skipped = { expected: "TOKEN_CREATE permission", actual: err.message };
      return results;
    }

    tokenIds.push(...tokens.map(token => token.id));
    const meshesReady = await waitFor(() => tokens.every(token => token.object?.mesh), 1000);
    if ( !meshesReady ) {
      results.token_mesh_skipped = { expected: "token meshes drawn", actual: "not ready" };
      return results;
    }

    const byName = name => tokens.find(token => token.name === name);
    const placeable = name => byName(name)?.object;
    const mesh = name => placeable(name)?.mesh;
    const sortFn = canvas.primary.constructor._sortObjects;

    results.primary_sort_installed = assert(true, String(sortFn).includes("sortTokens"));
    results.container_sort_installed = assert(true,
      String(canvas.tokens.objects?.sortChildren).includes("sortTokens"));

    const below = (a, b) => sortFn(a, b) < 0;
    results.elevation_order = assert(true, below(mesh("Z Low"), mesh("Z High")));
    results.size_order = assert(true, below(mesh("Z Huge"), mesh("Z Tiny")));
    results.player_order = assert(true, below(mesh("Z NPC"), mesh("Z Player")));

    if ( canvas.tokens.objects?.children?.length ) {
      canvas.tokens.objects.sortChildren();
      const children = canvas.tokens.objects.children;
      const index = name => children.indexOf(placeable(name));
      results.container_elevation = assert(true, index("Z Low") < index("Z High"));
      results.container_size = assert(true, index("Z Huge") < index("Z Tiny"));
      results.container_player = assert(true, index("Z NPC") < index("Z Player"));
    }

    // Recent movement order (same elevation/size/category, so only recency decides)
    await new Promise(resolve => { setTimeout(resolve, 10); });
    await byName("Z Move B").update({ x: 410 });
    await new Promise(resolve => { setTimeout(resolve, 10); });
    await byName("Z Move A").update({ x: 420 });
    await new Promise(resolve => { setTimeout(resolve, 10); });
    results.last_moved_tracked = assert(true, Token5e.lastMoved.has(byName("Z Move A").id));
    results.recent_move_order = assert(true, below(mesh("Z Move B"), mesh("Z Move A")));
  }
  finally {
    if ( tokenIds.length ) await canvas.scene.deleteEmbeddedDocuments("Token", tokenIds);
    for ( const id of tokenIds ) Token5e.lastMoved.delete(id);
    const actors = [hero, npc].filter(Boolean);
    if ( actors.length ) await Actor.deleteDocuments(actors.map(actor => actor.id));
  }
  return results;
}

/* -------------------------------------------- */
/*  Runner                                      */
/* -------------------------------------------- */

/**
 * Run every added system feature test group.
 * @returns {Promise<object>}
 */
export async function runSystemFeatureTests() {
  return {
    groupActor: await runTest("system-features.groupActor", testGroupActor),
    groupCheck: await runTest("system-features.groupCheck", testGroupCheck),
    tokenBars: await runTest("system-features.tokenBars", testTokenBars),
    restDurationFields: await runTest("system-features.restDurationFields", testRestDurationFields),
    abilityTemplate: await runTest("system-features.abilityTemplate", testAbilityTemplate),
    diceHelpers: await runTest("system-features.diceHelpers", testDiceHelpers),
    consumables: await runTest("system-features.consumables", testConsumables),
    tokenZOrder: await runTest("system-features.tokenZOrder", testTokenZOrder)
  };
}
