"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { once } = require("node:events");

process.env.NODE_ENV = "test";
process.env.FIREBASE_ENV = "emulator";
process.env.FIREBASE_PROJECT_ID = "demo-poke-engine";
process.env.GCLOUD_PROJECT = "demo-poke-engine";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.CSRF_SECRET = "expected-uid-emulator-test-only-secret";

const express = require("express");
const firebase = require("../config/firebase");
const { identifySession, requireExpectedUid, EXPECTED_UID_PATHS } = require("../middleware/authMiddleware");
const { ensureCsrfCookie, generateCsrfToken } = require("../middleware/csrfMiddleware");
const { createSessionCookie, getSyntheticEmail, signInWithPasswordREST } = require("../services/firebaseAuthService");
const { createInitialEconomyData } = require("../services/economyService");
const { createInitialPartyData } = require("../services/pokemonPartyService");
const { getEffectiveSpecies } = require("../services/pokemonCatalogService");
const PokemonInstance = require("../../public/js/engine/pokemon/pokemonInstance");

const authRoutes = require("../routes/authRoutes");
const economyRoutes = require("../routes/economyRoutes");
const partyRoutes = require("../routes/pokemonPartyRoutes");
const pokedexRoutes = require("../routes/pokedexRoutes");

async function verifyEmulators() {
    const config = firebase.resolveFirebaseEnvironment();
    assert.equal(config.mode, "emulator");
    assert.equal(config.projectId, "demo-poke-engine");
    assert.equal(config.authHost, "127.0.0.1:9099");
    assert.equal(config.firestoreHost, "127.0.0.1:8080");
    const hubResponse = await fetch("http://127.0.0.1:4400/emulators", { signal: AbortSignal.timeout(5000) });
    assert(hubResponse.ok, "Local Emulator hub must be available");
    const hub = await hubResponse.json();
    assert.equal(hub.auth.host, "127.0.0.1");
    assert.equal(hub.auth.port, 9099);
    assert.equal(hub.firestore.host, "127.0.0.1");
    assert.equal(hub.firestore.port, 8080);
    const authResponse = await fetch("http://127.0.0.1:9099/emulator/v1/projects/demo-poke-engine/config", {
        signal: AbortSignal.timeout(5000)
    });
    assert(authResponse.ok, "Auth Emulator must serve demo-poke-engine");
    await authResponse.body?.cancel();
}

function assertProductionOrdering() {
    const source = fs.readFileSync(path.resolve(__dirname, "../../app.js"), "utf8");
    const identity = source.indexOf("app.use(identifySession)");
    const guard = source.indexOf("app.use(EXPECTED_UID_PATHS, requireExpectedUid)");
    const csrf = source.indexOf("app.use(ensureCsrfCookie)");
    const auth = source.indexOf('app.use("/api/auth", authRoutes)');
    assert(identity >= 0 && identity < guard && guard < csrf && csrf < auth,
        "Production must run the UID guard after session identification and before CSRF and routes");
}

function createLoopbackHarness() {
    const app = express();
    app.use(express.json());
    app.use(identifySession);
    app.use(EXPECTED_UID_PATHS, requireExpectedUid);
    app.use(ensureCsrfCookie);
    app.use("/api/auth", authRoutes);
    app.use("/api/economy", economyRoutes);
    app.use("/api/party", partyRoutes);
    app.use("/api/pokedex", pokedexRoutes);
    return app.listen(0, "127.0.0.1");
}

function assertError(result, status, code) {
    assert.equal(result.response.status, status, result.path);
    assert.equal(result.body.success, false, result.path);
    assert.equal(result.body.code, code, result.path);
    assert.equal(Object.hasOwn(result.body, "data"), false, result.path);
}

async function run() {
    await verifyEmulators();
    assertProductionOrdering();
    firebase.initializeFirebaseAdmin();
    const db = firebase.getFirestore();
    const auth = firebase.getAuth();
    const suffix = crypto.randomUUID().replace(/-/g, "");
    const accountUids = [];
    let server;

    async function createAccount(letter) {
        const username = `uid_${letter}_${suffix.slice(0, 10)}`;
        const email = getSyntheticEmail(username);
        const password = `uid-test-${suffix}!`;
        const { uid } = await auth.createUser({ email, password });
        accountUids.push(uid);
        const user = db.collection("users").doc(uid);
        await user.set({ username, isActive: true, character: "red" });
        const { idToken } = await signInWithPasswordREST(email, password);
        const sessionCookie = await createSessionCookie(idToken);
        const gameState = user.collection("gameState");
        const party = gameState.doc("pokemonParty");
        const economy = gameState.doc("economy");
        return {
            uid,
            cookie: `poke.sid=${sessionCookie}`,
            party,
            economy,
            pokedex: gameState.doc("pokedex"),
            attempt: (captureId) => economy.collection("captureAttempts").doc(captureId),
            operation: (captureId) => party.collection("operations").doc(`capture:${captureId}`)
        };
    }

    try {
        const [a, b] = await Promise.all([createAccount("a"), createAccount("b")]);
        server = createLoopbackHarness();
        await once(server, "listening");
        const origin = `http://127.0.0.1:${server.address().port}`;
        process.env.ALLOWED_ORIGINS = origin;

        // Passing B's cookie jar with A's stored UID models a tab whose shared cookies changed.
        async function request(pathname, account, expectedUid, { method = "GET", body, csrf = account?.csrf } = {}) {
            const headers = { Accept: "application/json", Origin: origin };
            if (expectedUid !== undefined) headers["X-Expected-Uid"] = expectedUid;
            if (account) headers.Cookie = account.cookie;
            if (method === "POST") {
                headers["Content-Type"] = "application/json";
                if (csrf) headers["X-CSRF-Token"] = csrf;
            }
            const response = await fetch(origin + pathname, {
                method, headers, body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(10000)
            });
            return { path: pathname, response, body: await response.json() };
        }

        async function setCsrfCookie(account) {
            const result = await request("/api/auth/csrf-token", account, account.uid);
            assert.equal(result.response.status, 200);
            account.csrf = result.body.data.csrfToken;
            // The token route can replace the cookie provisioned earlier in the same response.
            const cookie = result.response.headers.getSetCookie().filter((value) => value.startsWith("poke.csrf=")).at(-1);
            assert(cookie, "CSRF endpoint must issue a cookie for the verified UID");
            const cookiePair = cookie.split(";")[0];
            assert.equal(decodeURIComponent(cookiePair.slice("poke.csrf=".length)), account.csrf);
            account.cookie += "; " + cookiePair;
        }

        async function assertMismatch(pathname, options, account = b) {
            const result = await request(pathname, account, a.uid, options);
            assertError(result, 409, "EXPECTED_UID_MISMATCH");
            assert.equal(result.body.message.includes(b.uid), false, pathname);
            assert.equal(result.response.headers.get("cache-control"), "no-store", pathname);
            assert.deepEqual(result.response.headers.getSetCookie(), [], pathname);
        }

        await setCsrfCookie(a);
        await setCsrfCookie(b);
        const legacyIdentity = await request("/api/auth/me", b);
        assert.equal(legacyIdentity.response.status, 200);
        assert.equal(legacyIdentity.body.data.user.id, b.uid);
        assertError(await request("/api/auth/me", null, a.uid), 401, "UNAUTHORIZED");
        assertError(await request("/api/auth/me", b, ""), 400, "INVALID_EXPECTED_UID");
        assertError(await request("/api/auth/me", b, [a.uid, b.uid]), 400, "INVALID_EXPECTED_UID");

        const captureId = `uid-capture-${suffix}`;
        const consumeId = `uid-consume-${suffix}`;
        const readPaths = [
            "/api/auth/me", "/api/auth/csrf-token", "/api/economy", "/api/party",
            `/api/party/capture/${captureId}`, "/api/pokedex"
        ];
        // Snapshot reads can create Party/Economy defaults. Mismatch must leave B uninitialized.
        for (const pathname of readPaths) await assertMismatch(pathname);
        assert((await db.getAll(b.party, b.economy, b.pokedex)).every((snapshot) => !snapshot.exists));
        const oldCsrfCookie = b.cookie.split(";")[0] + `; poke.csrf=${generateCsrfToken(a.uid)}`;
        await assertMismatch("/api/auth/csrf-token", undefined, { ...b, cookie: oldCsrfCookie });

        const migration = { status: "completed", result: "imported" };
        const setup = db.batch();
        for (const account of [a, b]) {
            setup.set(account.economy, { ...createInitialEconomyData(), items: { poke_ball: 2 }, migration });
            setup.set(account.party, { ...createInitialPartyData(), migration });
        }
        setup.set(b.pokedex, { schemaVersion: 1, entries: { "004": { seen: true, caught: false } } });
        await setup.commit();

        const capturePath = "/api/economy/capture-ball";
        const mutationPath = "/api/party/mutation";
        const mergePath = "/api/pokedex/merge";
        const consume = { captureId, action: "consume", operationId: `consume-${suffix}` };
        const refund = { captureId, action: "refund", operationId: `refund-${suffix}` };
        const [species] = await getEffectiveSpecies(db);
        const pokemon = new PokemonInstance(species, 5).toJSON();
        const mutation = { captureId, expectedRevision: 0, pokemon: [pokemon], activePokemonId: pokemon.instanceId, starterChosen: true };
        const entries = { "001": { seen: true, caught: true } };

        // A legacy B request with no optional header is allowed; B can now legitimately refund or acquire this attempt.
        const legacyConsume = await request(capturePath, b, undefined, { method: "POST", body: consume });
        assert.equal(legacyConsume.response.status, 200, legacyConsume.body.code);
        const bRefs = [b.party, b.economy, b.pokedex, b.attempt(captureId), b.attempt(consumeId), b.operation(captureId)];
        const beforeB = (await db.getAll(...bRefs)).map((doc) => doc.data());

        const staleToken = await request(mergePath, b, b.uid, { method: "POST", body: { entries }, csrf: a.csrf });
        assertError(staleToken, 403, "CSRF_TOKEN_INVALID");
        await assertMismatch(capturePath, { method: "POST", body: { ...consume, captureId: consumeId } });
        await assertMismatch(capturePath, { method: "POST", body: refund });
        await assertMismatch(mutationPath, { method: "POST", body: mutation });
        await assertMismatch(mergePath, { method: "POST", body: { entries } });
        assert.deepEqual((await db.getAll(...bRefs)).map((doc) => doc.data()), beforeB);
        assert((await db.getAll(a.attempt(captureId), a.operation(captureId), a.pokedex)).every((doc) => !doc.exists));

        // A real B receipt for the same capture ID must still be inaccessible to a request expecting A.
        assert.equal((await request(mutationPath, b, b.uid, { method: "POST", body: mutation })).response.status, 200);
        const receiptPath = `/api/party/capture/${captureId}`;
        assert.equal((await request(receiptPath, b, b.uid)).body.data.status, "acquired");
        await assertMismatch(receiptPath);
        const acquiredB = (await db.getAll(...bRefs)).map((doc) => doc.data());

        // Restoring A's cookies resumes the same capture ID and payload only in A's namespace.
        assert.equal((await request(capturePath, a, a.uid, { method: "POST", body: consume })).response.status, 200);
        const acquired = await request(mutationPath, a, a.uid, { method: "POST", body: mutation });
        assert.equal(acquired.response.status, 200);
        const replay = await request(mutationPath, a, a.uid, { method: "POST", body: mutation });
        assert.equal(replay.response.status, 200);
        assert.equal(replay.body.data.alreadyProcessed, true);
        assert.deepEqual(replay.body.data.receipt, acquired.body.data.receipt);
        const party = await request("/api/party", a, a.uid);
        assert.equal(party.body.data.revision, 1);
        assert.deepEqual(party.body.data.pokemon.map((member) => member.instanceId), [pokemon.instanceId]);
        assert.equal((await a.economy.get()).data().items.poke_ball, 1);
        assert.equal((await request(mergePath, a, a.uid, { method: "POST", body: { entries } })).response.status, 200);
        assert.deepEqual((await a.pokedex.get()).data().entries, entries);
        assert.deepEqual((await db.getAll(...bRefs)).map((doc) => doc.data()), acquiredB);

        console.log("Capture Expected UID Emulator tests: PASS (two sessions, guarded GET/POST, Firestore isolation, A replay, legacy client)");
    } finally {
        if (server) await new Promise((resolve) => server.close(resolve));
        try {
            await Promise.all(accountUids.flatMap((uid) => [
                db.recursiveDelete(db.collection("users").doc(uid)),
                auth.deleteUser(uid)
            ]));
        } finally {
            await firebase.cleanupFirebase();
        }
    }
}

run().catch((error) => {
    console.error("Capture Expected UID Emulator tests: FAIL", error);
    process.exitCode = 1;
});
