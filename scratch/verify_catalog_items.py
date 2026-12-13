import os
import sys
import subprocess
import json

JS_CHECK = """
const path = require('path');
const catalogPath = path.resolve('public/js/engine/ui/itemCatalog.js');
const ItemCatalog = require(catalogPath);

const newItemsExpected = [
    "max_potion", "paralyze_heal", "awakening", "burn_heal", "ice_heal", "full_heal",
    "revive", "max_revive", "ether", "elixir",
    "escape_rope", "rare_candy",
    "fire_stone", "water_stone", "thunder_stone", "leaf_stone", "moon_stone"
];

const fs = require('fs');
const errors = [];

const allItems = ItemCatalog.ITEMS;
const totalCount = Object.keys(allItems).length;
console.log(`Total catalog items: ${totalCount}`);
if (totalCount !== 30) {
    errors.push(`Expected 30 items, got ${totalCount}`);
}

newItemsExpected.forEach(id => {
    const item = ItemCatalog.getItem(id);
    if (!item) {
        errors.push(`Missing item: ${id}`);
        return;
    }
    if (item.id !== id) {
        errors.push(`Item ID mismatch: ${item.id} !== ${id}`);
    }
    // Check sprite exists
    if (!item.sprite) {
        errors.push(`Item ${id} missing sprite property`);
    } else {
        const diskPath = path.resolve('public', item.sprite.replace(/^\\//, ''));
        if (!fs.existsSync(diskPath)) {
            errors.push(`Sprite file missing on disk: ${diskPath}`);
        }
    }
    // Check isUsable
    if (id === 'max_potion') {
        if (!item.isUsable) errors.push(`max_potion should be isUsable: true`);
        if (!item.effect || item.effect.type !== 'HEAL_HP') errors.push(`max_potion effect type should be HEAL_HP`);
    } else {
        if (item.isUsable) errors.push(`Item ${id} should be isUsable: false`);
        if (typeof item.unusableReason !== 'string' || item.unusableReason.trim() === '') {
            errors.push(`Item ${id} missing unusableReason`);
        }
    }
    // Check shop default
    if (item.shop.buyable !== false || item.shop.sellable !== false || item.shop.buyPrice !== null || item.shop.sellPrice !== null) {
        errors.push(`Item ${id} has non-default shop metadata`);
    }
});

if (errors.length > 0) {
    console.error("FAILURES DETECTED:");
    errors.forEach(e => console.error(" - " + e));
    process.exit(1);
} else {
    console.log("ALL 17 NEW ITEMS VALIDATED SUCCESSFULLY IN CATALOG!");
    process.exit(0);
}
"""

with open("scratch/check_catalog.js", "w", encoding="utf-8") as f:
    f.write(JS_CHECK)

res = subprocess.run(["node", "scratch/check_catalog.js"], capture_output=True, text=True)
print(res.stdout)
if res.stderr:
    print(res.stderr)
sys.exit(res.returncode)
