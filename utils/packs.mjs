import Datastore from "nedb-promises";
import fs from "fs";
import { randomBytes } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import logger from "fancy-log";
import path from "path";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { compilePack, extractPack } from "@foundryvtt/foundryvtt-cli";


/**
 * Folder where the compiled compendium packs should be located relative to the
 * base 5e system folder.
 * @type {string}
 */
const PACK_DEST = "packs";

/**
 * Folder where source JSON files should be located relative to the 5e system folder.
 * @type {string}
 */
const PACK_SRC = "packs/src";


yargs(hideBin(process.argv))
  .command(packageCommand())
  .help().alias("help", "h")
  .parse();


/**
 * Defines the "package" command for managing compendium packs, including cleaning
 * source JSON files, compiling them into compendium packs, and extracting existing
 * compendium packs back into JSON files.
 * @returns {object} The command definition for yargs.
 */
function packageCommand() {
  return {
    command: "package [action] [pack] [entry]",
    describe: "Manage packages",
    builder: yargs => {
      yargs.positional("action", {
        describe: "The action to perform.",
        type: "string",
        choices: ["unpack", "pack", "clean"]
      });
      yargs.positional("pack", {
        describe: "Name of the pack upon which to work.",
        type: "string"
      });
      yargs.positional("entry", {
        describe: "Name of any entry within a pack upon which to work. Only applicable to extract & clean commands.",
        type: "string"
      });
      yargs.option("nedb", {
        describe: "Should the NeDB database be used instead of ClassicLevel?",
        type: "boolean"
      });
    },
    handler: async argv => {
      const { action, pack, entry, ...options } = argv;
      switch ( action ) {
        case "clean":
          return await cleanPacks(pack, entry);
        case "pack":
          return await compilePacks(pack, options);
        case "unpack":
          return await extractPacks(pack, entry, options);
      }
    }
  };
}


/**
 * Cache of DBs so they aren't loaded repeatedly when determining IDs.
 * @type {Object<string,Datastore>}
 */
const DB_CACHE = {};


/* ----------------------------------------- */
/*  Clean Packs
/* ----------------------------------------- */

/**
 * Removes unwanted flags, permissions, and other data from entries before extracting or compiling.
 * @param {object} data  Data for a single entry to clean.
 * @param {object} [options]
 * @param {boolean} [options.clearSourceId]  Should the core sourceId flag be deleted.
 */
function cleanPackEntry(data, { clearSourceId=true }={}) {
  if ( data.ownership ) data.ownership = { default: 0 };
  if ( clearSourceId ) delete data.flags?.core?.sourceId;
  if ( typeof data.folder === "string" ) data.folder = null;
  delete data.flags?.importSource;
  delete data.flags?.exportSource;
  if ( data._stats?.lastModifiedBy ) data._stats.lastModifiedBy = "dnd5ebuilder0000";

  // Remove empty entries in flags
  if ( !data.flags ) data.flags = {};
  Object.entries(data.flags).forEach(([key, contents]) => {
    if ( Object.keys(contents).length === 0 ) delete data.flags[key];
  });

  if ( data.system?.activation?.cost === 0 ) data.system.activation.cost = null;
  if ( data.system?.duration?.value === "0" ) data.system.duration.value = "";
  if ( data.system?.target?.value === 0 ) data.system.target.value = null;
  if ( data.system?.target?.width === 0 ) data.system.target.width = null;
  if ( data.system?.range?.value === 0 ) data.system.range.value = null;
  if ( data.system?.range?.long === 0 ) data.system.range.long = null;
  if ( data.system?.uses?.value === 0 ) data.system.uses.value = null;
  if ( data.system?.uses?.max === "0" ) data.system.uses.max = "";
  if ( data.system?.save?.dc === 0 ) data.system.save.dc = null;
  if ( data.system?.capacity?.value === 0 ) data.system.capacity.value = null;
  if ( data.system?.strength === 0 ) data.system.strength = null;

  // Remove mystery-man.svg from Actors
  if ( ["character", "npc"].includes(data.type) && data.img === "icons/svg/mystery-man.svg" ) {
    data.img = "";
    data.prototypeToken.texture.src = "";
  }

  if ( data.effects ) data.effects.forEach(i => cleanPackEntry(i, { clearSourceId: false }));
  if ( data.items ) data.items.forEach(i => cleanPackEntry(i, { clearSourceId: false }));
  if ( data.system?.description?.value ) data.system.description.value = cleanString(data.system.description.value);
  if ( data.label ) data.label = cleanString(data.label);
  if ( data.name ) data.name = cleanString(data.name);
  data.sort = 0;
}


/**
 * Generate a 16-character alphanumeric ID matching Foundry's document ID format.
 * @returns {string}  A new unique ID.
 */
function generateId() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(randomBytes(16), byte => alphabet[byte % alphabet.length]).join("");
}

/**
 * Attempts to find an existing matching ID for an item of this name, otherwise generates a new unique ID.
 * @param {object} data        Data for the entry that needs an ID.
 * @param {string} pack        Name of the pack to which this item belongs.
 * @returns {Promise<string>}  Resolves once the ID is determined.
 */
async function determineId(data, pack) {
  const db_path = path.join(PACK_DEST, `${pack}.db`);
  if ( !DB_CACHE[db_path] ) DB_CACHE[db_path] = Datastore.create({ filename: db_path, autoload: true });
  const db = DB_CACHE[db_path];

  try {
    const existing = await db.findOne({ name: data.name });
    if ( existing?._id ) return existing._id;
  } catch(err) {
    logger.warn(`Failed to read existing ID for "${data.name}" in ${pack}: ${err.message}`);
  }
  return generateId();
}

/**
 * Removes invisible whitespace characters and normalizes single- and double-quotes.
 * @param {string} str  The string to be cleaned.
 * @returns {string}    The cleaned string.
 */
function cleanString(str) {
  return str.replace(/\u2060/gu, "").replace(/[‘’]/gu, "'").replace(/[“”]/gu, '"');
}

/**
 * Cleans and formats source JSON files, removing unnecessary permissions and flags and adding the proper spacing.
 * @param {string} [packName]   Name of pack to clean. If none provided, all packs will be cleaned.
 * @param {string} [entryName]  Name of a specific entry to clean.
 *
 * - `npm run build:clean` - Clean all source JSON files.
 * - `npm run build:clean -- classes` - Only clean the source files for the specified compendium.
 * - `npm run build:clean -- classes Barbarian` - Only clean a single item from the specified compendium.
 */
async function cleanPacks(packName, entryName) {
  entryName = entryName?.toLowerCase();
  const folders = fs.readdirSync(PACK_SRC, { withFileTypes: true }).filter(file =>
    file.isDirectory() && ( !packName || (packName === file.name) )
  );

  /**
   * Walk through directories to find JSON files.
   * @param {string} directoryPath
   * @yields {string}
   */
  async function* _walkDir(directoryPath) {
    const directory = await readdir(directoryPath, { withFileTypes: true });
    for ( const entry of directory ) {
      const entryPath = path.join(directoryPath, entry.name);
      if ( entry.isDirectory() ) yield* _walkDir(entryPath);
      else if ( path.extname(entry.name) === ".json" ) yield entryPath;
    }
  }

  for ( const folder of folders ) {
    logger.info(`Cleaning pack ${folder.name}`);
    for await ( const src of _walkDir(path.join(PACK_SRC, folder.name)) ) {
      const existing = await readFile(src, { encoding: "utf8" });
      const json = JSON.parse(existing);
      if ( entryName && (entryName !== json.name.toLowerCase()) ) continue;
      cleanPackEntry(json);
      if ( !json._id ) json._id = await determineId(json, folder.name);
      const cleaned = `${JSON.stringify(json, null, 2)}\n`;

      // Skip the rewrite when cleaning wouldn't change anything
      if ( cleaned === existing ) continue;

      fs.rmSync(src, { force: true });
      await writeFile(src, cleaned, { mode: 0o664 });
    }
  }
}


/* ----------------------------------------- */
/*  Compile Packs
/* ----------------------------------------- */

/**
 * Determine whether a compiled pack is newer than every file in its source directory.
 * @param {string} src   Path to the pack's source directory.
 * @param {string} dest  Path to the compiled pack.
 * @returns {boolean}    `true` if the destination exists and no source file is newer.
 */
function _isPackUpToDate(src, dest) {
  if ( !fs.existsSync(dest) ) return false;
  const destTime = fs.statSync(dest).mtimeMs;

  /**
   * Recursively find the most recent modification time within a directory. Directory mtimes are
   * included so that deleting a source file also invalidates the compiled pack.
   * @param {string} directoryPath  Directory to scan.
   * @returns {number}              Newest modification timestamp, 0 when empty.
   */
  function _newestMtime(directoryPath) {
    let newest = fs.statSync(directoryPath).mtimeMs;
    for ( const entry of fs.readdirSync(directoryPath, { withFileTypes: true }) ) {
      const entryPath = path.join(directoryPath, entry.name);
      if ( entry.isDirectory() ) newest = Math.max(newest, _newestMtime(entryPath));
      else if ( entry.isFile() ) newest = Math.max(newest, fs.statSync(entryPath).mtimeMs);
    }
    return newest;
  }

  return destTime > _newestMtime(src);
}

/**
 * Compile the source JSON files into compendium packs.
 * @param {string} [packName]       Name of pack to compile. If none provided, all packs will be packed.
 * @param {object} [options={}]
 * @param {boolean} [options.nedb]  Compile into NeDB?
 *
 * - `npm run build:db` - Compile all JSON files into their NEDB files.
 * - `npm run build:db -- classes` - Only compile the specified pack.
 */
async function compilePacks(packName, options={}) {
  // Determine which source folders to process
  const folders = fs.readdirSync(PACK_SRC, { withFileTypes: true }).filter(file =>
    file.isDirectory() && ( !packName || (packName === file.name) )
  );

  for ( const folder of folders ) {
    const src = path.join(PACK_SRC, folder.name);
    const dest = path.join(PACK_DEST, `${folder.name}${options.nedb ? ".db" : ""}`);

    // Skip packs whose compiled output is already up to date
    if ( _isPackUpToDate(src, dest) ) {
      logger.info(`Skipping pack ${folder.name} (up to date)`);
      continue;
    }

    logger.info(`Compiling pack ${folder.name}`);
    await compilePack(src, dest, { nedb: options.nedb, recursive: true, log: true, transformEntry: cleanPackEntry });
  }
}


/* ----------------------------------------- */
/*  Extract Packs
/* ----------------------------------------- */

/**
 * Extract the contents of compendium packs to JSON files.
 * @param {string} [packName]       Name of pack to extract. If none provided, all packs will be unpacked.
 * @param {string} [entryName]      Name of a specific entry to extract.
 * @param {object} [options={}]
 * @param {boolean} [options.nedb]  Extract from NeDB?
 *
 * - `npm build:json - Extract all compendium NEDB files into JSON files.
 * - `npm build:json -- classes` - Only extract the contents of the specified compendium.
 * - `npm build:json -- classes Barbarian` - Only extract a single item from the specified compendium.
 */
async function extractPacks(packName, entryName, options) {
  entryName = entryName?.toLowerCase();

  // Load system.json.
  const system = JSON.parse(fs.readFileSync("./system.json", { encoding: "utf8" }));

  // Determine which source packs to process.
  const packs = system.packs.filter(p => !packName || p.name === packName);

  for ( const packInfo of packs ) {
    const dest = path.join(PACK_SRC, packInfo.name);
    logger.info(`Extracting pack ${packInfo.name}`);
    await extractPack(packInfo.path, dest, {
      nedb: options.nedb, log: true, documentType: packInfo.type, transformEntry: entry => {
        if ( entryName && (entryName !== entry.name.toLowerCase()) ) return false;
        cleanPackEntry(entry);
      }, transformName: entry => {
        const name = entry.name.toLowerCase();
        const outputName = name.replace("'", "").replace(/[^a-z0-9]+/gi, " ").trim().replace(/\s+|-{2,}/g, "-");
        const subfolder = _getSubfolderName(entry, packInfo.name);
        return path.join(subfolder, `${outputName}.json`);
      }
    });
  }
}


/**
 * Determine a subfolder name based on which pack is being extracted.
 * @param {object} data  Data for the entry being extracted.
 * @param {string} pack  Name of the pack.
 * @returns {string}     Subfolder name the entry into which the entry should be created. An empty string if none.
 * @private
 */
function _getSubfolderName(data, pack) {
  switch (pack) {
    // Items should be grouped by type
    case "items":
      if ( (data.type === "consumable") && data.system.consumableType ) return data.system.consumableType;
      return data.type;

    // Monsters should be grouped by type
    case "monsters":
      if ( !data.system?.details?.type?.value ) return "";
      return data.system.details.type.value;

    // Spells should be grouped by level
    case "spells":
      if ( data.system?.level === undefined ) return "";
      if ( data.system.level === 0 ) return "cantrip";
      return `level-${data.system.level}`;

    default: return "";
  }
}
