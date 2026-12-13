"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

process.env.NODE_ENV = "test";
process.env.FIREBASE_ENV = "emulator";
process.env.FIREBASE_PROJECT_ID = "demo-poke-engine";
process.env.GCLOUD_PROJECT = "demo-poke-engine";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

const firebase = require("../config/firebase");
const pokedexService = require("../services/pokedexService");
const pokedexController = require("../controllers/pokedexController");
const pokedexRoutes = require("../routes/pokedexRoutes");
const { requireAuth } = require("../middleware/authMiddleware");
const { csrfProtection } = require("../middleware/csrfMiddleware");

function mockResponse() {
    return {
        statusCode: 200,
        payload: null,
        status(code) { this.statusCode = code; return this; },
        json(payload) { this.payload = payload; return this; }
    };
}

async function run() {
    const environment = firebase.resolveFirebaseEnvironment();
    assert.strictEqual(environment.mode, "emulator");
    assert.strictEqual(environment.projectId, "demo-poke-engine");
    firebase.initializeFirebaseAdmin();
    const db = firebase.getFirestore();
    const suffix = crypto.randomUUID().replace(/-/g, "");
    const uid = `pokedex_test_${suffix}`;
    const otherUid = `pokedex_other_${suffix}`;
    const userRefs = [uid, otherUid].map((userUid) => db.collection("users").doc(userUid));

    try {
        const initial = await pokedexService.getPokedex(uid, db);
        assert.deepStrictEqual(initial.entries, {});

        const firstMerge = await pokedexService.mergePokedex(uid, {
            "001": { seen: true, caught: false }
        }, db);
        assert.deepStrictEqual(firstMerge["001"], { seen: true, caught: false });

        const incoming = {
            "001": { seen: false, caught: true },
            "002": { seen: false, caught: true }
        };
        const merged = await pokedexService.mergePokedex(uid, incoming, db);
        assert.deepStrictEqual(merged["001"], { seen: true, caught: true }, "Union must preserve existing flags and caught must imply seen");
        assert.deepStrictEqual(merged["002"], { seen: true, caught: true }, "Caught entries must imply seen");

        const repeated = await pokedexService.mergePokedex(uid, incoming, db);
        assert.deepStrictEqual(repeated, merged, "Repeating the same merge must return the same entries");

        for (const invalidKey of ["000", "152", "003-mega"]) {
            await assert.rejects(
                pokedexService.mergePokedex(uid, { [invalidKey]: { seen: true, caught: false } }, db),
                (error) => error.statusCode === 400 && error.code === "INVALID_POKEDEX_PAYLOAD"
            );
        }
        assert.deepStrictEqual(await pokedexService.getPokedex(uid, db), { schemaVersion: 1, entries: merged });

        const isolated = await pokedexService.getPokedex(otherUid, db);
        assert.deepStrictEqual(isolated.entries, {}, "Different UIDs must not share Pokédex entries");

        const getLayer = pokedexRoutes.stack.find((layer) => layer.route && layer.route.path === "/");
        const mergeLayer = pokedexRoutes.stack.find((layer) => layer.route && layer.route.path === "/merge");
        assert(getLayer && getLayer.route.methods.get);
        assert.strictEqual(getLayer.route.stack[0].handle, requireAuth);
        assert(mergeLayer && mergeLayer.route.methods.post);
        assert.strictEqual(mergeLayer.route.stack[0].handle, requireAuth);
        assert.strictEqual(mergeLayer.route.stack[1].handle, csrfProtection);
        const appSource = fs.readFileSync(path.join(__dirname, "../../app.js"), "utf8");
        assert.match(appSource, /app\.use\(["']\/api\/pokedex["'],\s*pokedexRoutes\)/);

        const unauthResponse = mockResponse();
        let authNextCalled = false;
        await requireAuth({ method: "GET", path: "/api/pokedex", originalUrl: "/api/pokedex", headers: {} }, unauthResponse, () => {
            authNextCalled = true;
        });
        assert.strictEqual(authNextCalled, false);
        assert.strictEqual(unauthResponse.statusCode, 401);

        const controllerResponse = mockResponse();
        await pokedexController.getPokedex({ user: { uid } }, controllerResponse);
        assert.strictEqual(controllerResponse.statusCode, 200);
        assert.deepStrictEqual(controllerResponse.payload.data.entries, merged);
    } finally {
        for (const userRef of userRefs) {
            try { await db.recursiveDelete(userRef); } catch (_) { /* Emulator cleanup only. */ }
        }
        await firebase.cleanupFirebase();
    }
}

run().catch((error) => {
    console.error("Pokédex API Emulator tests: FAIL", error);
    process.exitCode = 1;
});
