const registry=require('./worldRegistryService');
const wild=require('./wildSpawnService');
const wildNames=Object.fromEntries(require('../../public/res/pokemon/species.json')
    .map(({id,name})=>[id,name]));
const {getFirestore,getAuth,resolveFirebaseEnvironment}=require('../config/firebase');
const {authorize}=require('./adminPermissionService');
const fs=require('node:fs');
const path=require('node:path');
const imageRoot=path.join(__dirname,'../../public/img/maps');
const imageHash=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
// Chốt danh sách ảnh của bản build trước khi nhận yêu cầu. Render không cần Git hay token lúc chạy.
const packagedImages=new Map();
function localUploads(){
    return !process.env.RENDER&&resolveFirebaseEnvironment().isEmulator;
}
function imageBytes(url){
    check(typeof url==='string'&&/^\/img\/maps\/[\w-]+\.png$/.test(url),'INVALID_IMAGE');
    const file=path.join(imageRoot,path.basename(url));
    check(fs.existsSync(file),'INVALID_IMAGE');
    const bytes=fs.readFileSync(file);
    if(!localUploads())check(packagedImages.get(url)===imageHash(bytes),'IMAGE_NOT_DEPLOYED',409);
    return bytes;
}
const releases=()=>getFirestore().collection('worldReleases');
const pointers=()=>getFirestore().doc('worldState/current');
let io,sync,revision=0,pending,timer;
const clients=()=>Object.values(io?.sockets.connected||{});
function check(ok,code,statusCode=400){
    if(!ok)throw Object.assign(new Error(code),{code,statusCode});
}
function pngDimensions(bytes){
    check(Buffer.isBuffer(bytes)&&bytes.length>44&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&
        bytes.toString('ascii',12,16)==='IHDR'&&bytes.subarray(-12).toString('hex')==='0000000049454e44ae426082','INVALID_PNG');
    return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
}
async function upload(bytes){
    const [width,height]=pngDimensions(bytes);
    check(width&&height&&width%16===0&&height%16===0&&width*height<=16384*256,'INVALID_DIMENSIONS');
    // Tên bất biến theo nội dung. Không sử dụng tên tệp hoặc đường dẫn do trình duyệt cung cấp.
    const hash=imageHash(bytes);
    for(const [url,digest] of packagedImages)if(digest===hash)return {url,width,height};
    check(localUploads(),'IMAGE_NOT_DEPLOYED',409);
    const name='local_'+hash+'.png';
    const file=path.join(imageRoot,name);
    try{await fs.promises.writeFile(file,bytes,{flag:'wx'})}
    catch(e){if(e.code!=='EEXIST')throw e}
    return {url:'/img/maps/'+name,width,height};
}
function snapshot(id){
    check(registry.getMap(id),'UNKNOWN_MAP');
    return structuredClone({id,entry:registry.getMap(id),actors:registry.npcDataFor(id),
        data:registry.readMapData(id),wild:wild.maps[id]||null});
}
const directions=['up','down','left','right'];
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(id)&&!Object.hasOwn(Object.prototype,id);
function validate(bundle){
    const all={...registry.WORLD_REGISTRY.maps};
    check(Array.isArray(bundle)&&bundle.length&&bundle.length<=16,'INVALID_MAPS');
    const ids=new Set();
    for(const {id,entry} of bundle){
        check(validId(id)&&!ids.has(id)&&entry,'INVALID_MAP_ID');
        ids.add(id);
        all[id]=entry;
    }
    const populations={...wild.maps};
    for(const {id,entry,data,actors,wild:population} of bundle){
        check(data&&Array.isArray(data.layers)&&entry.assets&&entry.spawnPoints&&Array.isArray(entry.transitions)&&actors,'INVALID_MAP_DATA');
        const {width:w,height:h}=data;
        const layer=data.layers.find(l=>l.name==='collision');
        check(Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w*h<=16384&&layer?.width===w&&
            layer.height===h&&Array.isArray(layer.data)&&layer.data.length===w*h&&layer.data.every(v=>[1,2,3].includes(v)),'INVALID_GRID');
        const old=registry.getMap(id);
        check(entry.data===(old?.data||'/res/live/'+id+'.json')&&entry.npcs===(old?.npcs||'/res/npcs/live-'+id+'.json')&&
            typeof entry.displayName==='string'&&entry.displayName.trim(),'INVALID_RESOURCE');
        for(const file of [entry.assets.background,entry.assets.overlay]){
            const [width,height]=pngDimensions(imageBytes(file));
            check(width===w*16&&height===h*16,'INVALID_DIMENSIONS');
        }
        const key=p=>p.y*w+p.x;
        const occupied=new Set(),names=new Set();
        const open=p=>p&&Number.isInteger(p.x)&&Number.isInteger(p.y)&&p.x>=0&&p.x<w&&p.y>=0&&p.y<h&&
            layer.data[key(p)]>=2&&!occupied.has(key(p));
        check(actors.version===1&&actors.mapId===id&&Array.isArray(actors.npcs),'INVALID_NPCS');
        for(const n of actors.npcs){
            check(validId(n.id)&&!names.has(n.id)&&open(n.position)&&validId(n.sprite)&&directions.includes(n.facing)&&
                typeof n.name==='string'&&n.name.trim()&&Array.isArray(n.dialogue)&&n.dialogue.every(s=>typeof s==='string'),'INVALID_NPC');
            names.add(n.id);
            if(n.collision!==false)occupied.add(key(n.position));
        }
        if(old)for(const n of registry.npcDataFor(id).npcs)check(names.has(n.id),'NPC_IN_USE');
        check(entry.spawnPoints.default,'MISSING_SPAWN');
        for(const s of Object.values(entry.spawnPoints))check(open(s)&&directions.includes(s.facing),'INVALID_SPAWN');
        const adjacent=({x,y})=>[{x:x+1,y},{x:x-1,y},{x,y:y-1},{x,y:y+1}];
        // Duyệt từ điểm vào, kiểm tra từng cổng và ít nhất một ô đứng cạnh mỗi NPC.
        const queue=[entry.spawnPoints.default],seen=new Set([key(queue[0])]);
        for(let i=0;i<queue.length;i++)for(const p of adjacent(queue[i])){
            if(open(p)&&!seen.has(key(p))){seen.add(key(p));queue.push(p)}
        }
        for(const n of actors.npcs)check(adjacent(n.position).some(p=>open(p)&&seen.has(key(p))),'ISOLATED_NPC');
        for(const p of Object.values(entry.spawnPoints))check(seen.has(key(p)),'ISOLATED_SPAWN');
        for(let i=0;i<layer.data.length;i++)if(layer.data[i]>=2&&!occupied.has(i))
            check(seen.has(i),'ISOLATED_TILE_'+(i%w)+'_'+Math.floor(i/w));
        const transitions=new Set(),tiles=new Set();
        for(const t of entry.transitions){
            check(validId(t.id)&&!transitions.has(t.id)&&open(t.tile)&&seen.has(key(t.tile))&&!tiles.has(key(t.tile)),'INVALID_PORTAL');
            transitions.add(t.id);tiles.add(key(t.tile));
        }
        for(const s of [...(sync?.world.list(id)||[]),...(sync?.encounters?.active()||[]).filter(s=>s.mapId===id)])
            check(open(s)&&!tiles.has(key(s)),'LIVE_ENCOUNTER',409);
        if(population){
            check([population.min,population.max,population.limit].every(Number.isInteger)&&population.min>=1&&
                population.max<=30&&population.min<=population.max&&population.limit>=3&&population.limit<=10&&
                population.species&&typeof population.species==='object'&&!Array.isArray(population.species)&&
                Object.values(population.species).includes(0),'INVALID_WILD');
            if(population.levels!==undefined){
                check(population.levels&&typeof population.levels==='object'&&!Array.isArray(population.levels),'INVALID_WILD_LEVEL');
                for(const [code,range] of Object.entries(population.levels)){
                    check(Object.hasOwn(population.species,code)&&Number.isInteger(range?.min)&&Number.isInteger(range?.max)&&
                        range.min>=1&&range.min<=range.max&&range.max<=30,'INVALID_WILD_LEVEL');
                }
            }
            populations[id]=population;
        }else check(!wild.maps[id],'MISSING_POPULATION');
    }
    const species=new Map();
    for(const [id,pop] of Object.entries(populations))for(const [code,tier] of Object.entries(pop.species)){
        check(!species.has(code)&&[0,1,2,3,4].includes(tier)&&
            (tier<2||Object.hasOwn(require('./questService').gates,id))&&
            (!['001','004','007'].includes(code)||id==='test'),'INVALID_SPECIES');
        species.set(code,tier);
    }
    for(const pop of Object.values(wild.maps))for(const code of Object.keys(pop.species))
        check(species.has(code),'MISSING_SPECIES');
    check(species.size===79,'SPECIES_COUNT');
    for(const m of Object.values(all))for(const {target} of m.transitions)
        check(Object.hasOwn(all,target.mapId)&&Object.hasOwn(all[target.mapId].spawnPoints,target.spawnId),'INVALID_DESTINATION');
    // Kiểm tra cả đường đi lẫn đường trở về làng trên đồ thị cổng có hướng.
    for(const reverse of [false,true]){
        const seen=new Set([registry.WORLD_REGISTRY.defaultMapId]);
        for(const current of seen)for(const [source,m] of Object.entries(all))for(const {target} of m.transitions){
            if(current===(reverse?target.mapId:source))seen.add(reverse?source:target.mapId);
        }
        check(seen.size===Object.keys(all).length,'DISCONNECTED_WORLD');
    }
}
function install(bundle,version){
    for(const map of bundle){
        registry.install(map.id,map);
        if(map.wild){
            wild.maps[map.id]=map.wild;
            sync?.world.tiles.set(map.id,wild.positions(map.id));
        }
    }
    revision=registry.WORLD_REGISTRY.revision=version;
}
function relocate(socket){
    const {mapId,position}=socket;
    if(registry.isWalkable(mapId,position.x,position.y))return;
    // Dùng chung BFS với lúc đăng nhập để tránh dời người chơi lên cổng dịch chuyển.
    const {x,y}=registry.normalizeSavedPosition({...position,map:mapId});
    Object.assign(position,{x,y});
}
function notify(socket,ids){
    const affected=ids.includes(socket.mapId)||!!socket.waitWorld;
    if(affected){
        relocate(socket);
        socket.waitWorld=revision;
    }
    socket.emit('world:changed',{revision,affected,mapId:socket.mapId,position:socket.position});
}
async function activate(){
    const item=pending;
    if(!item)return;
    const bundle=JSON.parse(item.json);
    try{
        validate(bundle);
        const account=await getAuth().getUser(item.actor).catch(error=>{
            if(error.code==='auth/user-not-found')check(false,'PERMISSION_DENIED',403);
            throw error;
        });
        check(!account.disabled&&account.customClaims?.admin===true,'PERMISSION_DENIED',403);
        const db=getFirestore();
        await db.runTransaction(async tx=>{
            await authorize(tx,db,item.actor,'maps.'+item.action);
            const state=await tx.get(pointers());
            check(state.get('pending.id')===item.id,'REVISION_CONFLICT',409);
            validate(bundle);
            tx.set(pointers(),{revision:item.id});
            if(item.action==='publish')tx.delete(db.collection('worldDrafts').doc(item.actor));
            tx.create(releases().doc(String(item.id)),item);
            tx.create(db.collection('adminAudit').doc(),{at:Date.now(),actor:item.actor,operation:'maps.'+item.action,revision:item.id});
        });
    }catch(e){
        if(!e.statusCode)throw e;
        await getFirestore().runTransaction(async tx=>{
            const pointer=await tx.get(pointers());
            if(pointer.get('pending.id')===item.id)tx.set(pointers(),{revision,error:e.code});
        });
        pending=null;
        return;
    }
    install(bundle,item.id);
    pending=null;
    for(const socket of clients())notify(socket,bundle.map(m=>m.id));
}
function schedule(){
    clearTimeout(timer);
    timer=setTimeout(()=>activate().catch(e=>{
        console.error('world activation',e.code);
        if(pending)timer=setTimeout(schedule,5000).unref();
    }),Math.max(0,pending.at-Date.now())).unref();
}
async function start(server,wildSync){
    io=server;sync=wildSync;
    packagedImages.clear();
    for(const file of fs.readdirSync(imageRoot,{withFileTypes:true})){
        if(!file.isFile()||!/^[-\w]+\.png$/.test(file.name))continue;
        const bytes=fs.readFileSync(path.join(imageRoot,file.name));
        packagedImages.set('/img/maps/'+file.name,imageHash(bytes));
    }
    const state=(await pointers().get()).data();
    if(state?.revision){
        const history=await releases().orderBy('id').get();
        for(const doc of history.docs)install(JSON.parse(doc.get('json')),doc.get('id'));
    }
    // Không đưa bản build thiếu ảnh đang dùng vào phục vụ.
    if(!localUploads())for(const id of registry.getMapIds()){
        const {background,overlay}=registry.getMap(id).assets;
        for(const url of [background,overlay]){
            try{imageBytes(url)}
            catch{throw new Error('Missing map asset for '+id+': '+url)}
        }
    }
    if(state?.pending){pending=state.pending;schedule()}
}
async function read(uid){
    const quest=require('./questService');
    const [draft,history,state,catalog]=await Promise.all([getFirestore().collection('worldDrafts').doc(uid).get(),
        releases().orderBy('id','desc').limit(20).select('id','at','maps').get(),pointers().get(),quest.catalog(getFirestore()).get()]);
    return {revision,localUploads:localUploads(),maps:registry.getMapIds().map(snapshot),draft:draft.data(),history:history.docs.map(d=>d.data()),
        gates:catalog.get('schema')===2?quest.storyGates:{},wildNames,wildGates:Object.keys(quest.gates),
        quests:Object.values(catalog.get('quests')||{}).map(({id,map,title,npc})=>({id,map,title,npc})),
        pending:pending?.at,error:state.get('error'),players:clients().map(s=>({mapId:s.mapId,...s.position})),
        live:[...(sync?.world.live.values()||[])].map(({mapId,x,y,speciesId})=>({mapId,x,y,speciesId}))};
}
async function edit(uid,{action,maps,expectedRevision,version,draftRevision=0}){
    check(['draft','publish','validate','restore'].includes(action),'INVALID_ACTION');
    if(action==='restore'){
        const previous=await releases().doc(String(version)).get();
        check(previous.exists,'UNKNOWN_RELEASE');
        maps=JSON.parse(previous.get('json'));
        // Bản gốc gồm toàn thế giới. Chỉ nạp lại vùng thực sự khác để người chơi nơi khác không bị ngắt bước.
        maps=maps.filter(m=>!registry.getMap(m.id)||!require('node:util').isDeepStrictEqual(snapshot(m.id),m));
        check(maps.length,'NO_CHANGES');
    }
    const json=JSON.stringify(maps);
    check(json&&Buffer.byteLength(json)<400000,'TOO_LARGE');
    if(action!=='draft')validate(maps);
    if(action==='validate')return {valid:true};
    const db=getFirestore(),draft=db.collection('worldDrafts').doc(uid);
    const result=await db.runTransaction(async tx=>{
        await authorize(tx,db,uid,'maps.'+(action==='draft'?'edit':action));
        const [state,saved]=await tx.getAll(pointers(),draft);
        check((state.get('revision')||0)===expectedRevision&&!state.get('pending')&&
            (saved.get('draftRevision')||0)===draftRevision,'REVISION_CONFLICT',409);
        if(action==='draft'){
            tx.set(draft,{json,expectedRevision,draftRevision:draftRevision+1});
            return {draftRevision:draftRevision+1};
        }
        const item={id:expectedRevision+1,at:Date.now()+30000,json,maps:maps.map(m=>m.id),actor:uid,action};
        if(expectedRevision===0){
            const original=registry.getMapIds().map(snapshot);
            tx.set(releases().doc('0'),{id:0,at:Date.now(),maps:original.map(m=>m.id),json:JSON.stringify(original)});
        }
        tx.set(pointers(),{revision:expectedRevision,pending:item});
        // Giữ bản đang chờ trong nháp cho đến khi đã kích hoạt thành công.
        if(action==='publish')tx.set(draft,{json,expectedRevision,draftRevision:draftRevision+1});
        return item;
    });
    if(action==='draft')return result;
    pending=result;schedule();
    for(const s of clients())if(result.maps.includes(s.mapId))s.emit('world:pending',{at:result.at});
    return {at:result.at};
}
module.exports={snapshot,validate,start,read,edit,notify,upload};
