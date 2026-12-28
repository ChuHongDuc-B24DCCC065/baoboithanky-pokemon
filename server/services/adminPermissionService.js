const {getFirestore,getAuth}=require('../config/firebase');

const roles={
    admin:['overview','players','pokemon','items','reward-codes','mail','quests','maps','settings','audit'],
    gm:['overview','players'],
    mapEditor:['overview','maps'],
    questDesigner:['overview','quests'],
    contentManager:['overview','pokemon','items','mail','reward-codes'],
    viewer:['overview']
};
const actions=['view','create','edit','disable','publish','restore'];
const keys=roles.admin.flatMap(area=>actions.map(action=>area+'.'+action));
function fail(code,statusCode=403){throw Object.assign(new Error(code),{code,statusCode})}
function resolve(uid,owner,assignment){
    // Chỉ tài liệu Owner duy nhất quyết định quyền sở hữu. Claim admin cũ vẫn qua middleware.
    if(owner===uid&&uid)return {role:'owner',permissions:[...keys,'roles.manage']};
    const role=assignment===undefined?'admin':assignment?.role;
    if(!Object.hasOwn(roles,role))fail('INVALID_ROLE');
    const permissions=keys.filter(key=>{
        const [area,action]=key.split('.');
        const override=assignment?.overrides?.[key];
        return override===true||(override===undefined&&roles[role].includes(area)&&
            (role!=='viewer'||action==='view')&&(area!=='audit'||action==='view'));
    });
    return {role,permissions};
}
async function access(uid){
    const db=getFirestore();
    const [owner,assignment]=await db.getAll(db.doc('adminSystem/owner'),db.collection('adminRoles').doc(uid));
    return {...resolve(uid,owner.get('uid'),assignment.data()),revision:owner.get('revision')||0};
}
// Đọc quyền trong cùng giao dịch với thay đổi quan trọng. Nếu Owner vừa thu quyền,
// Firestore chạy lại giao dịch và kiểm tra quyền mới trước khi ghi.
async function authorize(tx,db,uid,permission){
    const [owner,assignment,profile]=await tx.getAll(db.doc('adminSystem/owner'),db.collection('adminRoles').doc(uid),
        db.collection('users').doc(uid));
    if(!profile.exists||profile.get('isActive')===false||
       !resolve(uid,owner.get('uid'),assignment.data()).permissions.includes(permission))fail('PERMISSION_DENIED');
}
async function change(actor,target,body,operation){
    if(typeof target!=='string'||!target.trim()||target.includes('/')||target===actor)fail('INVALID_TARGET',400);
    if(!['init','transfer','assign'].includes(operation))fail('INVALID_OPERATION',400);
    const {role,overrides={},expectedRevision}=body;
    if(operation==='assign'&&(!Object.hasOwn(roles,role)||!overrides||Array.isArray(overrides)||
        typeof overrides!=='object'||Object.entries(overrides).some(([k,v])=>!keys.includes(k)||typeof v!=='boolean')))
        fail('INVALID_PERMISSIONS',400);
    const account=await getAuth().getUser(target);
    if(account.disabled||account.customClaims?.admin!==true)fail('ACTIVE_ADMIN_REQUIRED');
    const db=getFirestore(),ref=db.doc('adminSystem/owner');
    return db.runTransaction(async tx=>{
        const owner=await tx.get(ref);
        const profile=await tx.get(db.collection('users').doc(target));
        if(!profile.exists||profile.get('isActive')===false)fail('ACTIVE_ADMIN_REQUIRED');
        if(operation==='init'){
            if(actor!==null||owner.exists)fail('OWNER_EXISTS',409);
        }else if(!owner.exists||owner.get('uid')!==actor||!actor)fail('OWNER_REQUIRED');
        // Một revision chung tuần tự hóa việc chuyển Owner và chỉnh quyền từ nhiều tab.
        if((owner.get('revision')||0)!==expectedRevision)fail('REVISION_CONFLICT',409);
        const revision=expectedRevision+1;
        const next=operation==='assign'?actor:target;
        tx.set(ref,{uid:next,revision});
        if(operation==='assign')tx.set(db.collection('adminRoles').doc(target),{role,overrides});
        if(operation==='transfer')tx.set(db.collection('adminRoles').doc(actor),{role:'admin',overrides:{}});
        tx.create(db.collection('adminAudit').doc(),{operation,actor,target,revision,at:Date.now(),
            ...(operation==='assign'?{role,overrides}:{})});
        return {revision};
    });
}
module.exports={resolve,access,authorize,change};
