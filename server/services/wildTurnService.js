"use strict";
const party=require("./pokemonPartyService");
const Pokemon=require("../../public/js/engine/pokemon/pokemonInstance");
const rules=require("../../public/js/engine/pokemon/battleRules");
const {fight,check}=require("./battleSessionService");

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
    fight({run:next,input,random:Math.random});
    const state={turn:next.turn,clocks:next.clocks,events:next.events,hp:next.enemy.currentHp,
        status:next.enemy.status||null,confusion:next.enemy.confusion||0,
        lead:lead.instanceId,party:Object.fromEntries(next.team.map(p=>[p.instanceId,
            {hp:p.currentHp,status:p.status||null,confusion:p.confusion||0}]))};
    await store.save(room,{...seat,state,battle:next});
    Object.assign(seat,{state,battle:next});
    return state;
}
module.exports={play};
