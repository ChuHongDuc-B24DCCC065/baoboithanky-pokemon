const {getFirestore}=require('../config/firebase');
const {tiers}=require('../../public/res/pokemon/wildShared.json');
const spawnKeys=[null,'rare','special','legendary','ultraRare'];
// Chỉ công khai trường được phép điều chỉnh. Không truyền biến môi trường cho giao diện.
const fields={
    title:['Tổng quan','Tiêu đề Dashboard','Poké-Engine'],
    roster:['Người chơi','Số tài khoản mới nhất trên Dashboard',5,1,20],
    spawnSeconds:['Thế giới','Khoảng sinh mới (giây)',30,10,300],
    commonLifetime:['Chiến đấu','Thời gian tiếp cận Pokémon thường (giây)',30,10,300],
    catchPercent:['Bắt Pokémon','Hệ số bắt loài thường (%)',100,50,150],
    grace:['Multiplayer','Thời gian khôi phục trận mới (giây)',300,60,600],
    itemStack:['Kho đồ','Giới hạn mỗi loại vật phẩm trong túi',99999,1,99999],
    purchaseLimit:['Kinh tế','Số vật phẩm mua mỗi giao dịch',999,1,999],
    ticketBuy:['Kinh tế','Vé Bí Cảnh được mua mỗi ngày',3,0,99],
    ticketUse:['Chiến đấu','Vé Bí Cảnh được dùng mỗi ngày',5,0,99],
    pins:['Nhiệm vụ','Số nhiệm vụ ghim tối đa',3,1,5],
    mailPage:['Hộp thư','Số thư mỗi trang',20,5,50],
    campaignBatch:['Sự kiện','Số người trong mỗi lô gửi',100,10,100],
    rolePage:['Phân quyền','Số tài khoản mỗi trang quyền',20,5,50],
    auditPage:['Nhật ký','Số dòng lịch sử mỗi trang',30,5,100]
};
// Server quay trên 10.000 lượt. Hệ số 100 để Admin nhập trực tiếp phần trăm.
for(const [tier,label] of [[1,'Hiếm'],[2,'Đặc biệt'],[3,'Huyền thoại'],[4,'Cực hiếm']]){
    fields[spawnKeys[tier]]=['Pokémon','Tỷ lệ xuất hiện · '+label+' (%)',tiers[tier][0],0,10000,100];
}
for(const [rank,label,values] of [["boss","Boss",[1,2,50,50,2]],["elite","Tinh anh",[2,4,75,100,1]]]){
    ["sleep","confusion","residual","debuff","grace"].forEach((key,i)=>{
        fields[rank+key]=["Chiến đấu",label+" · "+["Ngủ/đóng băng (lượt)","Hỗn loạn (lượt)",
            "Sát thương độc/bỏng (%)","Hiệu lực giảm chỉ số (%)","Kháng sau khi tỉnh (lượt)"][i],
            values[i],i<2?1:0,i===2||i===3?100:6];
    });
}
for(const [i,exp,gold] of [[0,100,100],[1,75,50],[2,50,25],[3,25,0]]){
    fields["trainingXp"+i]=["Chiến đấu","EXP sân luyện từ đợt "+(i*10+1)+" (%)",exp,0,100];
    fields["trainingGold"+i]=["Kinh tế","Vàng sân luyện từ đợt "+(i*10+1)+" (%)",gold,0,100];
}
for(let i=0;i<5;i++){
    const difficulty=["Dễ","Thường","Khó","Ác mộng","Địa ngục"][i];
    const map=["Dung Nham","Thử Thách","Hoàng Kim","Cổ Đại","Pha Lê"][i];
    fields["dungeonLevel"+i]=["Chiến đấu",map+" · Cấp mở cửa",[5,10,15,20,30][i],1,60];
    fields["dungeonStory"+i]=["Nhiệm vụ",map+" · Mốc chính tuyến",[5,15,25,40,60][i],1,80];
    fields["dungeonXp"+i]=["Chiến đấu",map+" · Hệ số EXP Pokémon (%)",[200,150,75,100,100][i],0,300];
    fields["dungeonChar"+i]=["Chiến đấu",map+" · Hệ số EXP nhân vật (%)",[100,200,75,100,100][i],0,300];
    fields["dungeonGold"+i]=["Kinh tế",map+" · Hệ số vàng (%)",[100,50,200,50,75][i],0,300];
    fields["dungeonLoot"+i]=["Kho đồ",map+" · Rơi vật phẩm (%)",[5,5,10,25,15][i],0,100];
    fields["ether"+i]=["Chiến đấu",difficulty+" · Max Ether (%)",10*(i+1),0,100];
    fields["elixir"+i]=["Chiến đấu",difficulty+" · Max Elixir (%)",[1,3,5,10,15][i],0,100];
}
const defaults=Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f[2]]));
let current={revision:0,values:{...defaults}};
const get=k=>current.values[k];
const spawnRate=tier=>get(spawnKeys[tier]);
function validate(values){
    if(!values||Object.keys(values).length!==Object.keys(fields).length)return false;
    for(const [k,[,,initial,min,max]] of Object.entries(fields)){
        const value=values[k];
        if(typeof initial==='string'){
            if(typeof value!=='string'||!value.trim()||value.length>64)return false;
        }else if(!Number.isInteger(value)||value<min||value>max)return false;
    }
    return ["dungeonLevel","dungeonStory"].every(key=>
        [1,2,3,4].every(i=>values[key+i]>=values[key+(i-1)])) &&
        ["trainingXp","trainingGold"].every(key=>
        [1,2,3].every(i=>values[key+i]<=values[key+(i-1)]));
}
const ref=()=>getFirestore().doc('settingsSystem/current');
async function load(){
    const saved=(await ref().get()).data();
    if(saved){
        const values=upgrade(saved.values);
        // Chuyển mặc định 5% của bản cũ một lần, giữ tỷ lệ tùy chỉnh và các bản đã có đủ trường.
        if(saved.values?.special===undefined && values.rare===500)values.rare=defaults.rare;
        if(validate(values))current={...saved,values};
    }
}
function upgrade(values){
    // Mốc cũ 999 chỉ giới hạn mua. Giữ cấu hình thấp hơn nếu quản trị viên từng đặt riêng.
    const {purchaseStack,...rest}=values||{};
    return {...defaults,...(purchaseStack<999?{itemStack:purchaseStack}:{}),...rest};
}
async function read(){
    const history=await getFirestore().collection('settingsReleases').orderBy('revision','desc').limit(30).get();
    return {...current,fields,history:history.docs.map(d=>{
        const entry=d.data();
        return {...entry,values:upgrade(entry.values)};
    })};
}
async function edit(uid,{action,values,expectedRevision,version}){
    const db=getFirestore(),history=db.collection('settingsReleases');
    function reject(code,statusCode=400){throw Object.assign(new Error(code),{code,statusCode})}
    if(!['publish','restore'].includes(action))reject('INVALID_ACTION');
    const next=await db.runTransaction(async tx=>{
        await require('./adminPermissionService').authorize(tx,db,uid,'settings.'+action);
        const old=(await tx.get(ref())).data()||current;
        if(expectedRevision!==old.revision)reject('REVISION_CONFLICT',409);
        const data=action==='restore'?upgrade((await tx.get(history.doc(String(version)))).get('values')):values;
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
module.exports={get,spawnRate,load,read,edit,validate};
