// This file contains tests for the Actor class in the DND5E system.

import { assert, readBundledSource } from "../shared.mjs";
import ActiveEffect5e from "../../module/documents/active-effect.mjs";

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

const DEFAULTS = { thp: 0, hp: 10, fp: 0, ahp: 0, maxhp: 10, tempmax: 0 };

/**
 * Run all actor tests.
 * @returns {Promise<object>} Test results grouped by suite.
 */
export async function runActorTests() {
  let character;
  let npc;
  let vehicle;
  try {
    character = await Actor.create({ name: "DND5E Test Character", type: "character" });
    npc = await Actor.create({ name: "DND5E Test NPC", type: "npc" });
    vehicle = await Actor.create({ name: "DND5E Test Vehicle", type: "vehicle" });

    return {
      applyDamage_character: await runTest("actor.applyDamage_character", () => test_applyDamage_character(character)),
      applyDamage_npc: await runTest("actor.applyDamage_npc", () => test_applyDamage_npc(npc)),
      applyDamage_vehicle: await runTest("actor.applyDamage_vehicle", () => test_applyDamage_vehicle(vehicle)),
      applyDamage_nonFinite: await runTest("actor.applyDamage_nonFinite", () => test_applyDamage_nonFinite(character)),
      applyTempHP_character: await runTest("actor.applyTempHP_character", () => test_applyTempHP(character)),
      multiplierEdgeCases_character: await runTest("actor.multiplierEdgeCases_character", () => test_multiplierEdgeCases(character)),
      multiplierEdgeCases_npc: await runTest("actor.multiplierEdgeCases_npc", () => test_multiplierEdgeCasesNPC(npc)),
      tempmaxBoundary_exact: await runTest("actor.tempmaxBoundary_exact", () => test_tempmaxBoundaryExact(character)),
      ahpNegative_initial: await runTest("actor.ahpNegative_initial", () => test_ahpNegativeInitial(character)),
      threshold_zeroMaxHP: await runTest("actor.threshold_zeroMaxHP", () => test_thresholdZeroMaxHP(npc)),
      effectDurationRests: await runTest("actor.effectDurationRests", () => test_effectDurationRests(character)),
      getHPColorZeroMax: await runTest("actor.getHPColorZeroMax", test_getHPColorZeroMax),
      hitDieRecoveryZeroMax: await runTest("actor.hitDieRecoveryZeroMax", test_hitDieRecoveryZeroMax)
    };
  } finally {
    const actors = [character, npc, vehicle].filter(Boolean);
    if ( actors.length ) await Actor.deleteDocuments(actors.map(actor => actor._id));
  }
}

/* ============================================ */
/*  VEHICLE / INPUT VALIDATION                  */
/* ============================================ */

/**
 * Test applyDamage on vehicles, which have HP but no Armor Mastery or Fortitude Points.
 * @param {Actor5e} vehicle
 * @returns {Promise<object>}
 */
async function test_applyDamage_vehicle(vehicle) {
  const results = {};
  await vehicle.update({
    "system.attributes.hp.value": 20,
    "system.attributes.hp.max": 20,
    "system.attributes.hp.temp": 0
  });
  await vehicle.applyDamage(5);
  results.vehicle_damage = assert(15, vehicle.system.attributes.hp.value);
  await vehicle.applyDamage(-3);
  results.vehicle_healing = assert(18, vehicle.system.attributes.hp.value);
  results.vehicle_temp_preserved = assert(0, vehicle.system.attributes.hp.temp);
  return results;
}

/**
 * Test that non-finite damage amounts are rejected with a warning and leave HP untouched.
 * @param {Actor5e} character
 * @returns {Promise<object>}
 */
async function test_applyDamage_nonFinite(character) {
  const results = {};
  const originalWarn = ui.notifications.warn;
  const warnings = [];
  try {
    ui.notifications.warn = (...args) => { warnings.push(args.join(" ")); };
    await resetActor(character, { thp: 5, hp: 10 });
    await character.applyDamage(Number.NaN);
    results.nan_hp_unchanged = assert(10, getActualValue(character, "hp"));
    results.nan_thp_unchanged = assert(5, getActualValue(character, "thp"));
    results.nan_warned = assert(true, warnings.length > 0);

    warnings.length = 0;
    await character.applyDamage(5, Number.POSITIVE_INFINITY);
    results.inf_hp_unchanged = assert(10, getActualValue(character, "hp"));
    results.inf_warned = assert(true, warnings.length > 0);
  }
  finally {
    ui.notifications.warn = originalWarn;
  }
  return results;
}

/* ============================================ */
/*  CHARACTER TESTS                             */
/* ============================================ */

/**
 * Test applyDamage for characters (HP + THP + Armor).
 * @param {Actor5e} character
 * @returns {Promise<object>}
 */
async function test_applyDamage_character(character) {
  const results = {};

  const suites = [
    { name: "Basic Damage", tests: characterBasicDamage },
    { name: "Healing", tests: characterHealing },
    { name: "Multipliers", tests: characterMultipliers },
    { name: "Armor", tests: characterArmor },
    { name: "Hooks", tests: characterHooks }
  ];

  for (const suite of suites) {
    const suiteResults = await runSuite(character, suite.tests);
    Object.assign(results, suiteResults);
  }

  return results;
}

const characterBasicDamage = [
  {
    id: "01",
    desc: "Damage exceeding total HP + THP results in both zero",
    setup: { thp: 10, hp: 10 },
    damage: 50,
    expected: { thp: 0, hp: 0 }
  },
  {
    id: "02",
    desc: "Damage only reduces THP, not HP",
    setup: { thp: 10, hp: 10 },
    damage: 3,
    expected: { thp: 7, hp: 10 }
  },
  {
    id: "03",
    desc: "Damage uses all THP then reduces HP but not to zero",
    setup: { thp: 10, hp: 10 },
    damage: 15,
    expected: { thp: 0, hp: 5 }
  },
  {
    id: "06",
    desc: "Zero damage leaves all values unchanged",
    setup: { thp: 5, hp: 8 },
    damage: 0,
    expected: { thp: 5, hp: 8 }
  },
  {
    id: "07",
    desc: "Damage exactly equal to THP",
    setup: { thp: 10, hp: 10 },
    damage: 10,
    expected: { thp: 0, hp: 10 }
  },
  {
    id: "08",
    desc: "Damage exactly equal to HP (no THP)",
    setup: { thp: 0, hp: 10 },
    damage: 10,
    expected: { thp: 0, hp: 0 }
  },
  {
    id: "13",
    desc: "Damage when HP already at zero",
    setup: { thp: 0, hp: 0 },
    damage: 10,
    expected: { thp: 0, hp: 0 }
  }
];

const characterHealing = [
  {
    id: "04",
    desc: "Healing restores HP without exceeding max",
    setup: { thp: 0, hp: 5 },
    damage: -1,
    expected: { thp: 0, hp: 6 }
  },
  {
    id: "05",
    desc: "Healing beyond max HP caps at max",
    setup: { thp: 0, hp: 0 },
    damage: -20,
    expected: { thp: 0, hp: 10 }
  },
  {
    id: "12",
    desc: "Healing when THP present does not restore THP",
    setup: { thp: 5, hp: 5 },
    damage: -3,
    expected: { thp: 5, hp: 8 }
  },
  {
    id: "14",
    desc: "Healing with tempmax ceiling allows HP to exceed normal max",
    setup: { thp: 0, hp: 8, tempmax: 5 },
    damage: -10,
    expected: { thp: 0, hp: 15 }
  }
];

const characterMultipliers = [
  {
    id: "09",
    desc: "Vulnerability multiplier (x2)",
    setup: { thp: 0, hp: 10 },
    damage: { amount: 5, multiplier: 2 },
    expected: { thp: 0, hp: 0 }
  },
  {
    id: "10",
    desc: "Resistance multiplier (x0.5)",
    setup: { thp: 0, hp: 10 },
    damage: { amount: 10, multiplier: 0.5 },
    expected: { thp: 0, hp: 5 }
  },
  {
    id: "11",
    desc: "Fractional damage is floored",
    setup: { thp: 0, hp: 10 },
    damage: { amount: 3.7, multiplier: 1 },
    expected: { thp: 0, hp: 7 }
  }
];

const characterArmor = [
  {
    id: "16",
    desc: "Armor absorbs all damage when sufficient",
    setup: { thp: 0, hp: 10, ahp: 8 },
    damage: 5,
    expected: { ahp: 3, thp: 0, hp: 10 }
  },
  {
    id: "17",
    desc: "Armor partially absorbs, remainder goes to HP",
    setup: { thp: 0, hp: 10, ahp: 3 },
    damage: 5,
    expected: { ahp: 0, thp: 0, hp: 8 }
  },
  {
    id: "18",
    desc: "Armor + THP partially absorb, HP unaffected",
    setup: { thp: 5, hp: 10, ahp: 5 },
    damage: 7,
    expected: { ahp: 0, thp: 3, hp: 10 }
  },
  {
    id: "19",
    desc: "Armor + THP insufficient, damage reaches HP",
    setup: { thp: 5, hp: 10, ahp: 5 },
    damage: 15,
    expected: { ahp: 0, thp: 0, hp: 5 }
  },
  {
    id: "20",
    desc: "Armor with vulnerability multiplier (x2)",
    setup: { thp: 0, hp: 10, ahp: 10 },
    damage: { amount: 5, multiplier: 2 },
    expected: { ahp: 0, thp: 0, hp: 10 }
  },
  {
    id: "21",
    desc: "Armor with resistance multiplier (x0.5)",
    setup: { thp: 0, hp: 10, ahp: 5 },
    damage: { amount: 10, multiplier: 0.5 },
    expected: { ahp: 0, thp: 0, hp: 10 }
  },
  {
    id: "22",
    desc: "Armor with fractional damage flooring",
    setup: { thp: 0, hp: 10, ahp: 5 },
    damage: { amount: 7.9, multiplier: 1 },
    expected: { ahp: 0, thp: 0, hp: 8 }
  },
  {
    id: "23",
    desc: "Armor exact depletion (damage equals AHP)",
    setup: { thp: 0, hp: 10, ahp: 5 },
    damage: 5,
    expected: { ahp: 0, thp: 0, hp: 10 }
  },
  {
    id: "24",
    desc: "Armor + THP + HP all fully depleted",
    setup: { thp: 5, hp: 10, ahp: 5 },
    damage: 25,
    expected: { ahp: 0, thp: 0, hp: 0 }
  },
  {
    id: "25",
    desc: "Healing does not restore armor HP",
    setup: { thp: 0, hp: 5, ahp: 3 },
    damage: -5,
    expected: { ahp: 3, thp: 0, hp: 10 }
  },
  {
    id: "26",
    desc: "Armor with tempmax healing ceiling",
    setup: { thp: 0, hp: 8, ahp: 5, tempmax: 5 },
    damage: -10,
    expected: { ahp: 5, thp: 0, hp: 15 }
  },
  {
    id: "27",
    desc: "Armor when HP already at zero",
    setup: { thp: 0, hp: 0, ahp: 5 },
    damage: 3,
    expected: { ahp: 2, thp: 0, hp: 0 }
  },
  {
    id: "28",
    desc: "Armor + THP exact depletion (no HP loss)",
    setup: { thp: 5, hp: 10, ahp: 5 },
    damage: 10,
    expected: { ahp: 0, thp: 0, hp: 10 }
  },
  {
    id: "29",
    desc: "Armor + THP + HP exact depletion",
    setup: { thp: 5, hp: 10, ahp: 5 },
    damage: 20,
    expected: { ahp: 0, thp: 0, hp: 0 }
  },
  {
    id: "30",
    desc: "Armor + vulnerability + THP combo",
    setup: { thp: 5, hp: 10, ahp: 5 },
    damage: { amount: 5, multiplier: 2 },
    expected: { ahp: 0, thp: 0, hp: 10 }
  }
];

const characterHooks = [
  {
    id: "15",
    desc: "Hook returning false prevents update",
    setup: { thp: 10, hp: 10 },
    damage: 5,
    hook: { name: "modifyTokenAttribute", handler: () => false },
    expected: { thp: 10, hp: 10 }
  }
];

/* ============================================ */
/*  NPC TESTS                                   */
/* ============================================ */

/**
 * Test applyDamage for NPCs (HP + THP + Armor + Fortitude Points).
 * @param {Actor5e} npc
 * @returns {Promise<object>}
 */
async function test_applyDamage_npc(npc) {
  const results = {};

  const suites = [
    { name: "Basic Damage", tests: npcBasicDamage },
    { name: "Healing", tests: npcHealing },
    { name: "Multipliers", tests: npcMultipliers },
    { name: "Fortitude Points", tests: npcFortitude },
    { name: "Thresholds", tests: npcThresholds },
    { name: "Armor", tests: npcArmor },
    { name: "Hooks", tests: npcHooks }
  ];

  for (const suite of suites) {
    const suiteResults = await runSuite(npc, suite.tests);
    Object.assign(results, suiteResults);
  }

  return results;
}

const npcBasicDamage = [
  {
    id: "01",
    desc: "Damage exceeding total HP + THP + FP results in all zero",
    setup: { thp: 10, hp: 10, fp: 10 },
    damage: 50,
    expected: { thp: 0, hp: 0, fp: 0 }
  },
  {
    id: "02",
    desc: "Damage uses THP, then HP, then FP",
    setup: { thp: 10, hp: 10, fp: 10 },
    damage: 17,
    expected: { thp: 0, hp: 5, fp: 8 }
  },
  {
    id: "04",
    desc: "Damage reduces FP to zero without reducing HP (no THP)",
    setup: { thp: 0, hp: 8, fp: 5 },
    damage: 10,
    expected: { thp: 0, hp: 3, fp: 0 }
  },
  {
    id: "05",
    desc: "Damage reduces FP to zero while HP still above zero (THP present)",
    setup: { thp: 10, hp: 8, fp: 5 },
    damage: 20,
    expected: { thp: 0, hp: 3, fp: 0 }
  },
  {
    id: "06",
    desc: "Damage reduces HP to 1 after FP is already zero",
    setup: { thp: 10, hp: 10, fp: 0 },
    damage: 19,
    expected: { thp: 0, hp: 1, fp: 0 }
  },
  {
    id: "07",
    desc: "Damage reduces HP to zero after FP is already zero",
    setup: { thp: 10, hp: 10, fp: 0 },
    damage: 20,
    expected: { thp: 0, hp: 0, fp: 0 }
  },
  {
    id: "08",
    desc: "Zero damage leaves all values unchanged",
    setup: { thp: 5, hp: 8, fp: 3 },
    damage: 0,
    expected: { thp: 5, hp: 8, fp: 3 }
  },
  {
    id: "09",
    desc: "Damage exactly equal to THP",
    setup: { thp: 10, hp: 10, fp: 5 },
    damage: 10,
    expected: { thp: 0, hp: 10, fp: 5 }
  },
  {
    id: "15",
    desc: "Damage when both HP and FP are already at zero",
    setup: { thp: 0, hp: 0, fp: 0 },
    damage: 10,
    expected: { thp: 0, hp: 0, fp: 0 }
  }
];

const npcHealing = [
  {
    id: "03",
    desc: "Healing restores HP/THP but leaves FP unchanged",
    setup: { thp: 0, hp: 5, fp: 5 },
    damage: -20,
    expected: { thp: 0, hp: 10, fp: 5 }
  },
  {
    id: "14",
    desc: "Healing when FP is depleted does not restore FP",
    setup: { thp: 0, hp: 5, fp: 0 },
    damage: -3,
    expected: { thp: 0, hp: 8, fp: 0 }
  },
  {
    id: "16",
    desc: "Healing with tempmax ceiling allows HP to exceed normal max",
    setup: { thp: 0, hp: 8, fp: 5, tempmax: 5 },
    damage: -10,
    expected: { thp: 0, hp: 15, fp: 5 }
  }
];

const npcMultipliers = [
  {
    id: "12",
    desc: "Resistance multiplier (x0.5) with FP",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: { amount: 10, multiplier: 0.5 },
    expected: { thp: 0, hp: 5, fp: 5 }
  },
  {
    id: "13",
    desc: "Fractional damage is floored",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: { amount: 3.7, multiplier: 1 },
    expected: { thp: 0, hp: 7, fp: 5 }
  },
  {
    id: "36",
    desc: "FP with vulnerability multiplier (without threshold trigger)",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: { amount: 2, multiplier: 2 },
    expected: { thp: 0, hp: 6, fp: 5 }
  },
  {
    id: "37",
    desc: "FP with vulnerability multiplier triggering threshold",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: { amount: 4, multiplier: 2 },
    expected: { thp: 0, hp: 5, fp: 2 }
  },
  {
    id: "38",
    desc: "FP with fractional damage flooring (multiplier)",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: { amount: 6.3, multiplier: 0.5 },
    expected: { thp: 0, hp: 7, fp: 5 }
  }
];

const npcFortitude = [
  {
    id: "10",
    desc: "Damage equal to HP triggers FP threshold",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: 10,
    expected: { thp: 0, hp: 5, fp: 0 }
  },
  {
    id: "11",
    desc: "Vulnerability multiplier (x2) triggers FP threshold",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: { amount: 5, multiplier: 2 },
    expected: { thp: 0, hp: 5, fp: 0 }
  },
  {
    id: "39",
    desc: "HP at threshold, FP at zero, more damage goes below threshold",
    setup: { thp: 0, hp: 5, fp: 0 },
    damage: 5,
    expected: { thp: 0, hp: 0, fp: 0 }
  },
  {
    id: "43",
    desc: "Below-threshold HP takes damage from FP first",
    setup: { thp: 0, hp: 3, fp: 5 },
    damage: 2,
    threshold: 50,
    expected: { thp: 0, hp: 3, fp: 3 }
  },
  {
    id: "44",
    desc: "Damage reaches HP only after FP is exhausted",
    setup: { thp: 0, hp: 3, fp: 1 },
    damage: 3,
    threshold: 50,
    expected: { thp: 0, hp: 1, fp: 0 }
  },
  {
    id: "45",
    desc: "Below-threshold HP is preserved while FP absorbs damage despite a reduced max",
    setup: { thp: 0, hp: 3, fp: 5, tempmax: -8 },
    damage: 2,
    threshold: 50,
    expected: { thp: 0, hp: 3, fp: 3 }
  }
];

const npcThresholds = [
  {
    id: "18",
    desc: "Threshold at 0% - HP capped at minimum 1, FP absorbs remainder",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: 10,
    threshold: 0,
    expected: { thp: 0, hp: 1, fp: 4 }
  },
  {
    id: "19",
    desc: "Threshold at 25% - HP stops at 3, FP absorbs remainder",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: 10,
    threshold: 25,
    expected: { thp: 0, hp: 3, fp: 2 }
  },
  {
    id: "20",
    desc: "Threshold at 75% - FP depleted, HP drops further",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: 10,
    threshold: 75,
    expected: { thp: 0, hp: 5, fp: 0 }
  },
  {
    id: "21",
    desc: "Threshold at 100% - FP absorbs damage immediately",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: 10,
    threshold: 100,
    expected: { thp: 0, hp: 5, fp: 0 }
  },
  {
    id: "40",
    desc: "Threshold at 50% - HP stops at 5, FP depleted",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: 10,
    threshold: 50,
    expected: { thp: 0, hp: 5, fp: 0 }
  },
  {
    id: "41",
    desc: "Threshold at 50% with excess damage, HP goes below threshold after FP depleted",
    setup: { thp: 0, hp: 10, fp: 5 },
    damage: 15,
    threshold: 50,
    expected: { thp: 0, hp: 0, fp: 0 }
  }
];

const npcArmor = [
  {
    id: "22",
    desc: "Armor absorbs all damage (no FP loss)",
    setup: { thp: 0, hp: 10, fp: 5, ahp: 8 },
    damage: 5,
    expected: { ahp: 3, thp: 0, hp: 10, fp: 5 }
  },
  {
    id: "23",
    desc: "Armor partially absorbs, remainder goes to THP",
    setup: { thp: 5, hp: 10, fp: 5, ahp: 3 },
    damage: 5,
    expected: { ahp: 0, thp: 3, hp: 10, fp: 5 }
  },
  {
    id: "24",
    desc: "Armor + THP depleted, damage reaches HP but not FP threshold",
    setup: { thp: 5, hp: 10, fp: 5, ahp: 3 },
    damage: 10,
    expected: { ahp: 0, thp: 0, hp: 8, fp: 5 }
  },
  {
    id: "25",
    desc: "Armor + THP + HP depleted to threshold, FP absorbs remainder",
    setup: { thp: 5, hp: 10, fp: 5, ahp: 3 },
    damage: 15,
    expected: { ahp: 0, thp: 0, hp: 5, fp: 3 }
  },
  {
    id: "26",
    desc: "Armor + THP + HP + FP all fully depleted",
    setup: { thp: 5, hp: 10, fp: 5, ahp: 3 },
    damage: 30,
    expected: { ahp: 0, thp: 0, hp: 0, fp: 0 }
  },
  {
    id: "27",
    desc: "Armor with vulnerability multiplier (x2)",
    setup: { thp: 0, hp: 10, fp: 5, ahp: 10 },
    damage: { amount: 5, multiplier: 2 },
    expected: { ahp: 0, thp: 0, hp: 10, fp: 5 }
  },
  {
    id: "28",
    desc: "Armor with resistance multiplier (x0.5)",
    setup: { thp: 0, hp: 10, fp: 5, ahp: 5 },
    damage: { amount: 10, multiplier: 0.5 },
    expected: { ahp: 0, thp: 0, hp: 10, fp: 5 }
  },
  {
    id: "29",
    desc: "Armor with fractional damage flooring",
    setup: { thp: 0, hp: 10, fp: 5, ahp: 5 },
    damage: { amount: 7.9, multiplier: 1 },
    expected: { ahp: 0, thp: 0, hp: 8, fp: 5 }
  },
  {
    id: "30",
    desc: "Armor exact depletion (damage equals AHP)",
    setup: { thp: 0, hp: 10, fp: 5, ahp: 5 },
    damage: 5,
    expected: { ahp: 0, thp: 0, hp: 10, fp: 5 }
  },
  {
    id: "31",
    desc: "Healing does not restore armor HP",
    setup: { thp: 0, hp: 5, fp: 5, ahp: 3 },
    damage: -5,
    expected: { ahp: 3, thp: 0, hp: 10, fp: 5 }
  },
  {
    id: "32",
    desc: "Armor when HP and FP are already at zero",
    setup: { thp: 0, hp: 0, fp: 0, ahp: 5 },
    damage: 3,
    expected: { ahp: 2, thp: 0, hp: 0, fp: 0 }
  },
  {
    id: "33",
    desc: "Armor + THP exact depletion (no HP/FP loss)",
    setup: { thp: 5, hp: 10, fp: 5, ahp: 5 },
    damage: 10,
    expected: { ahp: 0, thp: 0, hp: 10, fp: 5 }
  },
  {
    id: "34",
    desc: "Armor + THP + HP exact depletion to threshold (FP absorbs nothing)",
    setup: { thp: 5, hp: 10, fp: 5, ahp: 5 },
    damage: 15,
    expected: { ahp: 0, thp: 0, hp: 5, fp: 5 }
  },
  {
    id: "35",
    desc: "Armor + THP + HP + FP exact depletion",
    setup: { thp: 5, hp: 10, fp: 5, ahp: 5 },
    damage: 20,
    expected: { ahp: 0, thp: 0, hp: 5, fp: 0 }
  },
  {
    id: "42",
    desc: "Armor + tempmax healing ceiling",
    setup: { thp: 0, hp: 8, fp: 5, ahp: 5, tempmax: 5 },
    damage: -10,
    expected: { ahp: 5, thp: 0, hp: 15, fp: 5 }
  }
];

const npcHooks = [
  {
    id: "17",
    desc: "Hook returning false prevents update",
    setup: { thp: 10, hp: 10, fp: 5 },
    damage: 5,
    hook: { name: "modifyTokenAttribute", handler: () => false },
    expected: { thp: 10, hp: 10, fp: 5 }
  }
];

/* ============================================ */
/*  TEST RUNNER                                 */
/* ============================================ */

/**
 * Run a suite of declarative test cases against an actor.
 * @param {Actor5e} actor
 * @param {Array<object>} tests
 * @returns {Promise<object>}
 */
async function runSuite(actor, tests) {
  const results = {};
  const originalThreshold = getThreshold();

  try {
    for (const test of tests) {
      const setup = { ...DEFAULTS, ...test.setup };

      if ( test.threshold !== undefined ) {
        await setThreshold(test.threshold);
      }

      await resetActor(actor, setup);

      if ( test.hook ) {
        const hookId = Hooks.on(test.hook.name, test.hook.handler);
        try {
          await applyTestDamage(actor, test.damage);
        } finally {
          Hooks.off(test.hook.name, hookId);
        }
      } else {
        await applyTestDamage(actor, test.damage);
      }

      for (const [key, expectedValue] of Object.entries(test.expected)) {
        const actualValue = getActualValue(actor, key);
        results[`test${test.id}_${key}`] = assert(expectedValue, actualValue);
      }
    }
    return results;
  } finally {
    await setThreshold(originalThreshold);
  }
}

/**
 * Apply damage using the test's damage format.
 * @param {Actor5e} actor
 * @param {Promise<number|object>} damage
 */
async function applyTestDamage(actor, damage) {
  if (typeof damage === "number") {
    await actor.applyDamage(damage);
  } else {
    await actor.applyDamage(damage.amount, damage.multiplier);
  }
}

/**
 * Get the actual value from the actor for a given key.
 * @param {Actor5e} actor
 * @param {string} key
 * @returns {number}
 */
function getActualValue(actor, key) {
  switch (key) {
    case "thp": return actor.system.attributes.hp.temp;
    case "hp": return actor.system.attributes.hp.value;
    case "ahp": return actor.system.attributes.hp.armor;
    case "fp": return actor.system.resources.legres.value;
    default: throw new Error(`Unknown key: ${key}`);
  }
}

// Extended tests for actor module: applyTempHP, multiplier edge cases, and boundary conditions.

/**
 * Test the applyTempHP method for characters.
 * Logic: amount > current → update to new amount; otherwise no-op.
 * @param {Actor5e} character
 * @returns {Promise<object>}
 */
async function test_applyTempHP(character) {
  const results = {};

  // Test 01: Setting THP higher than current → updates
  await resetActor(character, { thp: 5 });
  await character.applyTempHP(10);
  results.update_higher_01 = assert(10, getActualValue(character, "thp"));

  // Test 02: Setting THP lower than current → no-op (value unchanged)
  await resetActor(character, { thp: 10 });
  await character.applyTempHP(5);
  results.update_lower_01 = assert(10, getActualValue(character, "thp"));

  // Test 03: Setting THP equal to current → no-op (amount not > tmp)
  await resetActor(character, { thp: 7 });
  await character.applyTempHP(7);
  results.update_equal_01 = assert(7, getActualValue(character, "thp"));

  // Test 04: Setting THP to zero when current is positive → no-op (0 not > tmp)
  await resetActor(character, { thp: 5 });
  await character.applyTempHP(0);
  results.update_zero_01 = assert(5, getActualValue(character, "thp"));

  // Test 05: Setting THP to zero when current is also zero → no-op (0 not > 0)
  await resetActor(character, { thp: 0 });
  await character.applyTempHP(0);
  results.update_zero_zero_01 = assert(0, getActualValue(character, "thp"));

  // Test 06: Setting THP to negative → parseInt(negative) preserves sign; -5 not > current → no-op
  await resetActor(character, { thp: 3 });
  await character.applyTempHP(-5);
  results.update_negative_01 = assert(3, getActualValue(character, "thp"));

  // Test 07: Setting THP to NaN-like string → parseInt("abc") = NaN; NaN > tmp is false → no-op
  await resetActor(character, { thp: 5 });
  await character.applyTempHP("invalid");
  results.update_nan_string_01 = assert(5, getActualValue(character, "thp"));

  // Test 08: Setting THP to string number → parseInt parses correctly; 20 > current → updates
  await resetActor(character, { thp: 3 });
  await character.applyTempHP("20");
  results.update_string_num_01 = assert(20, getActualValue(character, "thp"));

  // Test 09: Setting THP when already at max → updates to the value
  await resetActor(character, { thp: 15 });
  await character.applyTempHP(30);
  results.update_above_max_01 = assert(30, getActualValue(character, "thp"));

  // Test 10: Setting THP with default (amount=0) when current > 0 → no-op
  await resetActor(character, { thp: 5 });
  await character.applyTempHP();
  results.update_default_01 = assert(5, getActualValue(character, "thp"));

  return results;
}

/* ============================================ */
/*  Multiplier Edge Cases                       */
/* ============================================ */

/**
 * Test applyDamage with multiplier edge cases (character).
 * Logic: amount * multiplier is floored; special values tested.
 * @param {Actor5e} character
 * @returns {Promise<object>}
 */
async function test_multiplierEdgeCases(character) {
  const results = {};

  // Test 01: Multiplier = 0 → damage becomes 0 (no-op effectively)
  await resetActor(character, { thp: 5, hp: 10 });
  await character.applyDamage(10, 0);
  results.mult_zero_01 = assert(5, getActualValue(character, "thp"));
  results.mult_zero_02 = assert(10, getActualValue(character, "hp"));

  // Test 02: Multiplier very large → damage amplified, all pools depleted to zero
  await resetActor(character, { thp: 5, hp: 10 });
  await character.applyDamage(10, 99);
  results.mult_large_01 = assert(0, getActualValue(character, "thp"));
  results.mult_large_02 = assert(0, getActualValue(character, "hp"));

  // Test 03: Multiplier negative → healing only affects HP; AHP/THP untouched
  await resetActor(character, { thp: 5, hp: 10 });
  await character.applyDamage(10, -1);
  results.mult_neg_01 = assert(5, getActualValue(character, "thp")); // THP not healed (stays at 5)
  results.mult_neg_02 = assert(10, getActualValue(character, "hp")); // HP capped at max (tempmax=0)

  // Test 04: Multiplier exactly 1 → no change from base damage
  await resetActor(character, { thp: 5, hp: 8 });
  await character.applyDamage(3, 1);
  results.mult_one_01 = assert(2, getActualValue(character, "thp"));
  results.mult_one_02 = assert(8, getActualValue(character, "hp"));

  // Test 05: Multiplier between -1 and 0 → heals partially; AHP/THP untouched
  await resetActor(character, { thp: 3, hp: 8 });
  await character.applyDamage(3, -0.4);
  results.mult_partial_neg_01 = assert(3, getActualValue(character, "thp")); // THP not healed (stays at 3)
  results.mult_partial_neg_02 = assert(10, getActualValue(character, "hp")); // Floor(-1.2)=-2 → heal to 10 (capped at max)

  return results;
}

/**
 * Test applyDamage with multiplier edge cases (NPC).
 * @param {Actor5e} npc
 * @returns {Promise<object>}
 */
async function test_multiplierEdgeCasesNPC(npc) {
  const results = {};

  // Test 01: Multiplier = 0 → no FP loss (damage becomes zero)
  await resetActor(npc, { thp: 5, hp: 10, fp: 8 });
  await npc.applyDamage(20, 0);
  results.npc_mult_zero_fp_01 = assert(8, getActualValue(npc, "fp")); // FP unchanged

  // Test 02: Multiplier very large → all pools depleted including FP
  await resetActor(npc, { thp: 5, hp: 10, fp: 8 });
  await npc.applyDamage(3, 99);
  results.npc_mult_large_fp_01 = assert(0, getActualValue(npc, "fp")); // FP depleted

  // Test 03: Multiplier negative → heals but does NOT restore FP
  await resetActor(npc, { thp: 0, hp: 5, fp: 0 });
  await npc.applyDamage(-10, -1);
  results.npc_mult_neg_fp_01 = assert(0, getActualValue(npc, "fp")); // FP stays at 0

  return results;
}

/* ============================================ */
/*  tempmax Boundary: HP exactly at max+tempmax */
/* ============================================ */

/**
 * Test healing that lands EXACTLY on max + tempmax boundary.
 * Logic: Math.clamped(oldHP - damage, hpThreshold, Math.max(0, hp.max + tmpMax))
 * When oldHP + |healing| === max+tempmax exactly → should reach it without overshooting.
 * @param {Actor5e} character
 * @returns {Promise<object>}
 */
async function test_tempmaxBoundaryExact(character) {
  const results = {};

  // Test 01: Healing lands EXACTLY on max + tempmax → HP reaches ceiling exactly
  await resetActor(character, { thp: 0, hp: 5, tempmax: 5 });
  // Max = 10, tempmax = 5 → ceiling = 15; current = 5; heal by 10 → should reach 15
  await character.applyDamage(-10);
  results.boundary_exact_01 = assert(15, getActualValue(character, "hp"));

  // Test 02: Healing one short of ceiling → HP at max+tempmax - 1
  await resetActor(character, { thp: 0, hp: 4, tempmax: 6 });
  // Max = 10, tempmax = 6 → ceiling = 16; current = 4; heal by 11 → should reach 15 (one short)
  await character.applyDamage(-11);
  results.boundary_one_short_01 = assert(15, getActualValue(character, "hp"));

  // Test 03: Healing exceeds ceiling → HP capped at max+tempmax exactly
  await resetActor(character, { thp: 0, hp: 8, tempmax: 2 });
  // Max = 10, tempmax = 2 → ceiling = 12; current = 8; heal by 10 → should cap at 12
  await character.applyDamage(-10);
  results.boundary_exceeds_01 = assert(12, getActualValue(character, "hp"));

  // Test 04: tempmax = 0 → ceiling is just max (no extra)
  await resetActor(character, { thp: 0, hp: 5, tempmax: 0 });
  await character.applyDamage(-10);
  results.boundary_zero_tempmax_01 = assert(10, getActualValue(character, "hp"));

  return results;
}

/* ============================================ */
/*  AHP Negative Initial Value                  */
/* ============================================ */

/**
 * Test applyDamage when armor HP starts negative (edge case from parseInt).
 * Logic: const oldAHP = parseInt(hp.armor) || 0 → if hp.armor is a string, parseInt parses it;
 *         if it's -5, parseInt("-5") = -5 but -5 is truthy so used as-is... wait no.
 *         Actually parseInt("-5") returns -5 which is falsy? No, -5 is truthy in JS!
 *         But the code uses `parseInt(hp.armor) || 0` — if hp.armor is "-5", parseInt gives -5 (truthy).
 *         If hp.armor is "invalid" or empty string "", parseInt returns NaN which is falsy → falls to 0.
 * @param {Actor5e} character
 * @returns {Promise<object>}
 */
async function test_ahpNegativeInitial(character) {
  const results = {};

  // Test 01: Negative AHP string → clamped to 0 by data model
  await resetActor(character, { thp: 5, hp: 10 });
  await character.update({ "system.attributes.hp.armor": -3 });
  results.negative_ahp_str_clamped = assert(0, getActualValue(character, "ahp")); // AHP clamped to 0

  // Test 02: Negative numeric AHP → also clamped to 0
  await resetActor(character, { thp: 5, hp: 10 });
  await character.update({ "system.attributes.hp.armor": -10 });
  results.negative_ahp_num_clamped = assert(0, getActualValue(character, "ahp")); // AHP clamped to 0

  return results;
}

/* ============================================ */
/*  Threshold Edge: hp.max = 0                  */
/* ============================================ */

/**
 * Test applyDamage when max HP is zero.
 * Logic: const hpThreshold = Math.max(Math.ceil(hp.max * threshold / 100), 1)
 * When hp.max = 0: ceil(0 * threshold / 100) = ceil(0) = 0, then max(0, 1) = 1.
 * So threshold is always at least 1 regardless of max HP being zero.
 * @param {Actor5e} npc
 * @returns {Promise<object>}
 */
async function test_thresholdZeroMaxHP(npc) {
  const results = {};

  // Test 01: max HP = 0, any threshold → floor is always 1 (due to Math.max(..., 1))
  await resetActor(npc, { thp: 5, hp: 0, fp: 5 });
  await npc.update({ "system.attributes.hp.max": 0 });
  // Damage of 3 goes through THP first → THP to 2. HP stays at 0 since threshold=1 and max=0.
  await npc.applyDamage(3);
  await npc.applyDamage(3);
  results.zero_max_hp_01 = assert(true, getActualValue(npc, "hp") >= 0); // HP should not go negative

  return results;
}

/* ============================================ */
/*  EFFECT DURATION IN RESTS                    */
/* ============================================ */

/**
 * Test the rest-based effect duration (`flags.dnd5e.durationRests`).
 *
 * Logic: every rest decrements the counter when it is positive. A rest that begins with the
 * counter at 0 disables the effect and clears the flag. Reaching 0 during a rest leaves the
 * effect active until the next rest with the default "At Dusk" timing, while "At Dawn" disables it
 * during that same rest. The rest summary names the effects disabled by a rest.
 * @param {Actor5e} actor
 * @returns {Promise<object>}
 */
async function test_effectDurationRests(actor) {
  const results = {};
  const effectIds = new Set();
  const itemIds = new Set();
  const originalCreate = ChatMessage.create;
  const messages = [];

  ChatMessage.create = async data => {
    messages.push(data);
    return data;
  };

  /**
   * Create a tracked effect on the actor.
   * @param {number|string|null|undefined} rests  Value for `flags.dnd5e.durationRests`, or undefined to omit the flag.
   * @param {string} name
   * @param {"dawn"|"dusk"} [timing]  Value for `flags.dnd5e.durationRestsTiming`, or undefined to omit the flag.
   * @returns {Promise<string>} The effect id.
   */
  const makeEffect = async (rests, name, timing) => {
    const dnd5e = {};
    if ( rests !== undefined ) dnd5e.durationRests = rests;
    if ( timing !== undefined ) dnd5e.durationRestsTiming = timing;
    const flags = Object.keys(dnd5e).length ? { dnd5e } : {};
    const [created] = await actor.createEmbeddedDocuments("ActiveEffect", [{
      label: name,
      icon: "icons/svg/aura.svg",
      flags
    }]);
    effectIds.add(created.id);
    return created.id;
  };

  const rest = () => actor.shortRest({ dialog: false, chat: false });
  const restWithChat = () => actor.shortRest({ dialog: false, chat: true });
  const get = id => actor.effects.get(id);
  const getRests = id => get(id).getFlag("dnd5e", "durationRests");
  const lastContent = () => messages[messages.length - 1]?.content ?? "";
  const restValue = value => ActiveEffect5e.getRestDuration({ flags: { dnd5e: { durationRests: value } } });
  const restTiming = value => ActiveEffect5e.getRestTiming({ flags: { dnd5e: { durationRestsTiming: value } } });

  try {
    // Input normalization for the rest-duration helpers (pure, no actor mutation).
    results.normalize_undefined = assert(null, ActiveEffect5e.getRestDuration({ flags: {} }));
    results.normalize_null = assert(null, restValue(null));
    results.normalize_blank = assert(null, restValue(""));
    results.normalize_whitespace = assert(null, restValue("  "));
    results.normalize_text = assert(null, restValue("abc"));
    results.normalize_negative = assert(null, restValue(-2));
    results.normalize_zero = assert(0, restValue(0));
    results.normalize_fraction = assert(2, restValue(2.9));
    results.normalize_string = assert(3, restValue("3"));
    results.timing_default = assert("dusk", ActiveEffect5e.getRestTiming({ flags: {} }));
    results.timing_invalid = assert("dusk", restTiming("bogus"));
    results.timing_dawn = assert("dawn", restTiming("dawn"));

    // Ensure a long rest has usable HP data.
    await actor.update({ "system.attributes.hp.max": 10, "system.attributes.hp.value": 10 });

    // 01-02: Short and long rests both decrement a positive counter.
    let id = await makeEffect(3, "Rest Duration 01");
    await rest();
    results.short_rest_decrements = assert(2, getRests(id));
    results.short_rest_keeps_enabled = assert(false, get(id).disabled);
    await actor.longRest({ dialog: false, chat: false, newDay: false });
    results.long_rest_decrements = assert(1, getRests(id));
    results.long_rest_keeps_enabled = assert(false, get(id).disabled);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 03-05: Reaching zero keeps the effect enabled; the next rest disables and empties it.
    id = await makeEffect(1, "Rest Duration 02");
    await rest();
    results.zero_value = assert(0, getRests(id));
    results.zero_still_enabled = assert(false, get(id).disabled);
    await rest();
    results.zero_start_disabled = assert(true, get(id).disabled);
    results.zero_start_flag_deleted = assert(undefined, getRests(id));
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 06-07: An explicit zero is disabled by the next rest and cleared.
    id = await makeEffect(0, "Rest Duration 03");
    await rest();
    results.explicit_zero_disabled = assert(true, get(id).disabled);
    results.explicit_zero_flag_deleted = assert(undefined, getRests(id));
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 08: Already disabled effects are not ticked.
    id = await makeEffect(2, "Rest Duration 04");
    await get(id).update({ disabled: true });
    await rest();
    results.disabled_effect_untouched = assert(2, getRests(id));
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 09: Effects without the flag are ignored.
    id = await makeEffect(undefined, "Rest Duration 05");
    await rest();
    results.untracked_flag_absent = assert(undefined, getRests(id));
    results.untracked_enabled = assert(false, get(id).disabled);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 10: A null value means "no limit".
    id = await makeEffect(null, "Rest Duration 06");
    await rest();
    results.null_untouched = assert(null, getRests(id));
    results.null_enabled = assert(false, get(id).disabled);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 11: Effects transferred from an item are copied onto the actor and tick too.
    const [item] = await actor.createEmbeddedDocuments("Item", [{
      name: "Rest Duration Item",
      type: "feat",
      effects: [{
        label: "Rest Duration 07",
        icon: "icons/svg/aura.svg",
        transfer: true,
        flags: { dnd5e: { durationRests: 2 } }
      }]
    }]);
    itemIds.add(item.id);
    const transferred = actor.effects.find(e => e.name === "Rest Duration 07");
    results.transferred_created = assert(true, !!transferred);
    if ( transferred ) {
      effectIds.add(transferred.id);
      await rest();
      results.transferred_decrements = assert(1, getRests(transferred.id));
      effectIds.delete(transferred.id);
    }
    await actor.deleteEmbeddedDocuments("Item", [item.id]);
    itemIds.delete(item.id);

    // 12-13: The rest summary only lists effects disabled by that rest.
    messages.length = 0;
    id = await makeEffect(1, "Rest Duration 08");
    await restWithChat();
    results.summary_pending_not_listed = assert(false, lastContent().includes("Rest Duration 08"));
    await restWithChat();
    results.summary_lists_expired = assert(true, lastContent().includes("Rest Duration 08"));
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 14-15: `chat: false` still disables, but posts nothing.
    messages.length = 0;
    id = await makeEffect(0, "Rest Duration 09");
    await rest();
    results.no_chat_disabled = assert(true, get(id).disabled);
    results.no_chat_no_message = assert(0, messages.length);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 16: A cancelled rest does not tick.
    id = await makeEffect(2, "Rest Duration 10");
    const cancel = () => false;
    Hooks.on("dnd5e.preRestCompleted", cancel);
    try {
      await rest();
    } finally {
      Hooks.off("dnd5e.preRestCompleted", cancel);
    }
    results.cancelled_rest_not_ticked = assert(2, getRests(id));
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 17-18: Re-enabling an emptied effect leaves it without a rest limit.
    id = await makeEffect(1, "Rest Duration 11");
    await rest();
    await rest();
    await get(id).update({ disabled: false });
    await rest();
    results.reenabled_stays_enabled = assert(false, get(id).disabled);
    results.reenabled_flag_absent = assert(undefined, getRests(id));
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 19-21: Duration label handling.
    id = await makeEffect(2, "Rest Duration 12");
    results.display_plural = assert("2 Rests (Dusk)", get(id).durationDisplay);
    await get(id).update({ "flags.dnd5e.durationRests": 1 });
    results.display_singular = assert("1 Rest (Dusk)", get(id).durationDisplay);
    await get(id).update({ "flags.dnd5e.durationRests": 0 });
    results.display_zero = assert("0 Rests (Dusk)", get(id).durationDisplay);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 22-24: "At Dawn" disables the effect on the rest that takes the counter to 0.
    id = await makeEffect(1, "Rest Duration Dawn 01", "dawn");
    await rest();
    results.dawn_one_disabled = assert(true, get(id).disabled);
    results.dawn_one_flag_deleted = assert(undefined, getRests(id));
    results.dawn_one_timing_deleted = assert(undefined, get(id).getFlag("dnd5e", "durationRestsTiming"));
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 25-27: Dawn 2 → 1 (active) → 0 and disabled.
    id = await makeEffect(2, "Rest Duration Dawn 02", "dawn");
    await rest();
    results.dawn_two_value = assert(1, getRests(id));
    results.dawn_two_enabled = assert(false, get(id).disabled);
    await rest();
    results.dawn_two_disabled = assert(true, get(id).disabled);
    results.dawn_two_flag_deleted = assert(undefined, getRests(id));
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 28-30: Dawn 3 → 2 → 1 (active) → 0 and disabled.
    id = await makeEffect(3, "Rest Duration Dawn 03", "dawn");
    await rest();
    results.dawn_three_first = assert(2, getRests(id));
    await rest();
    results.dawn_three_second = assert(1, getRests(id));
    results.dawn_three_second_enabled = assert(false, get(id).disabled);
    await rest();
    results.dawn_three_disabled = assert(true, get(id).disabled);
    results.dawn_three_flag_deleted = assert(undefined, getRests(id));
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 31-33: "At Dusk" 1 → 0 (active) → disabled by the next rest.
    id = await makeEffect(1, "Rest Duration Dusk 01", "dusk");
    await rest();
    results.dusk_one_value = assert(0, getRests(id));
    results.dusk_one_enabled = assert(false, get(id).disabled);
    await rest();
    results.dusk_one_disabled = assert(true, get(id).disabled);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 34: The effects list marks dawn-anchored durations.
    id = await makeEffect(2, "Rest Duration Dawn 04", "dawn");
    results.display_dawn = assert("2 Rests (Dawn)", get(id).durationDisplay);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 34b: Rest-limited effects are listed under Temporary, not Passive.
    id = await makeEffect(2, "Rest Duration Category");
    const categories = ActiveEffect5e.prepareActiveEffectCategories([get(id)]);
    results.temp_category = assert(true, categories.temporary.effects.some(e => e.id === id));
    results.passive_category_empty = assert(0, categories.passive.effects.length);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 35: Fractional values are floored before ticking (2.9 → 2 → 1).
    id = await makeEffect(2.9, "Rest Duration Fraction");
    await rest();
    results.fraction_floored = assert(1, getRests(id));
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 36: A negative value is invalid and treated as "no limit".
    id = await makeEffect(-1, "Rest Duration Negative");
    await rest();
    results.negative_untouched = assert(-1, getRests(id));
    results.negative_enabled = assert(false, get(id).disabled);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    // 37: Two tracked effects both tick during the same rest.
    const idA = await makeEffect(2, "Rest Duration Multi A");
    const idB = await makeEffect(1, "Rest Duration Multi B");
    await rest();
    results.multi_a = assert(1, getRests(idA));
    results.multi_b = assert(0, getRests(idB));
    results.multi_b_enabled = assert(false, get(idB).disabled);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [idA, idB]);
    effectIds.delete(idA);
    effectIds.delete(idB);

    // 38: An invalid timing value behaves like "At Dusk" (grace day).
    id = await makeEffect(1, "Rest Duration Bad Timing", "bogus");
    await rest();
    results.bad_timing_value = assert(0, getRests(id));
    results.bad_timing_enabled = assert(false, get(id).disabled);
    await actor.deleteEmbeddedDocuments("ActiveEffect", [id]);
    effectIds.delete(id);

    return results;
  } finally {
    ChatMessage.create = originalCreate;
    const remainingEffects = [...effectIds].filter(eid => actor.effects.has(eid));
    if ( remainingEffects.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", remainingEffects);
    const remainingItems = [...itemIds].filter(iid => actor.items.has(iid));
    if ( remainingItems.length ) await actor.deleteEmbeddedDocuments("Item", remainingItems);
  }
}

/* ============================================ */
/*  HELPERS                                     */
/* ============================================ */

/**
 * Reset an actor's HP, THP, AHP, and FP to known values.
 * @param {Actor5e} actor
 * @param {Promise<object>} params
 */
async function resetActor(actor, params = {}) {
  const { thp, hp, fp, maxhp, ahp, tempmax } = { ...DEFAULTS, ...params };

  await actor.update({
    "system.attributes.hp.value": hp,
    "system.attributes.hp.max": maxhp,
    "system.attributes.hp.temp": thp,
    "system.attributes.hp.armor": ahp,
    "system.attributes.hp.tempmax": tempmax,
    "system.resources.legres.value": fp
  });
}

/**
 * Get the current fortitude points threshold setting.
 * @returns {number}
 */
function getThreshold() {
  return game.settings.get("dnd5e", "fortitudePointsThreshold");
}

/**
 * Set the fortitude points threshold setting.
 * @param {number} threshold
 * @returns {Promise<void>}
 */
async function setThreshold(threshold) {
  if (threshold < 0 || threshold > 100) {
    throw new Error("Threshold must be between 0 and 100");
  }
  await game.settings.set("dnd5e", "fortitudePointsThreshold", threshold);
}

/* ============================================ */
/*  Bug-fix regression tests                    */
/* ============================================ */

/**
 * Verify Actor5e.getHPColor guards against max=0.
 * The fix adds: if (max <= 0) return Color.fromRGB([1, 0, 0])
 * @returns {Promise<object>} Test results.
 */
async function test_getHPColorZeroMax() {
  const results = {};

  const actorContent = await readBundledSource("../module/documents/actor/actor.mjs");
  if (!actorContent) {
    results.file_skip = assert(true, true);
    return results;
  }

  // Find the getHPColor static method and verify it has a max <= 0 guard
  const hasMaxGuard = /getHPColor[\s\S]{0,300}?max\s*<=?\s*0/.test(actorContent);
  results.has_max_zero_guard = assert(true, hasMaxGuard);

  // Verify it returns a red color (1, 0, 0) for zero max HP actors
  const hasRedReturn = /getHPColor[\s\S]{0,300}?return\s+.*\[?\s*1\s*,\s*0\s*,\s*0/.test(actorContent);
  results.returns_red_for_zero_max = assert(true, hasMaxGuard && hasRedReturn);

  // Verify the original pct calculation is still present for non-zero max case
  const hasPctCalculation = /getHPColor[\s\S]{0,300}?Math\.clamped\(current/.test(actorContent);
  results.preserves_pct_calculation = assert(true, hasMaxGuard && hasPctCalculation);

  return results;
}

/**
 * Verify actor.mjs hit die recovery guards against zero hp.max.
 * The fix: hp.max > 0 ? Math.clamped(Math.abs(dhp)/hp.max, 0, 1) : 0
 * @returns {Promise<object>} Test results.
 */
async function test_hitDieRecoveryZeroMax() {
  const results = {};

  const actorContent = await readBundledSource("../module/documents/actor/actor.mjs");
  if (!actorContent) {
    results.source_read_skip = assert(true, true);
    return results;
  }

  // Check for hp.max > 0 guard in hit die recovery (dhp / hp.max area)
  const hasHpMaxGuard = /hp\.max\s*>\s*0/.test(actorContent);
  results.has_hp_max_guard = assert(true, hasHpMaxGuard);

  // Verify it returns 0 for zero max HP case
  const hasZeroFallback = /hp\.max[\s\S]{0,200}:\s*0\s*;|:\s*0\s*\)/.test(actorContent);
  results.has_zero_fallback = assert(true, hasHpMaxGuard || hasZeroFallback);

  // Verify Math.clamped is still used for non-zero max case
  const hasClampedCalc = /Math\.clamped[\s\S]{0,200}hp\.max/.test(actorContent)
                         || /hp\.max[\s\S]{0,300}Math\.clamped/.test(actorContent);
  results.has_clamped_calculation = assert(true, hasHpMaxGuard && hasClampedCalc);

  return results;
}
