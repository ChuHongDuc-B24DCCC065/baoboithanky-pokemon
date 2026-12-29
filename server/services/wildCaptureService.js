const {randomInt}=require('node:crypto');
const party=require('./pokemonPartyService');
const economy=require('./economyService');
const {FieldValue}=require('../config/firebase');
const {tiers}=require('./wildSpawnService');
const Pokemon=require('../../public/js/engine/pokemon/pokemonInstance');
const chance=require('../../public/js/engine/pokemon/captureChance');
const balls=['poke_ball','great_ball','ultra_ball'];

function threshold(spawn,ball,target){
    const column=balls.indexOf(ball);
    if(column<0)throw Error('BALL');
    // Nhóm 11 dùng phần vạn, bỏ qua sàn 1% và hệ số máu của công thức thường.
    if(spawn.tier>=2)return tiers[spawn.tier][3+column];
    return Math.min(10000,Math.round(chance(target,ball)*10000*((spawn.catchPercent||100)/100)));
}

class Capture {
    constructor(encounters,db,catalog,roll=randomInt){
        this.encounters=encounters;
        this.db=db;
        this.species=new Map(catalog.map(s=>[s.id,s]));
        this.roll=roll;
    }
    async submit(uid,input){
        const {id,key,ballId,captureId,turn,hp,revision}=input;
        if(![id,key,captureId].every(x=>typeof x==='string'&&/^[\w-]{8,100}$/.test(x)) ||
            !balls.includes(ballId)||!Number.isSafeInteger(turn)||!Number.isInteger(hp)||hp<1)throw Error('INPUT');
        const db=this.db;
        const team=party.getPartyDocumentRef(db,uid);
        const wallet=economy.getEconomyDocumentRef(db,uid);
        const log=wallet.collection('captureAttempts').doc(captureId);
        const record=db.collection('wildEncounters').doc(id);
        const fingerprint=JSON.stringify([id,key,ballId,turn,hp,revision,input.party||null]);
        const e=this.encounters;
        return e.serial(id,async()=>{
            const seat=e.users.get(uid);
            const room=e.rooms.get(id);
            const spawn=room?.spawn;
            // Mỗi yêu cầu chỉ quay một lần kể cả khi Firestore chạy lại callback.
            const roll=this.roll(10000);
            const result=await db.runTransaction(async tx=>{
                const previous=(await tx.get(log)).data();
                if(previous){
                    if(previous.fingerprint!==fingerprint)throw Error('REUSED');
                    return previous.result;
                }
                if(!spawn||!seat||seat.id!==id||seat.key!==key||seat.deadline||seat.throws!==turn||
                   (spawn.tier>=2&&turn>=5))throw Error('CLOSED');
                await require("./battleSessionService").guardWorld(tx,db,uid);
                const [shared,roster,inventory]=await tx.getAll(record,team,wallet);
                const state=shared.data();
                if(state?.closed||state?.winner)throw Error('CLOSED');
                const data=roster.data(),items=inventory.data()?.items;
                if(!data?.starterChosen||data.pokemon.length>=6||data.revision!==revision)throw Error('PARTY');
                if(!(items?.[ballId]>0))throw Error('BALL');
                const target=new Pokemon(this.species.get(spawn.speciesId),spawn.level);
                if(hp>target.maxHp || (seat.battle && hp!==seat.battle.enemy.currentHp))throw Error('HP');
                target.currentHp=hp;
                target.instanceId='wild_'+id;
                const hit=roll<threshold(spawn,ballId,target);
                const exhausted=!hit && spawn.tier>=2 && turn===4;
                const result={status:hit?'acquired':'missed',throws:turn+1,exhausted};
                const stamp=FieldValue.serverTimestamp();
                // Không để số lượng 0 trong túi vì bộ kiểm tra vật phẩm chỉ nhận số dương.
                tx.update(wallet,{['items.'+ballId]:items[ballId]===1?FieldValue.delete():items[ballId]-1,updatedAt:stamp});
                tx.create(log,{fingerprint,ballId,result,status:hit?'acquired':'missed',createdAt:stamp});
                if(spawn.tier>=2){
                    tx.set(record.collection('participants').doc(uid),{throws:turn+1,done:hit||exhausted},{merge:true});
                }
                if(hit){
                    // Giữ HP và PP đã tiêu trong trận, không cho phép yêu cầu bắt tự hồi máu.
                    const pokemon=data.pokemon.map(m=>{
                        const saved=input.party?.[m.instanceId];
                        if(!saved || !Number.isInteger(saved.hp) || saved.hp<0 || saved.hp>m.maxHp)return m;
                        const currentHp=Math.min(saved.hp,m.currentHp);
                        const moves=(m.moves||[]).map((move,i)=>{
                            const pp=saved.pp?.[i];
                            return Number.isInteger(pp)&&pp>=0?{...move,currentPp:Math.min(pp,move.currentPp)}:move;
                        });
                        return {...m,moves,currentHp,faintedAt:currentHp?null:m.faintedAt||target.caughtAt};
                    });
                    pokemon.push(target.toJSON());
                    const activePokemonId=pokemon.find(m=>m.instanceId===data.activePokemonId&&m.currentHp>0)?.instanceId
                        ||pokemon.find(m=>m.currentHp>0).instanceId;
                    const next={pokemon,activePokemonId,revision:revision+1,updatedAt:stamp};
                    tx.update(team,next);
                    tx.set(require('./pokedexService').getPokedexDocumentRef(db,uid),{
                        schemaVersion:1,entries:{[spawn.speciesId]:{seen:true,caught:true}},updatedAt:stamp
                    },{merge:true});
                    tx.set(record,{winner:uid,closed:true,updatedAt:stamp},{merge:true});
                    tx.create(party.getCaptureOperationRef(db,uid,captureId),{
                        operationId:'capture:'+captureId,revision:revision+1,createdAt:stamp,
                        resultSnapshot:{...data,...next,updatedAt:null}
                    });
                    require('./questService').record(tx,db,uid,'capture',1,{speciesId:spawn.speciesId});
                }
                return result;
            });
            if(seat?.key===key && seat.id===id && room){
                seat.throws=Math.max(seat.throws,result.throws);
                if(result.status==='acquired')e.close(room,uid);
                else if(result.exhausted)await e.remove(room,seat);
            }
            return result;
        });
    }
}
module.exports={Capture,threshold};
