"use strict";
const assert = require("node:assert/strict");
const species = require("../../public/res/pokemon/species.json");
const {getCatalogData} = require("../services/pokemonMoveCatalogService");
const {classify} = require("../../public/js/engine/pokemon/battleRules");
const catalog = getCatalogData(species, {}).moves.moves;
const matrix = catalog.map(({id, versionGroups}) => {
    const meta = versionGroups["omega-ruby-alpha-sapphire"];
    const rule = classify(id, meta);
    assert.ok(Number.isInteger(rule.turns) && rule.turns >= 1 && rule.turns <= 5, id);
    // Phân biệt hỗ trợ gốc của miniBattleUI với phân loại hồi chiêu mới.
    const legacy = rule.effect === "damage" || ["GROWL", "TAIL_WHIP"].includes(id);
    return {id, ...meta, ...rule, priority: meta.priority ?? null, legacy};
});
assert.equal(new Set(matrix.map(m => m.id)).size, 445);
assert.equal(matrix.length, 445);
assert.equal(matrix.filter(m => m.category === "status").length, 163);
assert.equal(matrix.filter(m => m.category !== "status" && !m.power).length, 27);
assert.equal(matrix.filter(m => m.effect === "damage").length, 255);
assert.equal(matrix.filter(m => m.legacy).length, 257);
if (process.argv.includes("--json")) console.log(JSON.stringify(matrix, null, 2));
else console.log("PASS ORAS 445: 255 power, 27 special, 163 status");
