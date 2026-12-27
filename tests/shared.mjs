/**
 * Assert helper that compares expected vs actual for failure reporting.
 * @param {*} expected The expected value
 * @param {*} actual The actual value
 * @returns {{passed: boolean, expected: *, actual: *}}
 */
export function assert(expected, actual) {
  let passed;
  if (expected === true) passed = !!actual;
  else if (expected === false) passed = !actual;
  else passed = expected === actual;
  return { passed, expected, actual };
}

/**
 * Assert helper for floating-point tolerance comparisons.
 * @param {number} expected The expected value
 * @param {number} actual The actual value
 * @param {number} [tolerance=0.001] Acceptable difference
 * @returns {{passed: boolean, expected: *, actual: *}}
 */
export function assertApprox(expected, actual, tolerance = 0.001) {
  const diff = Math.abs(actual - expected);
  return { passed: diff < tolerance, expected, actual };
}

/**
 * Wait until a predicate returns a truthy value or the timeout elapses.
 * @param {() => boolean|Promise<boolean>} predicate  Condition to poll.
 * @param {number} [timeout=2000]  Maximum time to wait in milliseconds.
 * @param {number} [interval=25]   Polling interval in milliseconds.
 * @returns {Promise<boolean>}  Whether the predicate became truthy.
 */
export async function waitFor(predicate, timeout = 2000, interval = 25) {
  const started = Date.now();
  while ( Date.now() - started < timeout ) {
    if ( await predicate() ) return true;
    await new Promise(resolve => { setTimeout(resolve, interval); });
  }
  return Boolean(await predicate());
}

/**
 * Temporarily force the current user's GM flag for GM-only or player-only code paths.
 * @param {() => Promise<*>|*} fn  Function to run.
 * @param {boolean} [enabled=true]  Value to expose through `game.user.isGM`.
 * @returns {Promise<*>}
 */
export async function withGM(fn, enabled = true) {
  const original = Object.getOwnPropertyDescriptor(game.user, "isGM");
  Object.defineProperty(game.user, "isGM", { value: enabled, configurable: true });
  try {
    return await fn();
  }
  finally {
    if ( original ) Object.defineProperty(game.user, "isGM", original);
    else delete game.user.isGM;
  }
}

/**
 * Temporarily force the current user's GM flag to false.
 * @param {() => Promise<*>|*} fn  Function to run.
 * @returns {Promise<*>}
 */
export function withoutGM(fn) {
  return withGM(fn, false);
}

/* -------------------------------------------- */
/*  Source inspection helpers                   */
/* -------------------------------------------- */

/**
 * Cached contents of the compiled bundle, once resolved.
 * @type {string|null}
 */
let bundledSourceCache = null;

/**
 * Is the provided content the source entry point (which still imports `./module/...`) rather than
 * the compiled bundle?
 *
 * The pattern is anchored to a real import line and written as a regex so that the check does not
 * match itself once the tests are bundled: the compiled release bundle contains this function's
 * source text.
 * @param {string} content  File contents.
 * @returns {boolean}
 */
function isSourceEntry(content) {
  return /(^|\n)import DND5E from "\.\/module\/config\.mjs";/.test(content);
}

/**
 * Read the bundled system code which contains all module code inlined.
 *
 * The build keeps the bundle as `dnd5e-compiled.mjs`. A release install ships that same bundle
 * renamed to `dnd5e.mjs` (the release workflow moves it) and omits the `module/` sources, so the
 * reader must accept either location. The result is cached because every test group reads the
 * same bundle.
 *
 * Falls back to individual module files for development setups that use source entry points.
 *
 * @param {string} [modulePath]  Optional path to an individual module file for fallback.
 * @returns {Promise<string|null>}  The file content, or null if unavailable.
 */
export async function readBundledSource(modulePath) {
  if ( bundledSourceCache ) return bundledSourceCache;

  const fs = globalThis.fs;
  const moduleUrl = new URL(import.meta.url);
  const rootUrl = moduleUrl.pathname.endsWith("/dnd5e.mjs")
    ? new URL("./", moduleUrl)
    : new URL("../", moduleUrl);
  // Release installs have the bundle at dnd5e.mjs; development builds keep dnd5e-compiled.mjs.
  const bundleFiles = ["dnd5e.mjs", "dnd5e-compiled.mjs"];

  if ( fs ) {
    for ( const file of bundleFiles ) {
      try {
        const content = fs.readFileSync(new URL(file, rootUrl), "utf8");
        if ( content && !isSourceEntry(content) ) {
          bundledSourceCache = content;
          return content;
        }
      } catch{}
    }
  }
  for ( const file of bundleFiles ) {
    try {
      const resp = await fetch(`systems/dnd5e/${file}`);
      if ( resp.ok ) {
        const content = await resp.text();
        if ( content && !isSourceEntry(content) ) {
          bundledSourceCache = content;
          return content;
        }
      }
    } catch{}
  }

  // Fallback: try an individual source file for development setups without a built bundle.
  if ( modulePath ) {
    const relative = modulePath.replace(/^\.\.\//, "");
    if ( fs ) {
      try {
        return fs.readFileSync(new URL(relative, rootUrl), "utf8");
      } catch{}
    }
    try {
      const resp = await fetch(`systems/dnd5e/${relative}`);
      if ( resp.ok ) return await resp.text();
    } catch{}
  }

  return null;
}

/**
 * Walk a nested results object and collect all failing test paths with their expected/actual values.
 * @param {object} obj The results object to walk
 * @param {string} [prefix] Current path prefix
 * @returns {Array<{path: string, expected: *, actual: *}>}
 */
export function collectFailures(obj, prefix = "") {
  const failures = [];
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      if (value.passed === true || value.passed === false) {
        if (value.passed === false) {
          failures.push({
            path,
            expected: value.expected,
            actual: value.actual,
            detail: value.error_detail ?? obj.error_detail,
            stack: value.error_stack ?? obj.error_stack
          });
        }
      } else {
        failures.push(...collectFailures(value, path));
      }
    }
  }
  return failures;
}

/**
 * Format failure details for console output.
 * @param {Array<{path: string, expected: *, actual: *}>} failures Array of failure objects
 * @returns {string}
 */
export function formatFailures(failures) {
  if (failures.length === 0) return "";

  const lines = [];
  lines.push(`\n  \u274c ${failures.length} test(s) failed:\n`);

  for (const f of failures) {
    lines.push(`  \u250c\u2500 ${f.path}`);
    lines.push(`  \u2502  Expected: ${JSON.stringify(f.expected)}`);
    lines.push(`  \u2502  Actual:   ${JSON.stringify(f.actual)}`);
    if ( f.detail ) lines.push(`  \u2502  Detail:   ${f.detail}`);
    if ( f.stack ) lines.push(`  \u2502  Stack:    ${f.stack}`);
    lines.push("  \u2514\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500");
  }

  return `${lines.join("\n")}\n`;
}
