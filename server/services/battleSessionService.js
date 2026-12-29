"use strict";
const {randomBytes,createHash}=require("node:crypto");
const {getFirestore}=require("../config/firebase");
const party=require("./pokemonPartyService");
const economy=require("./economyService");
const character=require("./characterProgressService");
const catalog=require("./pokemonMoveCatalogService");
const speciesService=require("./pokemonCatalogService");
const rules=require("../../public/js/engine/pokemon/battleRules");
const Pokemon=require("../../public/js/engine/pokemon/pokemonInstance");
const turns=require("./battleTurnService");

function check(ok,code="STALE_BATTLE",statusCode=409) {
    if (!ok) throw Object.assign(new Error(code),{code,statusCode});
}
function refs(db,uid) {
    const user=db.collection("users").doc(uid);
    const state=user.collection("gameState");
    return {active:state.doc("activeBattle"),progress:state.doc("farmProgress"),quests:state.doc("quests"),
        party:party.getPartyDocumentRef(db,uid),wallet:economy.getEconomyDocumentRef(db,uid),
        character:character.ref(db,uid),runs:user.collection("battleRuns")};
}
function today(progress,now) {
    const day=new Date(now+7*3600000).toISOString().slice(0,10);
    return progress?.day===day ? progress : {...progress,day,waves:0,freeUsed:0,ticketsUsed:0,ticketsBought:0};
}
function live(run,now=Date.now()) {
    return !!run && (run.mode!=="dungeon" || (now<run.expiresAt && !(now>=run.reconnectUntil)));
}
async function guardWorld(tx,db,uid) {
    const active=(await tx.get(refs(db,uid).active)).data();
    check(!live(active),"BATTLE_BUSY");
}
function serialize(clocks) {
    return Object.fromEntries([...clocks].map(([uid,moves])=>[uid,Object.fromEntries(moves)]));
}
function publicState(run) {
    if (!run) return null;
    const {catalog,connection,...state}=run;
    const keys=[...new Set(run.team.flatMap(p=>p.moves.map(m=>m.moveId)))];
    state.skills=keys.map(id=>({id,name:catalog[id]?.name||id,turns:catalog[id]?.turns,
        reason:turns.unavailable(id,catalog[id])}));
    return state;
}
function inventory(wallet) {
    return Object.fromEntries(Object.entries(wallet?.items||{}).filter(([id])=>
        ["potion_standard","super_potion","max_potion","ether","elixir","revive","max_revive","dungeon_ticket"].includes(id)));
}
async function read(uid,db=getFirestore()) {
    const r=refs(db,uid);
    const [active,progress,player,quests,wallet]=await db.getAll(r.active,r.progress,r.character,r.quests,r.wallet);
    const now=Date.now();
    if(broken(active.data()) && await refundBroken(uid,active.get("runId"),db))
        return {...await read(uid,db),refunded:true};
    const daily=today(progress.data(),now);
    return {run:live(active.data(),now)?publicState(active.data()):null,progress:daily,level:player.data()?.level||1,now,items:inventory(wallet.data()),
        rates:require("./trainingService").rates(daily.waves+1),
        dungeons:require("./dungeonService").options(daily,player.data(),quests.data())};
}
// Định danh thao tác tách khỏi revision. Hai tab cùng lượt chỉ có một giao dịch thắng.
async function transact(uid,operation,input,handler,db=getFirestore()) {
    check(input && typeof input.actionId==="string" && /^[a-zA-Z0-9_-]{12,80}$/.test(input.actionId),
        "INVALID_ACTION_ID",400);
    const starting=operation==="start";
    const runId=starting ? input.actionId : input.runId;
    check(typeof runId==="string" && /^[a-zA-Z0-9_-]{12,80}$/.test(runId),"INVALID_RUN_ID",400);
    const r=refs(db,uid);
    const record=r.runs.doc(runId);
    const receipt=record.collection("receipts").doc(input.actionId);
    const fingerprint=createHash("sha256").update(JSON.stringify([operation,input])).digest("hex");
    // Tạo số ngẫu nhiên một lần ngoài callback để Firestore retry không đổi kết quả.
    const rolls=randomBytes(256);
    const moving=operation==="action" && input.kind==="move";
    const species=moving?null:await speciesService.getEffectiveSpecies(db);
    const data=moving?null:catalog.getCatalogData(species);
    return db.runTransaction(async tx=>{
        const old=(await tx.get(receipt)).data();
        if (old) {
            check(old.fingerprint===fingerprint,"ACTION_REUSED");
            return {...old.result,replayed:true};
        }
        const docs=await tx.getAll(r.active,r.progress,r.character,r.party,r.wallet,...(starting?[r.quests]:[]));
        const [active,progress,player,roster,wallet,quests]=docs.map(s=>s.data());
        const now=Date.now();
        if (starting) {
            check(!live(active,now),"BATTLE_BUSY");
            if(active)tx.set(r.runs.doc(active.runId),{mode:"dungeon",endedAt:now,reason:"expired"});
            check(roster?.starterChosen && roster.pokemon.some(p=>p.currentHp>0),"NO_TEAM");
        } else {
            check(active?.runId===runId && active.revision===input.expectedRevision);
            if (operation!=="leave" && operation!=="resume") check(active.partyRevision===roster?.revision,"PARTY_CHANGED");
        }
        let offset=0;
        const random=()=>rolls.readUInt32LE((offset++)*4)/4294967296;
        const daily=today(progress,now);
        const run=!starting?active:{runId,mode:input.mode,revision:0,startedAt:now,turn:0,clocks:{},
            team:structuredClone(roster.pokemon),partyRevision:roster.revision,events:[]};
        if(data)Pokemon.configureMoveCatalog(data.moves,data.learnsets,Pokemon.MOVE_VERSION_GROUP);
        if (starting) {
            const current=require("./battleCatalogService").current();
            run.rulesVersion=current.revision;
            run.catalog=rules.snapshot(data.moves,current.moves);
            for (const m of data.moves.moves) run.catalog[m.id].name=m.name;
            run.lead=run.team.findIndex(p=>p.currentHp>0 && p.instanceId===roster.activePokemonId);
            if (run.lead<0)run.lead=run.team.findIndex(p=>p.currentHp>0);
        }
        const context={run,now,random,daily,roster,wallet,quests,player,species,input,operation,check};
        const result=handler(context)||{};
        if(run.mode==="dungeon" && !run.closed)delete run.reconnectUntil;
        run.revision++;
        if (context.partyChanged) {
            run.partyRevision=++roster.revision;
            tx.set(r.party,roster);
        }
        if (context.walletChanged) {
            check(Number.isSafeInteger(wallet.balance)&&wallet.balance>=0,"INVALID_BALANCE");
            tx.set(r.wallet,wallet);
        }
        if (context.playerChanged) tx.set(r.character,context.player);
        if (JSON.stringify(daily)!==JSON.stringify(docs[1].data()||{})) tx.set(r.progress,daily);
        if (run.closed) {
            tx.delete(r.active);
            tx.set(record,{mode:run.mode,startedAt:run.startedAt,endedAt:now,reason:run.closed});
        } else if(starting)tx.set(r.active,run);
        else {
            // Bảng 445 chiêu được ghim một lần, tránh ghi lại mỗi bước đi.
            const {catalog:ignored,...delta}=run;
            for(const key of Object.keys(docs[0].data())) {
                if(!Object.hasOwn(run,key))delta[key]=require("../config/firebase").FieldValue.delete();
            }
            tx.update(r.active,delta);
        }
        if(context.mail)require("./mailboxService").deliver(tx,uid,"dungeon:"+runId+":"+run.turn,
            "dungeon",run.name,"Vật phẩm bí cảnh khi túi đầy",{gold:0,items:context.mail});
        const response={run:publicState(run),progress:daily,items:inventory(wallet),now,level:context.player?.level||1,...result};
        tx.create(receipt,{fingerprint,at:now,result:response});
        return response;
    });
}
// Chỉ chạy từ máy chủ khi bản lưu không thể khôi phục. Không hoàn lượt do lỗi mạng của trình duyệt.
function broken(run) {
    return run?.mode==="dungeon" && !(run.catalog && run.team?.length && run.goal && run.slots &&
        require("./dungeonService").maps[run.id]);
}
async function refundBroken(uid,runId,db=getFirestore()) {
    const r=refs(db,uid);
    return db.runTransaction(async tx=>{
        const [active,progress]=await tx.getAll(r.active,r.progress);
        const run=active.data();
        if (!run || run.mode!=="dungeon" || run.runId!==runId) return false;
        if(!broken(run))return false;
        const now=Date.now();
        const daily=today(progress.data(),now);
        const sameDay=daily.day===today(null,run.startedAt).day;
        if(run.paid || !sameDay){
            require("./mailboxService").deliver(tx,uid,"refund:"+runId,"dungeon",
                "Hoàn Vé Bí Cảnh","Không thể khôi phục lượt chơi.",{items:{dungeon_ticket:1},gold:0});
            if(sameDay)daily.ticketsUsed=Math.max(0,daily.ticketsUsed-1);
        }else daily.freeUsed=Math.max(0,daily.freeUsed-1);
        tx.set(r.progress,daily);
        tx.set(r.runs.doc(runId),{mode:"dungeon",endedAt:now,reason:"refund"});
        tx.delete(r.active);
        return true;
    });
}
function fight(ctx) {
    const {run,input,random}=ctx;
    const player=run.team[run.lead], enemy=run.enemy;
    check(player?.currentHp>0 && enemy?.currentHp>0,"NO_OPPONENT");
    const clocks=new Map(Object.entries(run.clocks).map(([uid,m])=>[uid,new Map(Object.entries(m))]));
    const ai=turns.choose(enemy,player,run.catalog,clocks);
    const passive=["switch","item"].includes(input.kind);
    const id=passive?"pass":input.kind==="basic"?"basic":input.moveId;
    check(passive || input.kind==="basic" || (input.kind==="skill" && typeof id==="string" &&
        player.moves.some(m=>m.moveId===id)),"INVALID_MOVE",400);
    let result;
    try {result=turns.resolve({fighters:[player,enemy],clocks},[id,ai],run.catalog,random);}
    catch(error) {
        if (/^MOVE_|^Cần |^Chiêu |^Thiếu |^Không /.test(error.message)) check(false,"MOVE_UNAVAILABLE");
        throw error;
    }
    [run.team[run.lead],run.enemy]=result.fighters;
    run.clocks=serialize(result.clocks);
    run.events=result.events;
    run.turn++;
}
async function disconnected(uid,runId,connection) {
    const db=getFirestore(),ref=refs(db,uid).active;
    const deadline=Date.now()+300000;
    await db.runTransaction(async tx=>{
        const active=(await tx.get(ref)).data();
        if(active?.runId===runId && active.connection===connection && !active.reconnectUntil)
            tx.update(ref,{reconnectUntil:deadline});
    });
}
async function attach(uid,runId,connection) {
    const db=getFirestore(),ref=refs(db,uid).active;
    return db.runTransaction(async tx=>{
        const active=(await tx.get(ref)).data();
        if (!active || active.mode!=="dungeon" || active.runId!==runId ||
            Date.now()>=active.expiresAt || Date.now()>=active.reconnectUntil)return false;
        tx.update(ref,{connection,reconnectUntil:require("../config/firebase").FieldValue.delete()});
        return true;
    });
}
module.exports={read,transact,refs,check,fight,today,attach,disconnected,guardWorld,live,refundBroken};
