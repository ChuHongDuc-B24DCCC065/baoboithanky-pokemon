const assert=require('node:assert/strict');
assert.equal(process.env.GCLOUD_PROJECT,'demo-poke-engine');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
Object.assign(process.env,{FIREBASE_ENV:'emulator',FIREBASE_PROJECT_ID:'demo-poke-engine',NODE_ENV:'test'});
const pub=require('../services/worldPublishService');
const registry=require('../services/worldRegistryService');
const config=require('../config/firebase');
async function run(){
    const auth=require('../controllers/authController');
    const db=config.getFirestore();
    assert.equal((await db.doc('worldState/current').get()).exists,false);
    const uid=(await config.getAuth().createUser({})).uid;
    await config.getAuth().setCustomUserClaims(uid,{admin:true});
    await db.collection('users').doc(uid).create({isActive:true});
    const events=[];
    const socket={mapId:'test',position:{x:2,y:1},emit:name=>events.push(name)};
    await pub.start({sockets:{connected:{socket}}});
    pub.validate(registry.getMapIds().map(pub.snapshot));
    const map=pub.snapshot('test'),layer=map.data.layers.find(l=>l.name==='collision');
    const island=pub.snapshot('emerald_island');
    island.wild.species['131']=3;
    island.wild.levels={'131':{min:20,max:24}};
    pub.validate([island]);
    for(const levels of [{'131':{min:0,max:24}},{'131':{min:2,max:31}},{'131':{min:9,max:8}},
        {'131':{min:2.5,max:6}},{'001':{min:3,max:3}}]){
        assert.throws(()=>pub.validate([{...island,wild:{...island.wild,levels}}]),{code:'INVALID_WILD_LEVEL'});
    }
    const invalid=pub.snapshot('test');
    invalid.wild.species['001']=2;
    assert.throws(()=>pub.validate([invalid]),{code:'INVALID_SPECIES'});
    map.wild.species['001']=1;
    map.wild.levels={'001':{min:12,max:12}};
    const fs=require('node:fs');
    const images=require('node:path').join(__dirname,'../../public/img/maps');
    const png=fs.readFileSync(images+'/test.png');
    const render=process.env.RENDER;
    try{
        process.env.RENDER='true';
        assert.equal((await pub.read(uid)).localUploads,false);
        assert.equal((await pub.upload(png)).url,map.entry.assets.background);
        const before=fs.readdirSync(images);
        const unknown=Buffer.from(png);
        unknown[40]^=1;
        await assert.rejects(pub.upload(unknown),{code:'IMAGE_NOT_DEPLOYED'});
        assert.deepEqual(fs.readdirSync(images),before);
        const missing=structuredClone(map);
        missing.entry.assets.background='/img/maps/missing-qa.png';
        await assert.rejects(pub.edit(uid,{action:'publish',maps:[missing],expectedRevision:0}),{code:'INVALID_IMAGE'});
        console.log('PASS packaged PNG, unknown upload rejected without write, missing image blocked');
    }finally{
        if(render===undefined)delete process.env.RENDER;
        else process.env.RENDER=render;
    }
    const clone=structuredClone(map);
    clone.id=clone.actors.mapId='map_qa';
    clone.wild=null;
    Object.assign(clone.entry,{data:'/res/live/map_qa.json',npcs:'/res/npcs/live-map_qa.json'});
    assert.throws(()=>pub.validate([clone]),{code:'DISCONNECTED_WORLD'});
    const original=pub.snapshot('test');
    original.entry.transitions.push({id:'qa',tile:{x:2,y:1},target:{mapId:clone.id,spawnId:'default'}});
    pub.validate([clone,original]);
    const wrong=pub.snapshot('test');
    wrong.entry.assets.background=registry.getMap('forest_route').assets.background;
    assert.throws(()=>pub.validate([wrong]),{code:'INVALID_DIMENSIONS'});
    const editorSettings=require('../services/settingsService');
    // Lượt kiểm tra Owner có thể đã xuất bản rồi khôi phục, nên giá trị gốc không nhất thiết ở v0.
    await editorSettings.load();
    const initial=await editorSettings.read();
    const values={...initial.values,pins:4};
    assert.equal(editorSettings.validate({...values,pins:0}),false);
    assert.equal(editorSettings.validate({...values,itemStack:100000}),false);
    assert.equal(editorSettings.validate({...values,itemStack:1}),true);
    await editorSettings.edit(uid,{action:'publish',values,expectedRevision:initial.revision});
    await assert.rejects(editorSettings.edit(uid,{action:'publish',values,expectedRevision:initial.revision}),{code:'REVISION_CONFLICT'});
    const restored=await editorSettings.edit(uid,{action:'restore',version:initial.revision,expectedRevision:initial.revision+1});
    assert.deepEqual(restored.values,initial.values);
    layer.data[1+layer.width]=1;
    assert.throws(()=>pub.validate([map]),{code:'INVALID_SPAWN'});
    layer.data[1+layer.width]=2;
    layer.data[2+layer.width]=1;
    map.entry.transitions.push({id:'qa',tile:{x:2,y:0},target:{mapId:clone.id,spawnId:'default'}});
    const body={maps:[map,clone],action:'publish',expectedRevision:0};
    const checkpoint={map:clone.id,x:2,y:1,facing:'right'};
    const player={id:'qa',connected:true,mapId:clone.id,position:{x:2,y:1,facing:'right'}};
    const sockets=require('../socket/activeSockets');
    async function save(position){
        const response={status(code){this.code=code;return this},json(data){this.body=data}};
        await auth.savePosition({user:{uid},body:position,get:()=>player.id},response);
        return response;
    }
    await pub.edit(uid,body);
    assert.equal((await save(checkpoint)).body.code,'INVALID_MAP');
    await assert.rejects(pub.edit(uid,body),{code:'REVISION_CONFLICT'});
    assert.equal(registry.isWalkable('test',2,1),true);
    await new Promise(resolve=>setTimeout(resolve,31500));
    assert.deepEqual(events,['world:pending','world:changed']);
    assert.equal(registry.isWalkable('test',2,1),false);
    assert.ok(registry.isWalkable('test',socket.position.x,socket.position.y));
    assert.equal((await pub.read(uid)).revision,1);
    const {WildWorld}=require('../services/wildSpawnService');
    const world=new WildWorld(()=>0);
    world.refresh(0);
    const spawn=world.list('test').find(s=>s.speciesId==='001');
    assert.equal(spawn.level,12);
    assert.equal(spawn.tier,1);
    assert.ok(auth.MAP_WHITELIST.includes(clone.id));
    sockets.registerSocket(uid,Object.assign(player,{once(){}}));
    try{
        assert.equal((await save(checkpoint)).code,200);
        assert.equal((await save({...checkpoint,x:1})).code,409);
        assert.equal((await save({...checkpoint,map:'missing_qa'})).body.code,'INVALID_MAP');
    }finally{sockets.unregisterSocket(uid,player)}
    const saved=(await db.collection('users').doc(uid).get()).get('position');
    assert.deepEqual(saved,checkpoint);
    assert.deepEqual(await require('../services/questService').restore(uid,saved),checkpoint);
    console.log('PASS POS-01 pending, active, stale position, unknown map and restore');
    assert.equal((await db.collection('worldDrafts').doc(uid).get()).exists,false);
    // Nạp lại registry từ Firestore như một lần khởi động lại.
    original.entry.transitions.pop();
    registry.install('test',original);
    assert.equal(registry.isWalkable('test',2,1),true);
    await pub.start({sockets:{connected:{}}});
    assert.deepEqual(pub.snapshot('test').wild.levels,map.wild.levels);
    assert.equal(registry.isWalkable('test',2,1),false);
    console.log('PASS publish delay, conflict, invalid spawn, collision and relocation');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(config.cleanupFirebase);
