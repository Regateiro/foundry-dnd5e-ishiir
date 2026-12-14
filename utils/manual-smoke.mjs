#!/usr/bin/env node
/**
 * Guided manual-smoke automation through the `agent-browser` CLI.
 *
 * The TestRunner suite covers state-level checks; this script covers the parts that need a
 * real browser session:
 *
 * - `suite`   Join as TestRunner, wait for the automatic run, and print + persist the
 *             failure report. Exits non-zero when the report contains failures.
 * - `harness` Join as a GM (or reuse the current session), run the deployed runtime suites
 *             in-page, and print the failures. Useful for GM-only code paths and to run the
 *             suites outside the TestRunner account.
 * - `visual`  Join as a GM, create overlapping test tokens, take a screenshot, then clean up.
 * - `sockets` Log in as GM and a player in two isolated sessions, then verify group-check
 *             start/roll/end and Morby effect replication over real sockets.
 *
 * Defaults to the raw `agent-browser` CLI (with a named `--session`). To target a harness
 * wrapper that exposes `agent_browser`, pass `--wrapper ing`.
 *
 * Login automation needs the join-page refs. They are discovered from `snapshot -i`; if the
 * snapshot format changes, pass `--role-ref`, `--password-ref`, and `--join-ref` explicitly,
 * or log in manually and rerun with `--skip-login`.
 */

import { spawnSync } from "node:child_process";

/* -------------------------------------------- */
/*  CLI                                         */
/* -------------------------------------------- */

/**
 * Parse `--key value` and `--flag` arguments.
 * @param {string[]} argv  Process arguments.
 * @returns {object}
 */
function parseArgs(argv) {
  const parsed = {};
  for ( let i = 0; i < argv.length; i++ ) {
    const arg = argv[i];
    if ( !arg.startsWith("--") ) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if ( (next === undefined) || next.startsWith("--") ) parsed[key] = true;
    else {
      parsed[key] = next;
      i++;
    }
  }
  return parsed;
}

const args = parseArgs(process.argv.slice(2));
const URL = args.url ?? "http://localhost:30000";
const MODE = String(args.mode ?? "suite");
const WRAPPER = args.wrapper ? String(args.wrapper) : null;
const CLI = String(args.cli ?? "agent-browser");
const SESSION_NAME = String(args.session ?? "foundry");
const SESSION_MODE = String(args["session-mode"] ?? "auto");
const SESSION_ARGS = WRAPPER ? ["--session-mode", SESSION_MODE] : ["--session", SESSION_NAME];
const TIMEOUT = Number(args.timeout ?? 90) * 1000;

/* -------------------------------------------- */
/*  agent_browser helpers                       */
/* -------------------------------------------- */

/**
 * Run an `agent-browser` command.
 * @param {string[]} commandArgs  Arguments after `agent_browser`.
 * @param {object} [options]
 * @param {string} [options.input]  Script passed on stdin (raw CLI `eval --stdin`).
 * @returns {string}  Trimmed stdout.
 */
function ab(commandArgs, { input } = {}) {
  const argv = WRAPPER
    ? [WRAPPER, "agent_browser", ...commandArgs]
    : [CLI, ...commandArgs];
  const result = spawnSync(argv[0], argv.slice(1), { encoding: "utf8", input });
  if ( result.error ) throw result.error;
  if ( result.status !== 0 ) {
    process.stderr.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    throw new Error(`agent_browser ${commandArgs[0]} failed with status ${result.status}`);
  }
  return (result.stdout ?? "").trim();
}

/**
 * Take a fresh interactive snapshot.
 * @param {string[]} [sessionArgs=SESSION_ARGS]  Session arguments.
 * @returns {string}
 */
function snapshot(sessionArgs = SESSION_ARGS) {
  return ab(["snapshot", "-i", ...sessionArgs]);
}

/**
 * Extract a ref from a snapshot line.
 * @param {string} text       Snapshot text.
 * @param {string[]} keywords Keywords that must all appear on the line.
 * @param {string} [override] Explicit ref supplied on the command line.
 * @returns {string|null}
 */
function findRef(text, keywords, override) {
  if ( override && (override !== true) ) return String(override).replace(/^@/, "");
  const line = text.split("\n").find(entry =>
    keywords.every(keyword => entry.toLowerCase().includes(keyword.toLowerCase()))
  );
  if ( !line ) return null;
  const match = line.match(/@([A-Za-z0-9_-]+)/)
    ?? line.match(/\[ref=["']?([^"'\]]+)/)
    ?? line.match(/ref=([^\s,\]]+)/);
  return match?.[1] ?? null;
}

/**
 * Evaluate code in the page.
 * @param {string} code  JavaScript expression.
 * @param {string[]} [sessionArgs=SESSION_ARGS]  Session arguments.
 * @returns {string}
 */
function evalText(code, sessionArgs = SESSION_ARGS) {
  if ( WRAPPER ) return ab(["eval", "--stdin", code, ...sessionArgs]);
  return ab(["eval", "--stdin", ...sessionArgs], { input: code });
}

/**
 * Evaluate code and parse a JSON result when possible.
 * @param {string} code  JavaScript expression returning JSON.
 * @param {string[]} [sessionArgs=SESSION_ARGS]  Session arguments.
 * @returns {*}
 */
function evalJson(code, sessionArgs = SESSION_ARGS) {
  let value = evalText(code, sessionArgs);
  // The tool may return the raw string or JSON-encode that string; unwrap either form.
  for ( let i = 0; (i < 3) && (typeof value === "string"); i++ ) {
    const trimmed = value.trim();
    const looksJson = ["{", "[", "\""].includes(trimmed[0])
      || /^(?:true|false|null|-?\d)/.test(trimmed);
    if ( !trimmed || !looksJson ) break;
    try {
      const parsed = JSON.parse(trimmed);
      if ( parsed === value ) break;
      value = parsed;
    }
    catch(err) {
      break;
    }
  }
  return value;
}

/**
 * Sleep helper.
 * @param {number} ms  Milliseconds.
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise(resolve => { setTimeout(resolve, ms); });
}

/**
 * Poll a page expression until it reports a truthy value.
 * @param {string} expression  JS expression.
 * @param {string[]} [sessionArgs=SESSION_ARGS]  Session arguments.
 * @param {number} [timeout=TIMEOUT]  Maximum wait.
 * @param {number} [interval=1000]  Poll interval.
 * @returns {Promise<boolean>}
 */
async function waitForExpression(expression, sessionArgs = SESSION_ARGS, timeout = TIMEOUT, interval = 1000) {
  const started = Date.now();
  while ( Date.now() - started < timeout ) {
    const result = evalText(expression, sessionArgs);
    if ( /^true\b|"true"|^1\b/.test(result) ) return true;
    await sleep(interval);
  }
  return false;
}

/* -------------------------------------------- */
/*  Login                                       */
/* -------------------------------------------- */

/**
 * Open the join page and log in as the requested user.
 * @param {string} user      User name.
 * @param {string} password  Password.
 * @param {string[]} [sessionArgs=SESSION_ARGS]  Session arguments for this browser.
 * @returns {Promise<void>}
 */
async function login(user, password, sessionArgs = SESSION_ARGS) {
  if ( WRAPPER ) {
    ab(["open", `${URL}/join`, "--session-mode", "fresh"]);
  }
  else {
    try {
      ab(["close", ...sessionArgs]);
    }
    catch(err) {
      // No existing session to close.
    }
    ab(["open", `${URL}/join`, ...sessionArgs]);
  }

  // The join form may still be rendering right after navigation; wait for its refs.
  let text = "";
  let roleRef;
  let passwordRef;
  let joinRef;
  const deadline = Date.now() + 10000;
  while ( Date.now() < deadline ) {
    try {
      text = snapshot(sessionArgs);
    }
    catch(err) {
      text = "";
    }
    roleRef = findRef(text, ["combobox"], args["role-ref"]);
    passwordRef = findRef(text, ["textbox", "password"], args["password-ref"]);
    joinRef = findRef(text, ["button", "join game session"], args["join-ref"]);
    if ( roleRef && passwordRef && joinRef ) break;
    await sleep(500);
  }

  if ( !roleRef || !passwordRef || !joinRef ) {
    process.stderr.write(`${text}\n`);
    throw new Error("Could not discover the join-page refs. Log in manually, then rerun with "
      + "--skip-login (or pass --role-ref/--password-ref/--join-ref).");
  }

  if ( WRAPPER ) ab(["select", `@${roleRef}`, user, ...sessionArgs]);
  else ab(["select", `@${roleRef}`, user, "--by", "label", ...sessionArgs]);

  if ( password ) ab(["fill", `@${passwordRef}`, password, ...sessionArgs]);

  // Foundry's join button stays type="button" until the user/password field is focused.
  try {
    ab(["focus", `@${passwordRef}`, ...sessionArgs]);
  }
  catch(err) {
    if ( !WRAPPER ) throw err;
  }
  ab(["click", `@${joinRef}`, ...sessionArgs]);

  // Foundry needs a few seconds to authenticate, download the world, and draw the canvas.
  const ready = await waitForExpression(
    "Boolean(globalThis.game?.ready && game.user?.name)", sessionArgs, 45000
  );
  if ( !ready ) throw new Error("Timed out waiting for the game to become ready after joining.");
}

/* -------------------------------------------- */
/*  Failure walking                             */
/* -------------------------------------------- */

/**
 * Walk a results tree and collect failing assertions.
 * @param {object} obj  Result object.
 * @param {string} [prefix]  Path prefix.
 * @returns {Array<{path: string, expected: *, actual: *}>}
 */
function collectFailures(obj, prefix = "") {
  const failures = [];
  for ( const [key, value] of Object.entries(obj ?? {}) ) {
    const path = prefix ? `${prefix}.${key}` : key;
    if ( !value || (typeof value !== "object") || Array.isArray(value) ) continue;
    if ( typeof value.passed === "boolean" ) {
      if ( !value.passed ) failures.push({ path, expected: value.expected, actual: value.actual });
    }
    else failures.push(...collectFailures(value, path));
  }
  return failures;
}

/* -------------------------------------------- */
/*  Modes                                       */
/* -------------------------------------------- */

/**
 * Join as TestRunner and print the automatic suite report.
 * @returns {Promise<number>}  Exit code.
 */
async function runSuiteMode() {
  if ( !args["skip-login"] ) {
    await login(String(args.user ?? "TestRunner"), String(args.password ?? ""));
  }

  const started = Date.now();
  while ( Date.now() - started < TIMEOUT ) {
    const state = evalJson("JSON.stringify({"
      + "report: document.querySelector('.dnd5e-test-report textarea')?.value ?? null,"
      + "passed: document.body.innerText.includes('All tests passed successfully!')"
      + "})");
    if ( state?.report ) {
      process.stdout.write(`\n${state.report}\n`);
      return /Total failures:\s*0/.test(state.report) ? 0 : 1;
    }
    if ( state?.passed ) {
      process.stdout.write("All tests passed successfully!\n");
      return 0;
    }
    await sleep(500);
  }
  throw new Error("Timed out waiting for the TestRunner report or success notification.");
}

/**
 * Run the deployed runtime suites in the current (GM) session.
 * @returns {Promise<number>}  Exit code.
 */
async function runHarnessMode() {
  if ( !args["skip-login"] ) {
    await login(String(args.user ?? "Gamemaster"), String(args.password ?? ""));
  }

  evalText(`
    window.__smokeResult = null;
    Promise.all([
      import("/systems/dnd5e/tests/system-features/tests.mjs").then(m => m.runSystemFeatureTests()),
      import("/systems/dnd5e/tests/personal-modules/tests.mjs").then(m => m.runPersonalModuleTests())
    ]).then(([system, modules]) => { window.__smokeResult = { system, modules }; })
      .catch(err => { window.__smokeResult = { error: String(err?.stack ?? err) }; });
    "started";
  `);

  const started = Date.now();
  let result = null;
  while ( Date.now() - started < TIMEOUT ) {
    result = evalJson("JSON.stringify(window.__smokeResult)");
    if ( result && result !== "null" ) break;
    await sleep(2000);
  }
  if ( !result || result === "null" ) throw new Error("Timed out waiting for the in-page suites.");

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if ( result.error ) return 1;
  const failures = collectFailures(result);
  if ( failures.length ) {
    process.stderr.write(`\n${failures.length} failure(s):\n`);
    for ( const failure of failures ) {
      process.stderr.write(`- ${failure.path}\n  expected: ${JSON.stringify(failure.expected)}\n`
        + `  actual:   ${JSON.stringify(failure.actual)}\n`);
    }
    return 1;
  }
  process.stdout.write("All in-page suites passed.\n");
  return 0;
}

/**
 * Create overlapping tokens and take a screenshot for the visual checks.
 * @returns {Promise<number>}  Exit code.
 */
async function runVisualMode() {
  if ( !args["skip-login"] ) {
    await login(String(args.user ?? "Gamemaster"), String(args.password ?? ""));
  }

  const setup = evalJson(`
    (async () => {
      if ( !globalThis.game?.ready || !canvas?.scene ) return JSON.stringify({ error: "no-scene" });
      const scene = canvas.scene;
      const center = { x: canvas.stage.pivot.x, y: canvas.stage.pivot.y };
      const hero = await Actor.create({ name: "MT Smoke Hero", type: "character" });
      const npc = await Actor.create({ name: "MT Smoke NPC", type: "npc" });
      const tokens = await scene.createEmbeddedDocuments("Token", [
        { actorId: npc.id, actorLink: true, name: "MT Smoke Huge", x: center.x, y: center.y,
          elevation: 0, width: 3, height: 3 },
        { actorId: npc.id, actorLink: true, name: "MT Smoke Tiny", x: center.x, y: center.y,
          elevation: 0, width: 0.5, height: 0.5 },
        { actorId: hero.id, actorLink: true, name: "MT Smoke Hero", x: center.x + 120, y: center.y,
          elevation: 0, width: 1, height: 1 },
        { actorId: npc.id, actorLink: true, name: "MT Smoke NPC", x: center.x + 120, y: center.y,
          elevation: 0, width: 1, height: 1 }
      ]);
      await new Promise(resolve => { setTimeout(resolve, 500); });
      canvas.tokens.objects?.sortChildren?.();
      window.__smokeVisual = { actorIds: [hero.id, npc.id], tokenIds: tokens.map(t => t.id) };
      return JSON.stringify(window.__smokeVisual);
    })()
  `);

  if ( setup?.error ) throw new Error(`Visual setup failed: ${setup.error}`);

  ab(["screenshot", ...SESSION_ARGS]);
  process.stdout.write("Screenshot captured. Check token stacking (Tiny above Huge, Hero above NPC).\n");

  if ( !args.keep ) {
    evalText(`
      (async () => {
        const data = window.__smokeVisual ?? {};
        if ( canvas?.scene && data.tokenIds?.length ) {
          await canvas.scene.deleteEmbeddedDocuments("Token", data.tokenIds);
        }
        if ( data.actorIds?.length ) await Actor.deleteDocuments(data.actorIds);
        window.__smokeVisual = null;
        return "cleaned";
      })()
    `);
    process.stdout.write("Temporary visual tokens cleaned up.\n");
  }
  return 0;
}

/* -------------------------------------------- */
/*  Two-client socket checks                    */
/* -------------------------------------------- */

/**
 * Run group-check and effect-replication checks across two isolated browser sessions.
 * Requires the raw `agent-browser` CLI with named sessions.
 * @returns {Promise<number>}  Exit code.
 */
async function runSocketsMode() {
  if ( WRAPPER ) {
    throw new Error("--mode sockets requires the raw agent-browser CLI with named --session values; "
      + "do not pass --wrapper.");
  }

  const gmSession = String(args["gm-session"] ?? "foundry-gm");
  const playerSession = String(args["player-session"] ?? "foundry-player");
  const gmArgs = ["--session", gmSession];
  const playerArgs = ["--session", playerSession];
  const gmUser = String(args["gm-user"] ?? "Gamemaster");
  const playerUser = String(args["player-user"] ?? "Player1");
  const gmPassword = String(args["gm-password"] ?? "");
  const playerPassword = String(args["player-password"] ?? "");

  const results = [];
  const check = (label, passed, detail = "") => {
    results.push({ label, passed: Boolean(passed) });
    process.stdout.write(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}\n`);
  };
  const pollJson = async (sargs, code, predicate, timeout = 20000, interval = 500) => {
    const started = Date.now();
    let value;
    while ( Date.now() - started < timeout ) {
      value = evalJson(code, sargs);
      if ( predicate(value) ) return value;
      await sleep(interval);
    }
    return value;
  };

  let actorId = null;
  let tokenId = null;
  try {
    await login(gmUser, gmPassword, gmArgs);
    await login(playerUser, playerPassword, playerArgs);

    const gmScene = evalJson("JSON.stringify(game.scenes.current?.id ?? null)", gmArgs);
    const playerScene = evalJson("JSON.stringify(game.scenes.current?.id ?? null)", playerArgs);
    check("Both clients are on the same scene", gmScene === playerScene, `${gmScene} vs ${playerScene}`);
    if ( gmScene !== playerScene ) return 1;

    const playerId = evalJson("JSON.stringify(game.user.id)", playerArgs);

    // Create an actor owned by the player plus a token, and snapshot the message baseline.
    evalText(`
      (async () => {
        window.__socketStart = new Set(game.messages.ids);
        const actor = await Actor.create({
          name: "Socket Test Character",
          type: "character",
          ownership: { ${JSON.stringify(playerId)}: 3 }
        });
        const [token] = await canvas.scene.createEmbeddedDocuments("Token", [{
          actorId: actor.id,
          actorLink: true,
          name: "Socket Test Token",
          x: 100,
          y: 100
        }]);
        window.__socket = { actorId: actor.id, tokenId: token.id };
        return "created";
      })()
    `, gmArgs);
    const setup = await pollJson(gmArgs, "JSON.stringify(window.__socket ?? null)",
      value => Boolean(value?.actorId), 15000);
    actorId = setup?.actorId ?? null;
    tokenId = setup?.tokenId ?? null;
    check("Test actor and token created", Boolean(actorId && tokenId));

    // Load the group-check manager in both clients.
    for ( const sargs of [gmArgs, playerArgs] ) {
      evalText('import("/systems/dnd5e/module/canvas/group-check.mjs")'
        + '.then(module => { window.__gc = module.GroupCheckManager; }); "loading"', sargs);
    }
    await pollJson(gmArgs, "JSON.stringify(Boolean(window.__gc))", value => value === true, 10000);
    await pollJson(playerArgs, "JSON.stringify(Boolean(window.__gc))", value => value === true, 10000);

    // GM starts the check (cancelling any restored check first).
    evalText(`
      (async () => {
        if ( window.__gc.isActive() ) await window.__gc.cancel();
        await window.__gc.start("prc");
        return "started";
      })()
    `, gmArgs);
    const gmActive = await pollJson(gmArgs,
      "JSON.stringify({active: window.__gc.isActive(), skill: window.__gc.getActiveCheck()?.skill})",
      value => value?.active === true, 10000);
    check("GM starts a group check", gmActive?.active === true);

    const playerActive = await pollJson(playerArgs,
      "JSON.stringify({active: window.__gc.isActive(), skill: window.__gc.getActiveCheck()?.skill})",
      value => value?.active === true, 10000);
    check("Player receives group-check start over socket",
      playerActive?.active === true && playerActive?.skill === "prc");

    // Player rolls Perception.
    evalText(`game.actors.get(${JSON.stringify(actorId)}).rollSkill("prc", {fastForward: true}); "rolling"`,
      playerArgs);
    const gmResult = await pollJson(gmArgs,
      `JSON.stringify(window.__gc.getActiveCheck()?.results?.[${JSON.stringify(actorId)}] ?? null)`,
      value => Boolean(value), 15000);
    check("GM receives the player roll over socket", Boolean(gmResult),
      gmResult ? `total ${gmResult.total}` : "no result");

    // GM ends the check.
    evalText('window.__gc.end(); "ending"', gmArgs);
    const gmCard = await pollJson(gmArgs,
      "JSON.stringify(game.messages.contents.some(m => String(m.content).includes('group-check-result')))",
      value => value === true, 10000);
    check("GM creates the averaged result card", gmCard === true);

    const playerEnded = await pollJson(playerArgs,
      "JSON.stringify({active: window.__gc.isActive(),"
      + " card: game.messages.contents.some(m => String(m.content).includes('group-check-result'))})",
      value => value?.active === false, 10000);
    check("Player receives group-check end over socket", playerEnded?.active === false);
    const resultCard = await pollJson(playerArgs,
      "JSON.stringify(game.messages.contents.some(m => String(m.content).includes('group-check-result')))",
      value => value === true, 10000);
    check("Player receives the averaged result card", resultCard === true,
      resultCard === true ? "" : `messages: ${JSON.stringify(evalJson(
        "JSON.stringify(game.messages.contents.slice(-3).map(m => String(m.content).slice(0, 60)))",
        playerArgs
      ))}`);

    // GM targets the token and applies a Morby effect.
    evalText(`
      (async () => {
        window.__socketApply = { targetCount: 0, applied: false };
        const token = canvas.tokens.get(${JSON.stringify(tokenId)});
        await token.setTarget(true, {user: game.user, releaseOthers: true});
        const targets = await import("/modules/morby-active-effects/morby-active-effects.js");
        window.__socketApply.targetCount = Object.keys(targets.targetedTokens).length;
        const module = await import("/modules/morby-active-effects/chat-commands.js");
        await module.applyEffectToAllTargets("bless");
        window.__socketApply.applied = Array.from(token.actor?.effects ?? [])
          .some(effect => effect.label === "Bless");
        return "applied";
      })()
    `, gmArgs);
    const gmApplied = await pollJson(gmArgs, "JSON.stringify(window.__socketApply ?? null)",
      value => value?.applied === true, 10000);
    check("GM applies the Morby effect to the targeted token", gmApplied?.applied === true,
      gmApplied?.applied ? "" : `targets: ${gmApplied?.targetCount ?? "?"}`);

    const playerActor = await pollJson(playerArgs,
      `JSON.stringify({visible: Boolean(game.actors.get(${JSON.stringify(actorId)})),`
      + ` effects: Array.from(game.actors.get(${JSON.stringify(actorId)})?.effects ?? [])`
      + ".map(effect => effect.label)})", value => value?.visible === true, 5000);
    check("Player can read the test actor", playerActor?.visible === true);
    const playerEffect = await pollJson(playerArgs,
      `JSON.stringify(Array.from(game.actors.get(${JSON.stringify(actorId)})?.effects ?? [])`
      + ".some(effect => effect.label === \"Bless\"))", value => value === true, 15000);
    check("Player receives the Morby effect over socket", playerEffect === true,
      playerEffect === true ? "" : `effects: ${JSON.stringify(playerActor?.effects ?? [])}`);
  }
  finally {
    try {
      evalText(`
        (async () => {
          if ( window.__gc?.isActive() ) await window.__gc.cancel();
          const actor = game.actors.get(${JSON.stringify(actorId)});
          if ( actor ) {
            const module = await import("/modules/morby-active-effects/active-effects.js");
            await module.removeEffect(actor, "Bless");
          }
          const token = canvas.tokens.get(${JSON.stringify(tokenId)});
          if ( token ) await token.document.delete();
          if ( actor ) await actor.delete();
          if ( window.__socketStart ) {
            const ids = game.messages.contents
              .filter(message => !window.__socketStart.has(message.id))
              .map(message => message.id);
            if ( ids.length ) await ChatMessage.deleteDocuments(ids);
          }
          window.__socket = null;
          window.__socketStart = null;
          return "cleaned";
        })()
      `, gmArgs);
    }
    catch(err) {
      console.warn("Socket cleanup failed", err);
    }

    if ( !args.keep ) {
      for ( const sargs of [gmArgs, playerArgs] ) {
        try {
          ab(["close", ...sargs]);
        }
        catch(err) {
          // Already closed.
        }
      }
    }
  }

  const failures = results.filter(result => !result.passed);
  if ( failures.length ) {
    process.stderr.write(`\n${failures.length} socket check(s) failed.\n`);
    return 1;
  }
  process.stdout.write("All socket checks passed.\n");
  return 0;
}

/* -------------------------------------------- */
/*  Entry                                       */
/* -------------------------------------------- */

/**
 * Run the selected mode.
 * @returns {Promise<void>}
 */
async function main() {
  let code;
  try {
    switch ( MODE ) {
      case "suite":
        code = await runSuiteMode();
        break;
      case "harness":
        code = await runHarnessMode();
        break;
      case "visual":
        code = await runVisualMode();
        break;
      case "sockets":
        code = await runSocketsMode();
        break;
      default:
        throw new Error(`Unknown --mode "${MODE}". Use suite, harness, visual, or sockets.`);
    }
  }
  finally {
    // Close only sessions this script opened; an existing (--skip-login) session is left alone.
    if ( !args.keep && !args["skip-login"] ) {
      try {
        ab(["close", ...SESSION_ARGS]);
      }
      catch(err) {
        // Session may already be closed after a failed login.
      }
    }
  }
  process.exitCode = code;
}

main().catch(err => {
  process.stderr.write(`${err.stack ?? err}\n`);
  process.exitCode = 1;
});
