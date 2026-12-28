const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
assert.equal(process.env.GCLOUD_PROJECT,'demo-poke-engine');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
Object.assign(process.env,{FIREBASE_ENV:'emulator',FIREBASE_PROJECT_ID:'demo-poke-engine',NODE_ENV:'test'});
const config=require('../config/firebase');
const catalog=require('../services/questCatalogService');
const world=require('../services/worldRegistryService');
const quest=require('../services/questService');
const eco=require('../services/economyService');
const character=require('../services/characterProgressService');
async function run(){
    const db=config.getFirestore(),uid=randomUUID(),user=db.collection('users').doc(uid);
    const ref=quest.catalog(db);
    assert.equal((await ref.get()).exists,false);
    const custom=catalog.defaults();
    custom.main01.title='Bản tùy chỉnh cần giữ';
    await ref.set({quests:custom,revision:1});
    await catalog.seed();
    assert.equal((await ref.get()).get('quests.main01.title'),custom.main01.title);
    await ref.set({quests:catalog.defaults(),revision:1});
    await catalog.seed();
    await catalog.seed();
    const {quests,revision}=await catalog.read();
    assert.equal(revision,2);
    assert.equal(Object.keys((await ref.collection('backups').doc('legacy').get()).get('quests')).length,60);
    const all=Object.values(quests);
    await character.ref(db,uid).create({...character.initial(),level:25});
    await eco.getEconomyDocumentRef(db,uid).create({...eco.createInitialEconomyData(),
        migration:{status:'completed'},items:{potion_standard:50}});
    const doc=user.collection('gameState').doc('quests'),today=quest.dayKey(Date.now());
    const instance=q=>({...q,start:0,progress:0});
    const oldUid=randomUUID(),legacy=catalog.defaults(),pending={...instance(legacy.main06),progress:1};
    const oldState={active:{main06:pending,side01:instance(legacy.side01)},done:{main06:1},pins:['main06'],daily:[],day:today,revision:1};
    const report=require('../services/questMigrationService').inspectLegacy(legacy,oldState);
    assert.deepEqual(report.conflicts,[]);
    const oldUser=db.collection('users').doc(oldUid);
    await oldUser.collection('gameState').doc('quests').create(oldState);
    const migrated=await quest.journal(oldUid);
    assert.ok(!migrated.locked.includes('crystal_cave'));
    assert.equal(migrated.done.story30,1);
    assert.ok(!migrated.available.some(q=>q.id==='npc01_1'));
    assert.equal(migrated.active.side01.title,legacy.side01.title);
    const claim={id:'main06',type:'claim',revision:migrated.revision,version:1,day:migrated.day};
    await quest.journal(oldUid,claim);
    await assert.rejects(quest.journal(oldUid,claim),{code:'QUEST_CHANGED'});
    const letters=await oldUser.collection('mailbox').get();
    assert.equal(letters.size,1);
    assert.equal(letters.docs[0].id,'quest:main06');
    console.log('PASS custom catalog protected, legacy pending reward, pinned NPC and unlocked gate');
    // Đặt fixture đã nhận để mô phỏng sự kiện server cho cả 288 mục. Thứ tự nhận kiểm riêng ở test_journey.js.
    const active=Object.fromEntries(all.filter(q=>q.kind!=='daily').map(q=>[q.id,instance(q)]));
    await doc.create({schema:2,active,done:{},day:today,daily:[],pins:[],revision:1});
    const batch=db.batch();
    for(const type of ['win','capture','buy','use'])quest.record(batch,db,uid,type,10);
    await batch.commit();
    for(const mapId of world.getMapIds()){
        const n=world.npcDataFor(mapId).npcs[0],{x,y}=n.position;
        const position=[{x:x-1,y},{x:x+1,y},{x,y:y-1},{x,y:y+1}].find(p=>world.isWalkable(mapId,p.x,p.y));
        const socket={userId:uid,mapId,position};
        await quest.visit(uid,mapId);
        await quest.interact(socket,n.id);
        for(const q of Object.values(active).filter(q=>q.map===mapId&&q.type==='deliver'))
            await quest.interact(socket,n.id,q.id);
    }
    const done=await quest.journal(uid);
    assert.equal(Object.keys(done.done).length,288);
    assert.deepEqual(done.locked,[]);
    // Đổi nội dung không tăng revision để mô phỏng khôi phục bản sao Firestore.
    await ref.update({'quests.story01.title':'Kiểm tra làm mới'});
    const newcomer=randomUUID();
    assert.equal((await quest.journal(newcomer)).available.find(q=>q.id==='story01').title,'Kiểm tra làm mới');
    await ref.update({'quests.story01.title':quests.story01.title});
    assert.equal((await quest.journal(newcomer)).available.find(q=>q.id==='story01').title,quests.story01.title);
    const daily=all.filter(q=>q.kind==='daily');
    for(let i=0;i<daily.length;i+=5){
        const group=daily.slice(i,i+5);
        await doc.update({active:{},daily:group.map(instance)});
        for(const q of group)if(q.type==='visit')await quest.visit(uid,q.map);
        const result=await quest.journal(uid);
        for(const q of result.daily)assert.equal(q.progress,q.goal,q.id);
    }
    // Tái tạo danh mục trước cân bằng, kèm một mục Admin sửa và một bản nháp.
    const previous=structuredClone(quests);
    previous.story01.reward={gold:25,items:{}};
    previous.day11.reward={gold:25,items:{}};
    previous.day12.reward={gold:99,items:{}};
    previous.day13.reward={gold:25,items:{}};
    await ref.set({schema:2,revision:9,quests:previous});
    await ref.collection('drafts').doc('day13').set(previous.day13);
    const reader=randomUUID();
    const journal=await quest.journal(reader);
    await quest.journal(reader,{type:'accept',id:'story01',version:1,day:journal.day,revision:journal.revision});
    await catalog.seed();
    await catalog.seed();
    const upgraded=await catalog.read();
    assert.equal(upgraded.revision,10);
    assert.equal(upgraded.quests.story01.version,2);
    assert.deepEqual(upgraded.quests.story01.reward.items,{potion_standard:2,poke_ball:3});
    assert.equal(upgraded.quests.day11.reward.gold,40);
    assert.equal(upgraded.quests.day12.reward.gold,99);
    assert.equal(upgraded.quests.day13.reward.gold,25);
    assert.deepEqual((await quest.journal(reader)).active.story01.reward,previous.story01.reward);
    assert.deepEqual((await ref.collection('versions').doc('story01-1').get()).data(),previous.story01);
    // Các bài Playwright tiếp theo cần danh mục mẫu sạch.
    await ref.collection('drafts').doc('day13').delete();
    await ref.set({schema:2,revision,rewardRevision:2,quests});
    console.log('PASS reward migration, repeat seed, active snapshot, admin customizations and drafts');
    console.log('PASS 288 active + 50 daily objectives via emulator fixtures, migration repeated');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(config.cleanupFirebase);
