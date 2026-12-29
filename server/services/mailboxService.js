const { getFirestore } = require('../config/firebase');
const economy = require('./economyService');
const retention = 30 * 86400000;
function fail(code,statusCode=409) {
    throw Object.assign(new Error(code),{code,statusCode});
}
function valid(id) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_:-]{1,240}$/.test(id)) fail('INVALID_MAIL_ID',400);
    return id;
}
const inbox = uid => getFirestore().collection('users').doc(uid).collection('mailbox');
const receipt = (uid,id) => getFirestore().collection('users').doc(uid).collection('mailReceipts').doc(id);

// The caller creates its durable source operation in the same transaction.
// Dùng chung giao dịch với nơi phát quà. Nếu tạo thư thất bại thì việc ghi nhận lượt đổi mã hoặc lĩnh thưởng cũng bị hủy.
function deliver(tx,uid,id,source,title,body,reward) {
    economy.validateCodeReward(reward.gold,reward.items);
    tx.create(inbox(uid).doc(valid(id)),{source,title,body,reward,createdAt:Date.now(),
        read:false,status:'pending',revision:1});
}
async function list(uid,cursor) {
    const box=inbox(uid);
    // Chỉ thư đã nhận mới có claimedAt. Dọn tối đa 100 thư mỗi lượt mở, giữ lại biên nhận để đối soát.
    const old=await box.where('claimedAt','<=',Date.now()-retention).limit(100).get();
    if(old.size){
        const batch=getFirestore().batch();
        for(const d of old.docs) batch.delete(d.ref);
        await batch.commit();
    }
    // Hai thư có thể được gửi cùng mili giây. Sắp xếp thêm theo ID để phân trang không bỏ sót thư trùng thời gian.
    let query=box.orderBy('createdAt','desc').orderBy('__name__','desc');
    if(cursor){
        const [time,id]=String(cursor).split('.');
        if(!Number.isSafeInteger(Number(time))) fail('INVALID_CURSOR',400);
        query=query.startAfter(Number(time),valid(id));
    }
    // Đọc dư một thư để biết còn trang sau hay không. Đặt con trỏ tại thư thứ 20 để trang sau bắt đầu từ thư thứ 21.
    const pageSize=require('./settingsService').get('mailPage');
    const [page,unread,pending]=await Promise.all([query.limit(pageSize+1).get(),
        box.where('read','==',false).count().get(),box.where('status','==','pending').count().get()]);
    const last=page.docs[pageSize-1];
    const letters=page.docs.slice(0,pageSize).map(d=>({id:d.id,...d.data()}))
        .filter(m=>!m.claimedAt || m.claimedAt>Date.now()-retention);
    return {letters,unread:unread.data().count,pending:pending.data().count,
        next:page.size>pageSize?last.data().createdAt+'.'+last.id:null};
}
async function change(uid,id,action,revision) {
    const db=getFirestore(), ref=inbox(uid).doc(valid(id));
    return db.runTransaction(async tx=>{
        const doc=await tx.get(ref);
        const letter=doc.data();
        if(!letter || letter.claimedAt<=Date.now()-retention) fail('MAIL_NOT_FOUND',404);
        // Đọc thư và nhận quà là hai trạng thái riêng. Đánh dấu đã đọc không làm mất quyền nhận quà.
        if(action==='read'){
            if(!letter.read)tx.update(ref,{read:true});
            return {...letter,read:true,id};
        }
        if(action==='delete'){
            if(letter.status!=='claimed')fail('MAIL_PROTECTED');
            tx.delete(ref);
            return {id};
        }
        // Nếu mất phản hồi lần trước, trả kết quả trùng mà không cộng quà lại. Thao tác mới phải khớp phiên bản thư hiện tại.
        if(action==='claim' && letter.status==='claimed')return {id,duplicate:true};
        if(letter.status!=='pending'||letter.revision!==revision)fail('MAIL_CHANGED');
        const update={read:true,revision:revision+1};
        const campaign=id.startsWith('campaign:') ? db.collection('mailCampaigns').doc(id.slice(9)) : null;
        const recipient=campaign?.collection('recipients').doc(uid);
        if(action==='revoke'){
            if(!['admin','event'].includes(letter.source))fail('MAIL_PROTECTED');
            tx.update(ref,{...update,status:'revoked'});
            if(recipient)tx.update(recipient,{status:'revoked'});
            return {id};
        }
        if(action!=='claim')fail('INVALID_ACTION',400);
        // Đọc trạng thái đợt gửi trong giao dịch để phát hiện trường hợp Admin thu hồi cùng lúc người chơi nhận quà.
        if(campaign && (await tx.get(campaign)).data()?.status==='revoked')fail('MAIL_CHANGED');
        const eco=economy.getEconomyDocumentRef(db,uid);
        const state=economy.validateMutationState((await tx.get(eco)).data());
        const {gold,items:gift}=letter.reward;
        economy.validateCodeReward(gold,gift);
        // Tính thử toàn bộ túi sau khi nhận. Nếu vượt giới hạn một loại, giữ cả vàng và vật phẩm trong thư.
        const items={...state.items}, balance=state.balance+gold;
        if(!Number.isSafeInteger(balance))fail('BALANCE_LIMIT_EXCEEDED');
        for(const [key,n] of Object.entries(gift))items[key]=(items[key]||0)+n;
        // Chỉ kiểm tra loại có trong quà. Đồ tồn vượt trần mới không chặn thư khác.
        const blocked=economy.overflow(state.items,gift);
        if(blocked.length)throw Object.assign(new Error('INVENTORY_LIMIT_EXCEEDED'),{
            code:'INVENTORY_LIMIT_EXCEEDED',statusCode:409,blocked
        });
        const claimedAt=Date.now();
        // Ghi túi, biên nhận và trạng thái thư cùng lúc để tránh cộng tiền xong mà thư vẫn nhận được.
        tx.update(eco,{items,balance,updatedAt:require('../config/firebase').FieldValue.serverTimestamp()});
        tx.create(receipt(uid,id),{claimedAt,source:letter.source,reward:letter.reward});
        tx.update(ref,{...update,status:'claimed',claimedAt});
        if(recipient)tx.update(recipient,{status:'claimed'});
        return {id,duplicate:false};
    });
}
// Mỗi thư dùng giao dịch riêng. Một thư không vừa túi vẫn được giữ lại, các thư còn lại vẫn có thể nhận.
async function claimAll(uid){
    const pending=await inbox(uid).where('status','==','pending').get();
    const results=[];
    for(const d of pending.docs){
        try{results.push(await change(uid,d.id,'claim',d.data().revision))}
        catch(err){if(!err.statusCode)throw err;results.push({id:d.id,error:err.code,blocked:err.blocked})}
    }
    return results;
}
module.exports={list,deliver,change,claimAll,inbox,receipt,fail,valid};
