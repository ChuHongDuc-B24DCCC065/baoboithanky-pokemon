(function (global) {
    "use strict";

    // Other species use the base rate. These values are independent of encounter frequency.
    const speciesFactors = new Map([
        ["001", 0.75], // Bulbasaur
        ["004", 0.75], // Charmander
        ["007", 0.75], // Squirtle
        ["043", 0.85], // Oddish
        ["151", 0.75]  // Mew
    ]);
    const ballFactors = new Map([
        ["poke_ball", 1],
        ["great_ball", 1.25],
        ["ultra_ball", 1.5]
    ]);

    function getCaptureChance(pokemon, ballId) {
        const ballFactor = ballFactors.get(ballId);
        if (!ballFactor || !Number.isFinite(pokemon?.currentHp) || pokemon.currentHp <= 0 ||
            !Number.isFinite(pokemon.maxHp) || pokemon.maxHp <= 0) return null;

        if(pokemon.shared?.tier>=2)return pokemon.shared.rates[Array.from(ballFactors.keys()).indexOf(ballId)]/10000;
        const hpRatio = Math.min(1, pokemon.currentHp / pokemon.maxHp);
        const baseChance = 0.15 + (1 - hpRatio) * 0.70;
        const speciesFactor = speciesFactors.get(pokemon.speciesId) ?? 1;
        return Math.min(0.95, Math.max(0.01, baseChance * speciesFactor * ballFactor));
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = getCaptureChance;
    } else {
        global.PokeCaptureChance = getCaptureChance;
    }
})(typeof window !== "undefined" ? window : global);
