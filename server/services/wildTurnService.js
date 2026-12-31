"use strict";
const party=require("./pokemonPartyService");
const Pokemon=require("../../public/js/engine/pokemon/pokemonInstance");
const rules=require("../../public/js/engine/pokemon/battleRules");
const {fight,check}=require("./battleSessionService");

// Lưu EXP và biên nhận trong cùng giao dịch. Gửi lại lượt cuối không cộng lần hai.
async function award(db,seat,run){
    const ref=party.getPartyDocumentRef(db,seat.uid);
    const mark=ref.collection('operations').doc('wildGrowth:'+seat.id);
    const wallet=require('./economyService').getEconomyDocumentRef(db,seat.uid);
    const species=await require('./pokemonCatalogService').getEffectiveSpecies(db);
    return db.runTransaction(async tx=>{
        const [prior,doc,money]=await tx.getAll(mark,ref,wallet);
        if(prior.exists)return prior.get('result');
        const roster=party.toPublicSnapshot(doc.data());
        const eligible=run.team.filter(p=>run.participants.includes(p.instanceId)&&p.currentHp>0&&
            p.level<require('../../public/js/engine/pokemon/evolutionRules').cap(p.speciesId));
        const egg=money.get('equipment.held_item')==='lucky_egg';
        const bonus=egg?require('../../public/js/engine/ui/itemCatalog').getItem('lucky_egg').stats.expBonus:0;
        const total=Math.floor(run.enemy.level*require("../../public/js/engine/pokemon/evolutionRules").settings().wild*(100+bonus)/100);
        const awards=[];
        for(const [i,p] of eligible.entries()){
            const old=roster.pokemon.find(m=>m.instanceId===p.instanceId);
            check(old && old.level===p.level && old.speciesId===p.speciesId && old.exp===p.exp);
            const mon=Pokemon.fromJSON({...old,currentHp:p.currentHp,legendary:species.find(s=>s.id===old.speciesId).legendary});
            const growth=mon.gainExp(Math.floor(total/eligible.length)+(i<total%eligible.length?1:0));
            Object.assign(old,mon.toJSON());
            party.queueMoves(roster,old,growth.movesToLearn);
            awards.push({...growth,id:p.instanceId});
        }
        const result={awards,revision:roster.revision+1};
        tx.update(ref,{pokemon:roster.pokemon,pendingMoves:roster.pendingMoves||[],revision:result.revision,updatedAt:require('../config/firebase').FieldValue.serverTimestamp()});
        // Chỉ lượt kết liễu do server tính mới tạo biên nhận thắng theo UID và cá thể.
        tx.create(mark,{result,wildLevel:run.enemy.level,createdAt:require('../config/firebase').FieldValue.serverTimestamp()});
        return result;
    });
}

// Trận chung giữ chỗ theo seat. Chỉ máy chủ tạo chỉ số đối thủ, tra chiêu và tính sát thương.
async function play(store,room,seat,input) {
    let run=seat.battle;
    if(!run) {
        const species=await require("./pokemonCatalogService").getEffectiveSpecies(store.db);
        const data=require("./pokemonMoveCatalogService").getCatalogData(species);
        const team=(await party.getPartySnapshot(seat.uid,store.db)).pokemon;
        const source=species.find(p=>p.id===room.spawn.speciesId);
        Pokemon.configureMoveCatalog(data.moves,data.learnsets,Pokemon.MOVE_VERSION_GROUP);
        const enemy=new Pokemon(source,room.spawn.level).toJSON();
        enemy.instanceId="wild_"+seat.id;
        enemy.weightKg=source.weightKg;
        for(const p of team)p.weightKg=species.find(s=>s.id===p.speciesId).weightKg;
        const catalog=rules.snapshot(data.moves,require("./battleCatalogService").current().moves);
        run={team,enemy,catalog,turn:0,clocks:{}};
    }
    if(input.turn<run.turn)return seat.state;
    check(input.turn===run.turn && run.enemy.currentHp>0);
    const next=structuredClone(run);
    next.lead=next.team.findIndex(p=>p.instanceId===input.lead);
    check(next.lead>=0);
    const lead=next.team[next.lead];
    if(next.team[run.lead]?.currentHp>0 && run.lead!==next.lead)check(input.kind==="switch");
    if(input.kind==="item") {
        // Chỉ áp dụng lượng HP từ giao dịch thuốc đã xác nhận, không lấy HP từ client.
        check(typeof input.operationId==="string" && /^[a-zA-Z0-9_-]{8,100}$/.test(input.operationId));
        const ref=require("./economyService").getEconomyDocumentRef(store.db,seat.uid)
            .collection("operations").doc(input.operationId);
        const mark=seat.id+"_"+run.turn;
        const amount=await store.db.runTransaction(async tx=>{
            const data=(await tx.get(ref)).data();
            check(data?.type==="use-item" && (!data.wildUse || data.wildUse===mark));
            check(Date.now()-data.createdAt.toMillis()<60000);
            const item=require("../../public/js/engine/ui/itemCatalog").getItem(JSON.parse(data.fingerprint).itemId);
            check(item?.effect?.type==="HEAL_HP");
            tx.update(ref,{wildUse:mark});
            return item.effect.amount;
        });
        lead.currentHp=Math.min(lead.maxHp,lead.currentHp+amount);
    }
    next.participants=[...new Set([...(next.participants||[]),lead.instanceId])];
    fight({run:next,input,random:Math.random});
    const state={turn:next.turn,clocks:next.clocks,events:next.events,hp:next.enemy.currentHp,
        status:next.enemy.status||null,confusion:next.enemy.confusion||0,
        lead:lead.instanceId,party:Object.fromEntries(next.team.map(p=>[p.instanceId,
            {hp:p.currentHp,status:p.status||null,confusion:p.confusion||0}]))};
    if(state.hp===0)state.growth=await award(store.db,seat,next);
    await store.save(room,{...seat,state,battle:next});
    Object.assign(seat,{state,battle:next});
    return state;
}
module.exports={play};
