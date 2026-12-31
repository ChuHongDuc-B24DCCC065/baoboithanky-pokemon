const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
assert.equal(process.env.GCLOUD_PROJECT,'demo-poke-engine');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
Object.assign(process.env,{FIREBASE_ENV:'emulator',FIREBASE_PROJECT_ID:'demo-poke-engine',NODE_ENV:'test'});
const config=require('../config/firebase');
const q=require('../services/questService');
const mail=require('../services/mailboxService');
const economy=require('../services/economyService');
async function run(){
    const db=config.getFirestore(),uid=randomUUID(),catalog=q.catalog(db);
    const quest={id:'main06',map:'test',title:'Test',kind:'main',type:'win',goal:1,version:1,requires:[],reward:{gold:5,items:{}}};
    const quests={main06:quest};
    for(let i=0;i<10;i++)quests['day'+i]={...quest,id:'day'+i,kind:'daily'};
    const backup=await catalog.get();
    try{
        await catalog.set({quests});
        await economy.getEconomyDocumentRef(db,uid).set({...economy.createInitialEconomyData(),migration:{status:'completed'}});
        let state=await q.journal(uid);
        assert.equal(new Set(state.daily.map(d=>d.id)).size,5);
        assert.deepEqual((await q.journal(uid)).daily,state.daily);
        assert(!await q.allowed(uid,'crystal_cave'));
        const action=type=>({type,id:'main06',revision:state.revision,day:state.day,version:1});
        state=await q.journal(uid,action('accept'));
        await catalog.update({'quests.main06.version':2,'quests.main06.goal':3});
        assert.equal((await q.journal(uid)).active.main06.version,1);
        const payload={operationId:randomUUID(),battleToken:randomUUID(),wildLevel:3};
        await require('../services/pokemonPartyService').getPartyDocumentRef(db,uid)
            .collection('operations').doc('wildGrowth:'+payload.battleToken).create({wildLevel:3});
        await economy.awardBattleReward(uid,payload,db);
        await economy.awardBattleReward(uid,payload,db);
        state=await q.journal(uid);
        assert.equal(state.active.main06.progress,1);
        assert(await q.allowed(uid,'crystal_cave'));
        const both=await Promise.allSettled([q.journal(uid,action('claim')),q.journal(uid,action('claim'))]);
        assert.equal(both.filter(r=>r.status==='fulfilled').length,1);
        // Đưa đồng hồ thử nghiệm sang ngày kế rồi đồng bộ hai lần để phát hiện lỗi tự phát thưởng lặp.
        const tomorrow=Date.now()+86400000;
        await Promise.all([q.settleDue(tomorrow),q.settleDue(tomorrow)]);
        assert.equal((await mail.list(uid)).pending,6);
        await q.journal(uid,{},tomorrow);
        await q.journal(uid,{},tomorrow);
        assert.equal((await mail.list(uid)).pending,6);
        console.log('PASS pinned version, gate, win, single claim, daily rollover');
        const service=require('../services/questCatalogService');
        const world=require('../services/worldRegistryService');
        const defs=service.defaults();
        service.validate(defs);
        assert.throws(()=>service.validate({...defs,main01:{...defs.main01,requires:['main20']}}),{code:'QUEST_CYCLE'});
        assert.throws(()=>service.validate({...defs,main06:{...defs.main06,map:'crystal_cave',npc:defs.main07.npc}}),{code:'QUEST_CYCLE'});
        await catalog.set({quests:defs,revision:1});
        const player=randomUUID();
        const inventory=economy.getEconomyDocumentRef(db,player);
        await inventory.set({...economy.createInitialEconomyData(),migration:{status:'completed'},items:{potion_standard:5}});
        await require('../services/pokemonPartyService').getPartyDocumentRef(db,player).set({pokemon:[{level:12}]});
        let progress=await q.journal(player);
        // Đi theo thứ tự cốt truyện, tạo sự kiện mẫu ở tầng dịch vụ rồi kiểm tra điều kiện nhận, mở cổng và thư thưởng của từng nhiệm vụ.
        for(const def of Object.values(defs).filter(d=>d.kind!=='daily')){
            const update=(type)=>q.journal(player,{type,id:def.id,version:1,revision:progress.revision,day:progress.day});
            assert(progress.available.some(d=>d.id===def.id),def.id);
            progress=await update('accept');
            if(def.type==='talk'||def.type==='deliver'){
                const map=world.getMap(def.map);
                const {x,y}=require('../../public'+map.npcs).npcs[0].position;
                const position=[{x:x-1,y},{x:x+1,y},{x,y:y-1},{x,y:y+1}].find(p=>world.isWalkable(def.map,p.x,p.y));
                await q.interact({userId:player,mapId:def.map,position},def.npc,def.type==='deliver'?def.id:null);
            }else if(def.type==='visit')await q.visit(player,def.map);
            else if(!['level','collect'].includes(def.type)){
                const batch=db.batch();
                q.record(batch,db,player,def.type,def.goal);
                await batch.commit();
            }
            progress=await q.journal(player);
            assert.equal(progress.done[def.id],1,def.id);
            progress=await update('claim');
        }
        assert.deepEqual(progress.locked,[]);
        assert.equal((await mail.list(player)).pending,50);
        assert.equal((await inventory.get()).data().items.potion_standard,3);
        console.log('PASS 20 main, 30 side, all gates, delivery, invalid dependency cycles (fixture events)');
    }finally{if(backup.exists)await catalog.set(backup.data());else await catalog.delete()}
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(config.cleanupFirebase);
