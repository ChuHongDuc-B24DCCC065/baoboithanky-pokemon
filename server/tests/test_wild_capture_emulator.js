const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.GCLOUD_PROJECT,'demo-poke-engine');
Object.assign(process.env,{FIREBASE_ENV:'emulator',FIREBASE_PROJECT_ID:'demo-poke-engine',NODE_ENV:'test'});
const config=require('../config/firebase');
const party=require('../services/pokemonPartyService');
const eco=require('../services/economyService');
const {Capture,threshold}=require('../services/wildCaptureService');
const Encounters=require('../services/wildEncounterService');
const species=require('../../public/res/pokemon/species.json');
const PI=require('../../public/js/engine/pokemon/pokemonInstance');
async function run(){
    const db=config.getFirestore();
    const expected=[[100,200,300],[50,100,200],[10,50,100]];
    for(const [i,row] of expected.entries())for(const hp of [1,100]){
        assert.deepEqual(['poke_ball','great_ball','ultra_ball'].map(ball=>threshold({tier:i+2},ball,{currentHp:hp,maxHp:100})),row);
    }
    const id=randomUUID(),spawn={id,mapId:'test',speciesId:'151',level:1,tier:4,capacity:16,until:Date.now()+60000,x:1,y:1};
    const e=new Encounters({world:{live:new Map([[id,spawn]])},publish(){}},async()=>true);
    const users=[];
    for(let i=0;i<16;i++){
        const uid=randomUUID();
        const seat=await e.join({userId:uid,mapId:'test',position:{x:0,y:1},emit(){}},{id,facing:'right'});
        const mon=new PI(species[0],5).toJSON();
        await party.getPartyDocumentRef(db,uid).set({...party.createInitialPartyData(),revision:1,starterChosen:true,activePokemonId:mon.instanceId,pokemon:[mon],migration:{status:'completed',result:'imported'}});
        await eco.getEconomyDocumentRef(db,uid).set({...eco.createInitialEconomyData(),items:{poke_ball:8}});
        users.push({uid,input:{captureId:randomUUID(),key:seat.key,id,ballId:'poke_ball',hp:1,turn:0,revision:1}});
    }
    await party.getPartySnapshot(users[0].uid,db);
    let roll=10;
    const c=new Capture(e,db,species,()=>roll);
    const a=users.pop();
    const attempt=(input)=>c.submit(a.uid,{...a.input,...input,captureId:randomUUID()});
    await assert.rejects(attempt({ballId:'ultra_ball'}),/BALL/);
    await assert.rejects(attempt({revision:2}),/PARTY/);
    const team=party.getPartyDocumentRef(db,a.uid);
    const current=(await team.get()).data();
    await team.update({pokemon:Array(6).fill(current.pokemon[0])});
    await assert.rejects(attempt({}),/PARTY/);
    await team.set(current);
    await eco.getEconomyDocumentRef(db,a.uid).update({items:{poke_ball:5}});
    for(let turn=0;turn<5;turn++){
        const input={...a.input,turn,captureId:randomUUID()};
        const result=await c.submit(a.uid,input);
        assert.equal(result.exhausted,turn===4);
        assert.deepEqual(await c.submit(a.uid,input),result);
    }
    assert.equal(e.users.has(a.uid),false);
    assert.equal((await eco.getEconomyDocumentRef(db,a.uid).get()).data().items.poke_ball,undefined);
    await assert.rejects(attempt({turn:5}),/CLOSED/);
    roll=9;
    const results=await Promise.allSettled(users.map(u=>c.submit(u.uid,u.input)));
    assert.equal(results.filter(r=>r.value?.status==='acquired').length,1);
    const winner=(await db.collection('wildEncounters').doc(id).get()).data().winner;
    for(const u of users){
        const won=u.uid===winner;
        assert.equal((await party.getPartySnapshot(u.uid,db)).pokemon.length,won?2:1);
        assert.equal((await eco.getEconomyDocumentRef(db,u.uid).get()).data().items.poke_ball,won?7:8);
        if(won){
            assert.equal((await c.submit(u.uid,u.input)).status,'acquired');
            // Giả lập mất RAM sau commit, gửi lại đúng mã yêu cầu trước khi nhận phản hồi.
            const fresh=new Encounters({world:{live:new Map()},publish(){}});
            const afterRestart=new Capture(fresh,db,species,()=>9999);
            assert.equal((await afterRestart.submit(u.uid,u.input)).status,'acquired');
            await assert.rejects(afterRestart.submit(u.uid,{...u.input,ballId:'great_ball'}),/REUSED/);
            assert.equal((await eco.getEconomyDocumentRef(db,u.uid).get()).data().items.poke_ball,7);
            assert.equal((await party.getPartySnapshot(u.uid,db)).pokemon.length,2);
            assert.equal((await db.doc('users/'+u.uid+'/gameState/pokedex').get()).data().entries['151'].caught,true);
            assert.equal((await db.doc('users/'+u.uid+'/gameState/quests/counts/total').get()).data().capture,1);
        }
    }
    console.log('PASS capture: 16 seats, 5 misses, 1 winner, replay, inventory and party');
}
run().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>config.cleanupFirebase());
