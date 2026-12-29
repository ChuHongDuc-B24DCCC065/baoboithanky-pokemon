"use strict";
const assert=require("node:assert/strict");
const Pokemon=require("../../public/js/engine/pokemon/pokemonInstance");
const rules=require("../../public/js/engine/pokemon/evolutionRules");
const species=require("../../public/res/pokemon/species.json");
const economy=require("../services/economyService");
const price=require("../../public/js/engine/ui/itemCatalog").getItem("evolution_stone").shop.buyPrice;
let seed=123;
const roll=max=>Math.floor(((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)*max);
// Mô hình theo trận thắng, không giả định thời gian di chuyển hay tỷ lệ thắng.
// Quái vùng hiện tại thấp hơn 0–3 cấp, trần hoang dã 30. Đá đặc thù có sẵn.
for(const start of ["004","147","129","025","133","143","150"]){
    const total={wins:0,gold:0,spent:0,drops:0};
    const checkpoints={};
    for(let trial=0;trial<1000;trial++){
        const mon=new Pokemon(species[Number(start)-1],1);
        let wins=0,gold=0;
        while(mon.level<=(start==="143"?50:100)){
            const branch=rules.forSpecies(mon.speciesId);
            if(mon.level>=mon.levelCap()){
                if(!branch)break;
                const cost=branch.requiredItemId==="evolution_stone"?price*branch.quantity:0;
                assert(gold>=cost);
                gold-=cost;total.spent+=cost;
                mon.speciesId=branch.toSpeciesId;
                continue;
            }
            const enemy=Math.max(1,Math.min(30,mon.level)-roll(4));
            const reward=economy.calculateBattleReward(enemy,roll);
            gold+=reward.gold;
            if(reward.itemId)total.drops++;
            wins++;
            const growth=mon.gainExp(enemy*rules.settings().wild);
            if(growth.levelsGained&&[20,30,50,60,80,100].includes(mon.level))
                checkpoints[mon.level]=(checkpoints[mon.level]||0)+wins;
            assert(wins<5000);
        }
        assert.equal(mon.level,start==="143"?50:100);
        total.wins+=wins;total.gold+=gold;
    }
    const average=obj=>Object.fromEntries(Object.entries(obj).map(([k,n])=>[k,Math.round(n/1000)]));
    console.log("PASS",start,JSON.stringify(average(total)),JSON.stringify(average(checkpoints)));
}
