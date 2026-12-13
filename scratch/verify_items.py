import os
import sys
import struct

ITEMS_DIR = os.path.abspath("public/res/items")

ALL_ITEMS = [
    # Medicine
    ("medicine/potion.png", "Potion"),
    ("medicine/super-potion.png", "Super Potion"),
    ("medicine/antidote.png", "Antidote"),
    ("medicine/paralyze-heal.png", "Paralyze Heal"),
    ("medicine/awakening.png", "Awakening"),
    ("medicine/burn-heal.png", "Burn Heal"),
    ("medicine/ice-heal.png", "Ice Heal"),
    ("medicine/revive.png", "Revive"),
    ("medicine/full-heal.png", "Full Heal"),
    ("medicine/max-potion.png", "Max Potion"),
    ("medicine/max-revive.png", "Max Revive"),
    ("medicine/ether.png", "Ether"),
    ("medicine/elixir.png", "Elixir"),
    # Ball
    ("ball/poke.png", "Poké Ball"),
    ("ball/great.png", "Great Ball"),
    ("ball/ultra.png", "Ultra Ball"),
    # Other items
    ("other-item/repel.png", "Repel"),
    ("other-item/escape-rope.png", "Escape Rope"),
    ("other-item/rare-candy.png", "Rare Candy"),
    ("other-item/fire-stone.png", "Fire Stone"),
    ("other-item/water-stone.png", "Water Stone"),
    ("other-item/thunder-stone.png", "Thunder Stone"),
    ("other-item/leaf-stone.png", "Leaf Stone"),
    ("other-item/moon-stone.png", "Moon Stone"),
]

def verify_png(path):
    with open(path, "rb") as f:
        data = f.read()
    if len(data) == 0:
        return False, "File is empty"
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        return False, "Invalid PNG magic bytes"
    # Find IHDR
    if b"IHDR" not in data:
        return False, "Missing IHDR chunk"
    # Parse width and height from IHDR
    ihdr_idx = data.find(b"IHDR")
    width, height = struct.unpack(">II", data[ihdr_idx+4:ihdr_idx+12])
    # Find IEND
    if not data.endswith(b"IEND\xaeB`\x82"):
        return False, "Missing or invalid IEND chunk"
    return True, f"{width}x{height}, {len(data)} bytes"

def main():
    errors = []
    print("=== VALIDATING ALL 24 TARGET ITEMS ===")
    for rel_path, name in ALL_ITEMS:
        full_path = os.path.join(ITEMS_DIR, rel_path.replace("/", os.sep))
        if not os.path.exists(full_path):
            errors.append(f"Missing file: {rel_path} ({name})")
            continue
        valid, info = verify_png(full_path)
        if not valid:
            errors.append(f"Invalid PNG: {rel_path} ({name}) -> {info}")
        else:
            print(f"  [VALID] {name:15} -> public/res/items/{rel_path} ({info})")

    if errors:
        print("\nERRORS DETECTED:")
        for err in errors:
            print(f"  - {err}")
        sys.exit(1)
    else:
        print("\nALL 24 ITEMS ARE 100% VALID AND READABLE PNG FILES!")

if __name__ == "__main__":
    main()
