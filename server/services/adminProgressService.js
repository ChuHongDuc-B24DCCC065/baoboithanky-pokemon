const {getFirestore}=require('../config/firebase');
const character=require('./characterProgressService');
const permissions=require('./adminPermissionService');
const quests=require('./questService');
const {fail}=require('./mailboxService');

function player(db,uid){
    if(typeof uid!=='string'||!uid.trim()||uid.includes('/'))fail('INVALID_TARGET',400);
    return db.collection('users').doc(uid);
}
async function read(uid){
    const db=getFirestore(),user=player(db,uid);
    const [profile,info,journal]=await db.getAll(user,character.ref(db,uid),user.collection('gameState').doc('quests'));
    if(!profile.exists)fail('PLAYER_NOT_FOUND',404);
    return {level:info.get('level')||1,exp:info.get('exp')||0,revision:info.get('revision')||0,
        questRevision:journal.get('revision')||0,day:quests.dayKey(Date.now())};
}
async function edit(actor,uid,input){
    const db=getFirestore(),user=player(db,uid);
    if(!actor||!Number.isSafeInteger(input?.revision))fail('INVALID_PROGRESS',400);
    const {action,revision,level}=input;
    if(action==='complete'){
        return quests.journal(uid,{},Date.now(),{actor,revision,day:input.day});
    }
    if(action!=='level'||!Number.isInteger(level)||level<1||level>100)fail('INVALID_PROGRESS',400);
    return db.runTransaction(async tx=>{
        await permissions.authorize(tx,db,actor,'players.edit');
        const ref=character.ref(db,uid);
        const [profile,doc]=await tx.getAll(user,ref);
        if(!profile.exists)fail('PLAYER_NOT_FOUND',404);
        const old=doc.data()||character.initial();
        if((old.revision||0)!==revision)fail('PROGRESS_CHANGED');
        if(old.level===level)return {changed:false};
        tx.set(ref,{level,exp:0,revision:revision+1,source:'admin'},{merge:true});
        tx.create(db.collection('adminAudit').doc(),{operation:'playerLevel',actor,target:uid,at:Date.now(),
            previousLevel:old.level,previousExp:old.exp,level,revision:revision+1});
        return {changed:true};
    });
}
module.exports={read,edit};
