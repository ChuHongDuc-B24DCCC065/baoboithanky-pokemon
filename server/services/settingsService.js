const {getFirestore}=require('../config/firebase');
// Chỉ công khai trường được phép điều chỉnh. Không truyền biến môi trường cho giao diện.
const fields={
    title:['Tổng quan','Tiêu đề Dashboard','Poké-Engine'],
    roster:['Người chơi','Số tài khoản mới nhất trên Dashboard',5,1,20],
    rare:['Pokémon','Tỷ lệ sinh loài hiếm trên 10.000 lượt',500,1,1000],
    spawnSeconds:['Thế giới','Khoảng sinh mới (giây)',30,10,300],
    commonLifetime:['Chiến đấu','Thời gian tiếp cận Pokémon thường (giây)',30,10,300],
    catchPercent:['Bắt Pokémon','Hệ số bắt loài thường (%)',100,50,150],
    grace:['Multiplayer','Thời gian khôi phục trận mới (giây)',300,60,600],
    purchaseStack:['Kho đồ','Giới hạn mỗi loại sau khi mua',999,1,999],
    purchaseLimit:['Kinh tế','Số vật phẩm mua mỗi giao dịch',999,1,999],
    pins:['Nhiệm vụ','Số nhiệm vụ ghim tối đa',3,1,5],
    mailPage:['Hộp thư','Số thư mỗi trang',20,5,50],
    campaignBatch:['Sự kiện','Số người trong mỗi lô gửi',100,10,100],
    rolePage:['Phân quyền','Số tài khoản mỗi trang quyền',20,5,50],
    auditPage:['Nhật ký','Số dòng lịch sử mỗi trang',30,5,100]
};
let current={revision:0,values:Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f[2]]))};
const get=k=>current.values[k];
function validate(values){
    if(!values||Object.keys(values).length!==Object.keys(fields).length)return false;
    for(const [k,[,,initial,min,max]] of Object.entries(fields)){
        const value=values[k];
        if(typeof initial==='string'){
            if(typeof value!=='string'||!value.trim()||value.length>64)return false;
        }else if(!Number.isInteger(value)||value<min||value>max)return false;
    }
    return values.purchaseLimit<=values.purchaseStack;
}
const ref=()=>getFirestore().doc('settingsSystem/current');
async function load(){
    const saved=(await ref().get()).data();
    if(saved&&validate(saved.values))current=saved;
}
async function read(){
    const history=await getFirestore().collection('settingsReleases').orderBy('revision','desc').limit(30).get();
    return {...current,fields,history:history.docs.map(d=>d.data())};
}
async function edit(uid,{action,values,expectedRevision,version}){
    const db=getFirestore(),history=db.collection('settingsReleases');
    function reject(code,statusCode=400){throw Object.assign(new Error(code),{code,statusCode})}
    if(!['publish','restore'].includes(action))reject('INVALID_ACTION');
    const next=await db.runTransaction(async tx=>{
        await require('./adminPermissionService').authorize(tx,db,uid,'settings.'+action);
        const old=(await tx.get(ref())).data()||current;
        if(expectedRevision!==old.revision)reject('REVISION_CONFLICT',409);
        const data=action==='restore'?(await tx.get(history.doc(String(version)))).get('values'):values;
        if(!validate(data))reject('INVALID_SETTINGS');
        const result={revision:old.revision+1,values:data};
        if(!old.revision)tx.create(history.doc('0'),old);
        tx.create(history.doc(String(result.revision)),{...result,at:Date.now()});
        tx.set(ref(),result);
        tx.create(db.collection('adminAudit').doc(),{actor:uid,operation:'settings.'+action,revision:result.revision,at:Date.now()});
        return result;
    });
    if(next.revision>current.revision)current=next;
    return next;
}
module.exports={get,load,read,edit,validate};
