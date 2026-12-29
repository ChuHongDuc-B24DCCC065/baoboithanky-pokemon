const {getFirestore}=require('../config/firebase');
const rules=require('../../public/js/engine/pokemon/evolutionRules');
const moves=require('./pokemonMoveCatalogService');
const {getEffectiveSpecies}=require('./pokemonCatalogService');
const ref=()=>getFirestore().doc('settingsSystem/battleCatalog');
const empty=()=>({revision:0,moves:{},evolution:{}});
let state=empty();

function install(data){
    // Phản hồi giao dịch cũ có thể tới sau giao dịch mới.
    if(data.revision<state.revision)return;
    rules.applyOverrides(data.evolution);
    moves.setOverrides(data.moves);
    state=data;
}
async function load(){
    install((await ref().get()).data()||empty());
}
function reject(code='INVALID_BATTLE_RULE',statusCode=400){
    throw Object.assign(Error(code),{code,statusCode});
}
function updateEvolution(values,id,value){
    const all=rules.list(),target=all.find(r=>r.toSpeciesId===id);
    if(!target)reject();
    if(value===null)delete values[id];
    else values[id]=value;
    const stones=new Set(all.map(r=>r.requiredItemId).filter(Boolean));
    const branches=new Set();
    for(const r of all){
        const v=values[r.toSpeciesId]??r.minimumLevel??r.requiredItemId;
        if(r.minimumLevel){
            const parent=all.find(p=>p.toSpeciesId===r.fromSpeciesId);
            const prev=values[r.fromSpeciesId]??parent?.minimumLevel??1;
            if(!Number.isInteger(v)||v<=prev||v>100)reject();
        }else{
            // Hai nhánh cùng loài không thể kích hoạt bằng cùng một viên đá.
            const key=r.fromSpeciesId+':'+v;
            if(!stones.has(v)||branches.has(key))reject();
            branches.add(key);
        }
    }
}
async function edit(uid,{kind,id,value,revision}){
    const db=getFirestore(),species=await getEffectiveSpecies();
    const result=await db.runTransaction(async tx=>{
        await require('./adminPermissionService').authorize(tx,db,uid,'pokemon.edit');
        const data=(await tx.get(ref())).data()||empty();
        if(revision!==data.revision)reject('CATALOG_CHANGED',409);
        if(kind==='evolution')updateEvolution(data.evolution,id,value);
        else if(kind==='moves'){
            const base=moves.getCatalogData(species,{}).moves.moves.find(m=>m.id===id);
            if(!base)reject();
            if(value===null)delete data.moves[id];
            else{
                const {name,type,category,power,accuracy}=value||{};
                const original=base.versionGroups['omega-ruby-alpha-sapphire'];
                if((category==='status')!==(original.category==='status')||
                    (original.power===null?power!==null:power<1))reject();
                if(typeof name!=='string'||!name.trim()||name.length>60||/[<>&"'\x00-\x1f]/.test(name)||
                    (power!==null&&(!Number.isInteger(power)||power<0||power>250)))reject();
                // Client cũ không gửi cooldown. Chỉ xóa tùy chỉnh khi nhận null.
                const cooldown=value.cooldown===undefined ? data.moves[id]?.cooldown : value.cooldown;
                if(cooldown!=null&&(!Number.isInteger(cooldown)||cooldown<1||cooldown>5))reject();
                data.moves[id]={name:name.trim(),stats:{type,category,power,accuracy}};
                if(cooldown!=null)data.moves[id].cooldown=cooldown;
                try{moves.getCatalogData(species,data.moves)}catch{reject()}
            }
        }else reject();
        data.revision++;
        tx.set(ref(),data);
        tx.create(db.collection('adminAudit').doc(),{actor:uid,operation:'pokemon.edit',kind,id,
            revision:data.revision,at:Date.now(),reset:value===null});
        return data;
    });
    install(result);
    return {revision:result.revision};
}
module.exports={load,edit,current:()=>state};
