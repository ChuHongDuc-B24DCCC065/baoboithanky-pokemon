import csv
import json
import os
import sys

SPECIES_PATH = os.path.abspath("public/res/pokemon/species.json")
CSV_PATH = os.path.abspath("temp/FirstGenPokemon.csv")
SPRITE_DIR = os.path.abspath("public/res/pokemon/sprites/animated")

def main():
    with open(SPECIES_PATH, "r", encoding="utf-8") as f:
        existing_species = json.load(f)

    print(f"Loaded existing species count: {len(existing_species)}")
    if len(existing_species) != 50:
        print(f"Warning: Expected 50 existing species, got {len(existing_species)}")

    existing_dex_set = {item["nationalDex"] for item in existing_species}
    new_entries = []

    with open(CSV_PATH, "r", encoding="utf-8") as f:
        reader = csv.reader(f)
        raw_header = next(reader)
        header = [h.strip() for h in raw_header]
        col_map = {h: i for i, h in enumerate(header)}

        for row in reader:
            if not row or len(row) < len(header):
                continue

            def get_val(col_name):
                return row[col_map[col_name]].strip()

            nat_id = int(get_val("Number"))
            if nat_id in existing_dex_set:
                continue
            if not (51 <= nat_id <= 151):
                continue

            name = get_val("Name")
            hp = int(get_val("HP"))
            attack = int(get_val("Attack"))
            defense = int(get_val("Defense"))
            special = int(get_val("Special"))
            speed = int(get_val("Speed"))
            height = float(get_val("Height(m)"))
            weight = float(get_val("Weight(kg)"))

            t1 = get_val("Type1")
            t2 = get_val("Type2")

            types = [t1.upper()]
            types_desc = [t1.lower()]
            if t2 and t2.lower() != "none":
                types.append(t2.upper())
                types_desc.append(t2.lower())

            dex_entry = f"{name} is a Generation 1 Pokémon of type {', '.join(types_desc)}."
            id_str = f"{nat_id:03d}"

            entry = {
                "id": id_str,
                "nationalDex": nat_id,
                "name": name,
                "generation": 1,
                "types": types,
                "heightM": height,
                "weightKg": weight,
                "baseStats": {
                    "hp": hp,
                    "attack": attack,
                    "defense": defense,
                    "speed": speed,
                    "special": special
                },
                "dexEntry": dex_entry,
                "assets": {
                    "front": f"/res/pokemon/sprites/animated/{id_str}.gif",
                    "silhouette": None,
                    "icon": None
                }
            }
            new_entries.append(entry)

    print(f"Generated new entries count: {len(new_entries)}")
    if len(new_entries) != 101:
        print(f"Error: Expected 101 new entries, got {len(new_entries)}")
        sys.exit(1)

    combined = existing_species + new_entries
    combined.sort(key=lambda x: x["nationalDex"])

    print(f"Total combined species count: {len(combined)}")
    if len(combined) != 151:
        print(f"Error: Combined count != 151 (got {len(combined)})")
        sys.exit(1)

    with open(SPECIES_PATH, "w", encoding="utf-8") as f:
        json.dump(combined, f, ensure_ascii=False, indent=2)

    print(f"Successfully updated {SPECIES_PATH}")

if __name__ == "__main__":
    main()
