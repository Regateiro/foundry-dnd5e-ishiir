#!/usr/bin/env node
/**
 * Guided manual-smoke automation through the `agent-browser` CLI.
 *
 * State-level runtime checks run through the DevBridge personal module CLI (`npm test`).
 * This script covers the parts that still need a real browser session:
 *
 * - `suite`   Delegate to the DevBridge CLI `test` command (requires a live client with the
 *             Dev Bridge module enabled). Kept as a compatibility alias for `npm test`.
 * - `harness` Delegate to the DevBridge CLI for the system-features and personal-modules suites.
 * - `visual`  Join as a GM, create multiple token-overlap scenarios using solid-color
 *             token textures, capture and pixel-validate each screenshot, then clean up.
 * - `sockets` Log in as GM and a player in two isolated sessions, then verify group-check
 *             start/roll/end and Morby effect replication over real sockets.
 *
 * `--session` is the browser automation session name for the `visual` and `sockets` modes. The
 * DevBridge modes authenticate with `FOUNDRY_PASSWORD`, `--user`/`--password`, or a Foundry cookie
 * passed with `--bridge-session` (not the browser session name).
 *
 * Defaults to the raw `agent-browser` CLI (with a named `--session`). To target a harness
 * wrapper that exposes `agent_browser`, pass `--wrapper ing`.
 *
 * Login automation needs the join-page refs. They are discovered from `snapshot -i`; if the
 * snapshot format changes, pass `--role-ref`, `--password-ref`, and `--join-ref` explicitly,
 * or log in manually and rerun with `--skip-login`.
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEVBRIDGE_CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)),
  "../personal_modules/DevBridge/cli.mjs");

/**
 * Build a solid-color SVG token texture as a data URI.
 * @param {string} color  Hex color.
 * @returns {string}  Data URI accepted by Foundry token textures.
 */
function solidColorTexture(color) {
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'>"
    + `<rect width="64" height="64" fill="${color}"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/**
 * Read the pixel at a viewport coordinate from a screenshot and compare it with an expected color.
 * @param {string} screenshotPath  PNG screenshot path.
 * @param {{x: number, y: number}} point  Viewport/CSS coordinate.
 * @param {{width: number, height: number}} viewport  Viewport dimensions.
 * @param {string} expectedColor  Expected hex color.
 * @param {number} [tolerance=40]  Maximum allowed per-channel difference.
 * @returns {{actual: string, expected: string}}  Matched colors.
 */
function assertScreenshotPixel(screenshotPath, point, viewport, expectedColor, tolerance = 40) {
  const script = `
import sys
from PIL import Image

path, x, y, vw, vh, expected, tolerance = sys.argv[1:]
x, y, vw, vh = float(x), float(y), float(vw), float(vh)
tolerance = float(tolerance)
expected = expected.lstrip("#")
er, eg, eb = (int(expected[i:i + 2], 16) for i in (0, 2, 4))
image = Image.open(path).convert("RGB")
sx = image.width / vw
sy = image.height / vh
cx = max(0, min(image.width - 1, round(x * sx)))
cy = max(0, min(image.height - 1, round(y * sy)))
radius = 2
pixels = []
for py in range(max(0, cy - radius), min(image.height, cy + radius + 1)):
    for px in range(max(0, cx - radius), min(image.width, cx + radius + 1)):
        pixels.append(image.getpixel((px, py)))
r = round(sum(p[0] for p in pixels) / len(pixels))
g = round(sum(p[1] for p in pixels) / len(pixels))
b = round(sum(p[2] for p in pixels) / len(pixels))
actual = f"#{r:02x}{g:02x}{b:02x}"
print(actual)
raise SystemExit(0 if max(abs(r - er), abs(g - eg), abs(b - eb)) <= tolerance else 1)
`;
  const result = spawnSync("python3", [
    "-c", script, screenshotPath, String(point.x), String(point.y),
    String(viewport.width), String(viewport.height), expectedColor, String(tolerance)
  ], { encoding: "utf8" });
  if ( result.error ) throw result.error;
  const actual = (result.stdout ?? "").trim();
  if ( result.status !== 0 ) {
    throw new Error(`Screenshot pixel mismatch: expected ${expectedColor}, got ${actual || "(unread)"} `
      + `at (${Math.round(point.x)}, ${Math.round(point.y)}) in ${screenshotPath}`);
  }
  return { actual, expected: expectedColor };
}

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
const BRIDGE_SESSION = args["bridge-session"] ?? args["foundry-session"];
const SESSION_MODE = String(args["session-mode"] ?? "auto");
const SESSION_ARGS = WRAPPER ? ["--session-mode", SESSION_MODE] : ["--session", SESSION_NAME];
const TIMEOUT = Number(args.timeout ?? 90) * 1000;
const DEFAULT_GM_USER = process.env.FOUNDRY_GM_USER ?? process.env.FOUNDRY_USER ?? "Gamemaster";
const DEFAULT_GM_PASSWORD = process.env.FOUNDRY_GM_PASSWORD
  ?? process.env.FOUNDRY_PASSWORD ?? "";
const DEFAULT_PLAYER_USER = process.env.FOUNDRY_PLAYER_USER ?? "Player1";
const DEFAULT_PLAYER_PASSWORD = process.env.FOUNDRY_PLAYER_PASSWORD ?? "";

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
/*  Modes                                       */
/* -------------------------------------------- */

/**
 * Run the DevBridge CLI test command with the current script's connection options.
 * @param {string[]} [suites]  Suite names to run; omit to run all.
 * @returns {number}  Exit code.
 */
function runDevBridgeTests(suites = []) {
  const cliArgs = [DEVBRIDGE_CLI, "test", ...suites];
  if ( args.url ) cliArgs.push("--url", String(args.url));
  if ( BRIDGE_SESSION ) cliArgs.push("--session", String(BRIDGE_SESSION));
  else {
    if ( args.user ) cliArgs.push("--user", String(args.user));
    if ( args.password !== undefined ) cliArgs.push("--password", String(args.password));
  }
  if ( args.client ) cliArgs.push("--client", String(args.client));
  if ( args.world ) cliArgs.push("--world", String(args.world));
  if ( args["data-dir"] ) cliArgs.push("--data-dir", String(args["data-dir"]));
  if ( args.timeout !== undefined ) cliArgs.push("--timeout", String(args.timeout));
  const env = { ...process.env };
  if ( !BRIDGE_SESSION ) {
    env.FOUNDRY_USER = args.user !== undefined ? String(args.user) : DEFAULT_GM_USER;
    env.FOUNDRY_PASSWORD = args.password !== undefined
      ? String(args.password) : DEFAULT_GM_PASSWORD;
  }
  const result = spawnSync(process.execPath, cliArgs, { stdio: "inherit", env });
  if ( result.error ) throw result.error;
  if ( result.signal ) throw new Error(`DevBridge CLI terminated by ${result.signal}`);
  return result.status ?? 1;
}

/**
 * Run the full runtime suite through DevBridge.
 * @returns {Promise<number>}  Exit code.
 */
async function runSuiteMode() {
  return runDevBridgeTests();
}

/**
 * Run the system-features and personal-modules suites through DevBridge.
 * @returns {Promise<number>}  Exit code.
 */
async function runHarnessMode() {
  return runDevBridgeTests(["system-features", "personal-modules"]);
}

/**
 * Create overlapping tokens for each sorting scenario and take a screenshot of each.
 * @returns {Promise<number>}  Exit code.
 */
async function runVisualMode() {
  if ( !args["skip-login"] ) {
    const user = args.user !== undefined ? String(args.user) : DEFAULT_GM_USER;
    const password = args.password !== undefined
      ? String(args.password) : DEFAULT_GM_PASSWORD;
    await login(user, password);
  }

  const scenarios = [
    {
      id: "size",
      expected: "Tiny NPC renders above Huge NPC",
      expectedColor: "#00ff00",
      tokens: [
        { actor: "npc", name: "Huge NPC", width: 3, height: 3, elevation: 0, color: "#ff0000" },
        { actor: "npc", name: "Tiny NPC", width: 0.5, height: 0.5, elevation: 0, color: "#00ff00" }
      ]
    },
    {
      id: "player-over-npc",
      expected: "Player character renders above an equal-size NPC",
      expectedColor: "#0000ff",
      tokens: [
        { actor: "hero", name: "Player Hero", width: 1, height: 1, elevation: 0, color: "#0000ff" },
        { actor: "npc", name: "NPC", width: 1, height: 1, elevation: 0, color: "#ff0000" }
      ]
    },
    {
      id: "moved-npc-below-pc",
      expected: "Player character renders above a recently moved equal-size NPC",
      expectedColor: "#0000ff",
      tokens: [
        { actor: "hero", name: "Player Hero", width: 1, height: 1, elevation: 0, color: "#0000ff" },
        { actor: "npc", name: "Moved NPC", width: 1, height: 1, elevation: 0, color: "#ff0000" }
      ],
      moveIndex: 1
    },
    {
      id: "size-over-player",
      expected: "Tiny moved NPC renders above a larger player character",
      expectedColor: "#00ff00",
      tokens: [
        { actor: "npc", name: "Tiny NPC", width: 0.5, height: 0.5, elevation: 0, color: "#00ff00" },
        { actor: "hero", name: "Player Hero", width: 1, height: 1, elevation: 0, color: "#0000ff" }
      ],
      moveIndex: 0
    },
    {
      id: "elevation-over-size-player",
      expected: "Higher-elevation Huge NPC renders above lower-elevation Tiny Hero",
      expectedColor: "#ff0000",
      tokens: [
        { actor: "npc", name: "Huge NPC (elev 10)", width: 3, height: 3, elevation: 10, color: "#ff0000" },
        { actor: "hero", name: "Tiny Hero (elev 0)", width: 0.5, height: 0.5, elevation: 0, color: "#0000ff" }
      ]
    },
    {
      id: "recently-moved",
      expected: "Recently moved NPC renders above an otherwise identical older NPC",
      expectedColor: "#ffff00",
      tokens: [
        { actor: "npc", name: "NPC Older", width: 1, height: 1, elevation: 0, color: "#ff0000" },
        { actor: "npc", name: "NPC Recent", width: 1, height: 1, elevation: 0, color: "#ffff00" }
      ],
      moveIndex: 1
    }
  ];

  const actors = evalJson(`
    (async () => {
      if ( !globalThis.game?.ready || !canvas?.scene ) return JSON.stringify({ error: "no-scene" });
      const hero = await Actor.create({ name: "MT Smoke Hero", type: "character" });
      const npc = await Actor.create({ name: "MT Smoke NPC", type: "npc" });
      window.__smokeVisual = { actorIds: [hero.id, npc.id], tokenIds: [] };
      return JSON.stringify({ heroId: hero.id, npcId: npc.id });
    })()
  `);

  if ( actors?.error ) throw new Error(`Visual setup failed: ${actors.error}`);

  try {
    for ( const [index, scenario] of scenarios.entries() ) {
      const tokens = scenario.tokens.map(({ actor, color, ...token }) => ({
        actorId: actors[`${actor}Id`],
        actorLink: true,
        ...token,
        texture: { src: solidColorTexture(color) }
      }));

      const created = evalJson(`
        (async () => {
          const specs = ${JSON.stringify(tokens)};
          const center = { x: canvas.stage.pivot.x, y: canvas.stage.pivot.y };
          const gridSize = canvas.grid?.size ?? canvas.dimensions?.size ?? 100;
          const displayName = globalThis.CONST?.TOKEN_DISPLAY_MODES?.ALWAYS ?? 50;
          const tokens = await canvas.scene.createEmbeddedDocuments("Token", specs.map(token => ({
            ...token,
            x: center.x - (token.width * gridSize) / 2,
            y: center.y - (token.height * gridSize) / 2,
            displayName,
            displayBars: 0
          })));
          const ids = tokens.map(token => token.id);
          window.__smokeVisual.tokenIds = ids;

          const moveIndex = ${JSON.stringify(scenario.moveIndex ?? null)};
          if ( moveIndex !== null ) {
            const moved = tokens[moveIndex];
            const originalX = moved.x;
            await moved.update({ x: moved.x + gridSize });
            await new Promise(resolve => { setTimeout(resolve, 25); });
            await moved.update({ x: originalX });
          }

          await new Promise(resolve => { setTimeout(resolve, 500); });
          canvas.tokens.objects?.sortChildren?.();
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const point = canvas.stage.toGlobal(new PIXI.Point(center.x, center.y));
          const rect = canvas.app.view.getBoundingClientRect();
          return JSON.stringify({
            ids,
            point: { x: rect.left + point.x, y: rect.top + point.y },
            viewport: { width: window.innerWidth, height: window.innerHeight }
          });
        })()
      `);
      if ( !created?.ids?.length ) throw new Error(`Visual setup failed for scenario "${scenario.id}"`);

      const shot = ab(["screenshot", ...SESSION_ARGS]);
      const screenshotPath = shot.match(/Screenshot saved to\s+([^\r\n]+\.png)/i)?.[1]?.trim();
      if ( !screenshotPath ) {
        throw new Error(`Could not determine screenshot path for scenario "${scenario.id}": ${shot}`);
      }
      const pixel = assertScreenshotPixel(screenshotPath, created.point, created.viewport, scenario.expectedColor);
      process.stdout.write(`Visual check [${scenario.id}] passed. `
        + `Expected: ${scenario.expected}. `
        + `Center pixel ${pixel.actual} matched ${pixel.expected}.\n`);
      process.stdout.write(`  Screenshot: ${screenshotPath}\n`);

      const keepScenario = Boolean(args.keep) && (index === scenarios.length - 1);
      if ( !keepScenario ) {
        evalText(`
          (async () => {
            const ids = window.__smokeVisual?.tokenIds ?? [];
            if ( canvas?.scene && ids.length ) {
              await canvas.scene.deleteEmbeddedDocuments("Token", ids);
            }
            window.__smokeVisual.tokenIds = [];
            return "cleaned";
          })()
        `);
      }
    }
  }
  finally {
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
  const gmUser = String(args["gm-user"] ?? DEFAULT_GM_USER);
  const playerUser = String(args["player-user"] ?? DEFAULT_PLAYER_USER);
  const gmPassword = String(args["gm-password"] ?? DEFAULT_GM_PASSWORD);
  const playerPassword = String(args["player-password"] ?? DEFAULT_PLAYER_PASSWORD);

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
    // DevBridge modes do not touch a browser, and visual/sockets leave explicit sessions alone.
    if ( ["visual", "sockets"].includes(MODE) && !args.keep && !args["skip-login"] ) {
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
