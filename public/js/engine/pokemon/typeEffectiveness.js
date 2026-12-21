(function (global) {
    "use strict";

    // ORAS (Generation VI). Each row is an attacking type; omitted matchups are neutral.
    const chart = {
        NORMAL:   { ROCK: 0.5, STEEL: 0.5, GHOST: 0 },
        FIRE:     { GRASS: 2, ICE: 2, BUG: 2, STEEL: 2, FIRE: 0.5, WATER: 0.5, ROCK: 0.5, DRAGON: 0.5 },
        WATER:    { FIRE: 2, GROUND: 2, ROCK: 2, WATER: 0.5, GRASS: 0.5, DRAGON: 0.5 },
        ELECTRIC: { WATER: 2, FLYING: 2, ELECTRIC: 0.5, GRASS: 0.5, DRAGON: 0.5, GROUND: 0 },
        GRASS:    { WATER: 2, GROUND: 2, ROCK: 2, FIRE: 0.5, GRASS: 0.5, POISON: 0.5, FLYING: 0.5, BUG: 0.5, DRAGON: 0.5, STEEL: 0.5 },
        ICE:      { GRASS: 2, GROUND: 2, FLYING: 2, DRAGON: 2, FIRE: 0.5, WATER: 0.5, ICE: 0.5, STEEL: 0.5 },
        FIGHTING: { NORMAL: 2, ICE: 2, ROCK: 2, DARK: 2, STEEL: 2, POISON: 0.5, FLYING: 0.5, PSYCHIC: 0.5, BUG: 0.5, FAIRY: 0.5, GHOST: 0 },
        POISON:   { GRASS: 2, FAIRY: 2, POISON: 0.5, GROUND: 0.5, ROCK: 0.5, GHOST: 0.5, STEEL: 0 },
        GROUND:   { FIRE: 2, ELECTRIC: 2, POISON: 2, ROCK: 2, STEEL: 2, GRASS: 0.5, BUG: 0.5, FLYING: 0 },
        FLYING:   { GRASS: 2, FIGHTING: 2, BUG: 2, ELECTRIC: 0.5, ROCK: 0.5, STEEL: 0.5 },
        PSYCHIC:  { FIGHTING: 2, POISON: 2, PSYCHIC: 0.5, STEEL: 0.5, DARK: 0 },
        BUG:      { GRASS: 2, PSYCHIC: 2, DARK: 2, FIRE: 0.5, FIGHTING: 0.5, POISON: 0.5, FLYING: 0.5, GHOST: 0.5, STEEL: 0.5, FAIRY: 0.5 },
        ROCK:     { FIRE: 2, ICE: 2, FLYING: 2, BUG: 2, FIGHTING: 0.5, GROUND: 0.5, STEEL: 0.5 },
        GHOST:    { PSYCHIC: 2, GHOST: 2, DARK: 0.5, NORMAL: 0 },
        DRAGON:   { DRAGON: 2, STEEL: 0.5, FAIRY: 0 },
        DARK:     { PSYCHIC: 2, GHOST: 2, FIGHTING: 0.5, DARK: 0.5, FAIRY: 0.5 },
        STEEL:    { ICE: 2, ROCK: 2, FAIRY: 2, FIRE: 0.5, WATER: 0.5, ELECTRIC: 0.5, STEEL: 0.5 },
        FAIRY:    { FIGHTING: 2, DRAGON: 2, DARK: 2, FIRE: 0.5, POISON: 0.5, STEEL: 0.5 }
    };

    function normalizeType(type) {
        return typeof type === "string" ? type.trim().toUpperCase() : "";
    }

    function getTypeEffectiveness(moveType, defenderTypes) {
        const row = chart[normalizeType(moveType)];
        if (!row || !Array.isArray(defenderTypes)) return 1;

        let multiplier = 1;
        const distinctTypes = new Set(defenderTypes.map(normalizeType));
        for (const type of distinctTypes) {
            multiplier *= row[type] ?? 1;
        }
        return multiplier;
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = getTypeEffectiveness;
    } else {
        global.PokeTypeEffectiveness = getTypeEffectiveness;
    }
})(typeof window !== "undefined" ? window : global);
