"use strict";
const assert=require("node:assert/strict");
const rules=require("../../public/js/engine/pokemon/battleRules");
const turn=require("../services/battleTurnService");
const catalog=rules.snapshot(require("../../public/res/pokemon/moves.json"));
function mon(instanceId,speed,...moves) {
    return {instanceId,level:30,types:["NORMAL"],weightKg:22,currentHp:160,maxHp:160,
        stats:{attack:45,defense:60,specialAttack:40,specialDefense:60,speed},
        moves:moves.map(moveId=>({moveId,currentPp:0}))};
}
const a=mon("a",1,"QUICK_ATTACK","FISSURE","GROWL","TRUMP_CARD"), b=mon("b",20,"POUND");
const state={fighters:[a,b],clocks:new Map()};
const play=(s,x,y,roll=0.4)=>turn.resolve(s,[x,y],catalog,()=>roll);
const out=play(state,"QUICK_ATTACK","POUND");
assert.equal(out.events[0].i,0);
assert.equal(a.currentHp,160);
assert.throws(()=>play(out,"QUICK_ATTACK","basic"),/MOVE_COOLING/);
assert.equal(play(out,"basic","basic").clocks.size,0);
assert.throws(()=>play(state,"TRUMP_CARD","basic"),/PP/);
assert.throws(()=>play(state,"TACKLE","basic"),/MOVE_NOT_LEARNED/);
assert.equal(turn.choose(mon("c",50,"HELPING_HAND","FLING"),b,catalog,new Map()),"basic");
b.rank="boss";
assert.equal(play(state,"FISSURE","basic",0).fighters[1].currentHp,160);
assert.equal(play(state,"GROWL","basic").fighters[1].stages.attack,-0.5);
assert.equal(turn.inflict(b,"sleep",3),true);
assert.equal(turn.canAct(b,Math.random),false);
assert.equal(b.grace,2);
assert.equal(turn.inflict(b,"freeze",3),false);
assert.equal(turn.inflict(b,"poison",1),true);
turn.endTurn(b);
assert.equal(b.currentHp,150);
b.types=["GHOST"];
assert.equal(turn.damage(a,b,turn.basic(a),1,true),0);
assert.equal(turn.accuracy(a,{stages:{evasion:3}},turn.basic(a)),0.5);
let tested=0,locked=0,missing=0;
for (const [id,move] of Object.entries(catalog)) {
    const reason=turn.unavailable(id,move);
    if (reason) {
        if (reason.includes("chưa được hỗ trợ")) missing++;
        else locked++;
        continue;
    }
    const player=mon("p",90,id);
    player.stockpile=1;
    const result=play({fighters:[player,mon("enemy",2)],clocks:new Map()},id,"basic",0);
    assert.ok(result.fighters.every(p=>Number.isFinite(p.currentHp)&&p.currentHp>=0),id);
    tested++;
}
assert.deepEqual({tested,locked,missing},{tested:417,locked:28,missing:0});
const setup={fighters:[mon("x",99,"STOCKPILE","SPIT_UP","SWORDS_DANCE","PROTECT"),mon("y",5,"POUND")],clocks:new Map()};
assert.equal(play(setup,"SWORDS_DANCE","basic").fighters[0].stages.attack,2);
assert.equal(play(setup,"PROTECT","POUND").fighters[0].currentHp,160);
const stored=play(setup,"STOCKPILE","basic");
assert.equal(stored.fighters[0].stockpile,1);
assert.equal(play(stored,"SPIT_UP","basic").fighters[0].stockpile,0);
assert.throws(()=>play(setup,"SPIT_UP","basic"),/tích trữ/);
for (const [rank,cap,loss] of [["normal",3,20],["elite",2,15],["boss",1,10]]) {
    const p={...mon("target",4),rank};
    turn.inflict(p,"freeze",3);
    assert.equal(p.blocked,cap);
    for(let i=0;i<cap;i++)assert.equal(turn.canAct(p,()=>0),false);
    turn.inflict(p,"poison",1);
    turn.endTurn(p);
    assert.equal(p.currentHp,160-loss);
}
console.log("RPG smoke", {tested,locked,missing});
