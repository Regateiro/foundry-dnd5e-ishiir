"""Generate Foundry VTT pack files from source JSON data.

Consumes a flat JSON export (e.g. sieg5e-ishiir.json) and splits its entries
into individual pack files under packs/src/, injecting the required _stats
and _key metadata so each file is ready to import.
"""

import json
import re
import sys
from pathlib import Path

# Output directory for pack files
PACKS_FOLDER = Path("./packs/src")

# Repository manifest used to derive the versions stamped on packs
SYSTEM_JSON = Path(__file__).resolve().parent / "system.json"


def _load_default_stats() -> dict:
    """Build the metadata injected into every written file from `system.json`.

    Fallbacks are used when the manifest lacks optional fields so the script
    still produces valid metadata.

    @returns The `_stats` dictionary to stamp on each generated file
    """
    try:
        with open(SYSTEM_JSON, "r", encoding="utf-8") as fd:
            system = json.load(fd)
    except (OSError, json.JSONDecodeError) as err:
        raise RuntimeError(f"Unable to read {SYSTEM_JSON}: {err}") from err

    if not isinstance(system, dict):
        raise RuntimeError(
            f"Unexpected content in {SYSTEM_JSON}: expected a JSON object"
        )

    version = system.get("version")
    if not version:
        raise RuntimeError(f"{SYSTEM_JSON} does not define a version")

    # Packs are built against the minimum supported core version (V10), which is the only target
    # this system supports.
    core_version = "10.303"
    minimum = str(system.get("compatibility", {}).get("minimum", "") or "")
    stripped = re.sub(r"[^0-9.]", "", minimum).strip(".")
    if stripped:
        core_version = stripped

    # Deterministic timestamps so regenerating unchanged content is a no-op
    created_time = 1777072572464

    return {
        "systemId": "dnd5e",
        "systemVersion": version,
        "coreVersion": core_version,
        "createdTime": created_time,
        "modifiedTime": created_time,
        "lastModifiedBy": "dnd5ebuilder0000",
    }


# Metadata injected into every written file
DEFAULT_STATS = _load_default_stats()

# Maps pack categories to their output folders
PACKS = {
    "classes": PACKS_FOLDER / "sieg5e-classes",
    "subclasses": PACKS_FOLDER / "sieg5e-subclasses",
    "features": PACKS_FOLDER / "sieg5e-classfeatures",
    "optfeatures": PACKS_FOLDER / "sieg5e-optfeatures",
    "races": PACKS_FOLDER / "sieg5e-races",
}

# Fields added on write; stripped before comparison in _updated
METADATA_KEYS = ("_stats", "_key", "flags", "sort")

# Supported sources and their source JSON files
SOURCE_MAP = {
    "ishiir": ("sieg5e-ishiir.json", "sieg5e-arkaeos.json"),
    "deoir": ("sieg5e-deoir.json",),
    "fjarrenvold": ("sieg5e-fjarrenvold.json",),
}


def _import(src: str) -> None:
    """Load entries from a source JSON and write them as individual pack files.

    @param src - Path to the JSON file (e.g. sieg5e-ishiir.json)
    @returns None
    """
    # Ensure output directories exist
    for pack_folder in PACKS.values():
        pack_folder.mkdir(parents=True, exist_ok=True)

    with open(src, "r", encoding="utf-8") as fd:
        try:
            data = json.load(fd)
        except json.JSONDecodeError as err:
            raise RuntimeError(f"Invalid JSON in {src}: {err}") from err

    if not isinstance(data, dict):
        raise RuntimeError(
            f"Unexpected payload in {src}: expected an object, "
            f"got {type(data).__name__}"
        )

    missing = [pack for pack in PACKS if pack not in data]
    if missing:
        raise RuntimeError(
            f"Unexpected payload in {src}: missing keys {', '.join(missing)}"
        )

    for pack, pack_folder in PACKS.items():
        for pack_data in data[pack]:
            filepath = pack_folder / f"{pack_data['_id']}.json"

            # Skip if the data hasn't changed since last write
            if not _updated(filepath, pack_data):
                continue

            # Inject metadata before writing
            pack_data["_stats"] = DEFAULT_STATS
            pack_data["_key"] = f"!items!{pack_data['_id']}"

            with open(filepath, "w", encoding="utf-8") as fd:
                json.dump(pack_data, fd, indent=2)


def _updated(filepath: Path, new_data: dict) -> bool:
    """Check whether the data on disk differs from the new data.

    Compares after stripping known metadata fields that are added on write.
    @param filepath - Path to the existing pack file
    @param new_data - Fresh data from the source JSON
    @returns True if the file needs to be updated
    """
    if not filepath.exists():
        return True

    with open(filepath, "r", encoding="utf-8") as fd:
        curr_data = json.load(fd)

    # Strip written-only metadata before comparing
    for key in METADATA_KEYS:
        curr_data.pop(key, None)

    return curr_data != new_data


if __name__ == "__main__":
    # Default to ishiir if no argument given
    src_key = sys.argv[1].lower() if len(sys.argv) > 1 else "ishiir"
    sources = SOURCE_MAP.get(src_key)

    if not sources:
        print("Unknown source. Valid options: ishiir, deoir, fjarrenvold")
        sys.exit(1)

    for source_path in sources:
        _import(source_path)
