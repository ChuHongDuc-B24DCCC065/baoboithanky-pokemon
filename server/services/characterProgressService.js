const {getFirestore}=require('../config/firebase');
const ref=(db,uid)=>db.collection('users').doc(uid).collection('gameState').doc('character');
const initial=()=>({level:1,exp:0,revision:0,source:'registration'});
function valid({level,exp}){
    return Number.isInteger(level)&&level>=1&&level<=100&&Number.isInteger(exp)&&exp>=0&&
        (level===100?exp===0:exp<level*50);
}
function gain(state,amount){
    if(!valid(state)||!Number.isSafeInteger(amount)||amount<0)throw new Error('INVALID_CHARACTER_PROGRESS');
    let {level,exp}=state;
    exp+=amount;
    // Trừ lần lượt chi phí từng cấp vì ngưỡng tăng dần, một trận có thể lên nhiều cấp.
    while(level<100&&exp>=level*50){
        exp-=level*50;
        level++;
    }
    return {...state,level,exp:level===100?0:exp,revision:state.revision+1};
}
async function importLegacy(uid,input){
    const db=getFirestore(),doc=ref(db,uid);
    return db.runTransaction(async tx=>{
        const old=(await tx.get(doc)).data();
        if(old?.source&&old.source!=='pending')return old;
        if(!input||!valid(input))throw Object.assign(new Error(),{statusCode:400,code:'INVALID_CHARACTER_PROGRESS'});
        // Thiết bị chưa xác nhận bản lưu vẫn được tích lũy EXP mới, chỉ cộng phần này một lần.
        const result=gain({level:input.level,exp:input.exp,source:'legacy',migratedAt:Date.now(),
            revision:old?.revision||0},old?.pendingExp||0);
        tx.set(doc,result);
        tx.create(doc.collection('audit').doc('import'),{level:input.level,exp:input.exp,at:result.migratedAt});
        return result;
    });
}
async function award(tx,db,uid,wildLevel){
    const doc=ref(db,uid);
    const previous=(await tx.get(doc)).data()||{...initial(),source:'pending',pendingExp:0};
    const amount=wildLevel*20;
    const next=gain(previous,amount);
    if(next.source==='pending')next.pendingExp+=amount;
    tx.set(doc,next);
    return {...next,expGained:previous.level===100?0:amount,levelsGained:next.level-previous.level};
}
module.exports={ref,initial,gain,importLegacy,award};
