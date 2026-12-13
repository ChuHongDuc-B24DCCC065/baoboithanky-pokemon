import json, sys
path = r'd:\cc\Poke-Engine\public\res\pokemon\species.json'
with open(path, 'r', encoding='utf-8') as f:
    data = json.load(f)
for entry in data:
    # Keep only non-"None" types and convert to uppercase
    entry['types'] = [t.upper() for t in entry.get('types', []) if t != 'None']
with open(path, 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
print('Normalization complete')
