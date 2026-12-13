import csv, json, os, sys

# Paths (relative to repo root)
csv_path = os.path.abspath('temp/FirstGenPokemon.csv')
output_path = os.path.abspath('public/res/pokemon/species.json')

# Ensure output directory exists
os.makedirs(os.path.dirname(output_path), exist_ok=True)

# Expected columns (after stripping whitespace)
required = [
    'Number',      # National Dex ID
    'Name',
    'HP',
    'Attack',
    'Defense',
    'Special',
    'Speed',
    'Height(m)',
    'Weight(kg)',
    'Type1',
    'Type2'
]

errors = []
entries = []
seen_ids = set()

try:
    with open(csv_path, newline='', encoding='utf-8') as csvfile:
        reader = csv.reader(csvfile)
        header = next(reader)
        header = [h.strip() for h in header]
        # Map required columns to indices
        col_index = {}
        for col in required:
            if col in header:
                col_index[col] = header.index(col)
            else:
                errors.append(f"Required column '{col}' not found in CSV header")
        if errors:
            raise RuntimeError('Missing required columns')
        for row_num, row in enumerate(reader, start=2):
            if len(row) != len(header):
                errors.append(f"Row {row_num}: field count mismatch (expected {len(header)}, got {len(row)})")
                continue
            def get(col):
                return row[col_index[col]].strip()
            # National Dex
            nat_raw = get('Number')
            if not nat_raw:
                errors.append(f"Row {row_num}: Empty Number field")
                continue
            try:
                nat_id = int(nat_raw)
            except ValueError:
                errors.append(f"Row {row_num}: Number '{nat_raw}' not an integer")
                continue
            if not (1 <= nat_id <= 50):
                errors.append(f"Row {row_num}: Number {nat_id} out of range 1‑50")
                continue
            if nat_id in seen_ids:
                errors.append(f"Row {row_num}: Duplicate Number {nat_id}")
                continue
            seen_ids.add(nat_id)
            # Parse numeric fields
            def parse_int(col_name):
                val = get(col_name)
                if not val:
                    errors.append(f"Row {row_num}: Missing {col_name}")
                    return None
                try:
                    return int(val)
                except ValueError:
                    errors.append(f"Row {row_num}: {col_name} '{val}' not an integer")
                    return None
            def parse_float(col_name):
                val = get(col_name)
                if not val:
                    errors.append(f"Row {row_num}: Missing {col_name}")
                    return None
                try:
                    return float(val)
                except ValueError:
                    errors.append(f"Row {row_num}: {col_name} '{val}' not a number")
                    return None
            hp = parse_int('HP')
            attack = parse_int('Attack')
            defense = parse_int('Defense')
            special = parse_int('Special')
            speed = parse_int('Speed')
            height = parse_float('Height(m)')
            weight = parse_float('Weight(kg)')
            # Types
            type1 = get('Type1')
            type2 = get('Type2')
            if not type1:
                errors.append(f"Row {row_num}: Missing Type1")
                continue
            types = [type1]
            if type2:
                types.append(type2)
            # Name
            name = get('Name')
            # Skip if any required numeric parse failed
            if None in (hp, attack, defense, special, speed, height, weight):
                continue
            # dexEntry – original short description
            dex_entry = f"{name} is a Generation 1 Pokémon of type {', '.join(types)}." if types else f"{name} is a Generation 1 Pokémon."
            entry = {
                "id": str(nat_id).zfill(3),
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
                "assets": {"front": None, "silhouette": None, "icon": None}
            }
            entries.append(entry)
except FileNotFoundError:
    errors.append(f"CSV file not found at {csv_path}")
except RuntimeError:
    pass
except Exception as e:
    errors.append(f"Unexpected error: {e}")

# Output validation summary
if errors:
    print('Validation errors encountered:')
    for e in errors:
        print('- ' + e)

if len(entries) == 50:
    entries.sort(key=lambda e: e['nationalDex'])
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(entries, f, ensure_ascii=False, indent=2)
    print(f"Successfully wrote 50 entries to {output_path}")
else:
    print(f"Did not obtain 50 valid entries (got {len(entries)}). No file written.")
