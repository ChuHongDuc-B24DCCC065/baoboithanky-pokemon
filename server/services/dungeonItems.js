"use strict";
const catalog=require("../../public/js/engine/ui/itemCatalog");
const {check}=require("./battleSessionService");
function spend(ctx,id) {
    const items=ctx.wallet.items;
    check(Object.hasOwn(items,id)&&items[id]>0,"ITEM_NOT_OWNED");
    if (--items[id]===0)delete items[id];
    ctx.walletChanged=true;
}
function use(ctx) {
    const {run,input}=ctx;
    check(run.mode==="dungeon","DUNGEON_ONLY");
    const {itemId:id,moveId,targetId}=input;
    const target=run.team.find(p=>p.instanceId===targetId);
    check(target,"INVALID_TARGET");
    const moves=run.clocks[targetId]||{};
    const effect=catalog.getItem(id)?.effect;
    if (id==="ether"||id==="elixir") {
        check(target.currentHp>0 && Object.keys(moves).length,"NO_COOLDOWN");
        if(id==="ether")check(typeof moveId==="string"&&Object.hasOwn(moves,moveId)&&moves[moveId]>0,"NO_COOLDOWN");
        spend(ctx,id);
        if (id==="ether") delete moves[moveId];
        else delete run.clocks[targetId];
    } else if (id==="revive"||id==="max_revive") {
        check(target.currentHp===0,"INVALID_TARGET");
        check(!run.wiped||!run.revived,"REVIVE_SPENT");
        spend(ctx,id);
        target.currentHp=id==="revive"?Math.ceil(target.maxHp/2):target.maxHp;
        target.faintedAt=null;
        target.status=null;
        target.blocked=0;
        if (run.wiped) {
            run.wiped=false;
            run.revived=true;
            run.lead=run.team.indexOf(target);
        }
    } else {
        check(effect?.type==="HEAL_HP" && target.currentHp>0 && target.currentHp<target.maxHp,"INVALID_ITEM");
        spend(ctx,id);
        target.currentHp=Math.min(target.maxHp,target.currentHp+effect.amount);
    }
}
module.exports={spend,use};
