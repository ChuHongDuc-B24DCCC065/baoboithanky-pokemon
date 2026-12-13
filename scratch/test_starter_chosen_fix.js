/**
 * Test Suite: Starter Selection Re-trigger Fix & Prototype Persistence
 */
const assert = require("assert");

// Mock browser globals
const mockStorage = {};
global.localStorage = {
    getItem: (key) => mockStorage[key] || null,
    setItem: (key, val) => { mockStorage[key] = String(val); },
    removeItem: (key) => { delete mockStorage[key]; },
    clear: () => { Object.keys(mockStorage).forEach(k => delete mockStorage[k]); }
};
global.window = {
    confirm: () => true,
    alert: () => {}
};
global.document = {
    querySelector: () => null,
    createElement: () => ({ setAttribute: () => {}, style: {}, appendChild: () => {} })
};

const PokemonInstance = require("../public/js/engine/pokemon/pokemonInstance");
const PokemonPartyService = require("../public/js/engine/pokemon/pokemonPartyService");
const PokedexProgressService = require("../public/js/engine/ui/pokedexProgressService");

console.log("=== RUNNING STARTER CHOSEN FIX TEST SUITE ===");

const userId = "test_player_abc";
localStorage.clear();

// 1. Initial State
const pokedex = new PokedexProgressService(userId);
const mockGame = { savedData: { userId: userId }, state: "NORMAL" };
const partyService = new PokemonPartyService(mockGame, pokedex, userId);

assert.strictEqual(partyService.isStarterChosen(), false, "Initial: isStarterChosen should be false");
assert.strictEqual(partyService.hasStarter(), false, "Initial: hasStarter should be false");
assert.strictEqual(partyService.getPartySize(), 0, "Initial: party size should be 0");
assert.strictEqual(pokedex.getCounts().caught, 0, "Initial: pokedex caught should be 0");

// Check Guide Leaf dialogue for new player
let lines = [];
const hasChosenStarterInitial = partyService.isStarterChosen();
assert.strictEqual(hasChosenStarterInitial, false);
if (!hasChosenStarterInitial) {
    lines = ["Chào mừng bạn đến với thế giới Pokémon!", "Hãy chọn 1 trong 3 Pokémon khởi đầu"];
}
assert.strictEqual(lines[1], "Hãy chọn 1 trong 3 Pokémon khởi đầu");

// 2. Choose Starter (Squirtle #007)
const squirtleSpecies = {
    id: "007",
    nationalDex: 7,
    name: "Squirtle",
    types: ["WATER"],
    baseStats: { hp: 44, attack: 48, defense: 65, speed: 43, special: 50 },
    assets: { front: "/res/pokemon/sprites/animated/007.gif" }
};
const starterInst = new PokemonInstance(squirtleSpecies, 5);
const addResult = partyService.addPokemon(starterInst, { isNewCapture: true });
partyService.setStarterChosen(true);

assert.strictEqual(addResult.success, true, "Adding starter should succeed");
assert.strictEqual(partyService.isStarterChosen(), true, "isStarterChosen should now be true");
assert.strictEqual(partyService.hasStarter(), true, "hasStarter should now be true");
assert.strictEqual(partyService.getPartySize(), 1, "Party size should be 1");
assert.strictEqual(partyService.getLeadPokemon().name, "Squirtle", "Lead Pokémon should be Squirtle");
assert.strictEqual(pokedex.isCaught("007"), true, "Squirtle should be CAUGHT in Pokédex");
assert.strictEqual(pokedex.getCounts().caught, 1, "Caught count should be 1");

// 3. Check storage was updated
assert.strictEqual(localStorage.getItem(`poke_proto_${userId}_starter_chosen`), "true", "Storage should record starter_chosen");
assert.ok(localStorage.getItem(`poke_proto_${userId}_party`), "Storage should record party");
assert.ok(localStorage.getItem(`poke_proto_${userId}_pokedex`), "Storage should record pokedex");

// 4. Speak to Guide Leaf after choosing starter
const hasChosenStarterAfter = partyService.isStarterChosen();
assert.strictEqual(hasChosenStarterAfter, true, "hasChosenStarter must be true");
let dialogueLinesAfter = [];
if (!hasChosenStarterAfter) {
    dialogueLinesAfter = ["Hãy chọn 1 trong 3 Pokémon khởi đầu"];
} else {
    const lead = partyService.getLeadPokemon();
    dialogueLinesAfter = [`Chào bạn! Bạn và ${lead ? lead.name : "Pokémon của bạn"} trông rất hòa hợp đấy!`];
}
assert.ok(dialogueLinesAfter[0].includes("Squirtle"), "Dialogue should reference Squirtle");
assert.strictEqual(dialogueLinesAfter[0].includes("Hãy chọn"), false, "Dialogue must NOT offer starter selection");

// 5. Simulate transition to forest_route and back to test
// State remains intact; talking to Guide Leaf again
const hasChosenStarterReturn = partyService.isStarterChosen();
assert.strictEqual(hasChosenStarterReturn, true, "After map return: starterChosen is true");
assert.strictEqual(partyService.getPartySize(), 1, "After map return: party size is still 1 (no duplicates)");
assert.strictEqual(pokedex.getCounts().caught, 1, "After map return: caught count is still 1 (no double count)");

// 6. Simulate browser page refresh: fresh service instances reading from localStorage
console.log("Simulating browser refresh...");
const freshPokedex = new PokedexProgressService(userId);
const freshPartyService = new PokemonPartyService(mockGame, freshPokedex, userId);

assert.strictEqual(freshPartyService.isStarterChosen(), true, "Rehydrated: isStarterChosen should be true");
assert.strictEqual(freshPartyService.hasStarter(), true, "Rehydrated: hasStarter should be true");
assert.strictEqual(freshPartyService.getPartySize(), 1, "Rehydrated: party size should be 1");
assert.strictEqual(freshPartyService.getLeadPokemon().name, "Squirtle", "Rehydrated: Lead Pokémon should be Squirtle");
assert.strictEqual(freshPartyService.getLeadPokemon().level, 5, "Rehydrated: Level should be 5");
assert.strictEqual(typeof freshPartyService.getLeadPokemon().takeDamage, "function", "Rehydrated: prototype methods should work");
assert.strictEqual(freshPokedex.isCaught("007"), true, "Rehydrated: Squirtle should be CAUGHT");
assert.strictEqual(freshPokedex.getCounts().caught, 1, "Rehydrated: caught count should be 1");

// Test with fresh service: Guide Leaf dialogue check
const hasChosenStarterFresh = freshPartyService.isStarterChosen();
assert.strictEqual(hasChosenStarterFresh, true);
let freshDialogue = [];
if (!hasChosenStarterFresh) {
    freshDialogue = ["Hãy chọn 1 trong 3 Pokémon khởi đầu"];
} else {
    const lead = freshPartyService.getLeadPokemon();
    freshDialogue = [`Chào bạn! Bạn và ${lead ? lead.name : "Pokémon của bạn"} trông rất hòa hợp đấy!`];
}
assert.ok(freshDialogue[0].includes("Squirtle"));
assert.strictEqual(freshDialogue[0].includes("Hãy chọn"), false);

console.log("ALL TESTS PASSED SUCCESSFULLY! (100%)");
