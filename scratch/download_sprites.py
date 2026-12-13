import os
import sys
import urllib.request
import urllib.error
import time

TARGET_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "res", "pokemon", "sprites", "animated")
BASE_URL = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/{}.gif"
FALLBACK_URL = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-i/red-blue/{}.png"

def download_file(url, target_path, retries=3):
    headers = {"User-Agent": "PokeEngine-AssetDownloader/1.0"}
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=15) as resp:
                if resp.status == 200:
                    data = resp.read()
                    if len(data) > 0:
                        with open(target_path, "wb") as f:
                            f.write(data)
                        return True, len(data), None
                    else:
                        return False, 0, "Empty payload"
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
    if not os.path.exists(TARGET_DIR):
        print(f"Error: Target directory does not exist: {TARGET_DIR}")
        sys.exit(1)

    print(f"Target directory: {TARGET_DIR}")
    start_id = 51
    end_id = 151
    downloaded_count = 0
    fallback_count = 0
    failed = []

    for poke_id in range(start_id, end_id + 1):
        filename = f"{poke_id:03d}.gif"
        file_path = os.path.join(TARGET_DIR, filename)

        if os.path.exists(file_path) and os.path.getsize(file_path) > 0:
            print(f"[{poke_id:03d}] Skipped (already exists, size={os.path.getsize(file_path)})")
            continue

        url = BASE_URL.format(poke_id)
        success, size, err = download_file(url, file_path)
        if success:
            downloaded_count += 1
            print(f"[{poke_id:03d}] Downloaded animated GIF ({size} bytes)")
        else:
            print(f"[{poke_id:03d}] Failed primary animated GIF: {err}. Attempting fallback...")
            # Try fallback
            fallback_filename = f"{poke_id:03d}.png"
            fallback_path = os.path.join(TARGET_DIR, fallback_filename)
            fb_url = FALLBACK_URL.format(poke_id)
            fb_success, fb_size, fb_err = download_file(fb_url, fallback_path)
            if fb_success:
                fallback_count += 1
                print(f"[{poke_id:03d}] Downloaded fallback PNG ({fb_size} bytes)")
            else:
                failed.append((poke_id, err, fb_err))
                print(f"[{poke_id:03d}] CRITICAL: Both primary and fallback failed!")

        time.sleep(0.1) # polite delay

    print("\n--- DOWNLOAD SUMMARY ---")
    print(f"Newly downloaded animated: {downloaded_count}")
    print(f"Fallback downloaded: {fallback_count}")
    print(f"Failed: {len(failed)}")
    if failed:
        for fid, err1, err2 in failed:
            print(f"  - #{fid:03d}: Main error: {err1}, Fallback error: {err2}")
        sys.exit(2)

if __name__ == "__main__":
    main()
