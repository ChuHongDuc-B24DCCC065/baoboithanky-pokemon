"use strict";

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

process.env.NODE_ENV = "test";
process.env.FIREBASE_ENV = "emulator";
process.env.FIREBASE_PROJECT_ID = "demo-poke-engine";
process.env.GCLOUD_PROJECT = "demo-poke-engine";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

const firebase = require("../config/firebase");
const service = require("../services/pokemonPartyService");
const economy = require("../services/economyService");
const { getEffectiveSpecies } = require("../services/pokemonCatalogService");
const { getCatalogData } = require("../services/pokemonMoveCatalogService");
const PokemonInstance = require("../../public/js/engine/pokemon/pokemonInstance");

async function run() {
    const config = firebase.resolveFirebaseEnvironment();
    assert.equal(config.mode, "emulator");
    assert.equal(config.projectId, "demo-poke-engine");
    assert.equal(config.firestoreHost, "127.0.0.1:8080");
    const hubResponse = await fetch("http://127.0.0.1:4400/emulators", { signal: AbortSignal.timeout(5000) });
    assert(hubResponse.ok);
    const hub = await hubResponse.json();
    assert.equal(hub.firestore.host + ":" + hub.firestore.port, config.firestoreHost);

    firebase.initializeFirebaseAdmin();
    const db = firebase.getFirestore();
    const uid = "evolution_test_" + randomUUID();
    const partyRef = service.getPartyDocumentRef(db, uid);
    const boxRef = partyRef.parent.doc("pokemonBox");
    const economyRef = economy.getEconomyDocumentRef(db, uid);
    try {
        const species = await getEffectiveSpecies(db);
        const catalog = getCatalogData(species);
        PokemonInstance.configureMoveCatalog(catalog.moves, catalog.learnsets, PokemonInstance.MOVE_VERSION_GROUP);
        const byId = new Map(species.map((entry) => [entry.id, entry]));
        const lead = new PokemonInstance(byId.get("004"), 30);
        lead.instanceId = "charmander_ready";
        lead.currentHp -= 7;
        lead.exp = 25;
        lead.moves = [{ moveId: "EMBER", currentPp: 4 }, { moveId: "DRAGON_RAGE", currentPp: 2 }];
        const low = new PokemonInstance(byId.get("004"), 15);
        low.instanceId = "charmander_low";
        const fainted = new PokemonInstance(byId.get("004"), 30);
        fainted.instanceId = "charmander_fainted";
        fainted.currentHp = 0;
        fainted.faintedAt = Date.now();
        await partyRef.set({
            ...service.createInitialPartyData(), pokemon: [lead.toJSON(), low.toJSON(), fainted.toJSON()],
            activePokemonId: lead.instanceId, starterChosen: true,
            migration: { status: "completed", result: "imported" }
        });
        await economyRef.set({...economy.createInitialEconomyData(),items:{evolution_stone:20},migration:{status:"completed",result:"imported"}});
        const evolve = (instanceId, operationId, expectedRevision = 0) => ({ instanceId, operationId, expectedRevision });
        await assert.rejects(service.evolvePartyPokemon(uid, evolve(low.instanceId, "too_low_level"), db),
            { code: "EVOLUTION_INELIGIBLE" });
        const payload = evolve(lead.instanceId, "evolve_charmander");
        const [first, retry] = await Promise.all([
            service.evolvePartyPokemon(uid, payload, db), service.evolvePartyPokemon(uid, payload, db)
        ]);
        assert.deepEqual([first.alreadyProcessed, retry.alreadyProcessed].sort(), [false, true]);
        assert.equal(first.receipt.speciesId, "005");
        assert.equal(first.party.revision, 1);
        assert.equal(first.party.activePokemonId, lead.instanceId);
        const evolved = (await service.getPartySnapshot(uid, db)).pokemon[0];
        assert.equal(evolved.instanceId, lead.instanceId);
        assert.equal(evolved.speciesId, "005");
        assert.equal(evolved.level, 30);
        assert.equal(evolved.exp, 25);
        assert.equal(evolved.maxHp - evolved.currentHp, 7);
        assert.deepEqual(evolved.moves, lead.moves);
        assert.equal(evolved.caughtAt, lead.caughtAt);
        await assert.rejects(service.evolvePartyPokemon(uid, { ...payload, instanceId: low.instanceId }, db),
            { code: "EVOLUTION_OPERATION_CONFLICT" });
        await assert.rejects(service.evolvePartyPokemon(uid, evolve(lead.instanceId, "already_evolved", 1), db),
            { code: "EVOLUTION_INELIGIBLE" });

        const faintResult = await service.evolvePartyPokemon(uid, evolve(fainted.instanceId, "evolve_fainted", 1), db);
        assert.equal(faintResult.party.pokemon[2].currentHp, 0);
        assert.equal(faintResult.party.pokemon[2].faintedAt, fainted.faintedAt);
        const deposited = await service.transferPokemonBox(uid, {
            operationId: "deposit_evolved", direction: "deposit", instanceId: lead.instanceId,
            expectedPartyRevision: 2, expectedBoxRevision: 0
        }, db);
        assert.deepEqual(deposited.box.pokemon[0], evolved);
        await assert.rejects(service.evolvePartyPokemon(uid, evolve(lead.instanceId, "evolve_in_box", 3), db),
            { code: "EVOLUTION_MEMBER_NOT_FOUND" });
        await service.transferPokemonBox(uid, {
            operationId: "withdraw_evolved", direction: "withdraw", instanceId: lead.instanceId,
            expectedPartyRevision: 3, expectedBoxRevision: 1
        }, db);
        const current = await service.getPartySnapshot(uid, db);
        const { pokemon, activePokemonId, starterChosen, revision } = current;
        const saved = await service.mutateParty(uid, {
            operationId: "save_inherited_move", expectedRevision: revision, pokemon, activePokemonId, starterChosen
        }, db);
        assert.deepEqual(saved.pokemon.find((entry) => entry.instanceId === lead.instanceId).moves, lead.moves);
        const replay = await service.evolvePartyPokemon(uid, payload, db);
        assert.equal(replay.receipt.revision, 1);
        assert.equal(replay.party.revision, saved.revision);

        const steps = require("../../public/js/engine/pokemon/evolutionRules").list()
            .filter(r=>r.requiredItemId==="evolution_stone").map(r=>[r.fromSpeciesId,r.toSpeciesId,r.minimumLevel]);
        const seedParty = (members) => partyRef.set({
            ...service.createInitialPartyData(), pokemon: members.map((member) => member.toJSON()),
            activePokemonId: members[0].instanceId, starterChosen: true,
            migration: { status: "completed", result: "imported" }
        });
        for (const [from, to, level] of steps) {
            await economyRef.update({items:{evolution_stone:2}});
            const below = new PokemonInstance(byId.get(from), level - 1);
            const eligible = new PokemonInstance(byId.get(from), level);
            await seedParty([below, eligible]);
            await assert.rejects(service.evolvePartyPokemon(uid, evolve(below.instanceId, `below_${from}`), db),
                { code: "EVOLUTION_INELIGIBLE" });
            const result = await service.evolvePartyPokemon(uid, evolve(eligible.instanceId, `at_level_${from}`), db);
            assert.equal(result.receipt.fromSpeciesId, from);
            assert.equal(result.receipt.speciesId, to);
            assert.equal(result.party.revision, 1);
            assert.deepEqual(result.party.pokemon[1].moves, eligible.moves);
            assert.deepEqual(result.party.pokemon[1].types, byId.get(to).types);
        }

        await economyRef.update({items:{evolution_stone:3}});
        const squirtle = new PokemonInstance(byId.get("007"), 75);
        const companion = new PokemonInstance(byId.get("005"), 30);
        companion.moves=[{moveId:"EMBER",currentPp:2},{moveId:"FLAME_BURST",currentPp:1}];
        squirtle.moves = [{ moveId: "IRON_DEFENSE", currentPp: 3 }, { moveId: "BITE", currentPp: 5 }];
        await seedParty([squirtle, companion]);
        const firstStep = evolve(squirtle.instanceId, "squirtle_first_step");
        const wartortle = await service.evolvePartyPokemon(uid, firstStep, db);
        assert.equal(wartortle.party.pokemon[0].speciesId, "008");
        assert.deepEqual(wartortle.party.pokemon[0].moves, squirtle.moves);
        await assert.rejects(service.evolvePartyPokemon(uid, evolve(squirtle.instanceId, "squirtle_stale_tab"), db),
            { code: "EVOLUTION_REVISION_CONFLICT" });
        const blastoise = await service.evolvePartyPokemon(uid, evolve(squirtle.instanceId, "squirtle_second_step", 1), db);
        assert.equal(blastoise.party.pokemon[0].speciesId, "009");
        assert.deepEqual(blastoise.party.pokemon[0].moves, squirtle.moves);
        const firstStepReplay = await service.evolvePartyPokemon(uid, firstStep, db);
        assert.equal(firstStepReplay.receipt.speciesId, "008");
        assert.equal(firstStepReplay.party.pokemon[0].speciesId, "009");
        assert.equal(firstStepReplay.party.revision, 2);

        const transfer = { instanceId: squirtle.instanceId };
        const { box } = await service.getPokemonBox(uid, db);
        const boxed = await service.transferPokemonBox(uid, {
            ...transfer, operationId: "deposit_blastoise", direction: "deposit",
            expectedPartyRevision: 2, expectedBoxRevision: box.revision
        }, db);
        assert.deepEqual(boxed.box.pokemon.find((entry) => entry.instanceId === squirtle.instanceId).moves, squirtle.moves);
        const withdrawn = await service.transferPokemonBox(uid, {
            ...transfer, operationId: "withdraw_blastoise", direction: "withdraw",
            expectedPartyRevision: boxed.party.revision, expectedBoxRevision: boxed.box.revision
        }, db);
        const { activePokemonId: leader, starterChosen: chosen } = withdrawn.party;
        const saveParty = (operationId, expectedRevision, partyPokemon) => service.mutateParty(uid, {
            operationId, expectedRevision, pokemon: partyPokemon, activePokemonId: leader, starterChosen: chosen
        }, db);
        const retained = await saveParty("save_blastoise", withdrawn.party.revision, withdrawn.party.pokemon);
        assert.deepEqual(retained.pokemon.find((entry) => entry.instanceId === squirtle.instanceId).moves, squirtle.moves);
        const withoutInheritedMove = retained.pokemon.map((entry) => entry.instanceId === companion.instanceId
            ? { ...entry, moves: entry.moves.filter((move) => move.moveId !== "FLAME_BURST") }
            : entry);
        const removed = await saveParty("forget_flame_burst", retained.revision, withoutInheritedMove);
        await assert.rejects(saveParty("inject_flame_burst", removed.revision, retained.pokemon),
            { code: "INVALID_POKEMON_MOVES" });

        const pikachu = new PokemonInstance(byId.get("025"), 30);
        pikachu.moves = [{ moveId: "ELECTRO_BALL", currentPp: 2 }, { moveId: "THUNDER_SHOCK", currentPp: 6 }];
        pikachu.exp = 32;
        pikachu.currentHp -= 5;
        await seedParty([pikachu, companion]);
        await economyRef.set({
            ...economy.createInitialEconomyData(), items: { thunder_stone: 1, water_stone: 1 },
            migration: { status: "completed", result: "imported" }
        });
        const stoneUse = {
            operationId: "evolve_with_thunder_stone", expectedRevision: 0,
            itemId: "thunder_stone", instanceId: pikachu.instanceId
        };
        await assert.rejects(service.evolvePartyPokemon(uid, evolve(pikachu.instanceId, "no_free_raichu"), db),
            { code: "EVOLUTION_INELIGIBLE" });
        await assert.rejects(economy.useInventoryItem(uid, {
            operationId: "no_generic_thunder_stone", itemId: stoneUse.itemId
        }, db), { code: "ITEM_NOT_USABLE" });
        await assert.rejects(economy.evolveWithStone(uid, { ...stoneUse, itemId: "water_stone" }, db),
            { code: "EVOLUTION_INELIGIBLE" });
        await assert.rejects(economy.evolveWithStone(uid, { ...stoneUse, instanceId: companion.instanceId }, db),
            { code: "EVOLUTION_INELIGIBLE" });
        assert.equal((await economyRef.get()).data().items.thunder_stone, 1);
        assert.equal((await economyRef.get()).data().items.water_stone, 1);
        assert.equal((await partyRef.get()).data().revision, 0);

        const [stoneFirst, stoneOtherTab] = await Promise.allSettled([
            economy.evolveWithStone(uid, stoneUse, db),
            economy.evolveWithStone(uid, { ...stoneUse, operationId: "evolve_other_tab" }, db)
        ]);
        const stoneRace = [stoneFirst, stoneOtherTab];
        const winner = stoneRace.find((entry) => entry.status === "fulfilled")?.value;
        assert(winner);
        assert.equal(stoneRace.find((entry) => entry.status === "rejected")?.reason.code, "REVISION_CONFLICT");
        const settledPayload = { ...stoneUse, operationId: winner.receipt.operationId };
        assert.equal(winner.receipt.fromSpeciesId, "025");
        assert.equal(winner.receipt.speciesId, "026");
        const savedParty = (await partyRef.get()).data();
        assert.equal(savedParty.revision, 1);
        assert.equal(savedParty.pokemon.length, 2);
        assert.equal(savedParty.activePokemonId, pikachu.instanceId);
        const raichu = savedParty.pokemon[0];
        assert.equal(raichu.speciesId, "026");
        assert.equal(raichu.instanceId, pikachu.instanceId);
        assert.equal(raichu.level, pikachu.level);
        assert.equal(raichu.exp, pikachu.exp);
        assert.equal(raichu.maxHp - raichu.currentHp, 5);
        assert.deepEqual(raichu.moves, pikachu.moves);
        assert.equal((await economyRef.get()).data().items.thunder_stone, undefined);
        const receiptRef = economyRef.collection("operations").doc("evolve-with-stone:" + settledPayload.operationId);
        assert.deepEqual((await receiptRef.get()).data().receipt, winner.receipt);
        const retriedStone = await economy.evolveWithStone(uid, settledPayload, db);
        assert.equal(retriedStone.alreadyProcessed, true);
        assert.deepEqual(retriedStone.receipt, winner.receipt);
        assert.equal(retriedStone.party.revision, 1);
        assert.equal(retriedStone.economy.items.thunder_stone, undefined);
        await assert.rejects(economy.evolveWithStone(uid, { ...settledPayload, instanceId: companion.instanceId }, db),
            { code: "EVOLUTION_OPERATION_CONFLICT" });

        const raichuBox = await service.getPokemonBox(uid, db);
        const storedRaichu = await service.transferPokemonBox(uid, {
            instanceId: pikachu.instanceId, operationId: "deposit_raichu", direction: "deposit",
            expectedPartyRevision: 1, expectedBoxRevision: raichuBox.box.revision
        }, db);
        const returnedRaichu = await service.transferPokemonBox(uid, {
            instanceId: pikachu.instanceId, operationId: "withdraw_raichu", direction: "withdraw",
            expectedPartyRevision: storedRaichu.party.revision, expectedBoxRevision: storedRaichu.box.revision
        }, db);
        const currentRaichuParty = returnedRaichu.party;
        const afterRaichuSave = await service.mutateParty(uid, {
            operationId: "save_raichu_moves", expectedRevision: currentRaichuParty.revision,
            pokemon: currentRaichuParty.pokemon, activePokemonId: currentRaichuParty.activePokemonId, starterChosen: true
        }, db);
        assert.deepEqual(afterRaichuSave.pokemon.find((entry) => entry.instanceId === pikachu.instanceId).moves, pikachu.moves);

        const newStoneSteps = [
            ["thunder_stone","133","135"], ["fire_stone", "037", "038"], ["fire_stone", "058", "059"], ["fire_stone", "133", "136"],
            ["water_stone", "061", "062"], ["water_stone", "090", "091"], ["water_stone", "120", "121"], ["water_stone", "133", "134"],
            ["leaf_stone", "044", "045"], ["leaf_stone", "070", "071"], ["leaf_stone", "102", "103"],
            ["moon_stone", "030", "031"], ["moon_stone", "033", "034"], ["moon_stone", "035", "036"], ["moon_stone", "039", "040"]
        ];
        const seedStones = (items) => economyRef.set({
            ...economy.createInitialEconomyData(), items,
            migration: { status: "completed", result: "imported" }
        });
        for (const [itemId, from, to] of newStoneSteps) {
            const rule=require("../../public/js/engine/pokemon/evolutionRules").forStone(from,itemId);
            const member = new PokemonInstance(byId.get(from), rule.minimumLevel);
            member.moves[0].currentPp -= 1;
            await seedParty([member, companion]);
            await seedStones({ [itemId]: rule.quantity });
            const payload = { operationId: `stone_branch_${to}`, expectedRevision: 0, itemId, instanceId: member.instanceId };
            const result = await economy.evolveWithStone(uid, payload, db);
            assert.equal(result.receipt.fromSpeciesId, from);
            assert.equal(result.receipt.speciesId, to);
            assert.equal(result.party.revision, 1);
            assert.equal(result.party.pokemon[0].instanceId, member.instanceId);
            assert.deepEqual(result.party.pokemon[0].moves, member.moves);
            assert.deepEqual(result.economy.items, {});
            const replay = await economy.evolveWithStone(uid, payload, db);
            assert.equal(replay.alreadyProcessed, true);
            assert.equal(replay.party.revision, 1);
            assert.deepEqual(replay.receipt, result.receipt);
        }

        const eevee = new PokemonInstance(byId.get("133"), 30);
        eevee.moves = [{ moveId: "COVET", currentPp: 3 }];
        await seedParty([eevee, companion]);
        await seedStones({ fire_stone: 1, water_stone: 1 });
        const eeveeRequests = [
            { operationId: "eevee_fire_race", expectedRevision: 0, itemId: "fire_stone", instanceId: eevee.instanceId },
            { operationId: "eevee_water_race", expectedRevision: 0, itemId: "water_stone", instanceId: eevee.instanceId }
        ];
        const branches = await Promise.allSettled(eeveeRequests.map((payload) => economy.evolveWithStone(uid, payload, db)));
        const successfulIndex = branches.findIndex((entry) => entry.status === "fulfilled");
        assert.notEqual(successfulIndex, -1);
        const otherIndex = 1 - successfulIndex;
        assert.equal(branches[otherIndex].status, "rejected");
        assert.equal(branches[otherIndex].reason.code, "REVISION_CONFLICT");
        const accepted = eeveeRequests[successfulIndex];
        const remainingItem = eeveeRequests[otherIndex].itemId;
        const branchParty = (await partyRef.get()).data();
        assert.equal(branchParty.revision, 1);
        assert.equal(branchParty.pokemon[0].speciesId, accepted.itemId === "fire_stone" ? "136" : "134");
        assert.deepEqual(branchParty.pokemon[0].moves, eevee.moves);
        await assert.rejects(economy.evolveWithStone(uid, { ...accepted, itemId: remainingItem }, db),
            { code: "EVOLUTION_OPERATION_CONFLICT" });
        assert.deepEqual((await economyRef.get()).data().items, { [remainingItem]: 1 });
        const eeveeBox = await service.getPokemonBox(uid, db);
        const deposit = await service.transferPokemonBox(uid, {
            instanceId: eevee.instanceId, operationId: "deposit_evolved_eevee", direction: "deposit",
            expectedPartyRevision: 1, expectedBoxRevision: eeveeBox.box.revision
        }, db);
        const withdrawal = await service.transferPokemonBox(uid, {
            instanceId: eevee.instanceId, operationId: "withdraw_evolved_eevee", direction: "withdraw",
            expectedPartyRevision: deposit.party.revision, expectedBoxRevision: deposit.box.revision
        }, db);
        const saveEevee = await service.mutateParty(uid, {
            operationId: "save_evolved_eevee", expectedRevision: withdrawal.party.revision,
            pokemon: withdrawal.party.pokemon, activePokemonId: withdrawal.party.activePokemonId, starterChosen: true
        }, db);
        assert.deepEqual(saveEevee.pokemon.find((entry) => entry.instanceId === eevee.instanceId).moves, eevee.moves);
        const candy=new PokemonInstance(byId.get('004'),29);
        candy.exp=PokemonInstance.threshold(29)-350;
        await seedParty([candy]);
        await seedStones({exp_candy:100,rare_candy:2});
        const batch={operationId:'growth_batch_123',itemId:'exp_candy',instanceId:candy.instanceId,quantity:100,expectedRevision:0,moveChoices:{}};
        const used=await economy.useExpCandy(uid,batch,db);
        assert.equal(used.party.pokemon[0].level,30);
        assert.equal(used.economy.items.exp_candy,98);
        assert((await economy.useExpCandy(uid,batch,db)).alreadyProcessed);
        await assert.rejects(economy.useExpCandy(uid,{...batch,expectedRevision:1,operationId:'locked_batch_123'},db),{code:'EXP_CANDY_MAX_LEVEL'});
        for(const quantity of [-1,0,1.1,1000,null]){
            await assert.rejects(economy.useExpCandy(uid,{...batch,quantity},db),{code:"INVALID_QUANTITY"});
        }
        const rare=new PokemonInstance(byId.get('001'),19);
        rare.exp=25;
        await seedParty([rare]);
        const one={operationId:'rare_level_19',expectedRevision:0,itemId:'rare_candy',instanceId:rare.instanceId,moveChoices:{}};
        const level20=await economy.useRareCandy(uid,one,db);
        assert.equal(level20.party.pokemon[0].level,20);
        assert.equal(level20.party.pokemon[0].exp,25);
        await assert.rejects(economy.useRareCandy(uid,{...one,operationId:'rare_level_20',expectedRevision:1},db),{code:'RARE_CANDY_MAX_LEVEL'});
        assert.equal((await economyRef.get()).get('items.rare_candy'),1);
        const waiting=new PokemonInstance(byId.get('005'),60);
        await seedParty([waiting]);
        await seedStones({evolution_stone:1});
        await assert.rejects(service.evolvePartyPokemon(uid,evolve(waiting.instanceId,'insufficient_second'),db),{code:'ITEM_NOT_OWNED'});
        assert.equal((await economyRef.get()).get('items.evolution_stone'),1);
        // Chiêu chờ học phải tồn tại qua lần đọc mới và chỉ được giải quyết một lần.
        const trainee=new PokemonInstance(byId.get('004'),29);
        trainee.moves=[{moveId:"EMBER",currentPp:3}];
        await seedParty([trainee]);
        const pending={instanceId:trainee.instanceId,moveId:"FLAME_BURST"};
        await partyRef.update({pendingMoves:[pending]});
        assert.deepEqual((await service.getPartySnapshot(uid,db)).pendingMoves,[pending]);
        const learn={...pending,expectedRevision:0,slot:0};
        const changed=await service.resolveMove(uid,learn,db);
        assert(changed.pokemon[0].moves.some(m=>m.moveId===pending.moveId));
        assert.deepEqual(changed.pendingMoves,[]);
        await assert.rejects(service.resolveMove(uid,learn,db),{code:"REVISION_CONFLICT"});
        const settings=require('../../public/js/engine/pokemon/evolutionRules');
        settings.applyOverrides({}, {}, {linear:10});
        rare.level=19;
        rare.exp=920;
        rare.gainRareCandyLevel();
        assert.deepEqual([rare.level,rare.exp],[20,920]);
        settings.applyOverrides();
        const legacy=new PokemonInstance(byId.get('143'),80);legacy.exp=200;
        assert.equal(legacy.gainExp(500).expGained,0);
        assert.deepEqual([legacy.level,legacy.exp],[80,200]);
        await seedParty([legacy]);
        process.env.WILD_SHARED='1';
        await assert.rejects(service.mutateParty(uid,{operationId:'unauthorized_level',expectedRevision:0,
            pokemon:[{...legacy.toJSON(),exp:201}],activePokemonId:legacy.instanceId,starterChosen:true},db),{code:'GROWTH_CONFLICT'});
        console.log("Pokémon Evolution Emulator: PASS");
    } finally {
        await Promise.all([db.recursiveDelete(partyRef), db.recursiveDelete(economyRef), boxRef.delete()]);
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
