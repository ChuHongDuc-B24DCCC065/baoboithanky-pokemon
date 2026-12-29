"use strict";
const assert=require("node:assert/strict");
const dungeon=require("../services/dungeonService");
const species=require("../../public/res/pokemon/species.json");
const PI=require("../../public/js/engine/pokemon/pokemonInstance");
const catalog=require("../services/pokemonMoveCatalogService").getCatalogData(species);
PI.configureMoveCatalog(catalog.moves,catalog.learnsets,PI.MOVE_VERSION_GROUP);
const rules=require("../../public/js/engine/pokemon/battleRules").snapshot(catalog.moves);
// Dùng cá thể có Speed cao để tách test vòng đời khỏi mô phỏng độ khó.
const start=new PI(species[149],100).toJSON();
for(const [raw,paid] of [[0,0],[1499,1499],[1500,1500],[1501,1500],[1502,1501],[3000,2250],
    [3004,2251],[4800,2700],[4810,2701],[7799,2999],[7800,3000],[41581,3000]]) {
    assert.equal(dungeon.goldTotal(raw),paid);
}
const purse={total:{gold:1490}};
assert.equal(dungeon.goldForKill(purse,110),60);
const many={total:{gold:0}};
for(let i=1;i<=8000;i++){
    many.total.gold+=dungeon.goldForKill(many,1);
    assert.equal(many.total.gold,dungeon.goldTotal(i));
}
assert.equal(dungeon.goldForKill({total:{gold:4000}},500),0);
assert.equal(dungeon.goldForKill({},100),100);
function setup(map,i) {
    const daily={freeUsed:0,ticketsUsed:0,clears:{[map.id+"_"+(i-1)]:true}};
    const player={level:100,revision:0,exp:0};
    const ctx={operation:"start",now:1000,player,daily,quests:{done:{[map.quest]:1}},species,
        input:{dungeonId:map.id,difficulty:i},wallet:{items:{revive:1},balance:0},random:()=>0.35,
        roster:{pokemon:[structuredClone(start)]},run:{mode:"dungeon",lead:0,team:[structuredClone(start)],turn:0,clocks:{},catalog:rules}};
    dungeon.handle(ctx);
    ctx.operation="action";
    return ctx;
}
function act(ctx,kind,params={}) {
    ctx.input={kind,...params};
    dungeon.handle(ctx);
}
for(const map of dungeon.maps) {
    const seen=new Set([46]);
    for(const pos of seen)for(const d of [-9,-1,1,9])if(dungeon.walkable(map,pos+d))seen.add(pos+d);
    for(let i=0;i<5;i++){
        const ctx=setup(map,i),r=ctx.run;
        assert.equal(ctx.daily.freeUsed,1);
        assert.ok(r.slots.every(s=>seen.has(s.pos))&&seen.has(31));
        assert.throws(()=>act(ctx,"move",{delta:-1}),/COLLISION/);
        assert.throws(()=>act(ctx,"capture"),/INVALID_STEP/);
        for(const rank of ["normal","elite"])for(let n=0;n<r.goal[rank];n++){
            const s=r.slots.find(p=>p.rank===rank);
            r.position=s.pos;
            act(ctx,"engage");
            r.enemy.currentHp=1;
            act(ctx,"basic");
            assert.equal(s.ready,ctx.now+30000,JSON.stringify([map.id,i,rank,n,r.events,r.team[0].currentHp,r.team[0].status]));
            ctx.now+=29999;
            assert.throws(()=>act(ctx,"engage"),/NO_OPPONENT/);
            ctx.now++;
        }
        assert.equal(r.slots.filter(s=>s.rank==="boss").length,1);
        r.position=31;
        act(ctx,"engage");
        const hp=r.enemy.currentHp;
        r.team[0].currentHp=0;
        r.wiped=true;
        act(ctx,"item",{itemId:"revive",targetId:start.instanceId});
        assert.equal(r.enemy.currentHp,hp);
        assert.equal(r.revived,true);
        r.enemy.currentHp=1;
        act(ctx,"basic");
        assert.ok(ctx.daily.clears[map.id+"_"+i]);
        assert.ok(r.bossDown && !r.enemy);
        assert.throws(()=>act(ctx,"engage"),/NO_OPPONENT/);
        const balance=ctx.wallet.balance;
        ctx.now=r.expiresAt;
        act(ctx,"basic");
        assert.equal(r.closed,"expired");
        assert.equal(ctx.wallet.balance,balance);
    }
}
// Hai phiên có cùng RNG và đối thủ, chỉ khác việc đã chạm trần vàng.
function bossAt(gold){
    const ctx=setup(dungeon.maps[2],4);
    const r=ctx.run;
    r.total={gold,pokemon:0,character:0};
    r.rawGold=gold?7800:0;
    r.position=31;
    r.slots.push({pos:31,ready:0,speciesId:"076",rank:"boss"});
    ctx.random=()=>0;
    act(ctx,"engage");
    r.enemy.currentHp=1;
    act(ctx,"basic");
    assert.ok(r.bossDown);
    return {reward:r.reward,wallet:ctx.wallet,exp:ctx.player.exp};
}
const normal=bossAt(0),capped=bossAt(3000);
assert.ok(normal.reward.gold>0);
assert.equal(capped.wallet.balance,0);
assert.deepEqual(capped.reward,{...normal.reward,gold:0});
assert.deepEqual(capped.wallet.items,normal.wallet.items);
assert.equal(capped.wallet.items.ether,1);
assert.equal(capped.wallet.items.elixir,1);
console.log("PASS dungeon gold bands, 8000 single coins, unchanged EXP and drops at cap");
console.log("PASS 25 dungeon configurations, collision, 30s, single boss, revive, expiry (1 HP fixtures)");
if(process.argv.includes("--simulate")){
    // So sánh cùng chiến thuật và cùng dãy ngẫu nhiên giữa các lần sửa.
    let seed=712;
    const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const ai=require("../services/battleTurnService");
    for(const map of dungeon.maps)for(let i=0;i<5;i++){
        let wins=0,gold=0,rounds=0,raw=0;
        const full=process.argv.includes("--full");
        for(let trial=0;trial<30;trial++){
            const ctx=setup(map,i),r=ctx.run;
            ctx.random=random;
            const specialists=[[8,54,61,72,86,133],[64,96,121,17,21,84],[8,2,54,70,44,61],
                [5,58,37,77,135,17],[122,126,11,14,46,48]];
            const lineup=process.argv.includes("--specialists")?specialists[map.id]:[2,5,8,24,64,67];
            const prepared=process.argv.includes("--prepared");
            if(prepared)ctx.wallet.items.max_potion=10;
            r.team=lineup.map(k=>({...new PI(species[k],r.level+(prepared?20:10)).toJSON(),
                instanceId:"fixture_"+k,weightKg:species[k].weightKg}));
            ctx.roster.pokemon=structuredClone(r.team);
            ctx.player.level=r.level;
            while(!r.closed&&(!r.bossDown||full)) {
                if(r.wiped){
                    act(ctx,"item",{itemId:"revive",targetId:r.team[0].instanceId});
                    continue;
                }
                if(!r.enemy){
                    const hurt=r.team.find(p=>p.currentHp>0&&p.currentHp<p.maxHp*0.65);
                    if(hurt&&ctx.wallet.items.max_potion){
                        act(ctx,"item",{itemId:"max_potion",targetId:hurt.instanceId});
                        ctx.now+=1000;
                        continue;
                    }
                    const rank=r.bossDown?null:r.kills.normal<r.goal.normal?"normal":r.kills.elite<r.goal.elite?"elite":"boss";
                    const slot=r.slots.filter(s=>!rank||s.rank===rank).sort((a,b)=>a.ready-b.ready)[0];
                    r.position=slot.pos;
                    ctx.now=Math.max(ctx.now+3000,slot.ready);
                    act(ctx,"engage");
                }else{
                    const clocks=new Map(Object.entries(r.clocks).map(([k,v])=>[k,new Map(Object.entries(v))]));
                    const id=ai.choose(r.team[r.lead],r.enemy,rules,clocks);
                    ctx.now+=2000;
                    act(ctx,id==="basic"?"basic":"skill",{moveId:id});
                }
            }
            if(r.bossDown)wins++;
            rounds+=r.turn;
            gold+=ctx.wallet.balance;
            raw+=r.rawGold||0;
            assert.equal(ctx.wallet.balance,dungeon.goldTotal(r.rawGold||0));
        }
        console.log(map.id,i,wins,Math.round(gold/30),Math.round(rounds/30),Math.round(raw/30));
    }
}
