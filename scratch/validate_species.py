import json, sys
path = r'd:\\cc\\Poke-Engine\\public\\res\\pokemon\\species.json'
with open(path, 'r', encoding='utf-8') as f:
    data = json.load(f)
# Validation
if not isinstance(data, list):
    sys.exit('Root is not a list')
if len(data) != 50:
    sys.exit(f'Expected 50 entries, got {len(data)}')
valid_types = {"NORMAL","FIRE","WATER","ELECTRIC","GRASS","ICE","FIGHTING","POISON","GROUND","FLYING","PSYCHIC","BUG","ROCK","GHOST","DRAGON"}
for entry in data:
    nd = entry.get('nationalDex')
    if not (isinstance(nd, int) and 1 <= nd <= 50):
        sys.exit(f'nationalDex out of range: {nd}')
    if not (isinstance(entry.get('id'), str) and len(entry.get('id')) == 3):
        sys.exit(f'Invalid id: {entry.get("id")}')
    types = entry.get('types')
    if not (isinstance(types, list) and 1 <= len(types) <= 2):
        sys.exit(f'Invalid types list for {nd}: {types}')
    for t in types:
        if t not in valid_types:
            sys.exit(f'Invalid type {t} in entry {nd}')
        if t == 'None':
            sys.exit(f'Found "None" in types of {nd}')
print('Validation passed')
