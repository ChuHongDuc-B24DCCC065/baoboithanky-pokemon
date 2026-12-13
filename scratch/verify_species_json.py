import json
import os
import sys

SPECIES_PATH = os.path.abspath("public/res/pokemon/species.json")
SPRITE_DIR = os.path.abspath("public/res/pokemon/sprites/animated")

def verify():
    # 1. JSON parse test
    try:
        with open(SPECIES_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception as e:
        print(f"FAILED: JSON parse error: {e}")
        return 1

    print("PASS 1: JSON parse successfully.")

    # 2. Count test
    if len(data) != 151:
        print(f"FAILED: Expected 151 entries, got {len(data)}")
        return 1
    print("PASS 2: Exactly 151 species present.")

    # 3. National Dex sequence test
    dex_seen = set()
    id_seen = set()
    missing_dex = []
    invalid_schema = []
    missing_gif_files = []
    mismatched_sprite_paths = []

    for i, item in enumerate(data, 1):
        nd = item.get("nationalDex")
        if nd != i:
            missing_dex.append((i, nd))
        dex_seen.add(nd)

        sp_id = item.get("id")
        expected_id = f"{i:03d}"
        if sp_id != expected_id:
            invalid_schema.append((f"Row {i} id mismatch", sp_id, expected_id))
        id_seen.add(sp_id)

        # Check required fields
        for req in ["name", "generation", "types", "heightM", "weightKg", "baseStats", "dexEntry", "assets"]:
            if req not in item:
                invalid_schema.append((f"Missing field {req} in #{i:03d}",))

        # Check assets structure
        assets = item.get("assets", {})
        front = assets.get("front")
        expected_front = f"/res/pokemon/sprites/animated/{expected_id}.gif"
        if front != expected_front:
            mismatched_sprite_paths.append((i, front, expected_front))

        # Check physical file existence on disk
        physical_file = os.path.join(SPRITE_DIR, f"{expected_id}.gif")
        if not os.path.exists(physical_file):
            missing_gif_files.append((i, physical_file))
        elif os.path.getsize(physical_file) == 0:
            missing_gif_files.append((i, f"{physical_file} (EMPTY)"))

    if missing_dex:
        print(f"FAILED: Missing or misordered nationalDex: {missing_dex}")
        return 1
    print("PASS 3: nationalDex is strictly sequential from 1 to 151.")

    if len(dex_seen) != 151 or len(id_seen) != 151:
        print("FAILED: Duplicates detected in nationalDex or id!")
        return 1
    print("PASS 4: No duplicate nationalDex or ID.")

    if mismatched_sprite_paths:
        print(f"FAILED: Sprite path mismatches: {mismatched_sprite_paths}")
        return 1
    print("PASS 5: All 151 species have exact matching front sprite paths.")

    if missing_gif_files:
        print(f"FAILED: Sprite files missing on disk: {missing_gif_files}")
        return 1
    print("PASS 6: All 151 corresponding GIF files exist on disk and are non-empty.")

    # Spot check samples
    print("\nSample checks:")
    for check_id in [1, 50, 51, 100, 150, 151]:
        sp = data[check_id - 1]
        print(f"  #{sp['nationalDex']:03d} {sp['name']} (types: {sp['types']}) -> {sp['assets']['front']}")

    print("\nALL VERIFICATIONS PASSED 100%!")
    return 0

if __name__ == "__main__":
    sys.exit(verify())
