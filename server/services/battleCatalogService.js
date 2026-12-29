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
    rules.applyOverrides(data.evolution,data.caps,data.growth);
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
    const override=v=>typeof v==='string'?{requiredItemId:v}:typeof v==='object'?v:{};
    if(value===null)delete values[id];
    else{
        if(!value||!['string','object'].includes(typeof value)||Array.isArray(value))reject();
        const patch=override(value);
        if(Object.keys(patch).some(k=>!['minimumLevel','requiredItemId','quantity'].includes(k)))reject();
        values[id]=patch;
    }
    // Các dạng cùng nguồn phải mở đồng thời. Đổi mốc Eevee áp dụng cho cả ba nhánh.
    const level=values[id]?.minimumLevel??target.minimumLevel;
    for(const sibling of all.filter(r=>r.fromSpeciesId===target.fromSpeciesId&&r!==target)){
        const key=sibling.toSpeciesId;
        const next={...override(values[key])};
        if(level===sibling.minimumLevel)delete next.minimumLevel;
        else next.minimumLevel=level;
        if(Object.keys(next).length)values[key]=next;
        else delete values[key];
    }
    const stones=new Set(all.map(r=>r.requiredItemId)),seen=new Set(),levels=new Map();
    for(const base of all){
        const r={...base,...override(values[base.toSpeciesId])};
        const key=r.fromSpeciesId+':'+r.requiredItemId;
        if(!stones.has(r.requiredItemId)||seen.has(key)||!Number.isInteger(r.quantity)||r.quantity<1||r.quantity>99||
            !Number.isInteger(r.minimumLevel)||r.minimumLevel<2||r.minimumLevel>=100)reject();
        if(levels.has(r.fromSpeciesId)&&levels.get(r.fromSpeciesId)!==r.minimumLevel)reject();
        levels.set(r.fromSpeciesId,r.minimumLevel);
        seen.add(key);
    }
    for(const r of all)if(levels.get(r.toSpeciesId)<=levels.get(r.fromSpeciesId))reject();
}
function configureGrowth(data,kind,id,value){
    if(kind==='caps'){
        if(!/^\d{3}$/.test(id)||Number(id)<1||Number(id)>151||rules.branches(id).length)reject();
        data.caps??={};
        if(value===null)delete data.caps[id];
        else if(Number.isInteger(value)&&value>=2&&value<=100)data.caps[id]=value;
        else reject();
    }else{
        if(!Object.hasOwn(rules.base,id))reject();
        data.growth??={};
        if(value===null)delete data.growth[id];
        else{
            const max={linear:200,curve:10,start:99,candy:5000,rare:20,wild:100,training:100,dungeon:100,solo:100};
            if(!Number.isInteger(value)||value<1||value>max[id])reject();
            data.growth[id]=value;
        }
    }
}
async function edit(uid,{kind,id,value,revision}){
    const db=getFirestore(),species=await getEffectiveSpecies();
    const result=await db.runTransaction(async tx=>{
        await require('./adminPermissionService').authorize(tx,db,uid,'pokemon.edit');
        const before=(await tx.get(ref())).data()||empty();
        const data=structuredClone(before);
        if(revision!==data.revision)reject('CATALOG_CHANGED',409);
        if(kind==='restoreGrowth'){
            if(!Number.isInteger(value)||value<0||value>=revision)reject();
            const old=(await tx.get(ref().collection('versions').doc(String(value)))).data();
            if(!old)reject();
            for(const key of ['growth','caps','evolution'])data[key]=old[key]||{};
        }else if(kind==='evolution')updateEvolution(data.evolution,id,value);
        else if(kind==='growth'||kind==='caps')configureGrowth(data,kind,id,value);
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
        for(const rule of rules.list()){
            const limit=data.caps?.[rule.toSpeciesId]??100;
            if(limit<=(data.evolution[rule.toSpeciesId]?.minimumLevel??rule.minimumLevel))reject();
        }
        tx.set(ref().collection('versions').doc(String(data.revision)),before);
        data.lastChange={kind,id:id||"growth",at:Date.now()};
        data.revision++;
        tx.set(ref(),data);
        tx.create(db.collection('adminAudit').doc(),{actor:uid,operation:'pokemon.edit',kind,id:data.lastChange.id,
            revision:data.revision,at:Date.now(),reset:value===null});
        return data;
    });
    install(result);
    return {revision:result.revision};
}
async function history(){
    const versions=await ref().collection('versions').orderBy('revision','desc').limit(20).get();
    return versions.docs.map(doc=>({revision:doc.get('revision'),...doc.get('lastChange')}));
}
module.exports={load,edit,history,current:()=>state};
