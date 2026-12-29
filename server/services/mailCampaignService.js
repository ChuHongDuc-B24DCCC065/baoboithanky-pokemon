const {getFirestore}=require('../config/firebase');
const mail=require('./mailboxService');
const {validateCodeReward}=require('./economyService');
const campaigns=()=>getFirestore().collection('mailCampaigns');
const audit=()=>getFirestore().collection('mailAudit');
async function send(actor,payload){
    const {id,source,title,body,reward,targets}=payload;
    mail.valid(id);
    if(!/^[a-f0-9-]{36}$/.test(id)||!['admin','event'].includes(source)||
        typeof title!=='string'||!title.trim()||title.length>100||typeof body!=='string'||body.length>1500||
        !reward||!(targets==='all'||(Array.isArray(targets)&&targets.length&&targets.length<=250)))mail.fail('INVALID_CAMPAIGN',400);
    validateCodeReward(reward.gold,reward.items);
    if(source!=="event" && (reward.items.ether || reward.items.elixir || reward.items.dungeon_ticket))
        mail.fail("RESTRICTED_ITEM",400);
    const db=getFirestore(),ref=campaigns().doc(id);
    const selected=targets==='all'?'all':[...new Set(targets.map(mail.valid))];
    const spec={actor,source,title,body,reward:{gold:reward.gold,items:reward.items},targets:selected};
    await db.runTransaction(async tx=>{
        // Cho phép thử lại cùng ID khi mất kết nối, nhưng phải kiểm tra người gửi, quà và danh sách nhận vẫn như cũ.
        const previous=await tx.get(ref);
        if(previous.exists){
            if(!require('node:util').isDeepStrictEqual(previous.data().spec,spec))mail.fail('CAMPAIGN_CONFLICT');
            return;
        }
        const createdAt=Date.now();
        tx.create(ref,{spec,createdAt,status:'sending'});
        tx.create(audit().doc(),{id,actor,action:'send',createdAt});
    });
    await resume(id);
    return {id};
}
async function resume(id){
    const db=getFirestore(),ref=campaigns().doc(mail.valid(id));
    const record=(await ref.get()).data();
    if(!record)mail.fail('CAMPAIGN_NOT_FOUND',404);
    if(record.status!=='sending')return;
    const {targets,source,title,body,reward}=record.spec;
    const users=db.collection('users');
    // Gửi toàn bộ theo từng trang UID. Với danh sách cụ thể, chỉ đọc các hồ sơ đã chọn.
    let last;
    const batchSize=require('./settingsService').get('campaignBatch');
    do{
        let query=users.orderBy('__name__').limit(batchSize);
        if(last)query=query.startAfter(last);
        const docs=targets==='all'?(await query.select().get()).docs:
            await db.getAll(...targets.map(uid=>users.doc(uid)));
        if(docs.some(d=>!d.exists))mail.fail('UNKNOWN_RECIPIENT',400);
        // Chia nhóm 50 người để giới hạn số lần ghi trong một giao dịch. Mỗi người mới cần cả thư lẫn bản ghi người nhận.
        for(let i=0;i<docs.length;i+=50){
            const group=docs.slice(i,i+50);
            await db.runTransaction(async tx=>{
                if((await tx.get(ref)).data().status!=='sending')return;
                const recipients=await tx.getAll(...group.map(d=>ref.collection('recipients').doc(d.id)));
                for(const r of recipients){
                    // Dựa vào bản ghi người nhận để biết đã gửi, vì người chơi có thể đã nhận quà và xóa thư.
                    if(r.exists)continue;
                    mail.deliver(tx,r.id,'campaign:'+id,source,title,body,reward);
                    tx.create(r.ref,{status:'pending'});
                }
            });
        }
        last=targets==='all'&&docs.length===batchSize?docs.at(-1):null;
    }while(last);
    await db.runTransaction(async tx=>{
        if((await tx.get(ref)).data().status==='sending')tx.update(ref,{status:'sent'});
    });
}
// Khóa đợt gửi trước rồi thu hồi từng thư còn chờ. Người chơi không thể nhận thêm trong lúc server duyệt danh sách.
async function revoke(actor,id){
    const db=getFirestore(),ref=campaigns().doc(mail.valid(id));
    await db.runTransaction(async tx=>{
        if(!(await tx.get(ref)).exists)mail.fail('CAMPAIGN_NOT_FOUND',404);
        tx.update(ref,{status:'revoked'});
        tx.create(audit().doc(),{id,actor,action:'revoke',createdAt:Date.now()});
    });
    const waiting=await ref.collection('recipients').where('status','==','pending').get();
    for(const d of waiting.docs){
        try{await mail.change(d.id,'campaign:'+id,'revoke',1)}
        catch(e){if(!['MAIL_CHANGED','MAIL_NOT_FOUND'].includes(e.code))throw e}
    }
    return {id};
}
async function history(after){
    let query=campaigns().orderBy('createdAt','desc');
    if(after){
        const cursor=await campaigns().doc(mail.valid(after)).get();
        if(!cursor.exists)mail.fail('INVALID_CURSOR',400);
        query=query.startAfter(cursor);
    }
    const page=await query.limit(30).get();
    return Promise.all(page.docs.map(async doc=>{
        const counts={};
        for(const status of ['claimed','revoked','pending']){
            counts[status]=(await doc.ref.collection('recipients').where('status','==',status).count().get()).data().count;
        }
        return {id:doc.id,...doc.data(),counts};
    }));
}
module.exports={send,resume,revoke,history};
