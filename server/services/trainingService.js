"use strict";
const session=require("./battleSessionService");
const character=require("./characterProgressService");
const Pokemon=require("../../public/js/engine/pokemon/pokemonInstance");
const {check}=session;

function rates(wave) {
    const i=Math.min(3,Math.floor((wave-1)/10));
    const settings=require("./settingsService");
    return [settings.get("trainingXp"+i),settings.get("trainingGold"+i)];
}
function reward(level,elite,wave,pinned=rates(wave)) {
    const [exp,gold]=pinned;
    const n=elite?Math.min(100,level+2):level;
    const factor=(elite?2:1)*exp/100;
    return {pokemon:Math.floor(require("../../public/js/engine/pokemon/evolutionRules").settings().training*n*factor),character:Math.floor(2*n*factor),
        gold:elite?Math.floor((10+3*Math.min(level,30))*gold/100):0};
}
function spawn(ctx) {
    const {run,random,species}=ctx;
    const elite=run.index===5;
    const pool=species.filter(p=>!p.legendary && p.types.length);
    const source=pool[Math.floor(random()*pool.length)];
    const enemy=new Pokemon(source,Math.min(100,run.level+(elite?2:0))).toJSON();
    run.enemy={...enemy,instanceId:"enemy_"+run.turn,rank:elite?"elite":"normal",weightKg:source.weightKg};
    if(elite)run.enemy.resistance=run.eliteResistance;
    run.participants=[run.team[run.lead].instanceId];
}
function award(ctx,amount) {
    const {run,roster,player,wallet,species}=ctx;
    const eligible=run.team.filter(p=>run.participants.includes(p.instanceId)&&p.currentHp>0&&p.level<require("../../public/js/engine/pokemon/evolutionRules").cap(p.speciesId));
    let received=0;
    for (const [i,p] of eligible.entries()) {
        const original=roster.pokemon.find(m=>m.instanceId===p.instanceId);
        const source=species.find(s=>s.id===original.speciesId);
        const instance=Pokemon.fromJSON({...original,legendary:source.legendary});
        const share=Math.floor(amount.pokemon/eligible.length)+(i<amount.pokemon%eligible.length?1:0);
        const result=instance.gainExp(share);
        received+=result.expGained;
        for (const move of result.movesToLearn) if (instance.moves.length<4) instance.learnMove(move);
        require("./pokemonPartyService").queueMoves(roster,instance,result.movesToLearn);
        // HP bản đồ không bị ghi đè bởi bản sao dùng trong sân.
        Object.assign(original,instance.toJSON(),{currentHp:original.currentHp,faintedAt:original.faintedAt});
        if(p.currentHp>0)p.currentHp+=original.maxHp-p.maxHp;
        for (const k of ["level","stats","maxHp","moves","exp"]) p[k]=structuredClone(original[k]);
        ctx.partyChanged=true;
    }
    ctx.player=character.gain(player,amount.character);
    if (player.source==="pending") ctx.player.pendingExp=(player.pendingExp||0)+amount.character;
    ctx.playerChanged=true;
    if (amount.gold) {
        wallet.balance+=amount.gold;
        ctx.walletChanged=true;
    }
    amount.pokemon=received;
    run.reward=amount;
    run.total??={pokemon:0,character:0,gold:0};
    for(const key of Object.keys(run.total))run.total[key]+=amount[key];
}
function play(ctx) {
    const {run,input}=ctx;
    if (input.kind==="switch") {
        const next=run.team.findIndex(p=>p.instanceId===input.targetId&&p.currentHp>0);
        check(next>=0 && next!==run.lead && !run.team[run.lead].trapped,"INVALID_SWITCH");
        run.lead=next;
        if (!run.participants.includes(input.targetId)) run.participants.push(input.targetId);
    } else check(["basic","skill"].includes(input.kind),"INVALID_ACTION",400);
    session.fight(ctx);
    if (!run.team[run.lead].currentHp) {
        const next=run.team.findIndex(p=>p.currentHp>0);
        if (next>=0) {
            run.lead=next;
            const id=run.team[next].instanceId;
            if (!run.participants.includes(id)) run.participants.push(id);
        }
    }
}
function handle(ctx) {
    const {run,input,operation,daily,player,species}=ctx;
    check(run.mode==="training","INVALID_MODE",400);
    if(operation==="leave"){run.closed="quit";return;}
    if(operation==="start") {
        const level=input.trainingLevel;
        check(player && Number.isInteger(level)&&level>=1&&level<=player.level,"INVALID_LEVEL",400);
        for (const member of run.team) member.weightKg=species.find(p=>p.id===member.speciesId).weightKg;
        run.level=level;
        run.eliteResistance=require("./battleTurnService").resistanceSettings("elite");
        run.index=1;
        spawn(ctx);
        return;
    }
    delete run.reward;
    if(input.kind==="nextWave") {
        check(run.cleared);
        run.cleared=false;
        run.index=1;
        delete run.wave;
        delete run.rates;
        run.events=[];
        spawn(ctx);
        return;
    }
    check(!run.cleared);
    play(ctx);
    if (!run.team.some(p=>p.currentHp>0)) {run.closed="lost";return;}
    if (run.enemy.currentHp>0) return;
    // Chốt mốc ngay khi hạ đối thủ đầu, không tính lại khi qua nửa đêm.
    if (!run.wave) {
        run.wave=++daily.waves;
        run.rates=rates(run.wave);
    }
    award(ctx,reward(run.level,run.index===5,run.wave,run.rates));
    delete run.clocks[run.enemy.instanceId];
    if (run.index===5) {
        run.cleared=true;
        run.clocks={};
        run.team=ctx.roster.pokemon.map(p=>({...p,currentHp:p.maxHp,faintedAt:null,
            weightKg:species.find(s=>s.id===p.speciesId).weightKg}));
    } else {
        run.index++;
        spawn(ctx);
    }
}
module.exports={rates,reward,handle,play,award};
