import os, re

def search_files():
    patterns = [
        re.compile(r'species\.json'),
        re.compile(r'\.assets'),
        re.compile(r'assets\?\.front'),
        re.compile(r'front'),
        re.compile(r'sprites/animated')
    ]
    matches = []
    for root, dirs, files in os.walk('.'):
        if any(ignored in root for ignored in ['node_modules', '.git', '.gemini', 'scratch']):
            continue
        for f in files:
            if f.endswith('.js') or f.endswith('.json') or f.endswith('.html'):
                path = os.path.join(root, f)
                try:
                    with open(path, 'r', encoding='utf-8') as fh:
                        lines = fh.readlines()
                        for i, line in enumerate(lines, 1):
                            for p in patterns:
                                if p.search(line) and not 'species.json' in f:
                                    matches.append((path, i, line.strip()))
                                    break
                except Exception:
                    pass
    return matches

for path, line_no, line in search_files()[:30]:
    print(f"{path}:{line_no}: {line}")
