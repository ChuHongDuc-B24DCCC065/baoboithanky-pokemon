const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
let clockNow = 1_000_000;
let intervalSequence = 0;
const activeIntervals = new Map();
const storage = new Map();
let storageWrites = 0;

class FakeDate extends Date {
    static now() {
        return clockNow;
    }
}

const localStorage = {
    getItem(key) {
        return storage.has(key) ? storage.get(key) : null;
    },
    setItem(key, value) {
        storageWrites++;
        storage.set(key, value);
    }
};

const setIntervalFake = function (callback, delay) {
    const id = ++intervalSequence;
    activeIntervals.set(id, { callback: callback, delay: delay });
    return id;
};

const clearIntervalFake = function (id) {
    activeIntervals.delete(id);
};

const loadModule = function (relativePath, additions) {
    const module = { exports: {} };
    const context = Object.assign({
        module: module,
        exports: module.exports,
        global: {},
        Date: FakeDate,
        Math: Math,
        Object: Object,
        Array: Array,
        Number: Number,
        String: String,
        JSON: JSON,
        console: console,
        localStorage: localStorage,
        setInterval: setIntervalFake,
        clearInterval: clearIntervalFake,
        setTimeout: function () { return 1; },
        clearTimeout: function () {}
    }, additions || {});
    vm.runInNewContext(fs.readFileSync(path.join(root, relativePath), "utf8"), context, {
        filename: relativePath
    });
    return module.exports;
};

const PokemonInstance = loadModule("public/js/engine/pokemon/pokemonInstance.js");
const PartyService = loadModule("public/js/engine/pokemon/pokemonPartyService.js", {
    PokePokemonInstance: PokemonInstance
});
const speciesCatalog = JSON.parse(fs.readFileSync(path.join(root, "public/res/pokemon/species.json"), "utf8"));
const bulbasaur = speciesCatalog.find(function (species) { return species.id === "001"; });
assert.ok(bulbasaur, "real species data is available");

for (const level of [1, 2, 3]) {
    const pokemon = new PokemonInstance(bulbasaur, level);
    const multiplier = Math.pow(1.2, level - 1);
    for (const stat of ["attack", "defense", "speed", "special"]) {
        assert.equal(pokemon.stats[stat], Math.floor(bulbasaur.baseStats[stat] * multiplier), `${stat} at level ${level}`);
    }
    assert.equal(pokemon.maxHp, Math.floor(bulbasaur.baseStats.hp * multiplier), `Max HP at level ${level}`);
}

const levelingPokemon = new PokemonInstance(bulbasaur, 1);
levelingPokemon.currentHp = 10;
levelingPokemon.gainExp(50);
assert.equal(levelingPokemon.level, 2, "EXP levels the Pokémon");
assert.equal(levelingPokemon.stats.attack, Math.floor(bulbasaur.baseStats.attack * 1.2), "Attack updates on level-up");
assert.equal(levelingPokemon.stats.defense, Math.floor(bulbasaur.baseStats.defense * 1.2), "Defense updates on level-up");
assert.equal(levelingPokemon.stats.speed, Math.floor(bulbasaur.baseStats.speed * 1.2), "Speed updates on level-up");
assert.equal(levelingPokemon.currentHp, 10, "level-up does not refill current HP");
const savedPokemon = levelingPokemon.toJSON();
savedPokemon.stats.attack = 999999;
savedPokemon.maxHp = 999999;
const restoredPokemon = PokemonInstance.fromJSON(savedPokemon);
assert.equal(restoredPokemon.stats.attack, Math.floor(bulbasaur.baseStats.attack * 1.2), "restore recomputes Attack from base stats");
assert.equal(restoredPokemon.maxHp, Math.floor(bulbasaur.baseStats.hp * 1.2), "restore recomputes Max HP from base stats");
assert.equal(restoredPokemon.currentHp, 10, "restore preserves current HP");
assert.equal(PokemonInstance.fromJSON(restoredPokemon.toJSON()).stats.attack, restoredPokemon.stats.attack, "repeated loads do not compound stats");

const game = { state: "NORMAL" };
const partyService = new PartyService(game, null, "test-user");
assert.equal(activeIntervals.size, 1, "Party service starts one timer");
partyService.startPassiveRecovery();
assert.equal(activeIntervals.size, 1, "starting recovery again does not add another timer");

const living = new PokemonInstance(bulbasaur, 1);
living.maxHp = 100;
living.currentHp = 50;
living.exp = 17;
partyService.party.push(living);
partyService._lastPassiveRecoveryAt = clockNow;
partyService.processPassiveRecovery(clockNow + 1000);
assert.equal(living.currentHp, 51, "living Pokémon recovers 1% Max HP per second");
living.currentHp = 99;
partyService._lastPassiveRecoveryAt = clockNow + 1000;
partyService.processPassiveRecovery(clockNow + 2000);
assert.equal(living.currentHp, 100, "recovery does not exceed Max HP");
const writesAtFullHp = storageWrites;
partyService.processPassiveRecovery(clockNow + 3000);
assert.equal(storageWrites, writesAtFullHp, "full HP does not write storage unnecessarily");

living.currentHp = 0;
living.faintedAt = null;
game.state = "BATTLE";
partyService._lastPassiveRecoveryAt = clockNow + 3000;
partyService.processPassiveRecovery(clockNow + 4000);
assert.equal(living.faintedAt, null, "faint time is not recorded during battle");
assert.equal(living.currentHp, 0, "fainted Pokémon is not revived during battle");

game.state = "NORMAL";
const faintedAt = clockNow + 4000;
partyService.onBattleEnd(faintedAt);
assert.equal(living.faintedAt, faintedAt, "faint time starts after battle ends");
const serializedParty = JSON.parse(storage.get(partyService.storagePrefix + "party"));
assert.equal(serializedParty[0].faintedAt, faintedAt, "faint timestamp is persisted");

partyService.destroy();
assert.equal(activeIntervals.size, 0, "destroy clears the Party timer");
clockNow = faintedAt + 119999;
const beforeDeadline = new PartyService(game, null, "test-user");
assert.equal(beforeDeadline.party[0].currentHp, 0, "reload before 120 seconds keeps the Pokémon fainted");
assert.equal(beforeDeadline.party[0].speciesId, "001", "Party reload preserves species");
assert.equal(beforeDeadline.party[0].faintedAt, faintedAt, "Party reload preserves faint time");
assert.equal(beforeDeadline.party[0].instanceId, living.instanceId, "Party reload preserves instance ID");
assert.equal(beforeDeadline.party[0].exp, 17, "Party reload preserves EXP");
assert.equal(beforeDeadline.party[0].level, 1, "Party reload preserves level");
beforeDeadline.destroy();

clockNow = faintedAt + PartyService.REVIVE_DELAY_MS;
const atDeadline = new PartyService(game, null, "test-user");
assert.equal(atDeadline.party[0].currentHp, 1, "reload at 120 seconds revives immediately with 1% HP");
assert.equal(atDeadline.party[0].faintedAt, null, "revive clears faint timestamp");
atDeadline.processPassiveRecovery(clockNow + 1000);
assert.equal(atDeadline.party[0].currentHp, 2, "passive recovery resumes after revive");
atDeadline.processPassiveRecovery(clockNow + 1000);
assert.equal(atDeadline.party[0].currentHp, 2, "a repeated service call does not revive or heal twice at one timestamp");
game.state = "BATTLE";
atDeadline.processPassiveRecovery(clockNow + 2000);
assert.equal(atDeadline.party[0].currentHp, 2, "Battle state blocks passive recovery");
game.state = "NORMAL";
const writesBeforeUnchangedBattleEnd = storageWrites;
atDeadline.onBattleEnd(clockNow + 2000);
assert.equal(storageWrites, writesBeforeUnchangedBattleEnd, "unchanged Party state is not written again after battle");
atDeadline.destroy();

const battleSource = "public/js/engine/ui/miniBattleUI.js";
const loadBattle = function (randomValue) {
    const controlledMath = Object.create(Math);
    controlledMath.random = function () { return randomValue; };
    return loadModule(battleSource, { Math: controlledMath });
};
const makeBattle = function (Battle, player, wild) {
    const battle = Object.create(Battle.prototype);
    Object.assign(battle, {
        isProcessing: false,
        wildPokemon: wild,
        game: { state: "BATTLE" },
        _participantPokemon: player,
        _activeBattleId: 1,
        render: function () {},
        logMessage: function (message) { this.message = message; },
        finishWithResult: function (result) { this.result = result; }
    });
    return battle;
};
const makeCombatant = function (name, speed, attack, defense, hp) {
    return {
        name: name,
        stats: { speed: speed, attack: attack, defense: defense },
        currentHp: hp,
        takeDamage: function (damage) { this.currentHp = Math.max(0, this.currentHp - damage); }
    };
};

let player = makeCombatant("Player", 20, 20, 10, 100);
let wild = makeCombatant("Wild", 10, 5, 10, 10);
let battle = makeBattle(loadBattle(0.1), player, wild);
battle.attack();
assert.equal(wild.currentHp, 0, "faster Player attacks first and defeats the wild Pokémon");
assert.equal(player.currentHp, 100, "defeated wild Pokémon does not retaliate");
assert.equal(battle.result, "WIN", "faster Player strike resolves WIN");

player = makeCombatant("Player", 5, 20, 10, 1);
wild = makeCombatant("Wild", 10, 5, 10, 100);
battle = makeBattle(loadBattle(0.1), player, wild);
battle.attack();
assert.equal(player.currentHp, 0, "faster wild Pokémon attacks first");
assert.equal(wild.currentHp, 100, "slower Player does not retaliate after fainting");
assert.equal(battle.result, "LOSE", "faster wild strike resolves LOSE");

const tiedBattleMessage = function (randomValue) {
    const playerPokemon = makeCombatant("Player", 10, 10, 10, 100);
    const wildPokemon = makeCombatant("Wild", 10, 10, 10, 100);
    const tiedBattle = makeBattle(loadBattle(randomValue), playerPokemon, wildPokemon);
    tiedBattle.attack();
    return tiedBattle.message;
};
assert.match(tiedBattleMessage(0.1), /Player đánh trước/, "speed tie can select Player");
assert.match(tiedBattleMessage(0.9), /Wild đánh trước/, "speed tie can select wild Pokémon");

const postBattleGame = { state: "BATTLE", player: { stop: true, walkInProgress: false }, key: { _pressed: {} } };
let partyFinalizedAfterBattle = false;
const postBattle = makeBattle(loadBattle(0.1), makeCombatant("Player", 1, 1, 1, 0), makeCombatant("Wild", 1, 1, 1, 10));
Object.assign(postBattle, {
    game: postBattleGame,
    _battleResolved: false,
    pendingResult: "LOSE",
    _keyListener: null,
    _throwTimer: null,
    _runTimer: null,
    _turnTimer: null,
    containerEl: null,
    partyService: {
        onBattleEnd() { partyFinalizedAfterBattle = postBattleGame.state === "NORMAL"; }
    }
});
assert.equal(postBattle.endBattle("LOSE", 1), true, "battle completes before recovery handling");
assert.equal(partyFinalizedAfterBattle, true, "Party records faint only after game returns to NORMAL");

const PokemonUI = loadModule("public/js/engine/ui/pokemonUI.js");
const listeners = [];
const uiPartyService = {
    onChange(callback) { listeners.push(callback); },
    offChange(callback) { const index = listeners.indexOf(callback); if (index !== -1) listeners.splice(index, 1); }
};
let modalRefreshes = 0;
const modalManager = {
    activeModal: "pokemon",
    registerModal() {},
    showModalContent() { modalRefreshes++; }
};
const pokemonUI = new PokemonUI({ pokemonPartyService: uiPartyService }, modalManager);
pokemonUI.init();
assert.equal(listeners.length, 1, "Party UI does not register duplicate listeners");
listeners[0]();
assert.equal(modalRefreshes, 1, "open Party modal refreshes on Party change");
modalManager.activeModal = "character";
listeners[0]();
assert.equal(modalRefreshes, 1, "closed Party modal is not refreshed");
pokemonUI.destroy();
assert.equal(listeners.length, 0, "Party UI cleanup removes its listener");

console.log("PASS: Speed turn order, passive HP regeneration, faint/revive timing, serialization, UI listener, and timer lifecycle");
