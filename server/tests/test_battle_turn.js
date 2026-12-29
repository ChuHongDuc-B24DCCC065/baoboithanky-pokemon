"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const MiniBattleUI = require("../../public/js/engine/ui/miniBattleUI");
const PokemonInstance = require("../../public/js/engine/pokemon/pokemonInstance");
const getTypeEffectiveness = require("../../public/js/engine/pokemon/typeEffectiveness");
const ItemCatalog = require("../../public/js/engine/ui/itemCatalog");

const oras = "omega-ruby-alpha-sapphire";
const catalog = {
    moves: [
        ["STRIKE", "physical", 40, null],
        ["BEAM", "special", 40, null],
        ["HALF", "physical", 40, 50],
        ["NEVER", "physical", 40, 0],
        ["ALWAYS", "physical", 40, 100],
        ["POSE", "status", null, null],
        ["GROWL", "status", null, 100, "NORMAL", 40],
        ["TAIL_WHIP", "status", null, 100, "NORMAL", 30],
        ["FLAME", "physical", 40, null, "FIRE"],
        ["FLARE", "special", 40, null, "FIRE"],
        ["EMBER", "special", 1, null, "FIRE"]
    ].map(([id, category, power, accuracy, type = "NORMAL", pp = 10]) => ({
        id,
        name: id,
        versionGroups: { [oras]: { category, power, accuracy, type, pp } }
    }))
};

function member(name, { hp = 100, speed = 20, types = ["WATER"], moves = [["STRIKE", 3]] } = {}) {
    const instance = new PokemonInstance({ id: "001", name, types }, 50);
    instance.maxHp = 100;
    instance.currentHp = hp;
    instance.stats = { speed, attack: 60, defense: 40, specialAttack: 30, specialDefense: 60 };
    instance.moves = moves.map(([moveId, currentPp]) => ({ moveId, currentPp }));
    return instance;
}

function battleFixture(player, wild, inventory) {
    const game = { moveCatalog: catalog, state: "NORMAL", player: {} };
    const battle = new MiniBattleUI(game, { getLeadPokemon: () => player, isPartyFull: () => false }, null, inventory);
    const hits = [];
    const results = [];
    for (const pokemon of [player, wild]) {
        pokemon.takeDamage = function (damage) {
            hits.push([this.name, damage]);
            return PokemonInstance.prototype.takeDamage.call(this, damage);
        };
    }
    // Keep turn resolution real while observing the boundary before async reward/persistence.
    battle.finishWithResult = (result) => { results.push(result); };
    assert.equal(battle.startBattle(wild), true);
    return { battle, hits, results };
}

function controlledTurn(rolls, run) {
    const original = { random: Math.random, setTimeout: global.setTimeout,
        clearTimeout: global.clearTimeout, error: console.error };
    const timers = new Map();
    const errors = [];
    let draws = 0;
    let timerId = 0;
    try {
        Math.random = () => {
            const value = rolls[draws++];
            if (value === undefined) throw Error("Unexpected RNG draw in battle");
            return value;
        };
        global.setTimeout = (callback, delay) => {
            timers.set(++timerId, { callback, delay });
            return timerId;
        };
        global.clearTimeout = (id) => { timers.delete(id); };
        console.error = (...args) => { errors.push(args); };
        run(timers);
        assert.deepEqual(errors, [], "A fixture must not pass because useMove caught a turn error");
        assert.equal(draws, rolls.length, "Expected exactly the supplied RNG draws");
    } finally {
        Math.random = original.random;
        global.setTimeout = original.setTimeout;
        global.clearTimeout = original.clearTimeout;
        console.error = original.error;
    }
}

function assertOrder(playerSpeed, wildSpeed, tieRoll, targets) {
    const player = member("Player", { speed: playerSpeed });
    const wild = member("Wild", { speed: wildSpeed });
    const { battle, hits, results } = battleFixture(player, wild);
    const rolls = tieRoll === undefined ? [0, 0, 0] : [tieRoll, 0, 0, 0];
    controlledTurn(rolls, (timers) => {
        battle.useMove("STRIKE");
        assert.deepEqual(hits, targets.map((target) => [target, 24]));
        assert.deepEqual(results, []);
        assert.deepEqual([player.currentHp, wild.currentHp], [76, 76]);
        assert.deepEqual([player.moves[0].currentPp, wild.moves[0].currentPp], [2, 2]);
        assert.equal(battle.isProcessing, true);
        const unlock = timers.get(battle._turnTimer);
        assert.equal(unlock.delay, 325);

        battle.useMove("STRIKE");
        assert.deepEqual(hits, targets.map((target) => [target, 24]), "The locked turn ignores a second input");
        assert.deepEqual([player.moves[0].currentPp, wild.moves[0].currentPp], [2, 2]);
        assert.equal(timers.size, 1);
        assert.equal(timers.get(battle._turnTimer), unlock);
        unlock.callback();
        assert.equal(battle.isProcessing, false);
    });
}

function assertKnockout(playerFirst) {
    const player = member("Player", { hp: playerFirst ? 100 : 10, speed: playerFirst ? 30 : 10 });
    const wild = member("Wild", { hp: playerFirst ? 10 : 100, speed: 20 });
    const { battle, hits, results } = battleFixture(player, wild);
    controlledTurn([0, 0], (timers) => {
        battle.useMove("STRIKE");
        assert.deepEqual(hits, [[playerFirst ? "Wild" : "Player", 24]]);
        assert.deepEqual(results, [playerFirst ? "WIN" : "LOSE"]);
        assert.deepEqual([player.currentHp, wild.currentHp], playerFirst ? [100, 0] : [0, 100]);
        assert.deepEqual([player.moves[0].currentPp, wild.moves[0].currentPp], playerFirst ? [2, 3] : [3, 2]);
        assert.equal(timers.size, 0, "Knockout does not schedule a normal turn unlock");
    });
}

function assertAction(moveId, rolls, { damage, missed = false, types, defenderTypes, effectiveness = 1 }) {
    const player = member("Player", { types, moves: [[moveId, 3]] });
    const wild = member("Wild", { types: defenderTypes });
    const { battle, hits } = battleFixture(player, wild);
    controlledTurn(rolls, () => {
        assert.deepEqual(battle.performMoveAction(player, wild, player.moves[0]), {
            success: true, missed, damage, moveId, ...(!missed && { effectiveness })
        });
        assert.equal(player.moves[0].currentPp, 2);
        assert.equal(wild.currentHp, Math.max(0, 100 - damage));
        assert.deepEqual(hits, damage > 0 ? [["Wild", damage]] : []);
    });
}

function assertOrasTypeChart() {
    const types = ["NORMAL", "FIRE", "WATER", "ELECTRIC", "GRASS", "ICE", "FIGHTING", "POISON", "GROUND",
        "FLYING", "PSYCHIC", "BUG", "ROCK", "GHOST", "DRAGON", "DARK", "STEEL", "FAIRY"];
    const expectedImmunities = {
        NORMAL: "GHOST", ELECTRIC: "GROUND", FIGHTING: "GHOST", POISON: "STEEL",
        GROUND: "FLYING", PSYCHIC: "DARK", GHOST: "NORMAL", DRAGON: "FAIRY"
    };
    for (const attack of types) {
        const immunities = [];
        for (const defense of types) {
            const multiplier = getTypeEffectiveness(attack, [defense]);
            assert([0, 0.5, 1, 2].includes(multiplier), `${attack} → ${defense}`);
            if (multiplier === 0) immunities.push(defense);
        }
        assert.deepEqual(immunities, expectedImmunities[attack] ? [expectedImmunities[attack]] : []);
    }
    const matchups = [
        ["FIRE", ["GRASS"], 2],
        ["GRASS", ["FIRE"], 0.5],
        ["GHOST", ["STEEL"], 1],
        ["DARK", ["STEEL"], 1],
        ["FAIRY", ["DRAGON"], 2],
        ["STEEL", ["FAIRY"], 2],
        ["FIRE", ["GRASS", "BUG"], 4],
        ["FIRE", ["WATER", "DRAGON"], 0.25],
        ["FIRE", ["GRASS", "WATER"], 1],
        ["ELECTRIC", ["GROUND", "FLYING"], 0],
        [" fire ", [" grass ", "GRASS"], 2],
        ["NORMAL", ["UNKNOWN", "GHOST"], 0],
        ["FIRE", ["UNKNOWN", null], 1],
        ["UNKNOWN", ["GHOST"], 1],
        ["FIRE", undefined, 1]
    ];
    for (const [attack, defenses, expected] of matchups) {
        assert.equal(getTypeEffectiveness(attack, defenses), expected);
        if (defenses?.length === 2) {
            assert.equal(getTypeEffectiveness(attack, [...defenses].reverse()), expected);
        }
    }
}

function assertBrowserScriptOrder() {
    const publicRoot = path.join(__dirname, "../../public");
    const html = fs.readFileSync(path.join(publicRoot, "index.html"), "utf8");
    const chartScript = "js/engine/pokemon/typeEffectiveness.js";
    const battleScript = "js/engine/ui/miniBattleUI.js";
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1]);
    assert(scripts.includes(chartScript) && scripts.indexOf(chartScript) < scripts.indexOf(battleScript));

    const window = {};
    const browser = vm.createContext({ window });
    for (const script of scripts.filter((entry) => entry === chartScript || entry === battleScript)) {
        vm.runInContext(fs.readFileSync(path.join(publicRoot, script), "utf8"), browser, { filename: script });
    }
    const battle = new window.PokeMiniBattleUI();
    assert.equal(battle.getBattleDamage(member("Player"), member("Wild", { types: ["GHOST"] }),
        { category: "physical", power: 40, type: "NORMAL" }), 0);
}

function assertImmuneTurnContinues() {
    const player = member("Player", { speed: 30, moves: [["NEVER", 3]] });
    const wild = member("Wild", { types: ["GHOST"] });
    const { battle, hits, results } = battleFixture(player, wild);
    const messages = [];
    battle.logMessage = (message) => { messages.push(message); };
    // Wild move selection and wild damage variance are the only draws.
    controlledTurn([0, 0], (timers) => {
        battle.useMove("NEVER");
        assert.deepEqual(hits, [["Player", 24]]);
        assert.deepEqual([player.currentHp, wild.currentHp], [76, 100]);
        assert.deepEqual([player.moves[0].currentPp, wild.moves[0].currentPp], [2, 2]);
        assert.deepEqual(results, []);
        assert.match(messages.at(-1), /Wild miễn nhiễm!/);
        assert.doesNotMatch(messages.at(-1), /trượt|gây 0 sát thương/);
        timers.get(battle._turnTimer).callback();
        assert.equal(battle.isProcessing, false);
    });
}

function assertTurnEffectivenessFeedback() {
    const player = member("Player", { speed: 30, types: ["WATER"], moves: [["FLAME", 3]] });
    const wild = member("Wild", { types: ["GRASS"], moves: [["FLAME", 3]] });
    const { battle, hits } = battleFixture(player, wild);
    const messages = [];
    battle.logMessage = (message) => { messages.push(message); };
    controlledTurn([0, 0, 0], () => {
        battle.useMove("FLAME");
        assert.deepEqual(hits, [["Wild", 48], ["Player", 12]]);
        assert.match(messages.at(-1), /gây 48 sát thương\. Đòn đánh siêu hiệu quả!/);
        assert.match(messages.at(-1), /gây 12 sát thương\. Đòn đánh kém hiệu quả\./);
    });
}

async function assertItemCounterattack({ defenderTypes, wildMove, rolls, damage, feedback, effectiveAttack = 60 }) {
    const player = member("Player", { hp: 50, types: defenderTypes });
    const wild = member("Wild", { moves: [[wildMove, 3]] });
    const { battle, hits, results } = battleFixture(player, wild);
    const messages = [];
    battle.logMessage = (message) => { messages.push(message); };
    battle.inventoryService = {
        getItemQuantity: () => 1,
        getItems: (category) => category === "recovery" ? [
            { id: "potion", quantity: 1, category, isUsable: true, effect: { type: "HEAL_HP" } }
        ] : [],
        useItem: (itemId, target) => {
            assert.equal(itemId, "potion");
            return target.healPokemon(20);
        }
    };

    const originalSetTimeout = global.setTimeout;
    let counterattack;
    try {
        global.setTimeout = (callback, delay) => {
            assert.equal(delay, 400);
            counterattack = callback;
            return 1;
        };
        await battle.useBattleItem("potion");
    } finally {
        global.setTimeout = originalSetTimeout;
    }
    assert.equal(player.currentHp, 70);
    assert.equal(battle.isProcessing, true);
    controlledTurn(rolls, (timers) => {
        counterattack();
        assert.deepEqual(hits, damage > 0 ? [["Player", damage]] : []);
        assert.equal(player.currentHp, 70 - damage);
        assert.equal(battle.getEffectiveBattleStat(player, "attack"), effectiveAttack);
        assert.equal(wild.moves[0].currentPp, 2);
        assert.deepEqual(results, []);
        assert.match(messages.at(-1), feedback);
        assert.doesNotMatch(messages.at(-1), /trượt|gây 0 sát thương/);
        const unlock = timers.get(battle._turnTimer);
        assert.equal(unlock.delay, 325);
        unlock.callback();
        assert.equal(battle.isProcessing, false);
    });
}

function assertGrowlTurn({ speed, playerHp = 100, damage, result }) {
    const player = member("Player", { speed, hp: playerHp, moves: [["GROWL", 3]] });
    const wild = member("Wild", { types: ["GHOST"] });
    const { battle, hits, results } = battleFixture(player, wild);
    const messages = [];
    battle.logMessage = (message) => messages.push(message);
    controlledTurn(result ? [0, 0] : [0, 0, 0], (timers) => {
        battle.useMove("GROWL");
        assert.deepEqual(hits, [["Player", damage]]);
        assert.equal(wild.currentHp, 100);
        assert.equal(player.moves[0].currentPp, result ? 3 : 2);
        assert.equal(battle.getEffectiveBattleStat(wild, "attack"), result ? 60 : 40);
        assert.deepEqual(results, result ? [result] : []);
        if (!result) {
            assert.match(messages.at(-1), /Tấn công của Wild giảm một bậc/);
            assert.doesNotMatch(messages.at(-1), /miễn nhiễm|gây 0 sát thương/);
            timers.get(battle._turnTimer).callback();
            assert.equal(battle.isProcessing, false);
        }
    });
}

function assertTailWhipDamage() {
    const player = member("Player", { moves: [["TAIL_WHIP", 3]] });
    const wild = member("Wild", { moves: [["GROWL", 3]] });
    const neutralDefender = { stats: { defense: 40 } };
    const { battle, hits } = battleFixture(player, wild);
    controlledTurn([0, 0, 0, 0], () => {
        const physical = { category: "physical", power: 40, type: "NORMAL" };
        const special = { category: "special", power: 40, type: "NORMAL" };
        battle.performMoveAction(player, wild, player.moves[0]);
        assert.equal(battle.getBattleDamage(player, wild, physical), 35);
        assert.equal(battle.getBattleDamage(player, wild, special), 9);
        assert.equal(battle.getBattleDamage(player, wild, null), 11);
        battle.performMoveAction(wild, player, wild.moves[0]);
        assert.equal(battle.getBattleDamage(player, wild, null), 7);
        assert.equal(battle.getBattleDamage(player, neutralDefender, null), 5);
        assert.deepEqual(hits, []);
    });
}

async function assertStatLifecycle() {
    const player = member("Player", { moves: [["GROWL", 8]] });
    const wild = member("Wild", { moves: [["TAIL_WHIP", 3]] });
    const { battle, hits } = battleFixture(player, wild);
    const growl = catalog.moves.find((move) => move.id === "GROWL").versionGroups[oras];
    // Lower fixture accuracy to test the missed branch without changing the production catalog.
    growl.accuracy = 50;
    try {
        controlledTurn([0.5], () => {
            const result = battle.performMoveAction(player, wild, player.moves[0]);
            assert.equal(result.missed, true);
            assert.equal(player.moves[0].currentPp, 7);
            assert.equal(battle.getEffectiveBattleStat(wild, "attack"), 60);
        });
    } finally {
        growl.accuracy = 100;
    }
    const replacement = member("Replacement");
    const rehydrated = member("Rehydrated");
    rehydrated.instanceId = player.instanceId;
    const playerStats = { ...player.stats };
    const wildStats = { ...wild.stats };
    controlledTurn(Array(8).fill(0), () => {
        for (let attempt = 1; attempt <= 7; attempt++) {
            const result = battle.performMoveAction(player, wild, player.moves[0]);
            assert.deepEqual(result.effect, { stat: "attack", stage: -Math.min(attempt, 6), changed: attempt <= 6 });
            assert.equal(result.damage, 0);
        }
        assert.equal(player.moves[0].currentPp, 0);
        assert.equal(battle.performMoveAction(player, wild, player.moves[0]).success, false);
        assert.equal(battle.getEffectiveBattleStat(wild, "attack"), 15);
        battle.performMoveAction(wild, player, wild.moves[0]);
        for (const lead of [rehydrated, replacement]) {
            battle.partyService.getLeadPokemon = () => lead;
            battle.showCaptureResult({ status: "refunded" }, battle._activeBattleId, battle._activeBattleToken, "fixture");
            assert.equal(battle._participantPokemon, lead);
            assert.equal(battle.getEffectiveBattleStat(lead, "defense"), lead === rehydrated ? 40 * 2 / 3 : 40);
        }
        assert.deepEqual(hits, []);
        assert.deepEqual(player.toJSON().stats, playerStats);
        assert.deepEqual(wild.toJSON().stats, wildStats);
    });
    battle.partyService.onBattleEnd = async () => ({ success: true });
    assert.equal(battle.endBattle("RUN", battle._activeBattleId), true);
    await Promise.resolve();
    assert.equal(battle.game.state, "NORMAL");
    assert.equal(battle.getEffectiveBattleStat(wild, "attack"), 60);
    battle.partyService.getLeadPokemon = () => player;
    assert.equal(battle.startBattle(wild), true);
    assert.equal(battle.getEffectiveBattleStat(player, "defense"), 40);
    assert.equal(battle.getEffectiveBattleStat(wild, "attack"), 60);
}

function assertUnavailable() {
    const player = member("Player", { moves: [["STRIKE", 0], ["POSE", 3]] });
    const wild = member("Wild");
    const { battle, hits, results } = battleFixture(player, wild);
    controlledTurn([], (timers) => {
        for (const moveId of ["STRIKE", "POSE", "MISSING"]) battle.useMove(moveId);
        assert.deepEqual(hits, []);
        assert.deepEqual(results, []);
        assert.deepEqual([player.currentHp, wild.currentHp], [100, 100]);
        assert.deepEqual(player.moves.map((move) => move.currentPp), [0, 3]);
        assert.equal(wild.moves[0].currentPp, 3);
        assert.equal(timers.size, 0);
    });
}

function assertWildMoveAndFallback() {
    const player = member("Player", { speed: 30 });
    const wild = member("Wild", { moves: [["POSE", 3], ["STRIKE", 0], ["HALF", 3], ["BEAM", 3]] });
    const first = battleFixture(player, wild);
    controlledTurn([0.9, 0, 0, 0], () => {
        first.battle.useMove("STRIKE");
        assert.deepEqual(first.hits, [["Wild", 24], ["Player", 24]]);
        assert.deepEqual(wild.moves.map((move) => move.currentPp), [3, 0, 2, 3]);
    });

    const otherPlayer = member("Player", { speed: 30 });
    const otherWild = member("Wild", { moves: [["POSE", 3], ["STRIKE", 0]] });
    const fallback = battleFixture(otherPlayer, otherWild);
    controlledTurn([0], () => {
        fallback.battle.useMove("STRIKE");
        assert.deepEqual(fallback.hits, [["Wild", 24], ["Player", 7]]);
        assert.deepEqual(otherWild.moves.map((move) => move.currentPp), [3, 0]);
    });
    otherWild.stats.attack = 0;
    controlledTurn([], () => {
        const result = fallback.battle.performFallbackStrike(otherWild, otherPlayer);
        assert.deepEqual(result, { success: true, missed: false, damage: 1, fallback: true });
        assert.equal(otherPlayer.currentHp, 92);
        assert.deepEqual(otherWild.moves.map((move) => move.currentPp), [3, 0]);
    });
}

function assertWildMoveScoring() {
    const ghost = member("Ghost", { types: ["GHOST"] });
    const grass = member("Grass", { types: ["GRASS"] });
    const water = member("Water");
    const wild = member("Wild", { moves: [["STRIKE", 3], ["FLAME", 3], ["HALF", 3], ["BEAM", 3]] });
    const { battle, hits } = battleFixture(water, wild);
    controlledTurn([0, 0, 0, 0], () => {
        assert.equal(battle.selectWildMove(wild, ghost).moveId, "FLAME");
        assert.equal(battle.selectWildMove(wild, grass).moveId, "FLAME");
        assert.equal(battle.selectWildMove(wild, water).moveId, "STRIKE");
        wild.moves[0].currentPp = 0;
        wild.moves[1].currentPp = 0;
        water.currentHp = 8;
        assert.equal(battle.selectWildMove(wild, water).moveId, "BEAM");
        assert.deepEqual(wild.moves.map((move) => move.currentPp), [0, 0, 3, 3]);
        assert.deepEqual(hits, []);
    });

    const weakenedWild = member("Weak physical attacker", { moves: [["GROWL", 7], ["STRIKE", 3]] });
    const specialOnly = { currentHp: 100, types: ["WATER"], stats: { defense: 40 }, moves: [["BEAM", 2]] };
    weakenedWild.stats.attack = 0;
    water.currentHp = 100;
    controlledTurn(Array(9).fill(0), () => {
        assert.equal(battle.selectWildMove(weakenedWild, water).moveId, "GROWL");
        for (let count = 0; count < 6; count++) {
            battle.performMoveAction(weakenedWild, water, weakenedWild.moves[0]);
        }
        assert.equal(battle.selectWildMove(weakenedWild, water).moveId, "STRIKE");
        assert.equal(battle.selectWildMove(weakenedWild, specialOnly).moveId, "STRIKE");
    });
}

function assertStaleTimerAndCaptureFence() {
    const { battle } = battleFixture(member("Player"), member("Wild"));
    controlledTurn([], (timers) => {
        battle.isProcessing = true;
        const id = battle._activeBattleId;
        battle.scheduleTurnUnlock(id, 450);
        const oldHandle = battle._turnTimer;
        const oldCallback = timers.get(oldHandle).callback;
        battle.scheduleTurnUnlock(id, 450);
        const currentHandle = battle._turnTimer;
        assert(!timers.has(oldHandle));
        oldCallback();
        assert.equal(battle._turnTimer, currentHandle);
        assert.equal(battle.isProcessing, true);

        battle._activeBattleId++;
        timers.get(currentHandle).callback();
        assert.equal(battle.isProcessing, true, "A timer from a different battle cannot unlock inputs");
        assert.equal(battle.endBattle("RUN", id), false);
        battle._pendingCaptureId = "capture_pending_fixture";
        assert.equal(battle.endBattle("RUN", battle._activeBattleId), false);
        assert.equal(battle.game.state, "BATTLE");
        assert.equal(battle._battleResolved, false);
    });
}

function setBattleRoster(battle, party) {
    battle.partyService.getParty = () => party;
    battle.partyService.selectBattlePokemon = (id) => party.find((pokemon) =>
        pokemon.instanceId === id && pokemon.currentHp > 0) || null;
}

function assertSwitchTurns() {
    const lead = member("Lead", { speed: 10 });
    const incoming = member("Incoming", { hp: 10 });
    const reserve = member("Reserve");
    const wild = member("Wild", { speed: 40 });
    const { battle, hits, results } = battleFixture(lead, wild);
    incoming.takeDamage = lead.takeDamage;
    setBattleRoster(battle, [lead, incoming, reserve]);
    const battleId = battle._activeBattleId;
    controlledTurn([0, 0], (timers) => {
        battle.openBattleSwitch();
        assert.equal(battle.chooseBattlePokemon(lead.instanceId, battleId), false);
        assert.equal(battle.chooseBattlePokemon(incoming.instanceId, battleId - 1), false);
        assert.equal(battle.chooseBattlePokemon(incoming.instanceId, battleId), true);
        assert.equal(battle._participantPokemon, incoming);
        assert.deepEqual(hits, []);
        const response = timers.get(battle._turnTimer);
        response.callback();
        response.callback();
        assert.deepEqual(hits, [["Incoming", 24]]);
        assert.equal(incoming.moves[0].currentPp, 3);
        assert(incoming.faintedAt > 0);
        assert.equal(battle._switchMode, "forced");
        battle.useMove("STRIKE");
        battle.runAway();
        assert.equal(battle.chooseBattlePokemon(incoming.instanceId, battleId), false);
        assert.equal(battle.chooseBattlePokemon(reserve.instanceId, battleId), true);
        assert.deepEqual(hits, [["Incoming", 24]]);
        assert.equal(wild.moves[0].currentPp, 2);
        assert.deepEqual(results, []);
    });
}

function assertSharedExperience(equipped = false) {
    const lead = member("Lead");
    const next = member("Second");
    const last = member("Third");
    const fainted = member("Fainted", { hp: 0 });
    const benched = member("Benched");
    for(const m of [lead,next,last,fainted,benched])m.speciesId="003";
    let heldItem = equipped ? ItemCatalog.getItem("lucky_egg") : null;
    const inventory = { getEquipment: () => ({ held_item: heldItem }) };
    const { battle } = battleFixture(lead, member("Wild"), inventory);
    // Changes after battle start affect the next encounter only.
    heldItem = equipped ? null : ItemCatalog.getItem("lucky_egg");
    setBattleRoster(battle, [lead, next, last, fainted, benched]);
    battle.wildPokemon.level = 5;
    for (const pokemon of [next, last, next, fainted]) battle.recordBattleParticipant(pokemon);
    battle.game.lastBattleResult = "CAUGHT";
    assert.deepEqual(battle.awardWinExperience(battle._activeBattleId), []);
    battle.game.lastBattleResult = "WIN";
    const awards = battle.awardWinExperience(battle._activeBattleId);
    assert.deepEqual(awards.map(({ pokemon, expGained }) => [pokemon.name, expGained]),
        equipped ? [["Lead", 35], ["Second", 35], ["Third", 35]]
            : [["Lead", 34], ["Second", 33], ["Third", 33]]);
    assert.equal(fainted.exp, 0);
    assert.equal(benched.exp, 0);
    assert.deepEqual(battle.awardWinExperience(battle._activeBattleId), []);
}

async function main() {
    PokemonInstance.configureMoveCatalog(catalog, null, oras);
    assertOrasTypeChart();
    assertBrowserScriptOrder();
    assertOrder(30, 20, undefined, ["Wild", "Player"]);
    assertOrder(20, 30, undefined, ["Player", "Wild"]);
    assertOrder(20, 20, 0.49, ["Wild", "Player"]);
    assertOrder(20, 20, 0.5, ["Player", "Wild"]);
    assertKnockout(true);
    assertKnockout(false);
    assertAction("STRIKE", [0], { damage: 24 });
    assertAction("STRIKE", [0.999], { damage: 28 });
    assertAction("STRIKE", [0], { damage: 36, types: ["normal"] });
    assertAction("BEAM", [0], { damage: 9 });
    assertAction("HALF", [0.5], { damage: 0, missed: true });
    assertAction("HALF", [0.499, 0], { damage: 24 });
    assertAction("NEVER", [0], { damage: 0, missed: true });
    assertAction("ALWAYS", [0.999, 0], { damage: 24 });
    assertAction("NEVER", [], { damage: 0, defenderTypes: ["GHOST"], effectiveness: 0 });
    assertAction("FLAME", [0], { damage: 144, types: ["FIRE", "fire"], defenderTypes: ["GRASS", "BUG"], effectiveness: 4 });
    assertAction("FLARE", [0], { damage: 27, types: ["WATER", "FIRE"], defenderTypes: ["GRASS"], effectiveness: 2 });
    assertAction("FLARE", [0], { damage: 2, defenderTypes: ["WATER", "DRAGON"], effectiveness: 0.25 });
    assertAction("EMBER", [0], { damage: 1, defenderTypes: ["WATER", "DRAGON"], effectiveness: 0.25 });
    assertUnavailable();
    assertWildMoveAndFallback();
    assertWildMoveScoring();
    assertImmuneTurnContinues();
    assertTurnEffectivenessFeedback();
    assertGrowlTurn({ speed: 30, damage: 16 });
    assertGrowlTurn({ speed: 10, damage: 24 });
    assertGrowlTurn({ speed: 10, playerHp: 10, damage: 24, result: "LOSE" });
    assertTailWhipDamage();
    await assertStatLifecycle();
    await assertItemCounterattack({
        defenderTypes: ["GHOST"], wildMove: "ALWAYS", rolls: [0], damage: 0, feedback: /Player miễn nhiễm!/
    });
    await assertItemCounterattack({
        defenderTypes: ["GRASS"], wildMove: "FLAME", rolls: [0, 0], damage: 48, feedback: /siêu hiệu quả!/
    });
    await assertItemCounterattack({
        defenderTypes: ["WATER"], wildMove: "FLAME", rolls: [0, 0], damage: 12, feedback: /kém hiệu quả/
    });
    await assertItemCounterattack({
        defenderTypes: ["GHOST"], wildMove: "GROWL", rolls: [0, 0], damage: 0,
        effectiveAttack: 40, feedback: /Tấn công của Player giảm một bậc/
    });
    assertStaleTimerAndCaptureFence();
    assertSwitchTurns();
    assertSharedExperience();
    assertSharedExperience(true);
    console.log("Battle turn fixtures: PASS (Speed, accuracy, PP, STAB, ORAS types, stat stages, counterattack, fallback, knockout, stale timer, Capture fence)");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
}).finally(() => {
    PokemonInstance.configureMoveCatalog(null, null, oras);
});
