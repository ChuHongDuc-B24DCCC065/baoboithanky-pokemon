(function (global) {
    "use strict";

    const levelRules = [
        { fromSpeciesId: "001", toSpeciesId: "002", minimumLevel: 16 },
        { fromSpeciesId: "002", toSpeciesId: "003", minimumLevel: 32 },
        { fromSpeciesId: "004", toSpeciesId: "005", minimumLevel: 16 },
        { fromSpeciesId: "005", toSpeciesId: "006", minimumLevel: 36 },
        { fromSpeciesId: "007", toSpeciesId: "008", minimumLevel: 16 },
        { fromSpeciesId: "008", toSpeciesId: "009", minimumLevel: 36 }
    ];
    const stoneRules = [
        { fromSpeciesId: "025", toSpeciesId: "026", requiredItemId: "thunder_stone" },
        { fromSpeciesId: "037", toSpeciesId: "038", requiredItemId: "fire_stone" },
        { fromSpeciesId: "058", toSpeciesId: "059", requiredItemId: "fire_stone" },
        { fromSpeciesId: "133", toSpeciesId: "136", requiredItemId: "fire_stone" },
        { fromSpeciesId: "061", toSpeciesId: "062", requiredItemId: "water_stone" },
        { fromSpeciesId: "090", toSpeciesId: "091", requiredItemId: "water_stone" },
        { fromSpeciesId: "120", toSpeciesId: "121", requiredItemId: "water_stone" },
        { fromSpeciesId: "133", toSpeciesId: "134", requiredItemId: "water_stone" },
        { fromSpeciesId: "044", toSpeciesId: "045", requiredItemId: "leaf_stone" },
        { fromSpeciesId: "070", toSpeciesId: "071", requiredItemId: "leaf_stone" },
        { fromSpeciesId: "102", toSpeciesId: "103", requiredItemId: "leaf_stone" },
        { fromSpeciesId: "030", toSpeciesId: "031", requiredItemId: "moon_stone" },
        { fromSpeciesId: "033", toSpeciesId: "034", requiredItemId: "moon_stone" },
        { fromSpeciesId: "035", toSpeciesId: "036", requiredItemId: "moon_stone" },
        { fromSpeciesId: "039", toSpeciesId: "040", requiredItemId: "moon_stone" }
    ].map((rule) => Object.freeze(rule));
    const levelRulesBySpecies = new Map(levelRules.map((rule) => [rule.fromSpeciesId, Object.freeze(rule)]));
    const previousBySpecies = new Map([...levelRules, ...stoneRules].map((rule) => [rule.toSpeciesId, rule.fromSpeciesId]));
    const previousSpecies = (speciesId) => previousBySpecies.get(speciesId) || null;
    let stones = stoneRules;
    const EvolutionRules = Object.freeze({
        list: () => [...levelRules, ...stoneRules],
        // Chỉ thay điều kiện, giữ nguyên quan hệ tổ tiên dùng để kiểm tra bản lưu.
        applyOverrides(values = {}) {
            for (const rule of levelRules) {
                const minimumLevel = values[rule.toSpeciesId] ?? rule.minimumLevel;
                levelRulesBySpecies.set(rule.fromSpeciesId, Object.freeze({...rule, minimumLevel}));
            }
            stones = stoneRules.map(rule => Object.freeze({...rule,
                requiredItemId: values[rule.toSpeciesId] ?? rule.requiredItemId}));
        },
        forSpecies: (speciesId) => levelRulesBySpecies.get(speciesId) || null,
        forStone: (speciesId, itemId) => stones.find((rule) => rule.fromSpeciesId === speciesId && rule.requiredItemId === itemId) || null,
        previousSpecies,
        ancestorSpecies(speciesId) {
            const ancestors = [];
            for (let previous = previousSpecies(speciesId); previous; previous = previousSpecies(previous)) {
                ancestors.push(previous);
            }
            return ancestors;
        }
    });

    if (typeof module !== "undefined" && module.exports) {
        module.exports = EvolutionRules;
    } else {
        global.PokeEvolutionRules = EvolutionRules;
    }
})(typeof window !== "undefined" ? window : global);
