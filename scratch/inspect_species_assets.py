import json

with open("public/res/pokemon/species.json", "r", encoding="utf-8") as f:
    data = json.load(f)

print(f"Total species: {len(data)}")

# Check nationalDex coverage
dex_map = {item.get("nationalDex"): item for item in data}
print(f"Unique nationalDex count: {len(dex_map)}")

for dex in [1, 50, 51, 100, 151]:
    if dex in dex_map:
        sp = dex_map[dex]
        print(f"#{dex:03d} (id: {sp.get('id')}) {sp.get('name')}: assets = {sp.get('assets')}")

# Check all Gen 1 items assets status
has_front = 0
no_front = 0
for dex in range(1, 152):
    if dex in dex_map:
        assets = dex_map[dex].get("assets")
        if assets and assets.get("front"):
            has_front += 1
        else:
            no_front += 1
    else:
        print(f"Dex #{dex} missing from species.json!")

print(f"Gen 1 species with assets.front: {has_front}")
print(f"Gen 1 species without assets.front: {no_front}")
