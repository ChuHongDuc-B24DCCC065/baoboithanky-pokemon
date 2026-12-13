import json, sys, pathlib
src_path = r'd:\\cc\\Poke-Engine\\public\\res\\pokemon\\species.json'
# Load
with open(src_path, 'r', encoding='utf-8') as f:
    data = json.load(f)
# Transform types
for entry in data:
    entry['types'] = [t.upper() for t in entry.get('types', []) if t != 'None']
# Write back
with open(src_path, 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
print('Done')
