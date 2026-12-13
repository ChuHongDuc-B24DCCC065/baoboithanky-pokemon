import os, re

matches = []
for root, dirs, files in os.walk('.'):
    if any(p in root for p in ['.git', 'node_modules', '.gemini', 'scratch']):
        continue
    for f in files:
        if f.endswith('.js') or f.endswith('.html') or f.endswith('.json'):
            p = os.path.join(root, f)
            with open(p, 'r', encoding='utf-8', errors='ignore') as fh:
                for idx, line in enumerate(fh, 1):
                    if '/res/items' in line or 'public/res/items' in line:
                        matches.append((p, idx, line.strip()))

for m in matches:
    print(f"{m[0]}:{m[1]}: {m[2]}")
