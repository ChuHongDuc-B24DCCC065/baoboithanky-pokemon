import os
import sys

TARGET_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "res", "pokemon", "sprites", "animated")

def validate():
    files = sorted(os.listdir(TARGET_DIR))
    print(f"Total files in animated directory: {len(files)}")

    expected_count = 151
    missing = []
    invalid_name = []
    invalid_header = []
    empty_files = []

    for i in range(1, expected_count + 1):
        expected_name = f"{i:03d}.gif"
        path = os.path.join(TARGET_DIR, expected_name)
        if not os.path.exists(path):
            missing.append(expected_name)
        else:
            size = os.path.getsize(path)
            if size == 0:
                empty_files.append((expected_name, size))
            else:
                with open(path, "rb") as f:
                    header = f.read(6)
                    if header not in (b"GIF87a", b"GIF89a"):
                        invalid_header.append((expected_name, header))

    for f in files:
        if not (len(f) == 7 and f.endswith(".gif") and f[:3].isdigit()):
            invalid_name.append(f)

    print(f"Missing expected 001.gif - 151.gif: {len(missing)}")
    if missing:
        print(f"  Missing: {missing}")

    print(f"Files with invalid GIF headers: {len(invalid_header)}")
    if invalid_header:
        print(f"  Invalid header: {invalid_header}")

    print(f"Empty files: {len(empty_files)}")
    if empty_files:
        print(f"  Empty: {empty_files}")

    print(f"Unexpected files in directory: {len(invalid_name)}")
    if invalid_name:
        print(f"  Unexpected: {invalid_name}")

    if len(files) == 151 and not missing and not invalid_header and not empty_files and not invalid_name:
        print("\nALL 151 POKEMON ANIMATED SPRITES ARE 100% VALID!")
        return 0
    else:
        print("\nVALIDATION FAILED!")
        return 1

if __name__ == "__main__":
    sys.exit(validate())
