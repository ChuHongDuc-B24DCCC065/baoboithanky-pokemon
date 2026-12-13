#!/usr/bin/env python3
"""Áp dụng 3 sửa tối thiểu của Phase 1J-A. Không dùng git, không commit.

Dùng:  python3 apply_phase1ja.py <map.js> <gameobjects.js> <index.html>
        [--check]   chỉ kiểm tra neo, không ghi file

- Giữ nguyên kiểu xuống dòng (CRLF/LF) của từng file.
- Idempotent: chạy lại khi đã patch thì báo "đã áp dụng", không chèn lần hai.
- All-or-nothing: nếu bất kỳ neo nào không khớp, không file nào bị ghi.
"""
import sys

def nl_of(text):
    return "\r\n" if "\r\n" in text else "\n"

def insert_after(text, anchor_lines, new_lines, marker):
    """Chèn new_lines ngay sau khối anchor_lines (khớp theo từng dòng, bỏ qua EOL)."""
    nl = nl_of(text)
    if marker in text:
        return text, "already"
    anchor = nl.join(anchor_lines)
    count = text.count(anchor)
    if count != 1:
        return None, "anchor khớp %d lần (cần đúng 1)" % count
    return text.replace(anchor, anchor + nl + nl.join(new_lines), 1), "patched"


def patch_map(text):
    return insert_after(
        text,
        [
            "    this.setupNpcs(prepared.npcs);",
            "    this.setupPortals(prepared.transitions);",
        ],
        [
            "    // Phase 1J-A: Pokémon overworld (danh sách riêng, không nằm trong this.npcs)",
            '    if (typeof this.setupOverworldPokemon === "function") {',
            "        this.setupOverworldPokemon(prepared);",
            "    }",
        ],
        "setupOverworldPokemon",
    )


def patch_gameobjects(text):
    return insert_after(
        text,
        [
            "    if (this.game.getNpcAt && this.game.getNpcAt(position.x, position.y)) {",
            "        return 0;",
            "    }",
        ],
        [
            "",
            "    // Phase 1J-A: Pokémon overworld chặn đường như vật cản (danh sách riêng, không phải NPC)",
            "    if (this.game.getOverworldPokemonAt && this.game.getOverworldPokemonAt(position.x, position.y)) {",
            "        return 0;",
            "    }",
        ],
        "getOverworldPokemonAt",
    )


def patch_html(text):
    nl = nl_of(text)
    if "overworld.pokemon.css" in text and "overworldPokemon.js" in text:
        return text, "already"
    if "overworld.pokemon.css" in text or "overworldPokemon.js" in text:
        return None, "chỉ có một nửa thay đổi, hãy kiểm tra thủ công"

    css_anchor = '<link type="text/css" rel="stylesheet" href="css/character.game.css">'
    js_anchor = '<script type="text/javascript" src="js/engine/camera.js"></script>'
    for a in (css_anchor, js_anchor):
        if text.count(a) != 1:
            return None, "anchor '%s' khớp %d lần (cần đúng 1)" % (a, text.count(a))

    css_line_start = text.index(css_anchor)
    indent_css = text[text.rfind("\n", 0, css_line_start) + 1:css_line_start]
    js_line_start = text.index(js_anchor)
    indent_js = text[text.rfind("\n", 0, js_line_start) + 1:js_line_start]

    text = text.replace(
        css_anchor,
        css_anchor + nl + indent_css + '<link type="text/css" rel="stylesheet" href="css/overworld.pokemon.css">',
        1,
    )
    text = text.replace(
        js_anchor,
        js_anchor + nl + indent_js
        + '<script type="text/javascript" src="js/engine/overworldPokemon.js"></script>',
        1,
    )
    return text, "patched"


def main(argv):
    check_only = "--check" in argv
    args = [a for a in argv[1:] if a != "--check"]
    if len(args) != 3:
        print(__doc__)
        return 2

    jobs = [(args[0], patch_map), (args[1], patch_gameobjects), (args[2], patch_html)]
    results = []
    for path, fn in jobs:
        with open(path, "r", encoding="utf-8", newline="") as f:
            original = f.read()
        new_text, status = fn(original)
        if new_text is None:
            print("LỖI  %s: %s. Không file nào bị thay đổi." % (path, status))
            return 1
        results.append((path, new_text, status))

    for path, _, status in results:
        print("%-8s %s" % (status, path))

    if check_only:
        print("--check: không ghi file.")
        return 0

    for path, new_text, status in results:
        if status == "patched":
            with open(path, "w", encoding="utf-8", newline="") as f:
                f.write(new_text)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
