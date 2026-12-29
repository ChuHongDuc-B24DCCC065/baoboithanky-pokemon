const assert=require('node:assert/strict');
assert.equal(process.env.GCLOUD_PROJECT,'demo-poke-engine');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
Object.assign(process.env,{FIREBASE_ENV:'emulator',FIREBASE_PROJECT_ID:'demo-poke-engine',NODE_ENV:'test'});
const {getFirestore,getAuth}=require('../config/firebase');
const {access,change}=require('../services/adminPermissionService');
async function run(){
    const db=getFirestore(),auth=getAuth(),ref=db.doc('adminSystem/owner');
    // Không thử chuyển quyền trên dữ liệu đã nhập. Chỉ chạy với Emulator trống.
    assert.equal((await ref.get()).exists,false);
    const [owner,a,b]=await Promise.all([1,2,3].map(async()=>{
        const {uid}=await auth.createUser({});
        await auth.setCustomUserClaims(uid,{admin:true});
        await db.collection('users').doc(uid).create({isActive:true});
        return uid;
    }));
    const init=project=>require('node:child_process').spawnSync(process.execPath,
        ['scripts/init-owner.js','--project',project],{encoding:'utf8',env:{...process.env,POKE_OWNER_UID:owner}});
    assert.match(init('demo-other').stderr,/CHECK_OWNER_UID_AND_PROJECT/);
    assert.equal((await ref.get()).exists,false);
    const created=init('demo-poke-engine');
    assert.equal(created.status,0,created.stderr);
    assert.equal((await access(owner)).role,'owner');
    await assert.rejects(change(null,a,{expectedRevision:0},'init'),{code:'OWNER_EXISTS'});
    await assert.rejects(change(owner,owner,{role:'admin',expectedRevision:1},'assign'),{code:'INVALID_TARGET'});
    await change(owner,a,{role:'viewer',expectedRevision:1,overrides:{'quests.view':true}},'assign');
    assert.deepEqual((await access(a)).permissions,['overview.view','quests.view']);
    await assert.rejects(change(owner,a,{role:'gm',expectedRevision:1},'assign'),{code:'REVISION_CONFLICT'});
    const results=await Promise.allSettled([a,b].map(id=>change(owner,id,{expectedRevision:2},'transfer')));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.find(r=>r.status==='rejected').reason.code,'OWNER_REQUIRED');
    const roles=await Promise.all([owner,a,b].map(access));
    assert.equal(roles.filter(r=>r.role==='owner').length,1);
    assert.equal(roles[0].role,'admin');
    assert.equal((await db.collection('adminAudit').get()).size,3);
    console.log('PASS owner, override, revision, concurrent transfer, audit');
    const catalog=require('../services/battleCatalogService');
    const rules=require('../../public/js/engine/pokemon/evolutionRules');
    const edit={kind:'evolution',id:'026',value:'fire_stone',revision:0};
    // Sau khi chuyển Owner, tài khoản cũ vẫn là Admin. Vai trò chỉ xem không được sửa danh mục.
    const player=(await auth.createUser({})).uid;
    await db.collection('users').doc(player).create({isActive:true});
    await db.collection('adminRoles').doc(player).create({role:'viewer'});
    await assert.rejects(catalog.edit(player,edit),{code:'PERMISSION_DENIED'});
    await assert.rejects(catalog.edit(owner,{...edit,id:'136',value:'water_stone'}),{code:'INVALID_BATTLE_RULE'});
    await assert.rejects(catalog.edit(owner,{kind:'moves',id:'POUND',revision:0,
        value:{name:'Đập',power:45,category:'physical',type:'NORMAL',accuracy:101}}),{code:'INVALID_BATTLE_RULE'});
    const writes=await Promise.allSettled([catalog.edit(owner,edit),catalog.edit(owner,edit)]);
    assert.equal(writes.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(writes.find(x=>x.status==='rejected').reason.code,'CATALOG_CHANGED');
    rules.applyOverrides();
    await catalog.load();
    assert.equal(rules.forStone('025','fire_stone').toSpeciesId,'026');
    assert.equal(rules.forStone('025','thunder_stone'),null);
    await catalog.edit(owner,{...edit,revision:1,value:null});
    assert.equal(rules.forStone('025','thunder_stone').toSpeciesId,'026');
    assert.equal((await db.collection('adminAudit').get()).size,5);
    await catalog.edit(owner,{kind:'growth',id:'candy',value:250,revision:2});
    await catalog.edit(owner,{kind:'evolution',id:'134',value:{minimumLevel:33},revision:3});
    assert.deepEqual(rules.branches('133').map(r=>r.minimumLevel),[33,33,33]);
    await assert.rejects(catalog.edit(owner,{kind:'evolution',id:'134',value:'fire_stone',revision:4}),
        {code:'INVALID_BATTLE_RULE'});
    await assert.rejects(catalog.edit(player,{kind:'restoreGrowth',value:2,revision:4}),{code:'PERMISSION_DENIED'});
    await catalog.edit(owner,{kind:'restoreGrowth',value:2,revision:4});
    assert.equal(rules.settings().candy,200);
    assert.equal(rules.cap('133'),30);
    assert.equal((await catalog.history())[0].revision,4);
    console.log('PASS evolution branch validation, permissions and restore growth');
    const settings=require('../services/settingsService');
    const {values,revision}=await settings.read();
    const patch={action:'publish',expectedRevision:revision,values:{...values,itemStack:10,title:'Kiểm tra lưu cấu hình'}};
    await assert.rejects(settings.edit(player,patch),{code:'PERMISSION_DENIED'});
    await settings.edit(owner,patch);
    await assert.rejects(settings.edit(owner,patch),{code:'REVISION_CONFLICT'});
    // Nạp module mới để kiểm tra dữ liệu Firestore độc lập với bộ nhớ lần ghi.
    delete require.cache[require.resolve('../services/settingsService')];
    const reloaded=require('../services/settingsService');
    await reloaded.load();
    assert.equal(reloaded.get('title'),patch.values.title);
    // Hạ trần không được xóa đồ cũ hoặc làm kẹt thư chứa loại khác.
    const bag=require('../services/economyService'),mail=require('../services/mailboxService');
    const wallet=bag.getEconomyDocumentRef(db,player);
    await wallet.set({...bag.createInitialEconomyData(),migration:{status:'completed'},items:{poke_ball:12}});
    const batch=db.batch();
    mail.deliver(batch,player,'other','quest','Test','',{gold:1,items:{antidote:10}});
    mail.deliver(batch,player,'large','quest','Test','',{gold:1,items:{poke_ball:11}});
    await batch.commit();
    await mail.change(player,'other','claim',1);
    await assert.rejects(mail.change(player,'large','claim',1),{code:'INVENTORY_LIMIT_EXCEEDED'});
    assert.deepEqual((await wallet.get()).data().items,{poke_ball:12,antidote:10});
    await reloaded.edit(owner,{action:'restore',expectedRevision:revision+1,version:revision});
    await mail.change(player,'large','claim',1);
    assert.equal((await wallet.get()).data().items.poke_ball,23);
    assert.equal(reloaded.get('title'),values.title);
    console.log('PASS settings permissions, stale write, reload and restore');
    console.log('PASS catalog permissions, validation, concurrent edit, reload, reset, audit');
}
run().catch(e=>{console.error(e);process.exitCode=1});
