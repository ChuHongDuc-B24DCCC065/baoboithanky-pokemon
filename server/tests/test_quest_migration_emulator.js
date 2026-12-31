const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
assert.equal(process.env.GCLOUD_PROJECT,'demo-poke-engine');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
Object.assign(process.env,{FIREBASE_ENV:'emulator',FIREBASE_PROJECT_ID:'demo-poke-engine',NODE_ENV:'test'});
const {getFirestore}=require('../config/firebase');
const {defaults}=require('../services/questCatalogService');
const {inspectLegacy}=require('../services/questMigrationService');

async function run(){
    const quests=defaults();
    const baseline=inspectLegacy(quests);
    assert.deepEqual(baseline,{maps:16,npcs:16,portals:38,quests:60,changed:[],conflicts:[],unlocked:[],active:[],done:[]});
    const fixture=getFirestore().collection('migrationTests').doc(randomUUID());
    const state={active:{main07:quests.main07},done:{main06:true},pins:['main07']};
    quests.main07={...quests.main07,title:'Bản chỉnh sửa',version:2};
    const before={quests,state,devices:[{level:10,exp:25},{level:11,exp:0}]};
    await fixture.create(before);
    try{
        const snapshot=(await fixture.get()).data();
        const report=inspectLegacy(snapshot.quests,snapshot.state);
        assert.deepEqual(report.changed,['main07']);
        assert.deepEqual(report.unlocked,['crystal_cave']);
        assert.deepEqual(report.active,['main07']);
        assert.deepEqual(report.done,['main06']);
        assert.deepEqual(snapshot,before);
        assert.deepEqual((await fixture.get()).data(),before);
        quests.main07.id='main06';
        quests.main07.npc='missing';
        delete quests.main08;
        assert.deepEqual(inspectLegacy(quests).conflicts,['id:main07','target:main07','missing:main08']);
        console.log('PASS legacy audit',baseline);
        const character=require('../services/characterProgressService');
        const economy=require('../services/economyService');
        const db=getFirestore(),uid=randomUUID();
        await assert.rejects(character.importLegacy(uid,{level:100,exp:1}),{code:'INVALID_CHARACTER_PROGRESS'});
        await assert.rejects(character.importLegacy(uid,{level:3,exp:150}),{code:'INVALID_CHARACTER_PROGRESS'});
        await economy.getEconomyDocumentRef(db,uid).create({...economy.createInitialEconomyData(),migration:{status:'completed'}});
        const payload={operationId:randomUUID(),battleToken:randomUUID(),wildLevel:10};
        await require('../services/pokemonPartyService').getPartyDocumentRef(db,uid)
            .collection('operations').doc('wildGrowth:'+payload.battleToken).create({wildLevel:10});
        const rewards=await Promise.all([economy.awardBattleReward(uid,payload),
            economy.awardBattleReward(uid,{...payload,operationId:randomUUID()})]);
        assert.equal(rewards.filter(r=>!r.alreadyProcessed).length,1);
        assert.deepEqual(rewards[0].battleReward,rewards[1].battleReward);
        const doc=character.ref(db,uid);
        assert.equal((await doc.get()).get('pendingExp'),200);
        const [one,two]=await Promise.all(before.devices.map(save=>character.importLegacy(uid,save)));
        assert.deepEqual(one,two);
        assert.ok(one.level===10&&one.exp===225||one.level===11&&one.exp===200);
        assert.equal((await doc.collection('audit').get()).size,1);
        assert.equal(character.gain(character.initial(),300).level,4);
        assert.equal(character.gain({level:99,exp:4949,revision:0},20).exp,0);
        console.log('PASS concurrent import, retry, pending EXP, cap');
        const {locked,storyGates,gates}=require('../services/questService');
        for(const [map,[quest,min]] of Object.entries(storyGates)){
            const state={schema:2,done:{}};
            assert.ok(locked(state,min).includes(map));
            state.done[quest]=1;
            assert.ok(locked(state,min-1).includes(map));
            assert.ok(!locked(state,min).includes(map));
            assert.ok(!locked({schema:2,done:{[gates[map]]:1}},1).includes(map));
        }
        console.log('PASS all five level + quest gates and legacy access');
    }finally{await fixture.delete()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
