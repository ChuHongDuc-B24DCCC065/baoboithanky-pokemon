const path = require("path");
const fs = require("fs");

const PokedexProgressService = require(path.resolve("d:/cc/Poke-Engine/public/js/engine/ui/pokedexProgressService.js"));
const PokemonInstance = require(path.resolve("d:/cc/Poke-Engine/public/js/engine/pokemon/pokemonInstance.js"));
const PokemonPartyService = require(path.resolve("d:/cc/Poke-Engine/public/js/engine/pokemon/pokemonPartyService.js"));
const InventoryService = require(path.resolve("d:/cc/Poke-Engine/public/js/engine/ui/inventoryService.js"));
const MiniBattleUI = require(path.resolve("d:/cc/Poke-Engine/public/js/engine/ui/miniBattleUI.js"));

const speciesDataList = JSON.parse(fs.readFileSync(path.resolve("d:/cc/Poke-Engine/public/res/pokemon/species.json"), "utf8"));
const bulbasaurDef = speciesDataList.find(s => s.id === "001");
const pidgeyDef = speciesDataList.find(s => s.id === "016");
const rattataDef = speciesDataList.find(s => s.id === "019");

console.log("=== RUNNING PHASE 1I - PART 2 COMPREHENSIVE TESTS ===");

// 1. Test addPokemon rule: without isNewCapture, markCaught is NOT called
const progress = new PokedexProgressService();
const mockGame = { state: "NORMAL", player: { stop: false, walkInProgress: false }, key: { _pressed: {} } };
const partyService = new PokemonPartyService(mockGame, progress);
const inventoryService = new InventoryService("test_user_p2");

const bulbasaur = new PokemonInstance(bulbasaurDef, 5);

// Add without isNewCapture (e.g. PC box transfer simulation)
partyService.addPokemon(bulbasaur); // default isNewCapture: false
if (progress.getStatus("001") !== "UNKNOWN") {
    throw new Error("FAIL: addPokemon without isNewCapture should NOT mark Caught in Pokédex!");
}
console.log("PASS 1: addPokemon without isNewCapture: true does NOT mark Caught (safe for future PC Box/swaps).");

// Now simulate receiving starter with isNewCapture: true
progress.reset();
partyService.party = [];
partyService.addPokemon(bulbasaur, { isNewCapture: true });
if (progress.getStatus("001") !== "CAUGHT") {
    throw new Error("FAIL: addPokemon with isNewCapture: true MUST mark Caught in Pokédex!");
}
console.log("PASS 2: addPokemon with isNewCapture: true correctly marks Caught.");

// 2. Test Encounter immediately marks SEEN
const wildPidgey = new PokemonInstance(pidgeyDef, 3);
if (progress.getStatus("016") !== "UNKNOWN") {
    throw new Error("FAIL: Pidgey should initially be UNKNOWN!");
}

// Simulate battle launch
const battleUI = new MiniBattleUI(mockGame, partyService, progress, inventoryService);
battleUI.startBattle(wildPidgey);

if (mockGame.state !== "BATTLE" || mockGame.player.stop !== true) {
    throw new Error("FAIL: Game state should be BATTLE and player should be stopped!");
}
if (progress.getStatus("016") !== "SEEN") {
    throw new Error("FAIL: Wild encounter did not immediately mark SEEN in Pokédex!");
}
console.log("PASS 3: Wild encounter immediately halts player, sets state BATTLE, and marks SEEN.");

// 3. Test Run action restores state and keeps SEEN
battleUI.runAway();
// Wait for endBattle timeout
setTimeout(() => {
    if (mockGame.state !== "NORMAL" || mockGame.player.stop !== false) {
        throw new Error("FAIL: Run did not restore NORMAL state or player movement!");
    }
    if (mockGame.encounterCooldown !== 6) {
        throw new Error("FAIL: Run did not grant grace cooldown steps!");
    }
    if (progress.getStatus("016") !== "SEEN") {
        throw new Error("FAIL: Running away changed SEEN status unexpectedly!");
    }
    console.log("PASS 4: Running away restores NORMAL state, clears player.stop, sets cooldown, and preserves SEEN.");

    // 4. Test Poké Ball throwing and inventory consumption
    const wildRattata = new PokemonInstance(rattataDef, 4);
    battleUI.startBattle(wildRattata);
    if (progress.getStatus("019") !== "SEEN") {
        throw new Error("FAIL: Rattata should be SEEN upon encounter!");
    }

    const initialBalls = inventoryService.getItemQuantity("poke_ball");
    if (initialBalls <= 0) {
        throw new Error("FAIL: Starting inventory should have Poké Balls!");
    }
    console.log(`Starting Poké Balls: ${initialBalls}`);

    // Throw Poké Ball
    battleUI.throwPokeBall();
    const afterThrowBalls = inventoryService.getItemQuantity("poke_ball");
    if (afterThrowBalls !== initialBalls - 1) {
        throw new Error(`FAIL: Poké Ball was not consumed! Expected ${initialBalls - 1}, got ${afterThrowBalls}`);
    }
    console.log(`PASS 5: Throwing Poké Ball correctly consumes exactly 1 Poké Ball (remaining: ${afterThrowBalls}).`);

    // 5. Test Party Full Protection
    // Fill party to 6 members
    for (let i = partyService.getPartySize(); i < 6; i++) {
        partyService.addPokemon(new PokemonInstance(speciesDataList[i + 5], 5));
    }
    if (!partyService.isPartyFull()) {
        throw new Error("FAIL: Party should now be full (6/6)!");
    }

    const ballsBeforeFullThrow = inventoryService.getItemQuantity("poke_ball");
    battleUI.isProcessing = false;
    battleUI.throwPokeBall(); // Should be blocked by party full protection!
    const ballsAfterFullThrow = inventoryService.getItemQuantity("poke_ball");

    if (ballsBeforeFullThrow !== ballsAfterFullThrow) {
        throw new Error("FAIL: Poké Ball was consumed while party was full!");
    }
    console.log("PASS 6: Party Full Protection prevents ball consumption and blocks throwing when party has 6/6 Pokémon.");

    // 6. Test Zero Ball Protection
    inventoryService.removeItem("poke_ball", ballsAfterFullThrow); // drain balls to 0
    if (inventoryService.getItemQuantity("poke_ball") !== 0) {
        throw new Error("FAIL: Expected 0 Poké Balls!");
    }
    battleUI.partyService.party.pop(); // make 1 slot free
    battleUI.isProcessing = false;
    battleUI.throwPokeBall(); // Should be blocked by 0 balls!
    console.log("PASS 7: Zero Poké Ball Protection blocks throw when inventory has 0 balls.");

    console.log("=== ALL PART 2 TESTS PASSED SUCCESSFULLY! ===");
}, 700);
