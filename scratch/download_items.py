import os
import sys
import urllib.request
import urllib.error
import time

BASE_RAW = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/{}.png"
ITEMS_DIR = os.path.abspath("public/res/items")

TARGETS = [
    # (Category, Target file name, Remote filename, Display Name)
    # Hồi phục & Chữa trạng thái
    ("medicine", "potion.png", "potion", "Potion"),
    ("medicine", "super-potion.png", "super-potion", "Super Potion"),
    ("medicine", "antidote.png", "antidote", "Antidote"),
    ("medicine", "paralyze-heal.png", "paralyze-heal", "Paralyze Heal"),
    ("medicine", "awakening.png", "awakening", "Awakening"),
    ("medicine", "burn-heal.png", "burn-heal", "Burn Heal"),
    ("medicine", "ice-heal.png", "ice-heal", "Ice Heal"),
    ("medicine", "revive.png", "revive", "Revive"),
    ("medicine", "full-heal.png", "full-heal", "Full Heal"),
    ("medicine", "max-potion.png", "max-potion", "Max Potion"),
    ("medicine", "max-revive.png", "max-revive", "Max Revive"),
    ("medicine", "ether.png", "ether", "Ether"),
    ("medicine", "elixir.png", "elixir", "Elixir"),
    # Bắt Pokémon
    ("ball", "poke.png", "poke-ball", "Poké Ball"),
    ("ball", "great.png", "great-ball", "Great Ball"),
    ("ball", "ultra.png", "ultra-ball", "Ultra Ball"),
    # Di chuyển
    ("other-item", "escape-rope.png", "escape-rope", "Escape Rope"),
    ("other-item", "repel.png", "repel", "Repel"),
    # Phát triển Pokémon
    ("other-item", "rare-candy.png", "rare-candy", "Rare Candy"),
    ("other-item", "fire-stone.png", "fire-stone", "Fire Stone"),
    ("other-item", "water-stone.png", "water-stone", "Water Stone"),
    ("other-item", "thunder-stone.png", "thunder-stone", "Thunder Stone"),
    ("other-item", "leaf-stone.png", "leaf-stone", "Leaf Stone"),
    ("other-item", "moon-stone.png", "moon-stone", "Moon Stone")
]

def download_file(url, local_path, retries=3):
    headers = {"User-Agent": "PokeEngine-ItemDownloader/1.0"}
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=15) as resp:
                if resp.status == 200:
                    data = resp.read()
                    if len(data) > 0 and data.startswith(b"\x89PNG\r\n\x1a\n"):
                        with open(local_path, "wb") as f:
                            f.write(data)
                        return True, len(data), None
                    else:
                        return False, len(data), "Invalid PNG format or empty"
                else:
                    return False, 0, f"HTTP {resp.status}"
        except urllib.error.HTTPError as e:
            if attempt == retries:
                return False, 0, f"HTTPError {e.code}"
        except Exception as e:
            if attempt == retries:
                return False, 0, str(e)
        time.sleep(1)
    return False, 0, "Max retries exceeded"

def main():
    kept = []
    downloaded = []
    failed = []

    for cat, filename, remote_name, display_name in TARGETS:
        folder = os.path.join(ITEMS_DIR, cat)
        os.makedirs(folder, exist_ok=True)
        local_path = os.path.join(folder, filename)

        if os.path.exists(local_path) and os.path.getsize(local_path) > 0:
            with open(local_path, "rb") as f:
                header = f.read(8)
            if header == b"\x89PNG\r\n\x1a\n":
                kept.append((display_name, local_path, os.path.getsize(local_path)))
                continue

        # Need download
        url = BASE_RAW.format(remote_name)
        success, size, err = download_file(url, local_path)
        if success:
            downloaded.append((display_name, local_path, size))
        else:
            failed.append((display_name, remote_name, url, err))

    print("=== ITEM SPRITE DOWNLOAD REPORT ===")
    print(f"\n1. Existing items kept intact ({len(kept)} items):")
    for name, path, sz in kept:
        rel = os.path.relpath(path, ITEMS_DIR)
        print(f"  - [KEPT] {name}: public/res/items/{rel} ({sz} bytes)")

    print(f"\n2. Newly downloaded items ({len(downloaded)} items):")
    for name, path, sz in downloaded:
        rel = os.path.relpath(path, ITEMS_DIR)
        print(f"  - [DOWNLOADED] {name}: public/res/items/{rel} ({sz} bytes)")

    print(f"\n3. Failed items ({len(failed)} items):")
    for name, remote, url, err in failed:
        print(f"  - [FAILED] {name} ({remote}): {url} -> {err}")

    if failed:
        sys.exit(1)
    else:
        print(f"\nSUCCESS: All {len(TARGETS)} items are verified and ready!")

if __name__ == "__main__":
    main()
