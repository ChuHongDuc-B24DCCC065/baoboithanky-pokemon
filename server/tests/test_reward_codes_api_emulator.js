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
process.env.CSRF_SECRET = "reward-code-emulator-test-only-secret";

const express = require("express");
const firebase = require("../config/firebase");
const { identifySession, EXPECTED_UID_PATHS, requireExpectedUid } = require("../middleware/authMiddleware");
const { ensureCsrfCookie, generateCsrfToken } = require("../middleware/csrfMiddleware");
const { createSessionCookie, signInWithPasswordREST } = require("../services/firebaseAuthService");
const { createInitialEconomyData } = require("../services/economyService");
const adminRoutes = require("../routes/adminRoutes");
const economyRoutes = require("../routes/economyRoutes");

async function run() {
    const config = firebase.resolveFirebaseEnvironment();
    assert.equal(config.mode, "emulator");
    assert.equal(config.projectId, "demo-poke-engine");
    assert.equal(config.authHost, "127.0.0.1:9099");
    assert.equal(config.firestoreHost, "127.0.0.1:8080");
    const hub = await fetch("http://127.0.0.1:4400/emulators", { signal: AbortSignal.timeout(5000) });
    assert(hub.ok);
    const { auth: authEmulator, firestore } = await hub.json();
    assert.equal(authEmulator.host + ":" + authEmulator.port, config.authHost);
    assert.equal(firestore.host + ":" + firestore.port, config.firestoreHost);

    firebase.initializeFirebaseAdmin();
    const db = firebase.getFirestore();
    const auth = firebase.getAuth();
    const suffix = randomUUID().slice(0, 12).toUpperCase();
    const users = [];
    const codes = ["MAIN", "RACE", "EXPIRED", "FULL", "DISABLED"].map((name) => `${name}-${suffix}`);
    const [main, race, expired, full, disabled] = codes;
    const adminPath = "/api/admin/reward-codes";
    const redeemPath = "/api/economy/redeem-code";
    let server;

    async function createAccount(name, isAdmin = false) {
        const email = `${name}-${suffix}@example.test`;
        const password = `test-only-${suffix}!`;
        const { uid } = await auth.createUser({ email, password });
        const user = db.collection("users").doc(uid);
        users.push(user);
        if (isAdmin) await auth.setCustomUserClaims(uid, { admin: true });
        const economy = user.collection("gameState").doc("economy");
        await user.set({ username: name, isActive: true });
        await economy.set({ ...createInitialEconomyData(), balance: 10, migration: { status: "completed" } });
        const { idToken } = await signInWithPasswordREST(email, password);
        const session = await createSessionCookie(idToken);
        const csrf = generateCsrfToken(uid);
        return { uid, economy, csrf, cookie: `poke.sid=${session}; poke.csrf=${encodeURIComponent(csrf)}` };
    }

    const ref = (code) => db.collection("rewardCodes").doc(code);
    const operation = (account, code) => account.economy.collection("operations").doc("reward-code:" + code);

    try {
        const admin = await createAccount("admin", true);
        const a = await createAccount("player-a");
        const b = await createAccount("player-b");
        const app = express();
        app.use(express.json());
        app.use(identifySession);
        app.use(EXPECTED_UID_PATHS, requireExpectedUid);
        app.use(ensureCsrfCookie);
        app.use("/api/admin", adminRoutes);
        app.use("/api/economy", economyRoutes);
        server = app.listen(0, "127.0.0.1");
        await once(server, "listening");
        const origin = `http://127.0.0.1:${server.address().port}`;
        process.env.ALLOWED_ORIGINS = origin;

        async function request(path, { actor, method = "GET", body, csrf = actor?.csrf } = {}) {
            const headers = { Origin: origin, "Content-Type": "application/json" };
            if (actor) headers.Cookie = actor.cookie;
            if (csrf) headers["X-CSRF-Token"] = csrf;
            const response = await fetch(origin + path, {
                headers, method, body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(15000)
            });
            return { status: response.status, ...await response.json() };
        }
        const create = (code, reward, actor = admin) => request(adminPath, {
            actor, method: "POST", body: { code, ...reward }
        });
        const redeem = (actor, code) => request(redeemPath, { actor, method: "POST", body: { code } });
        const claim = (actor, code) => require("../services/mailboxService").change(actor.uid, "code:"+code, "claim", 1);
        const setStatus = (code, active, actor = admin, csrf = actor.csrf) => request(`${adminPath}/${code}/status`, {
            actor, csrf, method: "PATCH", body: { active }
        });
        const reward = { gold: 500, items: { poke_ball: 5, potion_standard: 2 } };
        // Dùng lại phiên đã đăng nhập để kiểm tra thu hồi quyền có hiệu lực ngay.
        const roleDoc=db.collection('adminRoles').doc(admin.uid);
        try{
            for(const role of ['viewer','gm','questDesigner','mapEditor','contentManager','admin']){
                await roleDoc.set({role});
                const access=await request('/api/admin/access',{actor:admin});
                assert.equal(access.data.role,role);
                assert.equal((await request(adminPath,{actor:admin})).status,
                    ['contentManager','admin'].includes(role)?200:403);
                assert.equal((await request('/api/admin/roles/'+a.uid,{actor:admin,method:'PATCH',body:{role:'admin'}})).status,403);
            }
            await roleDoc.set({role:'admin',overrides:{'reward-codes.create':false}});
            assert.equal((await create(main,reward)).status,403);
            assert.equal((await ref(main).get()).exists,false);
        }finally{await roleDoc.delete()}

        assert.equal((await redeem(undefined, main)).status, 401);
        assert.equal((await request(adminPath, { actor: a })).status, 403);
        assert.equal((await create(main, reward, a)).status, 403);
        assert.equal((await request(adminPath, {
            actor: admin, method: "POST", body: { code: main, ...reward }, csrf: null
        })).status, 403);
        assert.equal((await request(redeemPath, {
            actor: a, method: "POST", body: { code: main }, csrf: null
        })).status, 403);
        assert.equal((await create(main, { items: { constructor: 1 } })).code, "INVALID_CODE_REWARD");
        assert.equal((await create(main, { gold: -1 })).code, "INVALID_CODE_REWARD");
        assert.equal((await create(main, { ...reward, maxRedemptions: 0 })).status, 400);
        assert.equal((await create(main, { ...reward, expiresAt: "yesterday" })).status, 400);
        assert.equal((await redeem(a, main)).code, "REWARD_CODE_NOT_FOUND");

        assert.equal((await create(main, {
            ...reward, maxRedemptions: 3, expiresAt: new Date(Date.now() + 3600000).toISOString()
        })).status, 201);
        assert.equal((await create(" " + main.toLowerCase() + " ", reward)).code, "REWARD_CODE_EXISTS");
        const listed = await request(`${adminPath}?after=AAA`, { actor: admin });
        assert.equal(listed.status, 200);
        assert(listed.data.codes.some((entry) => entry.code === main && entry.redeemedCount === 0));

        const duplicate = await Promise.all([redeem(a, " " + main.toLowerCase()), redeem(a, main)]);
        assert.deepEqual(duplicate.map((result) => result.status), [200, 200]);
        assert.deepEqual(duplicate.map((result) => result.data.alreadyProcessed).sort(), [false, true]);
        assert.equal((await ref(main).get()).data().redeemedCount, 1);
        assert.deepEqual((await operation(a, main).get()).data().reward, { code: main, ...reward });
        assert.equal((await a.economy.get()).data().balance,10);
        await claim(a,main);
        const granted = (await a.economy.get()).data();
        assert.equal(granted.balance, 510);
        assert.deepEqual(granted.items, reward.items);
        const beforeToggle = (await ref(main).get()).data();
        const historicalReceipt = (await operation(a, main).get()).data();
        assert.equal((await setStatus(main, false)).status, 200);
        assert.deepEqual((await ref(main).get()).data(), { ...beforeToggle, active: false });
        const spent = await request("/api/economy/use-item", {
            actor: a, method: "POST", body: { operationId: "reward-test-spend", itemId: "potion_standard" }
        });
        assert.equal(spent.status, 200);
        const replay = await redeem(a, main);
        assert.equal(replay.data.alreadyProcessed, true);
        assert.deepEqual(replay.data.reward, { code: main, ...reward });
        assert.equal(replay.data.items.potion_standard, 1);
        assert.equal((await redeem(b, main)).code, "REWARD_CODE_DISABLED");
        assert.equal((await setStatus(main, true, b)).status, 403);
        assert.equal((await setStatus(main, true, admin, null)).status, 403);
        assert.equal((await setStatus(main, "true")).status, 400);
        assert.equal((await request(`${adminPath}/${main}/status`, {
            actor: admin, method: "PATCH", body: { active: true, gold: 1 }
        })).status, 400);
        assert.deepEqual((await ref(main).get()).data(), { ...beforeToggle, active: false });
        assert.deepEqual((await setStatus(main, true)).data, { code: main, active: true });
        assert.equal((await setStatus(main, true)).status, 200);
        assert.deepEqual((await ref(main).get()).data(), beforeToggle);
        const repeatAfterEnable = await redeem(a, main);
        assert.equal(repeatAfterEnable.data.alreadyProcessed, true);
        assert.equal(repeatAfterEnable.data.balance, 510);
        assert.deepEqual((await operation(a, main).get()).data(), historicalReceipt);
        assert.equal((await redeem(b, main)).data.alreadyProcessed, false);
        await claim(b,main);
        assert.equal((await ref(main).get()).data().redeemedCount, 2);

        assert.equal((await create(race, { gold: 30, maxRedemptions: 1 })).status, 201);
        const racers = await Promise.all([redeem(a, race), redeem(b, race)]);
        assert.deepEqual(racers.map((result) => result.status).sort(), [200, 409]);
        const winner = racers.findIndex((result) => result.status === 200);
        assert.equal(racers[1 - winner].code, "REWARD_CODE_EXHAUSTED");
        await claim([a,b][winner],race);
        assert.equal((await ref(race).get()).data().redeemedCount, 1);
        assert.deepEqual(await Promise.all([a, b].map(async (account) =>
            (await operation(account, race).get()).exists)), [winner === 0, winner === 1]);
        assert.deepEqual(await Promise.all([a, b].map(async (account) =>
            (await account.economy.get()).data().balance)), [winner === 0 ? 540 : 510, winner === 1 ? 540 : 510]);
        assert.equal((await setStatus(race, false)).status, 200);
        assert.equal((await setStatus(race, true)).status, 200);
        assert.equal((await redeem([a, b][1 - winner], race)).code, "REWARD_CODE_EXHAUSTED");
        assert.equal((await ref(race).get()).data().redeemedCount, 1);

        assert.equal((await create(expired, { gold: 1, expiresAt: new Date(Date.now() + 60000).toISOString() })).status, 201);
        await ref(expired).update({ expiresAt: new Date(0).toISOString() });
        assert.equal((await setStatus(expired, false)).status, 200);
        assert.equal((await setStatus(expired, true)).status, 200);
        assert.equal((await redeem(a, expired)).code, "REWARD_CODE_EXPIRED");
        assert.equal((await ref(expired).get()).data().redeemedCount, 0);
        assert.equal((await operation(a, expired).get()).exists, false);
        assert.equal((await setStatus(disabled, true)).status, 404);

        assert.equal((await create(full, { gold: 20, items: { poke_ball: 1 } })).status, 201);
        await a.economy.update({ "items.poke_ball": 99999 });
        const before = (await a.economy.get()).data();
        assert.equal((await redeem(a, full)).status,200);
        await assert.rejects(claim(a,full),{code:"INVENTORY_LIMIT_EXCEEDED"});
        assert.deepEqual((await a.economy.get()).data(), before);
        assert.equal((await ref(full).get()).data().redeemedCount, 1);
        assert.equal((await operation(a, full).get()).exists, true);
        await a.economy.update({ "items.poke_ball": 99998 });
        await claim(a,full);
        assert.equal((await redeem(a, full)).data.items.poke_ball, 99999);

        const mail=require("../services/mailboxService");
        const campaign={id:randomUUID(),title:"QA",body:"",source:"event",targets:[a.uid,b.uid],reward:{gold:5,items:{}}};
        const send=(actor,csrf)=>request("/api/admin/mail",{actor,csrf,method:"POST",body:campaign});
        assert.equal((await send(a)).status,403);
        assert.equal((await send(admin,null)).status,403);
        assert.equal((await send(admin)).status,200);
        assert.equal((await send(admin)).status,200);
        const mid="campaign:"+campaign.id;
        await mail.change(a.uid,mid,"claim",1);
        // Cho nhận và thu hồi chạy song song. Bên nào thắng cũng được, nhưng mỗi thư chỉ được thuộc một trạng thái cuối.
        const [raceResult,revoke]=await Promise.allSettled([
            mail.change(b.uid,mid,"claim",1),
            request("/api/admin/mail/"+campaign.id+"/revoke",{actor:admin,method:"POST",body:{}})
        ]);
        assert.equal(revoke.value.status,200);
        const history=(await request("/api/admin/mail",{actor:admin})).data;
        const counts=history.find(c=>c.id===campaign.id).counts;
        assert.equal(counts.pending,0);
        assert.equal(counts.claimed,raceResult.status==="fulfilled"?2:1);
        assert.equal(counts.revoked+counts.claimed,2);
        assert.equal((await mail.inbox(a.uid).doc(mid).get()).data().status,"claimed");
        console.log("PASS admin campaign, duplicate send, claim vs revoke");
        console.log("Reward Codes API Emulator: PASS (auth, CSRF, grants, retry, concurrency, disable/re-enable, unchanged limits and receipts, inventory rollback)");
    } finally {
        if (server) await new Promise((resolve) => server.close(resolve));
        const cleanup = await Promise.allSettled([
            ...users.map((user) => db.recursiveDelete(user)),
            ...users.map((user) => auth.deleteUser(user.id)),
            ...codes.map((code) => ref(code).delete())
        ]);
        for (const result of cleanup) if (result.status === "rejected") throw result.reason;
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
