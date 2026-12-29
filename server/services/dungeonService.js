"use strict";
const {check,fight}=require("./battleSessionService");
const items=require("./dungeonItems");
const training=require("./trainingService");
const settings=require("./settingsService");
const economy=require("./economyService");
const Pokemon=require("../../public/js/engine/pokemon/pokemonInstance");

// Mỗi bản dùng cùng lưới 9×7. Chỉ server quyết định ô đi được và thời điểm hồi quái.
const maps=[
    ["Hang Động Dung Nham",5,"story05",["004","037","058","126","006"],[2,1,1,5],["potion_standard"],[12,21,30,41,42]],
    ["Đỉnh Núi Thử Thách",10,"story15",["056","066","107","106","068"],[1.5,2,0.5,5],["super_potion"],[14,22,23,24,39]],
    ["Hầm Mỏ Hoàng Kim",15,"story25",["074","050","095","075","076"],[0.75,0.75,2,10],["potion_standard","super_potion"],[12,13,24,39,40]],
    ["Rừng Cổ Đại",20,"story40",["043","069","046","070","045"],[1,1,0.5,25],["super_potion","revive","leaf_stone"],[14,21,23,39,41]],
    ["Thánh Điện Pha Lê",30,"story60",["063","096","122","097","065"],[1,1,0.75,15],["moon_stone","max_revive","water_stone"],[12,14,30,32,40]]
].map(([name,level,quest,pool,multipliers,loot,walls],id)=>({id,name,level,quest,pool,multipliers,loot,walls}));
const difficulties=["Dễ","Thường","Khó","Ác mộng","Địa ngục"].map((name,i)=>({
    name,plus:[0,5,10,20,30][i],minutes:10+5*i,normal:[5,8,12,16,20][i],elite:[0,1,2,3,5][i],
    ether:(i+1)*10,elixir:[1,3,5,10,15][i]
}));
function options(daily,player,quests) {
    return maps.map(({name,id})=>{
        const quest="story"+String(settings.get("dungeonStory"+id)).padStart(2,"0");
        const level=settings.get("dungeonLevel"+id);
        const done=!!quests?.done?.[quest];
        return {name,id,quest,done,levels:difficulties.map((d,i)=>({...d,level:level+d.plus,
            ether:settings.get("ether"+i),elixir:settings.get("elixir"+i),
            open:done && player?.level>=level+d.plus && (!i||!!daily.clears?.[id+"_"+(i-1)])}))};
    });
}
function walkable(map,n) {
    return n>=9 && n<54 && n%9>0 && n%9<8 && !map.walls.includes(n);
}
function enter(ctx) {
    const {input,run,daily,player,quests,now}=ctx;
    const {dungeonId:id,difficulty:i}=input;
    check(Number.isInteger(id)&&Number.isInteger(i)&&options(daily,player,quests)[id]?.levels[i]?.open,"LOCKED_DUNGEON",403);
    const map=maps[id], d=options(daily,player,quests)[id].levels[i];
    run.multipliers=["Xp","Char","Gold","Loot"].map(key=>settings.get("dungeon"+key+id)/(key==="Loot"?1:100));
    const {resistanceSettings}=require("./battleTurnService");
    run.resistances={boss:resistanceSettings("boss"),elite:resistanceSettings("elite")};
    if(daily.freeUsed<5) daily.freeUsed++;
    else {
        check(input.useTicket===true && daily.ticketsUsed<settings.get("ticketUse"),"TICKET_REQUIRED");
        items.spend(ctx,"dungeon_ticket");
        daily.ticketsUsed++;
        run.paid=true;
    }
    Object.assign(run,{id,difficulty:i,name:map.name,level:d.level,
        expiresAt:now+d.minutes*60000,position:46,walls:map.walls,restAt:now,carry:0,
        kills:{normal:0,elite:0},goal:d,slots:[10,16,28,34,52,20,38].map((pos,k)=>({
            pos,rank:k<5?"normal":"elite",ready:0,speciesId:map.pool[k<5?k%3:3]
        }))});
    for(const p of run.team)p.weightKg=ctx.species.find(s=>s.id===p.speciesId).weightKg;
}
function engage(ctx,slot) {
    const {run,now,random,species}=ctx;
    check(slot && now>=slot.ready && run.position===slot.pos,"NO_OPPONENT");
    const source=species.find(p=>p.id===slot.speciesId);
    const rank=slot.rank;
    const level=run.level+(rank==="boss"?10:rank==="elite"?5:Math.floor(4*random()));
    const enemy=new Pokemon(source,level).toJSON();
    enemy.maxHp=Math.floor(enemy.maxHp*(rank==="boss"?3:rank==="elite"?1.5:1));
    enemy.currentHp=enemy.maxHp;
    run.enemy={...enemy,rank,weightKg:source.weightKg,instanceId:"enemy_"+run.turn};
    if(rank!=="normal")run.enemy.resistance=run.resistances[rank];
    run.participants=[run.team[run.lead].instanceId];
    run.events=[];
}
function drop(ctx,gift) {
    const inventory={...ctx.wallet.items};
    for (const [id,n] of Object.entries(gift)) inventory[id]=(inventory[id]||0)+n;
    if(economy.overflow(ctx.wallet.items,gift).length) {
        ctx.mail=gift;
        ctx.run.reward.mailed=true;
    } else {
        ctx.wallet.items=inventory;
        ctx.walletChanged=true;
    }
}
// Tính trên tổng vàng gốc rồi lấy hiệu giữa hai mốc. Phần lẻ chuyển sang trận sau,
// nên hạ một Boss hay nhiều quái có cùng tổng vàng gốc đều được trả như nhau.
function goldTotal(raw) {
    if(raw<=1500)return raw;
    if(raw<=3000)return 1500+Math.floor((raw-1500)/2);
    if(raw<=4800)return 2250+Math.floor((raw-3000)/4);
    return Math.min(3000,2700+Math.floor((raw-4800)/10));
}
function goldForKill(run,base) {
    const paid=run.total?.gold||0;
    // Phiên cũ chỉ lưu tổng đã trả. Không truy thu phần đã nhận.
    const previous=run.rawGold??(paid<=1500?paid:paid<=2250?1500+2*(paid-1500):
        paid<=2700?3000+4*(paid-2250):4800+10*(paid-2700));
    run.rawGold=previous+base;
    return Math.max(0,goldTotal(run.rawGold)-paid);
}
function victory(ctx,slot) {
    const {run,random,daily,now}=ctx;
    const map=maps[run.id],d=run.goal;
    const [xp,char,gold,chance]=run.multipliers||map.multipliers;
    const n=run.enemy.level;
    const scale=({normal:1,elite:2,boss:5})[slot.rank]*(10+run.difficulty)/10;
    training.award(ctx,{pokemon:Math.floor(require("../../public/js/engine/pokemon/evolutionRules").settings().dungeon*n*xp*scale),character:Math.floor(4*n*char*scale),
        gold:goldForKill(run,Math.floor((5+Math.min(n,30))*gold*scale))});
    const gift={};
    if(random()*100<chance)gift[map.loot[Math.floor(random()*map.loot.length)]]=1;
    if(slot.rank==="boss") {
        if(random()*100<d.ether)gift.ether=1;
        if(random()*100<d.elixir)gift.elixir=1;
        if(random()<0.25)gift.evolution_stone=1;
        if(random()<0.10)gift[['fire','water','thunder','leaf','moon'][Math.floor(random()*5)]+'_stone']=1;
        daily.clears??={};
        daily.clears[run.id+"_"+run.difficulty]=true;
        run.bossDown=true;
        run.slots=run.slots.filter(s=>s!==slot);
    } else {
        slot.ready=now+30000;
        run.kills[slot.rank]++;
        if (!run.bossSpawned && run.kills.normal>=d.normal && run.kills.elite>=d.elite) {
            run.slots.push({pos:31,ready:0,speciesId:map.pool[4],rank:"boss"});
            run.bossSpawned=true;
        }
    }
    if(Object.keys(gift).length)drop(ctx,gift);
    run.reward.items=gift;
    delete run.clocks[run.enemy.instanceId];
    delete run.enemy;
    run.restAt=now;
}
function handle(ctx) {
    const {operation,run,input,now}=ctx;
    if(operation==="start")return enter(ctx);
    delete run.reward;
    if(now>=run.expiresAt || now>=run.reconnectUntil) {run.closed="expired";return;}
    if(operation==="leave"){run.closed="quit";return;}
    if(operation==="resume")return;
    const slot=run.slots.find(s=>s.pos===run.position);
    if(!run.enemy) {
        // Chỉ trừ thời gian ngoài trận, phần lẻ tiếp tục cộng ở lần nghỉ sau.
        const elapsed=run.carry+Math.max(0,now-run.restAt);
        for (const group of Object.values(run.clocks)) for (const key of Object.keys(group)) {
            group[key]-=Math.floor(elapsed/10000);
            if(group[key]<=0)delete group[key];
        }
        run.carry=elapsed%10000;
        run.restAt=now;
        if(input.kind==="item")return items.use(ctx);
        if(input.kind==="engage")return engage(ctx,slot);
        check(input.kind==="move" && [-9,-1,1,9].includes(input.delta),"INVALID_STEP",400);
        const next=run.position+input.delta;
        check(walkable(maps[run.id],next),"COLLISION");
        run.position=next;
        return;
    }
    if(run.wiped) {
        check(input.kind==="item"&&["revive","max_revive"].includes(input.itemId),"TEAM_FAINTED");
        items.use(ctx);
        if(!run.enemy.currentHp)victory(ctx,slot);
        return;
    }
    if(input.kind==="item") {
        items.use(ctx);
        fight(ctx);
        if (!run.team[run.lead].currentHp)run.lead=Math.max(0,run.team.findIndex(p=>p.currentHp>0));
    } else training.play(ctx);
    if(!run.team.some(p=>p.currentHp>0)) {
        if(run.revived||(!ctx.wallet.items.revive&&!ctx.wallet.items.max_revive))run.closed="lost";
        else run.wiped=true;
    } else if(!run.enemy.currentHp)victory(ctx,slot);
}
module.exports={maps,difficulties,walkable,options,handle,goldTotal,goldForKill};
