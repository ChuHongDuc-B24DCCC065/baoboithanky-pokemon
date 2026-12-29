const {getFirestore}=require('../config/firebase');
const world=require('./worldRegistryService');
const engine=require('./questService');
const {validateCodeReward}=require('./economyService');
const items=require('../../public/js/engine/ui/itemCatalog');
const {fail}=require('./mailboxService');
// Các số trong bảng nhiệm vụ bên dưới là chỉ số trong danh sách map. Khi thêm map cần giữ thứ tự cũ để không đổi địa điểm nhiệm vụ.
const maps=world.getMapIds();
function actor(map){return require('../../public'+world.getMap(map).npcs).npcs[0]}
const number=n=>String(n).padStart(2,'0');
const main=[
    ['Bức thư lúc bình minh',0,'talk'],['Dấu chân trên đồng cỏ',1,'visit'],['Tin từ Làng Thông',2,'talk'],
    ['Tiếng gọi trong rừng',3,'win'],['Chuyến đò cuối ngày',4,'talk'],['Mật hiệu cửa hang',5,'talk'],
    ['Mạch đá phát sáng',6,'visit'],['Người đưa thư mất dấu',7,'talk'],['Qua cổng mặt trời',8,'visit'],
    ['Chìa khóa từ hổ phách',8,'capture'],['Lời nhắn dưới tán cổ thụ',10,'talk'],['Thủy triều xuống',9,'win'],
    ['Đèn biển đảo Ngọc',11,'talk'],['Con đường trong sương',12,'visit'],['La bàn giữa mây',12,'win'],
    ['Bí mật trong băng',13,'talk'],['Trở về lúc hoàng hôn',14,'visit'],['Lời thề của người giữ sách',14,'talk'],
    ['Bậc đá cuối cùng',15,'visit'],['Ngọn lửa không tắt',15,'talk']
];
const side=['Lời hẹn đầu xuân','Lối mòn cỏ non','Hạt thông may mắn','Người lữ hành','Mồi câu thất lạc','Người gác đêm',
    'Vệt sáng tím','Đuổi theo cánh thư','Phiên chợ trưa','Vỏ sò đỏ','Cành non','Đêm trên đảo','Sương đầu mùa',
    'Dấu chân trên tuyết','Giờ đóng cửa','Dưới tháp cổ','Túi thuốc nhỏ','Cuộc tập dượt','Đổi hàng ở làng',
    'Bạn mới trong rừng','Thử thách trên cầu','Chuẩn bị vào hang','Bước tiến mới','Bưu kiện khẩn','Học việc ở chợ',
    'Người nhặt ngọc','Vườn thuốc','Đồng đội tin cậy','Đội cứu hộ','Chinh phục độ cao'];
const daily=['Trận mở màn','Cú đúp','Ba lần thử sức','Đón bạn mới','Hai người bạn','Ghé cửa hàng','Tiếp tế',
    'Chăm sóc đồng đội','Hồi phục sức lực','Luyện tập buổi chiều'];
// Chuyển dữ liệu mẫu thành các định nghĩa chung. Ví dụ main02 yêu cầu main01, còn nhiệm vụ phụ không tự nối chuỗi.
function defaults(){
    const result={};
    function add(kind,i,title,index,type,goal){
        const id=kind+number(i+1),map=maps[index];
        result[id]={id,title,kind,map,npc:actor(map).id,type,goal,item:'potion_standard',version:1,
            requires:kind==='main'&&i?['main'+number(i)]:[],disabled:false,
            reward:{gold:kind==='main'?100:kind==='side'?50:25,items:kind==='main'?{poke_ball:1}:{}}};
    }
    main.forEach(([title,index,type],i)=>add('main',i,title,index,type,1));
    side.forEach((title,i)=>{
        const type=i<16?'talk':['collect','win','buy','capture','win','collect','evolve','deliver','buy','capture','deliver','level','use','level'][i-16];
        add('side',i,title,i%16,type,type==='level'?12:type==='collect'?3:1);
    });
    daily.forEach((title,i)=>add('daily',i,title,0,['win','win','win','capture','capture','buy','buy','use','use','win'][i],[1,2,3,1,2,1,3,1,2,4][i]));
    return result;
}
const validId=id=>typeof id==='string' && /^[a-z][a-z0-9_-]{1,49}$/.test(id)&&!Object.hasOwn(Object.prototype,id);
// Xem mỗi nhiệm vụ là một đỉnh, mỗi điều kiện tiên quyết là một cạnh. Duyệt sâu (DFS) để phát hiện vòng phụ thuộc.
function validate(defs,v2=!!defs.story01){
    const gates=v2?Object.fromEntries(Object.entries(engine.storyGates).map(([map,[id]])=>[map,id])):engine.gates;
    // visiting chứa các đỉnh trên đường đang xét, seen chứa các đỉnh đã kiểm tra xong. Gặp lại đỉnh trong visiting nghĩa là có vòng lặp.
    const seen=new Set(),visiting=new Set();
    function check(id){
        if(seen.has(id))return;
        if(visiting.has(id))fail('QUEST_CYCLE',400);
        visiting.add(id);
        const q=defs[id];
        if(!validId(id)||!q||q.id!==id||!world.getMap(q.map)||typeof q.title!=='string'||!q.title.trim()||q.title.length>100||
            [q.intro,q.outro].some(t=>t!==undefined&&(typeof t!=='string'||t.length>340))||
            (q.speciesId!==undefined&&(q.type!=='capture'||typeof q.speciesId!=='string'||
                ![0,1].includes(require('./wildSpawnService').maps[q.map]?.species[q.speciesId])))||
            !['main','side','daily','npc'].includes(q.kind)||!Array.isArray(q.requires)||q.requires.length>10||
            typeof q.disabled!=='boolean'||!Number.isSafeInteger(q.goal)||q.goal<1||q.goal>999||
            !['win','buy','use','capture','evolve','level','visit','talk','deliver','collect'].includes(q.type)||
            (['visit','talk'].includes(q.type)&&q.goal!==1)||(q.type==='level'&&q.goal>100)||
            !Object.hasOwn(items.ITEMS,q.item)||!q.reward||
            !world.npcDataFor(q.map).npcs.some(n=>n.id===q.npc))fail('INVALID_QUEST',400);
        validateCodeReward(q.reward.gold,q.reward.items);
        if(q.kind==='daily'&&(q.disabled||q.requires.length||!['win','capture','use','buy','visit'].includes(q.type)))fail('INVALID_DAILY',400);
        // Cổng khóa cũng là điều kiện tiên quyết. Nếu nhiệm vụ mở hang lại yêu cầu vào hang trước thì người chơi sẽ bị kẹt.
        const gate=gates[q.map];
        for(const dep of [...q.requires,...(gate?[gate]:[])]){
            if(!validId(dep)||!defs[dep]||defs[dep].kind==='daily'||(!q.disabled&&defs[dep].disabled))fail('INVALID_DEPENDENCY',400);
            check(dep);
        }
        visiting.delete(id);seen.add(id);
    }
    for(const id of Object.keys(defs))check(id);
    const pool=Object.values(defs).filter(q=>q.kind==='daily');
    if(pool.length!==(v2?50:10)||pool.filter(q=>!gates[q.map]).length<5)fail('DAILY_POOL_SIZE',400);
    for(const gate of Object.values(gates))if(defs[gate]?.kind!=='main'||defs[gate].disabled)fail('MISSING_GATE',400);
}
async function seed(){
    const db=getFirestore(),ref=engine.catalog(db);
    const quests=require('../data/quests/journey').build(world);
    validate(quests);
    await db.runTransaction(async tx=>{
        const old=(await tx.get(ref)).data();
        if(old?.schema===2){
            if(old.rewardRevision>=3)return;
            const originalCatalog=require('../data/quests/journey').build(world,false);
            // Chỉ nâng phần thưởng nguyên bản. Bản Admin đã xuất bản, bản nháp và nhiệm vụ đang làm giữ nguyên.
            const drafts=await tx.get(ref.collection('drafts'));
            const skip=new Set(drafts.docs.map(d=>d.id));
            const same=require('node:util').isDeepStrictEqual;
            const next={...old.quests};
            let changed=0;
            for(const [id,q] of Object.entries(quests)){
                const prev=next[id];
                if(!prev||skip.has(id)||same(prev.reward,q.reward))continue;
                const base=originalCatalog[id];
                const original={gold:{main:25,npc:10,side:15,daily:25}[q.kind],items:id==='story01'?{}:base.reward.items};
                if(!same(prev,base)&&!(prev.version===2&&same(prev,{...base,version:2}))&&!same(prev,{...base,reward:original}))continue;
                tx.set(ref.collection('versions').doc(id+'-'+prev.version),prev);
                next[id]={...prev,reward:q.reward,version:prev.version+1};
                changed++;
            }
            validate(next);
            tx.update(ref,{quests:next,revision:old.revision+Number(changed>0),rewardRevision:3});
            return;
        }
        if(old){
            const report=require('./questMigrationService').inspectLegacy(old.quests);
            const drafts=await tx.get(ref.collection('drafts').limit(1));
            if(report.changed.length||report.conflicts.length||!drafts.empty){
                console.warn('Giữ catalog cũ để đối soát chỉnh sửa Admin',report.changed,report.conflicts);
                return;
            }
            tx.create(ref.collection('backups').doc('legacy'),old);
        }
        // Ghi danh mục và bản gốc cùng giao dịch. Mất kết nối không để lại danh mục dở dang.
        const entries=db.collection('questReleases').doc('journey-v1').collection('entries');
        for(const q of Object.values(quests))tx.set(entries.doc(q.id),q);
        tx.set(ref,{quests,revision:(old?.revision||0)+1,schema:2,rewardRevision:3});
    });
}
async function read(){
    const ref=engine.catalog(getFirestore());
    const [doc,drafts]=await Promise.all([ref.get(),ref.collection('drafts').get()]);
    return {...doc.data(),drafts:drafts.docs.map(d=>d.data()),npcs:Object.fromEntries(world.getMapIds().map(m=>
        [m,world.npcDataFor(m).npcs.map(({id,name})=>({id,name}))]))};
}
async function edit(actorUid,{action,quest,revision,version}){
    if(!validId(quest?.id)||!['draft','publish','rollback','discard'].includes(action))fail('INVALID_QUEST',400);
    const db=getFirestore(),ref=engine.catalog(db),id=quest.id;
    const draft=ref.collection('drafts').doc(id);
    const history=ref.collection('versions');
    await db.runTransaction(async tx=>{
        const current=(await tx.get(ref)).data();
        const operation=action==='publish'?'publish':action==='rollback'?'restore':'edit';
        await require('./adminPermissionService').authorize(tx,db,actorUid,'quests.'+operation);
        // So sánh phiên bản cả danh mục để hai Admin không vô tình ghi đè thay đổi của nhau.
        if(!current||current.revision!==revision)fail('QUEST_CHANGED');
        const previous=current.quests[id];
        if(action==='rollback'){
            if(!Number.isSafeInteger(version))fail('INVALID_VERSION',400);
            quest=(await tx.get(history.doc(id+'-'+version))).data();
            if(!quest)fail('VERSION_NOT_FOUND',404);
        }
        if(action!=='discard'){
            // Khôi phục cũng tạo phiên bản mới. Các bản đã nhận vẫn dùng nội dung riêng lưu trong hồ sơ người chơi.
            const next={...quest,version:(previous?.version||0)+1};
            if(current.schema===2){
                if(!previous&&Object.hasOwn(require('../data/quests/journey').legacy,id))fail('RESERVED_LEGACY_ID',400);
                const region=world.getMap(next.map);
                if(!region)fail('INVALID_MAP',400);
                next.hint=region.displayName;
                next.giver=world.npcDataFor(next.map).npcs.find(n=>n.id===next.npc)?.name||'';
                if(previous?.chainId&&(next.chainId!==previous.chainId||next.order!==previous.order||
                    next.npc!==previous.npc||next.map!==previous.map))fail('INVALID_CHAIN',400);
            }
            if(previous&&previous.kind!==next.kind)fail('KIND_CHANGED',400);
            if(JSON.stringify(next).length>2500)fail('QUEST_TOO_LARGE',400);
            if(next.reward?.items?.ether || next.reward?.items?.elixir)fail("RESTRICTED_ITEM",400);
            const quests={...current.quests,[id]:next};
            validate(quests,current.schema===2);
            if(action==='draft')tx.set(draft,next);
            else{
                if(previous)tx.set(history.doc(id+'-'+previous.version),previous);
                tx.update(ref,{quests});
                tx.delete(draft);
            }
        }else tx.delete(draft);
        tx.update(ref,{revision:revision+1});
        tx.create(ref.collection('audit').doc(),{actorUid,id,action,revision:revision+1,at:Date.now()});
        tx.create(db.collection('adminAudit').doc(),{actor:actorUid,target:id,operation:'quests.'+action,revision:revision+1,at:Date.now()});
    });
}
module.exports={defaults,validate,seed,read,edit};
