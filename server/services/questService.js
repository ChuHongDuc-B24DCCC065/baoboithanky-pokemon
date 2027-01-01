const {randomInt}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {getFirestore,FieldValue}=require('../config/firebase');
const world=require('./worldRegistryService');
const mail=require('./mailboxService');
const gates={crystal_cave:'main06',ancient_forest:'main10',emerald_island:'main12',frozen_peak:'main15',ancient_sanctuary:'main18'};
const storyGates={crystal_cave:['story30',10],ancient_forest:['story50',15],emerald_island:['story55',18],
    frozen_peak:['story65',22],ancient_sanctuary:['story75',25]};
// Cộng 7 giờ trước khi lấy phần ngày UTC để mốc đổi ngày là 00:00 giờ Việt Nam, không phụ thuộc múi giờ trên máy người chơi.
const dayKey=ms=>new Date(ms+7*3600000).toISOString().slice(0,10);
const ref=(db,uid)=>db.collection('users').doc(uid).collection('gameState').doc('quests');
const catalog=db=>db.collection('questCatalog').doc('published');
const counter=(db,uid,day)=>ref(db,uid).collection('counts').doc(day);
// Cùng một sự kiện cập nhật hai bộ đếm. Tổng tích lũy dùng cho nhiệm vụ dài hạn, bộ đếm theo ngày dùng để chốt thưởng khi qua nửa đêm.
function record(tx,db,uid,type,amount=1,context={}){
    const data={[type]:FieldValue.increment(amount)};
    if(context.speciesId)data[type+'_'+context.speciesId]=FieldValue.increment(amount);
    for(const day of ['total',dayKey(Date.now())])tx.set(counter(db,uid,day),data,{merge:true});
}
function locked(state,level=1){
    return Object.keys(gates).filter(id=>{
        // Mã story tách khỏi main cũ để quyền vùng đã mở không phụ thuộc cấp nhập lại.
        if(state?.done?.[gates[id]])return false;
        const [quest,min]=storyGates[id];
        return state?.schema!==2||!state.done?.[quest]||level<min;
    });
}
async function allowed(uid,map){
    if(!Object.hasOwn(gates,map))return true;
    const db=getFirestore();
    const [doc,character]=await db.getAll(ref(db,uid),require('./characterProgressService').ref(db,uid));
    const data=doc.data();
    if([gates[map],storyGates[map][0]].some(id=>data?.active?.[id]&&!data.done[id]))
        return !(await journal(uid)).locked.includes(map);
    return !locked(data,character.get('level')).includes(map);
}
async function restore(uid,position){
    const p=world.normalizeSavedPosition(position);
    return await allowed(uid,p.map)?p:world.getDefaultPosition();
}
// Trộn Fisher–Yates một phần. Ở lượt i chỉ chọn từ i đến cuối, đưa phần tử được chọn về i rồi giữ nguyên phần đã chọn.
// Dừng sau 5 lượt nên không có nhiệm vụ trùng trong danh sách của một người.
function choose(pool){
    const copy=pool.slice();
    for(let i=0;i<5 && i<copy.length;i++){
        const j=randomInt(i,copy.length);
        [copy[i],copy[j]]=[copy[j],copy[i]];
    }
    return copy.slice(0,5);
}
// Lưu bản nhiệm vụ và mốc ban đầu. Ví dụ đã thắng 8 trận lúc nhận nhiệm vụ, sau trận thứ 10 chỉ tính 10 − 8 = 2 trận mới.
function instance(q,counts){
    return {...q,start:counts[counterKey(q)]||0,progress:0};
}
function counterKey(q){return q.speciesId?q.type+'_'+q.speciesId:q.type}
// Thắng trận dùng chênh lệch bộ đếm. Cấp độ và số vật phẩm lấy từ trạng thái hiện tại của đội và túi.
function advance(state,quest,counts,party,items){
    let progress=(counts[counterKey(quest)]||0)-quest.start;
    if(quest.type==='level')progress=Math.max(0,...party.map(m=>m.level));
    if(quest.type==='collect')progress=items[quest.item]||0;
    // Giữ mức cao nhất từng đạt và không vượt mục tiêu. Bán bớt vật phẩm không làm mất tiến độ đã ghi nhận.
    quest.progress=Math.min(quest.goal,Math.max(quest.progress,progress));
    if(quest.progress===quest.goal && quest.kind!=='daily')state.done[quest.id]=quest.version;
}
// Mã thư nhiệm vụ ngày chứa cả ngày thực hiện để có thể nhận lại nhiệm vụ đó vào hôm sau mà không trùng thư hôm trước.
function reward(tx,uid,q,day){
    const id='quest:'+q.id+(q.kind==='daily'?':'+day:'');
    mail.deliver(tx,uid,id,'quest',q.title,'Phần thưởng nhiệm vụ',q.reward);
    q.sent=true;
}
async function journal(uid,action={},now=Date.now(),admin=null){
    const db=getFirestore(),stateRef=ref(db,uid),today=dayKey(now);
    const eco=require('./economyService'), team=require('./pokemonPartyService');
    return db.runTransaction(async tx=>{
        // Đọc các dữ liệu liên quan trước khi ghi trong giao dịch. Nếu tab khác sửa tiến độ, Firestore có thể chạy lại hàm với dữ liệu mới.
        const [stateDoc,definitions,totalDoc,dailyDoc,partyDoc,ecoDoc,characterDoc]=await tx.getAll(
            stateRef,catalog(db),counter(db,uid,'total'),counter(db,uid,today),
            team.getPartyDocumentRef(db,uid),eco.getEconomyDocumentRef(db,uid),
            require('./characterProgressService').ref(db,uid));
        const {schema,quests:defs={}}=definitions.data()||{};
        const state=stateDoc.data()||{done:{},active:{},day:null,daily:[],pins:[],revision:0};
        // Chỉ luồng quản trị truyền đối số riêng này, không đọc quyền từ action của người chơi.
        if(admin){
            const permissions=require('./adminPermissionService');
            await permissions.authorize(tx,db,admin.actor,'players.edit');
            await permissions.authorize(tx,db,admin.actor,'quests.edit');
            if(!(await tx.get(db.collection('users').doc(uid))).exists)mail.fail('PLAYER_NOT_FOUND',404);
            if(admin.revision!==state.revision||admin.day!==today)mail.fail('PROGRESS_CHANGED');
            if(!Object.keys(defs).length)mail.fail('QUEST_UNAVAILABLE');
        }
        const before=structuredClone(state);
        const level=characterDoc.get('level')||1;
        const pinLimit=require('./settingsService').get('pins');
        if(schema===2)state.schema=2;
        const total=totalDoc.data()||{},daily=dailyDoc.data()||{};
        const party=partyDoc.data()?.pokemon||[],items=ecoDoc.data()?.items||{};
        // Người chơi có thể đã thoát trước nửa đêm. Chốt bằng bộ đếm ngày cũ, gửi quà còn thiếu rồi mới thay danh sách.
        if(state.day && state.day<today){
            const old=(await tx.get(counter(db,uid,state.day))).data()||{};
            for(const q of state.daily){
                advance(state,q,old,[],{});
                if(!q.sent && q.progress===q.goal)reward(tx,uid,q,state.day);
            }
            state.daily=[];
            state.pins=state.pins.filter(id=>state.active[id]);
        }
        if(!state.day || state.day<=today){
            state.day=today;
            // Chỉ bốc thăm khi chưa có danh sách. Mở lại nhật ký hoặc đăng nhập ở tab khác vẫn thấy cùng 5 nhiệm vụ.
            if(!state.daily.length){
                const blocked=locked(state,level);
                const pool=Object.values(defs).filter(q=>q.kind==='daily'&&!q.disabled&&!blocked.includes(q.map));
                state.daily=choose(pool).map(q=>instance(q,{}));
                if(state.daily.length)tx.set(db.collection('questDailyDue').doc(uid),{day:today});
            }
        }else mail.fail('QUEST_DAY_CHANGED');
        for(const q of Object.values(state.active))advance(state,q,total,party,items);
        for(const q of state.daily)advance(state,q,daily,party,items);
        if(admin){
            for(const q of [...Object.values(state.active),...state.daily]){
                q.progress=q.goal;
                if(q.kind!=='daily')state.done[q.id]=q.version;
            }
        }
        const replaced=new Set();
        if(state.schema===2){
            const {legacy}=require('../data/quests/journey');
            for(const [old,id] of Object.entries(legacy)){
                if(state.done[old]&&!state.done[id])state.done[id]=state.done[old];
                if(state.active[old])replaced.add(id);
            }
        }
        // Chỉ cho nhận nhiệm vụ còn mở, chưa nhận, đủ điều kiện tiên quyết và có thể vào khu vực liên quan.
        const available=()=>{
            const blocked=new Set(locked(state,level));
            return Object.values(defs).filter(q=>!q.disabled && q.kind!=='daily' &&
                !replaced.has(q.id)&&!state.done[q.id] && !state.active[q.id] && q.requires.every(dep=>state.done[dep]) &&
                !blocked.has(q.map));
        };
        if(admin){
            // Giữ bản nhiệm vụ đã nhận và để người chơi lĩnh thưởng theo luồng claim hiện có.
            for(const q of Object.values(defs)){
                if(q.kind==='daily'||q.disabled||state.done[q.id]||replaced.has(q.id))continue;
                state.active[q.id]={...instance(q,total),progress:q.goal};
                state.done[q.id]=q.version;
            }
        }
        if(action.type){
            const {id,type,revision}=action;
            // revision phát hiện tab đang dùng dữ liệu cũ. Kiểm tra thêm ngày để nút nhận thưởng hôm qua không tác động vào nhiệm vụ hôm nay.
            if(revision!==state.revision || action.day!==state.day)mail.fail('QUEST_CHANGED');
            const q=state.active[id]||state.daily.find(entry=>entry.id===id);
            if(type==='accept'){
                const def=available().find(entry=>entry.id===id);
                // Phiên bản nội dung khác với revision của người chơi. Nếu Admin vừa sửa, người chơi cần xem nội dung mới trước khi nhận.
                if(!def || def.version!==action.version)mail.fail('QUEST_UNAVAILABLE');
                state.active[id]=instance(def,total);
                advance(state,state.active[id],total,party,items);
            }else if(!q||q.sent)mail.fail('QUEST_UNAVAILABLE');
            else if(type==='pin'){
                state.pins=state.pins.includes(id)?state.pins.filter(v=>v!==id):[id,...state.pins].slice(0,pinLimit);
            }else if(type==='claim' && q.progress===q.goal){
                reward(tx,uid,q,today);
                delete state.active[id];
                state.pins=state.pins.filter(v=>v!==id);
            }else mail.fail('QUEST_UNAVAILABLE');
        }
        // Chỉ tăng revision khi tiến độ thật sự thay đổi, tránh làm tab khác bị lỗi phiên bản chỉ vì mở nhật ký.
        if(!isDeepStrictEqual(before,state)){
            state.revision++;
            tx.set(stateRef,state);
        }
        if(admin){
            const changed=state.revision!==before.revision;
            if(changed)tx.create(db.collection('adminAudit').doc(),{operation:'completeQuests',
                actor:admin.actor,target:uid,revision:state.revision,at:now});
            return {changed};
        }
        const titles=Object.fromEntries(Object.keys(state.done).map(id=>[id,defs[id]?.title||id]));
        const requirements=state.schema===2?Object.fromEntries(Object.entries(storyGates).map(([map,[id,min]])=>
            [map,{id,min,completed:!!state.done[id],level}])):{};
        return {...state,titles,pinLimit,requirements,available:available(),locked:locked(state,level),character:characterDoc.data()||null};
    });
}
async function interact(socket,npcId,questId){
    if(!socket.userId||socket.mapTransitioning)mail.fail('INVALID_LOCATION');
    const npc=world.npcDataFor(socket.mapId).npcs.find(n=>n.id===npcId);
    // Khoảng cách Manhattan bằng 1 nghĩa là hai ô chung cạnh. Ô chéo có khoảng cách 2 nên không thể nói chuyện từ đó.
    if(!npc || Math.abs(socket.position.x-npc.position.x)+Math.abs(socket.position.y-npc.position.y)!==1)mail.fail('INVALID_LOCATION');
    const db=getFirestore(),uid=socket.userId,stateRef=ref(db,uid);
    const eco=require('./economyService');
    return db.runTransaction(async tx=>{
        const doc=await tx.get(stateRef),state=doc.data();
        if(!state)return;
        const quests=Object.values(state.active).filter(q=>q.map===socket.mapId && q.npc===npcId && !state.done[q.id]);
        if(questId){
            const q=quests.find(q=>q.id===questId && q.type==='deliver');
            if(!q)mail.fail('QUEST_UNAVAILABLE');
            const inventory=eco.getEconomyDocumentRef(db,uid);
            const {items,equipment}=eco.validateMutationState((await tx.get(inventory)).data());
            if((items[q.item]||0)<q.goal || Object.values(equipment).includes(q.item))mail.fail('ITEM_NOT_OWNED');
            // Trừ vật phẩm và đánh dấu hoàn thành trong cùng giao dịch để hai tab không thể giao cùng một món hai lần.
            items[q.item]-=q.goal;
            if(!items[q.item])delete items[q.item];
            tx.update(inventory,{items,updatedAt:FieldValue.serverTimestamp()});
            q.progress=q.goal;
            state.done[q.id]=q.version;
        }else{
            if(!quests.some(q=>q.type==='talk'))return;
            for(const q of quests.filter(q=>q.type==='talk')){
                q.progress=q.goal;
                state.done[q.id]=q.version;
            }
        }
        state.revision++;
        tx.set(stateRef,state);
    });
}
// Chỉ gọi sau khi socket đã vào map đích. Việc mở bản đồ xem trước không được tính là đã ghé thăm.
async function visit(uid,map){
    const db=getFirestore(),r=ref(db,uid);
    await db.runTransaction(async tx=>{
        const state=(await tx.get(r)).data();
        if(!state)return;
        let changed=false;
        if(state.day===dayKey(Date.now()))for(const q of state.daily||[]){
            if(q.type==='visit'&&q.map===map&&!q.sent&&q.progress!==q.goal){
                q.progress=q.goal;
                changed=true;
            }
        }
        for(const q of Object.values(state.active)){
            if(q.type==='visit'&&q.map===map&&!state.done[q.id]){
                q.progress=q.goal;state.done[q.id]=q.version;changed=true;
            }
        }
        if(changed){state.revision++;tx.set(r,state)}
    });
}
// Chỉ chốt ngày đã qua. Không tự giao nhiệm vụ mới cho người đang offline.
async function settleDue(now=Date.now()){
    const db=getFirestore(),today=dayKey(now);
    const batch=await db.collection('questDailyDue').where('day','<',today).limit(50).get();
    for(const due of batch.docs)await db.runTransaction(async tx=>{
        const uid=due.id,r=ref(db,uid);
        const [marker,doc]=await tx.getAll(due.ref,r);
        if(!marker.exists||marker.get('day')>=today)return;
        const state=doc.data();
        if(state?.day===marker.get('day')){
            const counts=(await tx.get(counter(db,uid,state.day))).data()||{};
            for(const q of state.daily){
                advance(state,q,counts,[],{});
                if(!q.sent&&q.progress===q.goal)reward(tx,uid,q,state.day);
            }
            state.daily=[];
            state.pins=state.pins.filter(id=>state.active[id]);
            state.revision++;
            tx.set(r,state);
        }
        tx.delete(due.ref);
    });
}
module.exports={journal,record,allowed,restore,visit,interact,catalog,gates,storyGates,locked,dayKey,settleDue};
