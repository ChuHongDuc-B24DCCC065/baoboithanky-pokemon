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
function validate(defs){
    // visiting chứa các đỉnh trên đường đang xét, seen chứa các đỉnh đã kiểm tra xong. Gặp lại đỉnh trong visiting nghĩa là có vòng lặp.
    const seen=new Set(),visiting=new Set();
    function check(id){
        if(seen.has(id))return;
        if(visiting.has(id))fail('QUEST_CYCLE',400);
        visiting.add(id);
        const q=defs[id];
        if(!validId(id)||!q||q.id!==id||!maps.includes(q.map)||typeof q.title!=='string'||!q.title.trim()||q.title.length>100||
            !['main','side','daily'].includes(q.kind)||!Array.isArray(q.requires)||q.requires.length>10||
            typeof q.disabled!=='boolean'||!Number.isSafeInteger(q.goal)||q.goal<1||q.goal>999||
            !['win','buy','use','capture','evolve','level','visit','talk','deliver','collect'].includes(q.type)||
            (['visit','talk'].includes(q.type)&&q.goal!==1)||(q.type==='level'&&q.goal>100)||
            !Object.hasOwn(items.ITEMS,q.item)||!q.reward||q.npc!==actor(q.map).id)fail('INVALID_QUEST',400);
        validateCodeReward(q.reward.gold,q.reward.items);
        if(q.kind==='daily'&&(q.disabled||q.requires.length||!['win','capture','use','buy'].includes(q.type)))fail('INVALID_DAILY',400);
        // Cổng khóa cũng là điều kiện tiên quyết. Nếu nhiệm vụ mở hang lại yêu cầu vào hang trước thì người chơi sẽ bị kẹt.
        const gate=engine.gates[q.map];
        for(const dep of [...q.requires,...(gate?[gate]:[])]){
            if(!validId(dep)||!defs[dep]||defs[dep].kind==='daily'||(!q.disabled&&defs[dep].disabled))fail('INVALID_DEPENDENCY',400);
            check(dep);
        }
        visiting.delete(id);seen.add(id);
    }
    for(const id of Object.keys(defs))check(id);
    if(Object.values(defs).filter(q=>q.kind==='daily').length!==10)fail('DAILY_POOL_SIZE',400);
    for(const gate of Object.values(engine.gates))if(defs[gate]?.kind!=='main'||defs[gate].disabled)fail('MISSING_GATE',400);
}
async function seed(){
    const db=getFirestore(),ref=engine.catalog(db);
    const quests=defaults();
    validate(quests);
    await db.runTransaction(async tx=>{
        if(!(await tx.get(ref)).exists)tx.create(ref,{quests,revision:1});
    });
}
async function read(){
    const ref=engine.catalog(getFirestore());
    const [doc,drafts]=await Promise.all([ref.get(),ref.collection('drafts').get()]);
    return {...doc.data(),drafts:drafts.docs.map(d=>d.data()),npcs:Object.fromEntries(maps.map(m=>[m,actor(m).id]))};
}
async function edit(actorUid,{action,quest,revision,version}){
    if(!validId(quest?.id)||!['draft','publish','rollback','discard'].includes(action))fail('INVALID_QUEST',400);
    const db=getFirestore(),ref=engine.catalog(db),id=quest.id;
    const draft=ref.collection('drafts').doc(id);
    const history=ref.collection('versions');
    await db.runTransaction(async tx=>{
        const current=(await tx.get(ref)).data();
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
            if(previous&&previous.kind!==next.kind)fail('KIND_CHANGED',400);
            if(JSON.stringify(next).length>2500)fail('QUEST_TOO_LARGE',400);
            const quests={...current.quests,[id]:next};
            validate(quests);
            if(action==='draft')tx.set(draft,next);
            else{
                if(previous)tx.set(history.doc(id+'-'+previous.version),previous);
                tx.update(ref,{quests});
                tx.delete(draft);
            }
        }else tx.delete(draft);
        tx.update(ref,{revision:revision+1});
        tx.create(ref.collection('audit').doc(),{actorUid,id,action,revision:revision+1,at:Date.now()});
    });
}
module.exports={defaults,validate,seed,read,edit};
