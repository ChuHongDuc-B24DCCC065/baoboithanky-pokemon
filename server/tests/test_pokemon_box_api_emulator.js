"use strict";

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");

process.env.NODE_ENV = "test";
process.env.FIREBASE_ENV = "emulator";
process.env.FIREBASE_PROJECT_ID = "demo-poke-engine";
process.env.GCLOUD_PROJECT = "demo-poke-engine";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.CSRF_SECRET = randomUUID();

const express = require("express");
const firebase = require("../config/firebase");
const { identifySession, EXPECTED_UID_PATHS, requireExpectedUid } = require("../middleware/authMiddleware");
const { generateCsrfToken } = require("../middleware/csrfMiddleware");
const { createSessionCookie, signInWithPasswordREST } = require("../services/firebaseAuthService");
const { createInitialPartyData } = require("../services/pokemonPartyService");
const { getEffectiveSpecies } = require("../services/pokemonCatalogService");
const { getCatalogData } = require("../services/pokemonMoveCatalogService");
const PokemonInstance = require("../../public/js/engine/pokemon/pokemonInstance");
const partyRoutes = require("../routes/pokemonPartyRoutes");

async function run() {
    const config = firebase.resolveFirebaseEnvironment();
    assert.equal(config.mode, "emulator");
    assert.equal(config.projectId, "demo-poke-engine");
    assert.equal(config.authHost, "127.0.0.1:9099");
    assert.equal(config.firestoreHost, "127.0.0.1:8080");
    const hubResponse = await fetch("http://127.0.0.1:4400/emulators", { signal: AbortSignal.timeout(5000) });
    assert(hubResponse.ok);
    const hub = await hubResponse.json();
    assert.equal(hub.auth.host + ":" + hub.auth.port, config.authHost);
    assert.equal(hub.firestore.host + ":" + hub.firestore.port, config.firestoreHost);

    firebase.initializeFirebaseAdmin();
    const db = firebase.getFirestore();
    const auth = firebase.getAuth();
    const suffix = randomUUID();
    let userRef;
    let server;
    try {
        const email = `pokemon-box-${suffix}@example.test`;
        const password = `test-only-${suffix}!`;
        const { uid } = await auth.createUser({ email, password });
        userRef = db.collection("users").doc(uid);
        await userRef.set({ username: "box_test", isActive: true });
        const { idToken } = await signInWithPasswordREST(email, password);
        const session = await createSessionCookie(idToken);
        const csrf = generateCsrfToken(uid);
        const gameState = userRef.collection("gameState");
        const partyRef = gameState.doc("pokemonParty");
        const boxRef = gameState.doc("pokemonBox");
        const species = await getEffectiveSpecies(db);
        const catalog = getCatalogData(species);
        PokemonInstance.configureMoveCatalog(catalog.moves, catalog.learnsets, PokemonInstance.MOVE_VERSION_GROUP);
        const lead = new PokemonInstance(species[0], 5);
        lead.instanceId = "box_test_lead";
        lead.exp = 27;
        lead.currentHp -= 3;
        lead.moves[0].currentPp -= 1;
        const reserve = new PokemonInstance(species[1], 5);
        reserve.instanceId = "box_test_reserve";
        const before = lead.toJSON();
        await partyRef.set({
            ...createInitialPartyData(), pokemon: [before, reserve.toJSON()],
            activePokemonId: lead.instanceId, starterChosen: true,
            migration: { status: "completed", result: "imported" }
        });

        const app = express();
        app.use(express.json());
        app.use(identifySession);
        app.use(EXPECTED_UID_PATHS, requireExpectedUid);
        app.use("/api/party", partyRoutes);
        server = app.listen(0, "127.0.0.1");
        await once(server, "listening");
        const origin = `http://127.0.0.1:${server.address().port}`;
        process.env.ALLOWED_ORIGINS = origin;
        async function request(path, body, options = {}) {
            const headers = { Origin: origin, "Content-Type": "application/json" };
            if (options.authenticated !== false) headers.Cookie = `poke.sid=${session}; poke.csrf=${encodeURIComponent(csrf)}`;
            if (options.csrf !== false) headers["X-CSRF-Token"] = csrf;
            if (options.uid) headers["X-Expected-Uid"] = options.uid;
            const response = await fetch(origin + "/api/party" + path, {
                method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined,
                signal: AbortSignal.timeout(15000)
            });
            return { status: response.status, ...await response.json() };
        }
        const move = (operationId, direction, instanceId, expectedPartyRevision, expectedBoxRevision) =>
            ({ operationId, direction, instanceId, expectedPartyRevision, expectedBoxRevision });

        const first = move("box_send_lead", "deposit", lead.instanceId, 0, 0);
        assert.equal((await request("/box", null, { authenticated: false })).status, 401);
        assert.equal((await request("/box", null, { uid: "other-uid" })).code, "EXPECTED_UID_MISMATCH");
        assert.equal((await request("/box/transfer", first, { csrf: false })).status, 403);
        assert.deepEqual((await request("/box")).data.box, { revision: 0, pokemon: [], capacity: 30 });
        const copies = await Promise.all([request("/box/transfer", first), request("/box/transfer", first)]);
        assert.deepEqual(copies.map((entry) => entry.data.alreadyProcessed).sort(), [false, true]);
        const deposited = copies[0].data;
        assert.equal(deposited.party.activePokemonId, reserve.instanceId);
        assert.equal(deposited.party.revision, 1);
        assert.deepEqual(deposited.box.pokemon, [before]);
        assert.deepEqual((await boxRef.get()).data().pokemon, [before]);
        assert.equal((await request("/box/transfer", { ...first, direction: "withdraw" })).code, "BOX_OPERATION_CONFLICT");
        assert.equal((await request("/box/transfer", move("box_last_healthy", "deposit", reserve.instanceId, 1, 1))).code, "BOX_LAST_HEALTHY");
        assert.equal((await request("/mutation", {
            operationId: "box_duplicate_party", expectedRevision: 1, pokemon: [reserve.toJSON(), before],
            activePokemonId: reserve.instanceId, starterChosen: true
        })).code, "BOX_MEMBER_CONFLICT");

        const withdrew = await request("/box/transfer", move("box_withdraw_lead", "withdraw", lead.instanceId, 1, 1));
        assert.equal(withdrew.status, 200);
        assert.deepEqual(withdrew.data.party.pokemon[1], before);
        assert.deepEqual(withdrew.data.box.pokemon, []);
        const replay = await request("/box/transfer", first);
        assert.equal(replay.data.alreadyProcessed, true);
        assert.equal(replay.data.receipt.boxRevision, 1);
        assert.equal(replay.data.box.revision, 2);
        assert.deepEqual(replay.data.box.pokemon, []);
        assert.equal((await request("/box/transfer", move("box_stale_revision", "deposit", lead.instanceId, 1, 1))).code, "BOX_REVISION_CONFLICT");

        const fillers = Array.from({ length: 30 }, (_, i) => ({ ...before, instanceId: `box_filler_${i}` }));
        await boxRef.update({ pokemon: fillers });
        assert.equal((await request("/box/transfer", move("box_is_full", "deposit", lead.instanceId, 2, 2))).code, "BOX_FULL");
        await partyRef.update({ pokemon: [
            reserve.toJSON(), before, ...Array.from({ length: 4 }, (_, i) => ({ ...before, instanceId: `party_filler_${i}` }))
        ] });
        assert.equal((await request("/box/transfer", move("box_party_is_full", "withdraw", fillers[0].instanceId, 2, 2))).code, "PARTY_FULL");
        assert.deepEqual((await boxRef.get()).data().pokemon, fillers);
        console.log("Pokémon Box API Emulator: PASS");
    } finally {
        if (server) await new Promise((resolve) => server.close(resolve));
        if (userRef) {
            await db.recursiveDelete(userRef);
            await auth.deleteUser(userRef.id);
        }
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
