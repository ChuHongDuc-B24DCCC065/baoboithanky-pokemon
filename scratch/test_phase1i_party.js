const path = require("path");
const fs = require("fs");

// Load modules using absolute paths
const PokedexProgressService = require(path.resolve("d:/cc/Poke-Engine/public/js/engine/ui/pokedexProgressService.js"));
const PokemonInstance = require(path.resolve("d:/cc/Poke-Engine/public/js/engine/pokemon/pokemonInstance.js"));
const PokemonPartyService = require(path.resolve("d:/cc/Poke-Engine/public/js/engine/pokemon/pokemonPartyService.js"));

const speciesDataList = JSON.parse(fs.readFileSync(path.resolve("d:/cc/Poke-Engine/public/res/pokemon/species.json"), "utf8"));
const bulbasaurDef = speciesDataList.find(s => s.id === "001");
const charmanderDef = speciesDataList.find(s => s.id === "004");
const squirtleDef = speciesDataList.find(s => s.id === "007");

console.log("=== PHASE 1I: REAL POKÉMON GAMEPLAY FOUNDATION TEST ===");

// 1. Test PokedexProgressService starts with 0 mock data
const progress = new PokedexProgressService();
const initialCounts = progress.getCounts(50);
console.log("1. Initial Progress Counts:", initialCounts);
if (initialCounts.seen !== 0 || initialCounts.caught !== 0) {
    throw new Error(`FAIL: Expected 0 seen, 0 caught. Got seen=${initialCounts.seen}, caught=${initialCounts.caught}`);
}
for (let i = 1; i <= 50; i++) {
    const id = String(i).padStart(3, "0");
    if (progress.getStatus(id) !== "UNKNOWN") {
        throw new Error(`FAIL: Pokémon #${id} is not UNKNOWN at start!`);
    }
}
console.log("PASS: Fresh Pokédex starts 100% UNKNOWN (0 seen, 0 caught, 0 mock data).");

// 2. Test PokemonInstance creation and stat calculations
const bulbasaur = new PokemonInstance(bulbasaurDef, 5);
console.log("2. Created Bulbasaur Instance:", {
    instanceId: bulbasaur.instanceId,
    name: bulbasaur.name,
    level: bulbasaur.level,
    types: bulbasaur.types,
    maxHp: bulbasaur.maxHp,
    currentHp: bulbasaur.currentHp,
    stats: bulbasaur.stats,
    sprite: bulbasaur.sprite
});
if (bulbasaur.maxHp <= 0 || bulbasaur.currentHp !== bulbasaur.maxHp) {
    throw new Error("FAIL: Invalid HP calculation on Bulbasaur instance.");
}
if (bulbasaur.sprite !== "/res/pokemon/sprites/animated/001.gif") {
    throw new Error("FAIL: Unexpected sprite path on Bulbasaur instance.");
}
console.log("PASS: Bulbasaur instance created with correct HP, stats, and animated sprite.");

// 3. Test PokemonPartyService without starter
const mockGame = { state: "NORMAL" };
const partyService = new PokemonPartyService(mockGame, progress);
if (partyService.hasStarter() !== false || partyService.getPartySize() !== 0) {
    throw new Error("FAIL: Fresh party service should not have starter.");
}
console.log("PASS: Fresh Party Service starts empty (0/6, hasStarter: false).");

// 4. Test selecting starter and synchronizing with Pokédex
const addResult = partyService.addPokemon(bulbasaur, { isNewCapture: true });
if (!addResult.success || addResult.index !== 0) {
    throw new Error("FAIL: Failed to add Bulbasaur to party.");
}
if (!partyService.hasStarter()) {
    throw new Error("FAIL: Party should now have a starter.");
}
if (partyService.getLeadPokemon() !== bulbasaur) {
    throw new Error("FAIL: Lead Pokémon is not Bulbasaur.");
}

// Check Pokédex sync
if (progress.getStatus("001") !== "CAUGHT") {
    throw new Error("FAIL: Bulbasaur #001 was not marked CAUGHT in Pokédex!");
}
if (progress.getStatus("004") !== "UNKNOWN" || progress.getStatus("007") !== "UNKNOWN") {
    throw new Error("FAIL: Other starters should remain UNKNOWN!");
}
const updatedCounts = progress.getCounts(50);
if (updatedCounts.caught !== 1 || updatedCounts.seen !== 1) {
    throw new Error(`FAIL: Expected 1 seen, 1 caught. Got ${JSON.stringify(updatedCounts)}`);
}
console.log("PASS: Adding starter marks CAUGHT in Pokédex, while others remain UNKNOWN.");

// 5. Test party cap (max 6)
for (let i = 2; i <= 6; i++) {
    const dummyInstance = new PokemonInstance(speciesDataList[i - 1], 5);
    const res = partyService.addPokemon(dummyInstance);
    if (!res.success) throw new Error(`FAIL: Failed to add member #${i}`);
}
if (!partyService.isPartyFull()) {
    throw new Error("FAIL: Party should be full at 6 members.");
}
const extraInstance = new PokemonInstance(speciesDataList[10], 5);
const extraResult = partyService.addPokemon(extraInstance);
if (extraResult.success !== false || extraResult.reason !== "PARTY_FULL") {
    throw new Error("FAIL: 7th Pokémon was not rejected by party limit.");
}
console.log("PASS: Party limit strictly capped at 6 members.");

console.log("=== ALL TESTS PASSED SUCCESSFULLY! ===");
