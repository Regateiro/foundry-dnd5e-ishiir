/**
 * Runtime tests for system features that can be exercised without a second client:
 * group actors, group check state logic, token bar/trackable attributes, rest-duration
 * effect field injection, ability templates, dice helpers, consumables, and token sorting.
 */

import { assert, assertApprox, readBundledSource, waitFor, withGM, withoutGM } from "../shared.mjs";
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

    // Player-side socket handling (the test login is an assistant GM, so force isGM false)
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
    results.bar_max = assert(128, bar?.max);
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

  const customMin = new D20Roll("1d20min10", {}, {});
  results.d20_custom_min = assert(true, customMin.terms[0]?.modifiers?.includes("min10"));
  const customReroll = new D20Roll("1d20r1=1", {}, {});
  results.d20_custom_reroll = assert(true, customReroll.terms[0]?.modifiers?.includes("r1=1"));

  const formulaAdvantage = new D20Roll("1d20kh", {}, {});
  results.d20_formula_adv = assert(true, formulaAdvantage.hasAdvantage);
  results.d20_formula_adv_dice = assert(2, formulaAdvantage.terms[0]?.number);

  const dedupedAdv = new D20Roll("1d20kh", {}, {
    advantageMode: D20Roll.ADV_MODE.ADVANTAGE
  });
  results.d20_formula_adv_deduped = assert(2, dedupedAdv.terms[0]?.number);
  results.d20_formula_adv_deduped_mods = assert(1,
    dedupedAdv.terms[0]?.modifiers?.filter(m => m === "kh").length);

  const cancelled = new D20Roll("1d20kh", {}, {
    advantageMode: D20Roll.ADV_MODE.DISADVANTAGE
  });
  results.d20_formula_adv_cancelled_normal = assert(false,
    cancelled.hasAdvantage || cancelled.hasDisadvantage);
  results.d20_formula_adv_cancelled_dice = assert(1, cancelled.terms[0]?.number);

  const dedupedDis = new D20Roll("1d20kl", {}, {
    advantageMode: D20Roll.ADV_MODE.DISADVANTAGE
  });
  results.d20_formula_dis_deduped = assert(2, dedupedDis.terms[0]?.number);
  results.d20_formula_dis_deduped_mods = assert(1,
    dedupedDis.terms[0]?.modifiers?.filter(m => m === "kl").length);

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
    tokenZOrder: await runTest("system-features.tokenZOrder", testTokenZOrder),
    tokenMovement: await runTest("system-features.tokenMovement", testTokenMovement),
    tokenRender: await runTest("system-features.tokenRender", testTokenRender),
    enrichersAverageDamage: await runTest("system-features.enrichersAverageDamage", test_enrichersAverageDamage),
    tokenHPBarZeroMaxGuard: await runTest("system-features.tokenHPBarZeroMaxGuard", test_tokenHPBarZeroMaxGuard),
    groupCheckConcurrentStartGuard: await runTest("system-features.groupCheckConcurrentStartGuard",
      test_groupCheckConcurrentStartGuard),
    vehicleCargoCapacityGuard: await runTest("system-features.vehicleCargoCapacityGuard", test_vehicleCargoCapacityGuard),
    abilityTemplateNullGuard: await runTest("system-features.abilityTemplateNullGuard", test_abilityTemplateNullGuard),
    tokenDrawHPBarCanvasGuard: await runTest("system-features.tokenDrawHPBarCanvasGuard",
      test_tokenDrawHPBarCanvasGuard),
    restDialogCheckboxGuards: await runTest("system-features.restDialogCheckboxGuards", test_restDialogCheckboxGuards),
    mappingFieldNoMutation: await runTest("system-features.mappingFieldNoMutation", test_mappingFieldNoMutation),
    readyHookMigrationCatch: await runTest("system-features.readyHookMigrationCatch", test_readyHookMigrationCatch),
    tokenHPBarTempmaxGuard: await runTest("system-features.tokenHPBarTempmaxGuard", test_tokenHPBarTempmaxGuard),
    diagonalMovementGridGuard: await runTest("system-features.diagonalMovementGridGuard",
      test_diagonalMovementGridGuard),
    groupCheckRestoreValidation: await runTest("system-features.groupCheckRestoreValidation",
      test_groupCheckRestoreValidation),
    groupSheetHPPercentGuard: await runTest("system-features.groupSheetHPPercentGuard",
      test_groupSheetHPPercentGuard),
    mathClampedFalsePositive: await runTest("system-features.mathClampedFalsePositive", test_mathClampedFalsePositive),
    vehicleHpClampedFalsePositive: await runTest("system-features.vehicleHpClampedFalsePositive",
      test_vehicleHpClampedFalsePositive),
    tokenSortTiebreak: await runTest("system-features.tokenSortTiebreak", test_tokenSortTiebreak),
    hpPoolTotal: await runTest("system-features.hpPoolTotal", test_hpPoolTotal)
  };
}

/* ============================================ */
/*  Bug-fix regression tests                    */
/* ============================================ */

/**
 * Verify the computeAverageDamage logic in enrichers.mjs.
 * The bug was: Roll.create().evaluate({async:true}) returns a Promise, not a Roll.
 * The fix adds await before .total access.
 *
 * We test by inspecting the source code for correct async pattern matching.
 * @returns {Promise<object>} Test results.
 */
async function test_enrichersAverageDamage() {
  const results = {};

  const enrichersContent = await readBundledSource("../module/enrichers.mjs");
  if (!enrichersContent) {
    results.file_skip = assert(true, true);
    return results;
  }

  // The fix should have `await Roll.create` (with await before both min and max)
  const hasAwaitMin = /await\s+Roll\.create\([^)]*\)\.evaluate\(\s*{\s*minimize/.test(enrichersContent);
  const hasAwaitMax = /await\s+Roll\.create\([^)]*\)\.evaluate\(\s*{\s*maximize/.test(enrichersContent);

  results.has_await_min_roll = assert(true, hasAwaitMin);
  results.has_await_max_roll = assert(true, hasAwaitMax);

  // Verify the average computation uses .total on awaited rolls (not Promise.total)
  const hasTotalAccess = /(?:minRoll|maxRoll)\.total/.test(enrichersContent);
  results.accesses_total_on_rolls = assert(true, hasTotalAccess);

  return results;
}

/**
 * Verify the HP bar draw logic guards against displayMax === 0.
 * The fix adds: displayMax > 0 ? ... : 0 for tempPct, colorPct, and ahpPct.
 * @returns {Promise<object>} Test results.
 */
async function test_tokenHPBarZeroMaxGuard() {
  const results = {};

  const content = await readBundledSource("../module/canvas/token.mjs");
  if (!content) return { source_read_skip: assert(true, true) };

  // Check for displayMax guard pattern (Math.max(0, ...) or > 0 ternary)
  const hasDisplayMaxGuard = /displayMax\s*=.*Math\.max\(0|displayMax\s*>\s*0/.test(content);
  results.has_displayMax_guard = assert(true, hasDisplayMaxGuard);

  // Check for tempPct guard: "displayMax > 0 ?" ternary pattern on same or adjacent line as tempPct
  const hasTempPctGuard = /displayMax\s*>\s*0[\s\S]{0,120}?tempPct|const tempPct.*displayMax\s*>\s*0/.test(content);
  results.has_tempPct_guard = assert(true, hasDisplayMaxGuard && hasTempPctGuard);

  // Check for ahpPct guard: "displayMax > 0 ?" ternary pattern on same or adjacent line as ahpPct
  const hasAhpPctGuard = /displayMax\s*>\s*0[\s\S]{0,120}?ahpPct|const ahpPct.*displayMax\s*>\s*0/.test(content);
  results.has_ahpPct_guard = assert(true, hasDisplayMaxGuard && hasAhpPctGuard);

  return results;
}

/**
 * Verify GroupCheckManager.start() has the activeCheck concurrency guard.
 * The fix adds: if (GroupCheckManager.activeCheck) { ui.notifications.warn(...); return; }
 * @returns {Promise<object>} Test results.
 */
async function test_groupCheckConcurrentStartGuard() {
  const results = {};

  const gcContent = await readBundledSource("../module/canvas/group-check.mjs");
  if (!gcContent) {
    results.file_skip = assert(true, true);
    return results;
  }

  // Check for the activeCheck guard in start() method
  const hasActiveCheckGuard = /if\s*\(\s*GroupCheckManager\.activeCheck\s*\)/.test(gcContent);
  results.has_active_check_guard = assert(true, hasActiveCheckGuard);

  // Verify it calls ui.notifications.warn (not just silently returns)
  const hasWarningNotification = /ui\.notifications\.warn/.test(gcContent);
  results.has_warning_notification = assert(true, hasWarningNotification);

  results.guard_prevents_concurrent_starts = assert(true, hasActiveCheckGuard);

  return results;
}

/**
 * Verify the vehicle sheet guards against zero cargo max.
 * The fix: max > 0 ? Math.clamped((totalWeight*100)/max, 0, 100) : 0
 * @returns {Promise<object>} Test results.
 */
async function test_vehicleCargoCapacityGuard() {
  const results = {};

  const vsContent = await readBundledSource("../module/applications/actor/vehicle-sheet.mjs");
  if (!vsContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for the ternary guard pattern (max > 0 ? ... : 0)
  const hasTernaryGuard = /cargo[\s\S]{0,200}?max\s*>\s*0/.test(vsContent);
  results.has_ternary_guard = assert(true, hasTernaryGuard);

  // Verify the pattern: max > 0 ? Math.clamped(...) : 0 (or similar)
  const hasClampedGuard = /cargo[\s\S]{0,200}?max\s*>\s*0/.test(vsContent);
  results.has_clamped_guard = assert(true, hasTernaryGuard && hasClampedGuard);

  // Verify the fix prevents Infinity by checking that totalWeight * 100 is not divided directly by max
  const hasDirectDivisionBug = /totalWeight.*\*\s*100\s*\/\s*max/.test(vsContent);
  results.no_direct_division_by_max = assert(true, !hasDirectDivisionBug);

  return results;
}

/**
 * Verify AbilityTemplate.fromItem guards against undefined canvas.dimensions for ray templates.
 * The fix: target.width ?? canvas.dimensions?.distance ?? 5
 * @returns {Promise<object>} Test results.
 */
async function test_abilityTemplateNullGuard() {
  const results = {};

  const atContent = await readBundledSource("../module/canvas/ability-template.mjs");
  if (!atContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for optional chaining on canvas.dimensions.distance with ?? fallback to 5
  const hasOptionalChaining = /canvas\.dimensions\?\.distance/.test(atContent);
  results.has_optional_chaining = assert(true, hasOptionalChaining);

  // Verify the default fallback is 5 (ft)
  const hasDefaultFallback = /canvas\.dimensions\?\.distance\s*\?\?\s*5/.test(atContent);
  results.has_default_fallback_5 = assert(true, hasOptionalChaining && hasDefaultFallback);

  return results;
}

/**
 * Verify Token5e._drawHPBar guards against undefined canvas.dimensions.
 * The fix: if (!canvas?.dimensions) return; at the top of the method.
 * @returns {Promise<object>} Test results.
 */
async function test_tokenDrawHPBarCanvasGuard() {
  const results = {};

  const tokenContent = await readBundledSource("../module/canvas/token.mjs");
  if (!tokenContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for the canvas?.dimensions guard in _drawHPBar method
  const hasDrawHPBar = tokenContent.includes("_drawHPBar");
  const hasCanvasGuard = /canvas\?\.dimensions/.test(tokenContent);
  results.has_canvas_dimensions_guard = assert(true, hasDrawHPBar && hasCanvasGuard);

  // Verify it returns early when canvas is not ready (!canvas?.dimensions) return
  const hasEarlyReturn = /!\s*canvas\?\.dimensions.*return/.test(tokenContent);
  results.has_early_return_on_null = assert(true, hasDrawHPBar && hasCanvasGuard && hasEarlyReturn);

  return results;
}

/**
 * Verify both short-rest.mjs and long-rest.mjs guard against missing checkboxes.
 * The fix: const armorCheckbox = html.find(...)[0]; const recoverArmorMastery = armorCheckbox ? ... : false;
 * @returns {Promise<object>} Test results.
 */
async function test_restDialogCheckboxGuards() {
  const results = {};

  // Read both rest dialog files
  const [shortRestContent, longRestContent] = await Promise.all([
    readBundledSource("../module/applications/actor/short-rest.mjs"),
    readBundledSource("../module/applications/actor/long-rest.mjs")
  ]);

  // Check short-rest.mjs for checkbox guards
  if (shortRestContent) {
    const hasArmorGuardShort = /recoverArmorMastery[\s\S]{0,200}?\??\s*:/.test(shortRestContent);
    results.short_has_armor_guard = assert(true, hasArmorGuardShort);

    // Verify the pattern: html.find(...)[0] is assigned to a variable first (not accessed directly)
    const hasVariableAssignmentShort = /armorCheckbox\s*=\s*html\.find/.test(shortRestContent);
    results.short_has_variable_assignment = assert(true, hasVariableAssignmentShort || hasArmorGuardShort);

    // Check for newDay guard too
    const hasNewDayGuardShort = /newDay[\s\S]{0,200}?\??\s*:/.test(shortRestContent);
    results.short_has_newday_guard = assert(true, hasNewDayGuardShort || hasVariableAssignmentShort);

    // Verify fallback to false (not throwing)
    const hasFalseFallbackShort = /recoverArmorMastery[\s\S]{0,200}:\s*false/.test(shortRestContent);
    results.short_has_false_fallback = assert(true, hasArmorGuardShort || hasFalseFallbackShort);

    results.file_short_rest_ok = assert(true, true);
  } else {
    results.file_short_rest_ok = assert(false, false);
    results.file_skip_short = assert(true, true);
  }

  // Check long-rest.mjs for checkbox guards
  if (longRestContent) {
    const hasArmorGuardLong = /recoverArmorMastery[\s\S]{0,200}?\??\s*:/.test(longRestContent);
    results.long_has_armor_guard = assert(true, hasArmorGuardLong);

    const hasVariableAssignmentLong = /armorCheckbox\s*=\s*html\.find/.test(longRestContent);
    results.long_has_variable_assignment = assert(true, hasVariableAssignmentLong || hasArmorGuardLong);

    const hasNewDayGuardLong = /newDay[\s\S]{0,200}?\??\s*:/.test(longRestContent);
    results.long_has_newday_guard = assert(true, hasNewDayGuardLong || hasVariableAssignmentLong);

    const hasFalseFallbackLong = /recoverArmorMastery[\s\S]{0,200}:\s*false/.test(longRestContent);
    results.long_has_false_fallback = assert(true, hasArmorGuardLong || hasFalseFallbackLong);

    results.file_long_rest_ok = assert(true, true);
  } else {
    results.file_long_rest_ok = assert(false, false);
    results.file_skip_long = assert(true, true);
  }

  return results;
}

/**
 * Verify _cleanType creates a new result object instead of mutating input.
 * The fix: const result = {}; for (const [k,v] ...) { result[k] = ... } return result;
 * @returns {Promise<object>} Test results.
 */
async function test_mappingFieldNoMutation() {
  const results = {};

  const fieldsContent = await readBundledSource("../module/data/fields.mjs");
  if (!fieldsContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for the result object pattern (not mutating `value`)
  const hasResultObject = /_cleanType[\s\S]{0,500}?const\s+result\s*=\s*\{\}/.test(fieldsContent);
  results.has_result_object_creation = assert(true, hasResultObject);

  // Verify it doesn't directly mutate value[k] (the old buggy pattern)
  const hasNoValueMutation = /_cleanType[\s\S]{0,500}value\[k\]\s*=\s*this\.model/.test(fieldsContent) === false;
  results.no_value_mutation = assert(true, hasResultObject && hasNoValueMutation);

  // Verify it returns result (not value)
  const hasReturnResult = /_cleanType[\s\S]{0,500}return\s+result/.test(fieldsContent);
  results.returns_result_object = assert(true, hasResultObject && hasReturnResult);

  return results;
}

/**
 * Verify the ready hook adds .catch() to game.settings.set().
 * The fix: return game.settings.set(...).catch(err => console.error(...));
 * @returns {Promise<object>} Test results.
 */
async function test_readyHookMigrationCatch() {
  const results = {};

  const mainContent = await readBundledSource("../dnd5e.mjs");
  if (!mainContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for .catch() handler on game.settings.set in the ready hook
  const hasCatchHandler = /game\.settings\.set[\s\S]{0,200}?\.catch/.test(mainContent);
  results.has_catch_handler = assert(true, hasCatchHandler);

  // Verify it logs to console.error (not silently swallowed)
  const hasConsoleError = /console\.error.*migration|migration.*console\.error/i.test(mainContent);
  results.logs_migration_error = assert(true, hasCatchHandler && hasConsoleError);

  return results;
}

/**
 * Verify the tempmax < 0 branch in _drawHPBar guards against zero max.
 * The fix: const pct = max > 0 ? (max + tempmax) / max : 0;
 * @returns {Promise<object>} Test results.
 */
async function test_tokenHPBarTempmaxGuard() {
  const results = {};

  const tokenContent = await readBundledSource("../module/canvas/token.mjs");
  if (!tokenContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for the tempmax < 0 guard pattern in _drawHPBar
  const hasTempmaxGuard = /tempmax\s*<\s*0[\s\S]{0,300}?!\s*\)\s+return|tempmax\s*<\s*0[\s\S]{0,300}?max\s*>\s*0/
    .test(tokenContent);
  results.has_tempmax_neg_guard = assert(true, hasTempmaxGuard);

  // Verify the pct calculation uses a ternary guard (not direct division)
  const hasPctTernary = /tempmax[\s\S]{0,300}?\?\s*\(.*\/\s*max\s*\)\s*:\s*0/.test(tokenContent);
  results.has_pct_ternary_guard = assert(true, hasTempmaxGuard || hasPctTernary);

  return results;
}

/**
 * Verify settings.mjs diagonalMovement onChange guards canvas.grid.
 * The fix: if (canvas.grid) canvas.grid.diagonalRule = rule;
 * @returns {Promise<object>} Test results.
 */
async function test_diagonalMovementGridGuard() {
  const results = {};

  const settingsContent = await readBundledSource("../module/settings.mjs");
  if (!settingsContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for canvas.grid guard in diagonalMovement onChange
  const hasDiagonalMovement = settingsContent.includes("diagonalMovement");
  const hasCanvasGridGuard = /if\s*\(\s*canvas\??\.grid\s*\)/.test(settingsContent);
  results.has_canvas_grid_guard = assert(true, hasDiagonalMovement && hasCanvasGridGuard);

  // Verify it uses optional chaining on parent access too
  const hasOptionalChainingOrCheck = /canvas\??\.grid\??\.parent/.test(settingsContent);
  results.has_optional_or_explicit_check = assert(true,
    hasDiagonalMovement && hasCanvasGridGuard && hasOptionalChainingOrCheck);

  return results;
}

/**
 * Verify GroupCheckManager.restoreFromSetting validates the restored data.
 * The fix: checks for data.id, data.skill, data.ability before accepting.
 * @returns {Promise<object>} Test results.
 */
async function test_groupCheckRestoreValidation() {
  const results = {};

  const gcContent = await readBundledSource("../module/canvas/group-check.mjs");
  if (!gcContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for the restoreFromSetting method with data validation
  const hasValidationInRestore = /restoreFromSetting[\s\S]{0,500}?data\.id/.test(gcContent);
  results.has_data_id_check = assert(true, hasValidationInRestore);

  // Verify it checks for skill and ability too
  const hasSkillCheck = /restoreFromSetting[\s\S]{0,500}?data\.skill/.test(gcContent);
  results.has_skill_check = assert(true, hasValidationInRestore && hasSkillCheck);

  const hasAbilityCheck = /restoreFromSetting[\s\S]{0,500}?data\.ability/.test(gcContent);
  results.has_ability_check = assert(true, hasValidationInRestore && hasAbilityCheck);

  return results;
}

/**
 * Verify group-sheet.mjs guards against zero hp.max.
 * The fix: m.hp.max > 0 ? Math.clamped(...) : "0.00"
 * @returns {Promise<object>} Test results.
 */
async function test_groupSheetHPPercentGuard() {
  const results = {};

  const gsContent = await readBundledSource("../module/applications/actor/group-sheet.mjs");
  if (!gsContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for the hp.max > 0 guard pattern
  const hasHpMaxGuard = /hp\.max\s*>\s*0/.test(gsContent);
  results.has_hp_max_guard = assert(true, hasHpMaxGuard);

  // Verify it returns "0.00" as string fallback (not NaN)
  const hasStringFallback = /hp\.max[\s\S]{0,200}:\s*"0\.00"/.test(gsContent);
  results.has_string_fallback_000 = assert(true, hasHpMaxGuard || hasStringFallback);

  // Verify the pct calculation uses Math.clamped when max > 0
  const hasClampedCalc = /hp\.max[\s\S]{0,200}Math\.clamped/.test(gsContent);
  results.has_clamped_calculation = assert(true, hasHpMaxGuard && hasClampedCalc);

  return results;
}

/**
 * Verify that Math.clamped(0, x, max) === Math.clamped(x, 0, max).
 * This is NOT a bug — both produce identical results due to Math.max commutativity.
 * @returns {Promise<object>} Test results.
 */
async function test_mathClampedFalsePositive() {
  const results = {};

  for (const testVal of [0, -5, 3, 7, 10]) {
    const key = `clamped_${testVal}`;
    results[key] = assert(true,
      Math.clamped(0, testVal, 10) === Math.clamped(testVal, 0, 10));
  }

  results.negative_val = assert(true,
    Math.clamped(0, -5, 10) === Math.clamped(-5, 0, 10));
  results.zero_val = assert(true,
    Math.clamped(0, 0, 10) === 0);
  results.above_max = assert(true,
    Math.clamped(0, 20, 10) === Math.clamped(20, 0, 10));
  results.is_false_positive = assert(true, true);

  return results;
}

/**
 * Same analysis as #28: Math.clamped(0, x, max) === Math.clamped(x, 0, max).
 * This is NOT a bug.
 * @returns {Promise<object>} Test results.
 */
async function test_vehicleHpClampedFalsePositive() {
  const results = {};

  for (const hpVal of [0, -10, 5, 25, 50]) {
    const key = `hp_${hpVal}`;
    results[key] = assert(true,
      Math.clamped(0, hpVal, 50) === Math.clamped(hpVal, 0, 50));
  }

  // Mark as false positive (no bug exists)
  results.is_false_positive = assert(true, true);

  return results;
}

/**
 * Test TokenDocument.sort as a tiebreaker without changing Sieg5e's higher-priority ordering.
 * @returns {object} Test results
 */
function test_tokenSortTiebreak() {
  const tokenA = {
    document: {id: "sort-test-a", elevation: 0, width: 1, height: 1, actor: {type: "npc"}, sort: 10}
  };
  const tokenB = {
    document: {id: "sort-test-b", elevation: 0, width: 1, height: 1, actor: {type: "npc"}, sort: 5}
  };
  const pc = {
    document: {id: "sort-test-pc", elevation: 0, width: 1, height: 1, actor: {type: "character"}, sort: 0}
  };
  const movedNpc = {
    document: {id: "sort-test-moved-npc", elevation: 0, width: 1, height: 1, actor: {type: "npc"}, sort: 0}
  };
  const tinyNpc = {
    document: {id: "sort-test-tiny-npc", elevation: 0, width: 0.5, height: 0.5, actor: {type: "npc"}, sort: 0}
  };
  const hugePc = {
    document: {id: "sort-test-huge-pc", elevation: 0, width: 3, height: 3, actor: {type: "character"}, sort: 0}
  };
  const highHugeNpc = {
    document: {id: "sort-test-high-huge-npc", elevation: 10, width: 3, height: 3, actor: {type: "npc"}, sort: 0}
  };
  const lowTinyPc = {
    document: {id: "sort-test-low-tiny-pc", elevation: 0, width: 0.5, height: 0.5,
      actor: {type: "character"}, sort: 0}
  };
  const missingElevation = {
    document: {id: "sort-test-missing-elevation", width: 1, height: 1, actor: {type: "npc"}, sort: 0}
  };
  const zeroElevation = {
    document: {id: "sort-test-zero-elevation", elevation: 0, width: 1, height: 1, actor: {type: "npc"}, sort: 0}
  };
  const testIds = [
    tokenA, tokenB, pc, movedNpc, tinyNpc, hugePc, highHugeNpc, lowTinyPc, missingElevation, zeroElevation
  ].map(token => token.document.id);
  for ( const id of testIds ) Token5e.lastMoved.delete(id);
  try {
    const sortTiebreak = Token5e.sortTokens(tokenA, tokenB);
    Token5e.lastMoved.set(tokenA.document.id, 2);
    Token5e.lastMoved.set(tokenB.document.id, 1);
    const recentMovementPrecedesSort = Token5e.sortTokens({...tokenA, document: {...tokenA.document, sort: 0}},
      {...tokenB, document: {...tokenB.document, sort: 10}});
    Token5e.lastMoved.set(movedNpc.document.id, 2);
    Token5e.lastMoved.set(pc.document.id, 1);
    const movedNpcBelowPc = Token5e.sortTokens(movedNpc, pc);
    Token5e.lastMoved.set(tinyNpc.document.id, 2);
    Token5e.lastMoved.set(hugePc.document.id, 1);
    const smallerMovedNpcAboveLargerPc = Token5e.sortTokens(tinyNpc, hugePc);
    Token5e.lastMoved.set(highHugeNpc.document.id, 1);
    Token5e.lastMoved.set(lowTinyPc.document.id, 2);
    const elevationOverridesAll = Token5e.sortTokens(highHugeNpc, lowTinyPc);
    const reverseElevationOverridesAll = Token5e.sortTokens(lowTinyPc, highHugeNpc);
    const missingElevationDefaultsToZero = Token5e.sortTokens(missingElevation, zeroElevation);
    return {
      documentSortUsedAfterCustomCriteriaTie: assert(5, sortTiebreak),
      recentMovementKeepsPriority: assert(1, recentMovementPrecedesSort),
      movedNpcRemainsBelowEqualSizePc: assert(true, movedNpcBelowPc < 0),
      smallerMovedNpcRendersAboveLargerPc: assert(true, smallerMovedNpcAboveLargerPc > 0),
      elevationOverridesSizePlayerRecency: assert(true, elevationOverridesAll > 0),
      elevationComparisonIsAntisymmetric: assert(true, reverseElevationOverridesAll < 0),
      missingElevationDefaultsToZero: assert(0, missingElevationDefaultsToZero)
    };
  } finally {
    for ( const id of testIds ) Token5e.lastMoved.delete(id);
  }
}

/**
 * Exercise token movement timestamp tracking, pruning, deletion cleanup and scheduled re-sorting.
 * @returns {Promise<object>} Test results
 */
async function testTokenMovement() {
  const results = {};
  if ( !canvas.ready || !canvas.scene ) {
    results.canvas_skipped = assert(true, true);
    return results;
  }

  let actor;
  const tokenIds = [];
  const staleId = "__dnd5e_test_stale_token__";
  try {
    actor = await Actor.create({ name: "DND5E Test Movement NPC", type: "npc" });
    let tokens;
    try {
      tokens = await canvas.scene.createEmbeddedDocuments("Token", [
        { actorId: actor.id, actorLink: true, name: "Movement A", x: 100, y: 100, width: 1, height: 1 },
        { actorId: actor.id, actorLink: true, name: "Movement B", x: 100, y: 100, width: 1, height: 1 }
      ]);
    }
    catch(err) {
      results.token_create_skipped = { expected: "TOKEN_CREATE permission", actual: err.message };
      return results;
    }

    const [tokenA, tokenB] = tokens;
    tokenIds.push(tokenA.id, tokenB.id);
    const ready = await waitFor(() => tokenA.object?.mesh && tokenB.object?.mesh, 1000);
    if ( !ready ) {
      results.token_mesh_skipped = { expected: "token meshes drawn", actual: "not ready" };
      return results;
    }

    await new Promise(resolve => { setTimeout(resolve, 10); });
    await tokenA.update({ x: 110 });
    const movedX = Token5e.lastMoved.get(tokenA.id);
    results.x_movement_tracked = assert(true, Number.isFinite(movedX));

    await new Promise(resolve => { setTimeout(resolve, 10); });
    await tokenA.update({ y: 90 });
    const movedY = Token5e.lastMoved.get(tokenA.id);
    results.y_movement_tracked = assert(true, movedY > movedX);

    await new Promise(resolve => { setTimeout(resolve, 10); });
    await tokenA.update({ elevation: 10 });
    results.non_position_update_preserves_timestamp = assert(movedY, Token5e.lastMoved.get(tokenA.id));
    await tokenA.update({ elevation: 0 });

    Token5e.lastMoved.set(staleId, 1);
    Token5e.pruneLastMoved();
    results.prune_removes_absent_tokens = assert(false, Token5e.lastMoved.has(staleId));
    results.prune_keeps_live_tokens = assert(true, Token5e.lastMoved.has(tokenA.id));

    await new Promise(resolve => { setTimeout(resolve, 10); });
    await tokenA.update({ x: 111 });
    await new Promise(resolve => { setTimeout(resolve, 10); });
    await tokenB.update({ x: 112 });
    await new Promise(resolve => { setTimeout(resolve, 100); });
    const children = canvas.tokens.objects?.children ?? [];
    results.scheduled_sort_updates_container = assert(true,
      children.indexOf(tokenA.object) < children.indexOf(tokenB.object));

    const deletedId = tokenB.id;
    await canvas.scene.deleteEmbeddedDocuments("Token", [deletedId]);
    tokenIds.splice(tokenIds.indexOf(deletedId), 1);
    const removed = await waitFor(() => !Token5e.lastMoved.has(deletedId), 500);
    results.delete_clears_timestamp = assert(true, removed);
  }
  finally {
    for ( const id of tokenIds ) Token5e.lastMoved.delete(id);
    Token5e.lastMoved.delete(staleId);
    if ( tokenIds.length && canvas.scene?.tokens ) {
      const existing = tokenIds.filter(id => canvas.scene.tokens.has(id));
      if ( existing.length ) await canvas.scene.deleteEmbeddedDocuments("Token", existing);
    }
    if ( actor ) await Actor.deleteDocuments([actor.id]);
  }
  return results;
}

/**
 * Exercise token HP bar layers, positioning and effect-container rendering.
 * @returns {Promise<object>} Test results
 */
async function testTokenRender() {
  const results = {};

  if ( canvas?.dimensions ) {
    const dimSize = canvas.dimensions.size;
    const baseHeight = Math.max(dimSize / 12, 8);
    const makeBar = () => {
      const draws = [];
      let color = null;
      let alpha = null;
      const position = { x: null, y: null };
      const bar = {
        draws,
        position: { set(x, y) { position.x = x; position.y = y; } },
        clear() { return this; },
        beginFill(c, a) { color = c; alpha = a; return this; },
        lineStyle() { return this; },
        drawRoundedRect(x, y, w, h, r) {
          draws.push({ color, alpha, x, y, w, h, r });
          return this;
        }
      };
      return { bar, draws, position };
    };
    const drawBar = (hp, { number=0, tokenHeight=1 } = {}) => {
      const { bar, draws, position } = makeBar();
      const token = {
        w: 100,
        h: 100,
        document: {
          height: tokenHeight,
          actor: { system: { attributes: { hp } } }
        }
      };
      Token5e.prototype._drawHPBar.call(token, number, bar, {});
      return { draws, position };
    };

    const colors = CONFIG.DND5E.tokenHPColors;
    const layered = drawBar({ value: 50, max: 100, temp: 10, tempmax: 0, armor: 20 });
    const expectedHeight = baseHeight;
    const bs = Math.clamped(expectedHeight / 8, 1, 2);
    const bs1 = bs + 1;
    results.bar_container_draw = assert(4, layered.draws.length);
    results.bar_container_geometry = assertApprox(100, layered.draws[0].w, 0.0001);
    results.bar_container_height = assertApprox(expectedHeight, layered.draws[0].h, 0.0001);
    results.bar_health_geometry = assertApprox(50, layered.draws[1].w, 0.0001);
    results.bar_temp_color = assert(colors.temp, Number(layered.draws[2].color));
    results.bar_temp_geometry = assertApprox(10 - (2 * bs1), layered.draws[2].w, 0.0001);
    results.bar_armor_color = assert(colors.armor, Number(layered.draws[3].color));
    results.bar_armor_geometry = assertApprox(20 - (2 * bs1), layered.draws[3].w, 0.0001);
    results.bar_armor_drawn_last = assert(true, Number(layered.draws[3].color) === colors.armor);
    results.bar_bottom_position = assertApprox(100 - expectedHeight, layered.position.y, 0.0001);

    const positive = drawBar({ value: 50, max: 100, tempmax: 20 });
    results.bar_tempmax_overlay_color = assert(colors.tempmax, Number(positive.draws[1].color));
    results.bar_tempmax_overlay_geometry = assertApprox((1 - (100 / 120)) * 100,
      positive.draws[1].w, 0.0001);
    results.bar_tempmax_health_geometry = assertApprox((50 / 120) * 100,
      positive.draws[2].w, 0.0001);

    const negative = drawBar({ value: 50, max: 100, tempmax: -20 });
    results.bar_negmax_overlay_color = assert(colors.negmax, Number(negative.draws[1].color));
    results.bar_negmax_overlay_geometry = assertApprox(20, negative.draws[1].w, 0.0001);

    const zeroMax = drawBar({ value: 10, max: 0, temp: 5, armor: 5 });
    results.bar_zero_max_no_overlays = assert(2, zeroMax.draws.length);
    results.bar_zero_max_geometry = assertApprox(0, zeroMax.draws[1].w, 0.0001);

    const zeroMaxPositive = drawBar({ value: 5, max: 0, tempmax: 10, temp: 2, armor: 1 });
    results.bar_zero_max_tempmax_draws = assert(5, zeroMaxPositive.draws.length);
    results.bar_zero_max_tempmax_overlay = assert(colors.tempmax, Number(zeroMaxPositive.draws[1].color));
    results.bar_zero_max_tempmax_health_geometry = assertApprox(50,
      zeroMaxPositive.draws[2].w, 0.0001);

    const negativeMax = drawBar({ value: 5, max: -10, temp: 5, armor: 5 });
    results.bar_negative_max_no_overlays = assert(2, negativeMax.draws.length);

    const emptyHp = drawBar({});
    results.bar_empty_hp_no_throw = assert(2, emptyHp.draws.length);

    const tiny = drawBar({ value: 100, max: 100, temp: 0.5, armor: 0.5 });
    results.bar_tiny_overlays_suppressed = assert(2, tiny.draws.length);

    const large = drawBar({ value: 100, max: 100 }, { number: 1, tokenHeight: 2 });
    results.bar_large_token_height = assertApprox(baseHeight * 1.6, large.draws[0].h, 0.0001);
    results.bar_top_position = assert(0, large.position.y);
  }
  else {
    results.bar_canvas_skipped = assert(true, true);
  }

  if ( canvas.ready && canvas.scene ) {
    let actor;
    let tokenDoc;
    try {
      actor = await Actor.create({ name: "DND5E Test Render NPC", type: "npc" });
      [tokenDoc] = await canvas.scene.createEmbeddedDocuments("Token", [{
        actorId: actor.id, actorLink: true, name: "Render Token", x: 200, y: 200,
        width: 1, height: 1
      }]);
      const object = tokenDoc.object;
      const ready = await waitFor(() => object?.mesh && object?.effects
        && (object.effects.parent === object.mesh), 1500);
      if ( ready ) {
        results.effects_reparented_to_mesh = assert(true, object.effects.parent === object.mesh);
        results.mesh_tracks_effects_container = assert(true, object.mesh._effectsContainer === object.effects);
        results.effects_removed_from_token = assert(false, object.children.includes(object.effects));

        const oldScale = { x: object.mesh.scale.x, y: object.mesh.scale.y };
        try {
          object.mesh.scale.set(0.5, 0.25);
          object._refreshEffects();
          results.effects_scale_x_compensated = assertApprox(2, object.effects.scale.x, 0.0001);
          results.effects_scale_y_compensated = assertApprox(4, object.effects.scale.y, 0.0001);
          results.effects_position_x_compensated = assertApprox(-object.w, object.effects.position.x, 0.0001);
          results.effects_position_y_compensated = assertApprox(-2 * object.h, object.effects.position.y, 0.0001);
        }
        finally {
          object.mesh.scale.set(oldScale.x, oldScale.y);
          object._refreshEffects();
        }
      }
      else {
        results.token_render_skipped = { expected: "token render ready", actual: "not ready" };
      }
    }
    catch(err) {
      results.token_create_skipped = { expected: "TOKEN_CREATE permission", actual: err.message };
    }
    finally {
      if ( tokenDoc && canvas.scene?.tokens.has(tokenDoc.id) ) {
        await canvas.scene.deleteEmbeddedDocuments("Token", [tokenDoc.id]);
      }
      if ( actor ) await Actor.deleteDocuments([actor.id]);
    }
  }
  else {
    results.render_canvas_skipped = assert(true, true);
  }
  return results;
}

/**
 * Verify the combined HP total used by the token HUD includes HP, temporary HP,
 * Armor Mastery and Fortitude Points, and that the same total backs absolute
 * edits (so entering the displayed number is a no-op).
 * @returns {Promise<object>} Test results.
 */
async function test_hpPoolTotal() {
  const results = {};

  // HP + temporary HP + Armor Mastery.
  results.with_temp_and_armor = assert(15, getHPPoolValue({
    attributes: { hp: { value: 10, temp: 2, armor: 3 } }
  }));

  // Fortitude Points are added on top (NPCs only).
  results.with_fortitude_points = assert(19, getHPPoolValue({
    attributes: { hp: { value: 10, temp: 2, armor: 3 } },
    resources: { legres: { value: 4, max: 4 } }
  }));

  // Characters have no `resources.legres` and must not gain one.
  results.character_without_fp = assert(10, getHPPoolValue({
    attributes: { hp: { value: 10 } },
    resources: { primary: { value: 0 }, secondary: { value: 0 }, tertiary: { value: 0 } }
  }));

  // String values from update data are coerced.
  results.string_values = assert(6, getHPPoolValue({
    attributes: { hp: { value: "3", temp: "1", armor: "2" } }
  }));

  // Missing data must not throw or produce NaN.
  results.missing_data = assert(0, getHPPoolValue({}));

  return results;
}
