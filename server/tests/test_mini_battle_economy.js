"use strict";

const assert = require("assert");
const MiniBattleUI = require("../../public/js/engine/ui/miniBattleUI");
const CaptureRecoveryService = require("../../public/js/engine/pokemon/captureRecoveryService");

global.document = {
    getElementById: () => null,
    addEventListener: () => {},
    removeEventListener: () => {}
};

function createBattle(inventoryService, partyService, token) {
    const battle = Object.create(MiniBattleUI.prototype);
    battle.game = { state: "BATTLE", lastBattleResult: null, player: { stop: true, walkInProgress: false }, key: { _pressed: {} } };
    battle.partyService = partyService;
    battle.progressService = null;
    battle.inventoryService = inventoryService;
    battle.wildPokemon = { name: "Pidgey", speciesId: "016", level: 5, currentHp: 5, maxHp: 10 };
    battle.isProcessing = false;
    battle.containerEl = null;
    battle._throwTimer = null;
    battle._runTimer = null;
    battle._turnTimer = null;
    battle._keyListener = null;
    battle.pendingResult = null;
    battle.lastResult = null;
    battle._battleSequence = 1;
    battle._activeBattleId = 1;
    battle._activeBattleToken = token || "battle_token_123";
    battle._captureSequence = 0;
    battle._pendingCaptureId = null;
    battle._battleResolved = false;
    battle._participantPokemon = null;
    battle._expAwardedBattleId = null;
    battle._characterExpAwardedBattleId = null;
    battle._rewardAwardedBattleId = null;
    battle.messages = [];
    battle.logMessage = (message) => battle.messages.push(message);
    return battle;
}

function createStorage() {
    const entries = new Map();
    return {
        get length() { return entries.size; },
        key(index) { return [...entries.keys()][index] ?? null; },
        getItem(key) { return entries.get(key) ?? null; },
        setItem(key, value) { entries.set(key, String(value)); },
        removeItem(key) { entries.delete(key); }
    };
}

function createLocks() {
    const held = new Set();
    return {
        async request(name, options, callback) {
            if (held.has(name)) return callback(null);
            held.add(name);
            try {
                return await callback({ name });
            } finally {
                held.delete(name);
            }
        }
    };
}

function captureError(code, status) {
    return Object.assign(new Error(code), { code, status });
}

async function verifyCaptureRequiresDurableStorage() {
    const storage = createStorage();
    storage.setItem = () => { throw new Error("storage unavailable"); };
    const recovery = new CaptureRecoveryService({
        userId: "capture-storage-test", storage, locks: createLocks(),
        partyService: { isPartyFull: () => false, setCapturePending() {} },
        inventoryService: {
            getItemQuantity: () => 1,
            consumeCaptureBall() { assert.fail("Consume requires a saved intent"); }
        }
    });
    const result = await recovery.start({
        captureId: "capture_storage_test", outcome: "miss", pokemon: {}
    });
    assert.strictEqual(result.status, "unavailable");
    assert.deepStrictEqual(recovery.listPending(), []);
}

async function verifyFirstConsumeRejection() {
    const recovery = new CaptureRecoveryService({
        userId: "capture-no-stock", storage: createStorage(), locks: createLocks(),
        partyService: { isPartyFull: () => false, setCapturePending() {} },
        inventoryService: {
            getItemQuantity: () => 1,
            async consumeCaptureBall() {
                return { success: false, code: "ITEM_NOT_OWNED", status: 409, retriedAfterAmbiguousFailure: false };
            }
        }
    });
    const result = await recovery.start({ captureId: "capture_no_stock", outcome: "miss", pokemon: {} });
    assert.strictEqual(result.status, "not_consumed");
    assert.deepStrictEqual(recovery.listPending(), []);
}

async function verifyCaptureRecovery() {
    const uid = "capture-recovery-a";
    const captureId = "capture_recovery_last_ball";
    const battleToken = "battle_recovery_123";
    const pokemon = { instanceId: "wild-recovery-pidgey", speciesId: "016" };
    const payload = { captureId, expectedRevision: 8, pokemon: [pokemon], activePokemonId: pokemon.instanceId, starterChosen: true };
    const receipt = { captureId, instanceId: pokemon.instanceId, speciesId: pokemon.speciesId, committedRevision: 9 };
    const storage = createStorage();
    const locks = createLocks();
    let partyWrites = 0;
    let refunds = 0;
    let dexWrites = 0;
    let consumed = false;
    let balls = 1;
    let partyCommitted = false;
    let firstLookupLost = true;
    let firstPostLookupLost = true;
    let hideInitialConsume = true;
    let proxyReturns404 = false;
    let partyOnline = false;
    let dexOnline = false;
    let sessionUid = uid;
    const consumeCalls = [];
    let partyReads = 0;
    let economyReads = 0;
    const inventoryService = {
        getItemQuantity: () => balls,
        async consumeCaptureBall(id, expectedUid, options) {
            consumeCalls.push({ id, expectedUid, options });
            assert.strictEqual(id, captureId);
            assert.strictEqual(expectedUid, uid);
            assert(storage.length > 0, "Persist the capture before sending consume");
            const journal = JSON.parse(storage.getItem(storage.key(0)));
            assert.strictEqual(journal.phase, "consume_pending");
            assert.strictEqual(journal.outcome, "hit");
            assert.deepStrictEqual(journal.payload, payload);
            if (!consumed) {
                consumed = true;
                balls--;
                return { success: false, code: "NETWORK_UNAVAILABLE" };
            }
            assert.strictEqual(balls, 0);
            assert.strictEqual(options.allowEmpty, true, "Retry of the same consume bypasses the last-ball precheck");
            return { success: true };
        },
        async refundCaptureBall() { refunds++; return { success: true }; },
        async refreshCaptureEconomy(expectedUid) {
            economyReads++;
            assert.strictEqual(expectedUid, uid);
            return { success: true, snapshot: { items: { poke_ball: balls } } };
        }
    };
    const partyService = {
        isPartyFull: () => false,
        setCapturePending() {},
        async prepareCapturePayload(id, target) {
            assert.strictEqual(id, captureId);
            assert.strictEqual(target.instanceId, pokemon.instanceId);
            return payload;
        },
        async getCaptureStatus(id) {
            assert.strictEqual(id, captureId);
            if (proxyReturns404) throw captureError("PARTY_SYNC_FAILED", 404);
            if (partyCommitted) {
                if (firstPostLookupLost) throw captureError("NETWORK_UNAVAILABLE");
                return { captureId, status: "acquired", receipt };
            }
            if (firstLookupLost) throw captureError("NETWORK_UNAVAILABLE");
            if (hideInitialConsume) throw captureError("CAPTURE_NOT_FOUND", 404);
            return { captureId, status: "consumed", receipt: null };
        },
        async postCapture(body) {
            partyWrites++;
            assert.deepStrictEqual(body, payload, "Recovery sends the original Party payload");
            const journal = JSON.parse(storage.getItem(storage.key(0)));
            assert.strictEqual(journal.phase, "acquisition_pending");
            assert.deepStrictEqual(journal.payload, body, "Persist the exact payload before sending");
            partyCommitted = true;
            throw captureError("NETWORK_UNAVAILABLE");
        },
        async refreshCaptureParty(revision) {
            partyReads++;
            assert.strictEqual(revision, receipt.committedRevision);
            if (!partyOnline) throw captureError("NETWORK_UNAVAILABLE");
            return { revision: 11, pokemon: [] };
        }
    };
    const progressService = {
        async confirmCaughtFromReceipt(value, expectedUid) {
            assert.deepStrictEqual(value, receipt);
            assert.strictEqual(expectedUid, uid);
            dexWrites++;
            if (!dexOnline) throw captureError("NETWORK_UNAVAILABLE");
            return { success: true };
        }
    };
    const createRecovery = (userId = uid) => new CaptureRecoveryService({
        userId, storage, locks, partyService, inventoryService, progressService,
        isCurrentSession: (expectedUid) => sessionUid === (expectedUid || userId)
    });

    const first = createRecovery();
    const result = await first.start({ captureId, battleToken, pokemon, outcome: "hit" });
    assert.strictEqual(result.status, "pending");
    assert.strictEqual(consumeCalls.length, 1);
    assert.strictEqual(balls, 0);
    assert.strictEqual(partyWrites, 0);
    assert.strictEqual(refunds, 0);

    firstLookupLost = false;
    const restarted = createRecovery();
    assert(restarted.hasBlockingPending());
    assert.strictEqual((await restarted.resume({ captureId: "other_capture_id", allowConsume: true })).status, "idle");
    assert.strictEqual(consumeCalls.length, 1, "A retry button cannot advance a different Capture intent");
    assert.deepStrictEqual(createRecovery("capture-recovery-b").listPending(), []);
    const afterReload = await restarted.resume();
    assert.strictEqual(afterReload.status, "awaiting_confirmation");
    assert.strictEqual(consumeCalls.length, 1, "Startup GET 404 does not send another consume without confirmation");
    proxyReturns404 = true;
    assert.strictEqual((await restarted.resume({ allowConsume: true })).status, "pending");
    assert.strictEqual(consumeCalls.length, 1, "A 404 without CAPTURE_NOT_FOUND cannot authorize consume");
    proxyReturns404 = false;

    sessionUid = "capture-recovery-b";
    await restarted.resume({ allowConsume: true });
    assert.strictEqual(consumeCalls.length, 1, "A changed session cannot resume A's consume");
    assert(restarted.hasBlockingPending());
    sessionUid = uid;

    await restarted.resume({ allowConsume: true });
    assert.strictEqual(consumeCalls.length, 2);
    hideInitialConsume = false;
    assert.strictEqual(partyWrites, 1);
    assert.strictEqual(refunds, 0, "A lost acquisition response cannot justify refund");

    firstPostLookupLost = false;
    const afterCommit = createRecovery();
    await afterCommit.resume();
    assert(afterCommit.hasBlockingPending(), "Receipt plus a failed Party reload still blocks gameplay");
    assert.strictEqual(partyWrites, 1);
    assert.strictEqual(refunds, 0);

    partyOnline = true;
    const caught = await afterCommit.resume();
    assert.strictEqual(caught.status, "acquired");
    assert.deepStrictEqual(caught.receipt, receipt);
    assert.strictEqual(afterCommit.hasBlockingPending(), false, "Dex retry alone does not block the player");
    assert.strictEqual(afterCommit.listPending().length, 1, "The Dex failure retains its receipt across reload");
    dexOnline = true;
    const priorPartyReads = partyReads;
    const priorEconomyReads = economyReads;
    await createRecovery().resume();
    assert.strictEqual(partyReads, priorPartyReads + 1, "A new coordinator refreshes its own Party snapshot");
    assert.strictEqual(economyReads, priorEconomyReads + 1, "A new coordinator refreshes its own Economy snapshot");
    assert(dexWrites >= 2, "Pokédex merge is retried");
    assert.deepStrictEqual(createRecovery().listPending(), []);
    assert.strictEqual(partyWrites, 1);
    assert.strictEqual(refunds, 0);
}

async function verifyCaptureOutcomes() {
    const uid = "capture-recovery-outcomes";
    const battleToken = "battle_outcomes_123";
    for (const outcome of ["miss", "hit"]) {
        const captureId = `capture_recovery_${outcome}`;
        const storage = createStorage();
        const pokemon = { instanceId: "wild-outcomes-pidgey", speciesId: "016" };
        let balls = 1;
        let refundCalls = 0;
        let partyWrites = 0;
        let expectedRefund = false;
        const recovery = new CaptureRecoveryService({
            userId: uid, storage, locks: createLocks(),
            inventoryService: {
                getItemQuantity: () => balls,
                async consumeCaptureBall() { balls--; return { success: true }; },
                async refundCaptureBall(id, expectedUid) {
                    assert.strictEqual(id, captureId);
                    assert.strictEqual(expectedUid, uid);
                    assert.strictEqual(recovery.listPending()[0].phase, "refund_pending", "Persist refund intent before sending");
                    refundCalls++;
                    balls++;
                    expectedRefund = true;
                    throw captureError("NETWORK_UNAVAILABLE");
                },
                async refreshCaptureEconomy() { return { success: true }; }
            },
            partyService: {
                setCapturePending() {},
                isPartyFull: () => false,
                async prepareCapturePayload(id) {
                    assert.strictEqual(outcome, "hit");
                    return { captureId: id, pokemon: [pokemon], activePokemonId: pokemon.instanceId, starterChosen: true, expectedRevision: 1 };
                },
                async postCapture() {
                    partyWrites++;
                    throw captureError("REVISION_CONFLICT", 409);
                },
                async getCaptureStatus() {
                    return { captureId, status: expectedRefund ? "refunded" : "consumed", receipt: null };
                },
                async refreshCaptureParty() { return { revision: 2, pokemon: [] }; }
            },
            progressService: {
                async confirmCaughtFromReceipt() { assert.fail("Missed or refunded capture must not mark Pokédex Caught"); }
            }
        });
        const result = await recovery.start({ captureId, battleToken, pokemon, outcome });
        if (outcome === "miss") {
            assert.strictEqual(result.status, "missed");
            assert.strictEqual(balls, 0);
            assert.strictEqual(refundCalls, 0);
            assert.strictEqual(partyWrites, 0);
        } else {
            assert.strictEqual(result.status, "pending", "Lost refund response keeps the intent");
            assert.strictEqual(balls, 1, "Refund actually committed");
            assert.strictEqual((await recovery.resume()).status, "refunded");
            assert.strictEqual(refundCalls, 1, "Refund receipt avoids another write");
            assert.strictEqual(partyWrites, 1, "A rejected revision is not silently rebased");
        }
        assert.deepStrictEqual(recovery.listPending(), []);
    }
}

async function verifyCaptureUi() {
    const uid = "capture-ui-a";
    const storage = createStorage();
    let claimed = false;
    let consumeCalls = 0;
    let refundCalls = 0;
    let genericPartyWrites = 0;
    let snapshotReads = 0;
    let enteredConsume;
    let finishConsume;
    const consumeStarted = new Promise((resolve) => { enteredConsume = resolve; });
    const consumeAck = new Promise((resolve) => { finishConsume = resolve; });
    const inventory = {
        getItemQuantity: () => consumeCalls ? 0 : 1,
        async consumeCaptureBall() { consumeCalls++; enteredConsume(); return consumeAck; },
        async refundCaptureBall() { refundCalls++; return { success: true }; },
        async refreshCaptureEconomy() { return { success: true, snapshot: { items: {} } }; }
    };
    const party = {
        isPartyFull: () => false,
        setCapturePending() {},
        async prepareCapturePayload(captureId, pokemon) {
            return { captureId, expectedRevision: 0, pokemon: [pokemon], activePokemonId: pokemon.instanceId, starterChosen: true };
        },
        async postCapture(payload) {
            claimed = true;
            return {
                receipt: {
                    captureId: payload.captureId,
                    instanceId: payload.pokemon[0].instanceId,
                    speciesId: payload.pokemon[0].speciesId,
                    committedRevision: 1
                },
                alreadyProcessed: false
            };
        },
        async refreshCaptureParty() { snapshotReads++; return { revision: 1, pokemon: [] }; },
        async onBattleEnd() { genericPartyWrites++; return { success: true }; }
    };
    const battle = createBattle(inventory, party);
    battle.wildPokemon.instanceId = "wild-ui-pidgey";
    const options = {
        userId: uid, inventoryService: inventory, partyService: party,
        progressService: { confirmCaughtFromReceipt: async () => ({ success: true }) },
        storage, locks: createLocks(), isCurrentSession: () => true
    };
    battle.captureRecovery = new CaptureRecoveryService(options);

    const originalRandom = Math.random;
    Math.random = () => 0;
    try {
        const firstThrow = battle.throwPokeBall();
        await Promise.race([
            consumeStarted,
            firstThrow.then(() => assert.fail("Battle returned before dispatching the first consume"))
        ]);
        await battle.throwPokeBall();
        const sameAccountTab = new CaptureRecoveryService(options);
        assert.strictEqual((await sameAccountTab.resume({ allowConsume: true })).status, "busy");
        finishConsume({ success: true });
        await firstThrow;
        assert(claimed);
        assert.strictEqual(consumeCalls, 1, "Spamming the throw button consumes once");
        assert.strictEqual(snapshotReads, 1);
        assert.strictEqual(refundCalls, 0);
        assert.strictEqual(genericPartyWrites, 0, "Capture finalization never reuses the generic Party write");
        assert.strictEqual(battle.game.lastBattleResult, "CAUGHT");
        assert.strictEqual(battle.game.state, "NORMAL");
    } finally {
        Math.random = originalRandom;
    }
}

async function run() {
    let rewardCalls = 0;
    let resolveReward;
    const rewardInventory = {
        awardBattleReward(token, level) {
            rewardCalls++;
            assert.strictEqual(token, "battle_token_123");
            assert.strictEqual(level, 5);
            return new Promise((resolve) => { resolveReward = resolve; });
        }
    };
    const winBattle = createBattle(rewardInventory, null);
    const firstFinish = winBattle.finishWithResult("WIN", "Bạn thắng trận!");
    await winBattle.finishWithResult("WIN", "Callback lặp");
    assert.strictEqual(rewardCalls, 1, "Repeated WIN callback must only request one reward");
    resolveReward({ success: true, battleReward: { gold: 63, itemId: "antidote", rarity: "common" } });
    await firstFinish;
    assert(winBattle.messages.some((message) => message.includes("Bạn nhận 63 ₽") && message.includes("Vật phẩm rơi: antidote")));
    assert.strictEqual(winBattle.game.lastBattleResult, "WIN");

    let nonWinRewardCalls = 0;
    for (const result of ["LOSE", "RUN", "CAUGHT", "CANCELLED"]) {
        const nonWinBattle = createBattle({ awardBattleReward: async () => { nonWinRewardCalls++; return { success: true }; } }, null);
        await nonWinBattle.finishWithResult(result, "Battle ended.");
    }
    assert.strictEqual(nonWinRewardCalls, 0, "Non-WIN results must not call Battle Reward API");

    const failedRewardBattle = createBattle({
        awardBattleReward: async () => ({ success: false, message: "Session expired" })
    }, null);
    await failedRewardBattle.finishWithResult("WIN", "Bạn thắng trận!");
    assert(!failedRewardBattle.messages.some((message) => message.includes("Bạn nhận ")));
    assert(failedRewardBattle.messages.some((message) => message.includes("Session expired")));

    await verifyCaptureRequiresDurableStorage();
    await verifyFirstConsumeRejection();
    await verifyCaptureRecovery();
    await verifyCaptureOutcomes();
    await verifyCaptureUi();

    console.log("Mini Battle Economy tests: PASS (reward regression, Capture journal, reload, identity, refund, Pokédex, UI finish)");
}

run().catch((error) => {
    console.error("Mini Battle Economy tests: FAIL", error);
    process.exitCode = 1;
});
