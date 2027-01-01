const {randomUUID}=require('node:crypto');
const party=require('./pokemonPartyService');
const directions={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};

class Encounters {
    constructor(sync,ready=async (uid,deny)=>{
        const db=require("../config/firebase").getFirestore();
        const sessions=require("./battleSessionService");
        if(sessions.live((await sessions.refs(db,uid).active.get()).data()))return deny("BATTLE_BUSY");
        return (await party.getPartySnapshot(uid)).starterChosen || deny("NO_STARTER");
    }){
        this.sync=sync;
        this.ready=ready;
        this.rooms=new Map();
        this.users=new Map();
        this.locks=new Map();
        sync.encounters=this;
    }
    // Tuần tự hóa theo cá thể. Hai bản đồ khác nhau không phải chờ nhau.
    async serial(id,job){
        const next=(this.locks.get(id)||Promise.resolve()).then(job,job);
        this.locks.set(id,next);
        try{return await next;}finally{if(this.locks.get(id)===next)this.locks.delete(id);}
    }
    active(){return [...this.rooms.values()].map(r=>r.spawn);}
    used(id){return this.rooms.get(id)?.seats.size||0;}
    async persistNew(){await this.store?.persistNew(this.sync.world.live);}
    async expire(now){
        for(const [uid,s] of this.users){
            if(s.deadline && s.deadline<=now) await this.leave(uid,s.id,null,now);
        }
    }
    join(socket,{id,facing}={},deny=()=>null){
        const uid=socket.userId;
        if(!uid||!this.sync.world.live.has(id)) return Promise.resolve(deny("GONE"));
        return this.serial(id,async()=>{
            const spawn=this.sync.world.live.get(id);
            const delta=directions[facing];
            if(!spawn || spawn.until<=Date.now())return deny("GONE");
            if(spawn.tier>=2&&this.store&&!this.store.known.has(id))return deny("PENDING");
            if(!Array.isArray(delta) || socket.mapId!==spawn.mapId ||
                socket.position.x+delta[0]!==spawn.x || socket.position.y+delta[1]!==spawn.y)return deny("POSITION");
            if(!await this.ready(uid,deny)) return null;
            if(this.sync.world.live.get(id)!==spawn || spawn.until<=Date.now())return deny("GONE");
            if(socket.disconnected || socket.mapTransitioning || socket.mapId!==spawn.mapId ||
                socket.position.x+delta[0]!==spawn.x || socket.position.y+delta[1]!==spawn.y)return deny("POSITION");
            const room=this.rooms.get(id)||{spawn,seats:new Map()};
            const old=this.users.get(uid);
            if(old) return old.id===id && old.socket===socket ? old : deny("IN_BATTLE");
            if(room.seats.has(uid))return deny("ALREADY_JOINED");
            if(room.seats.size>=spawn.capacity)return deny("FULL");
            const seat={uid,id,key:randomUUID(),socket,throws:0,deadline:0};
            room.seats.set(uid,seat);
            this.rooms.set(id,room);
            this.users.set(uid,seat);
            try{await this.store?.save(room,seat);}
            catch(error){
                room.seats.delete(uid);
                this.users.delete(uid);
                if(!room.seats.size)this.rooms.delete(id);
                throw error;
            }
            this.sync.publish(spawn.mapId);
            if(socket.disconnected)this.disconnect(seat).catch(console.error);
            return seat;
        });
    }
    close(room,winner){
        const s=room.spawn;
        for(const seat of room.seats.values()){
            if(this.users.get(seat.uid)!==seat) continue;
            this.users.delete(seat.uid);
            if(seat.uid!==winner)seat.socket?.emit('wild:ended',s.id);
        }
        this.rooms.delete(s.id);
        this.sync.world.live.delete(s.id);
        this.sync.publish(s.mapId);
    }
    async remove(room,seat){
        const last=![...room.seats.values()].some(s=>s!==seat&&!s.done);
        await this.store?.finish(room,seat,last);
        seat.done=true;
        this.users.delete(seat.uid);
        if(last)this.close(room);
    }
    leave(uid,id,socket,expiredAt){
        return this.serial(id,async()=>{
            const seat=this.users.get(uid);
            if(!seat||seat.id!==id||(socket&&seat.socket!==socket))return;
            if(expiredAt && (!seat.deadline||seat.deadline>expiredAt))return;
            await this.remove(this.rooms.get(id),seat);
        });
    }
    connect(socket){
        socket.on("wild:turn",async (input,ack)=>{
            if(typeof ack!=="function")return;
            const seat=this.users.get(socket.userId);
            if(!seat||seat.socket!==socket||seat.key!==input?.key)return ack(null);
            try{
                ack(await this.serial(seat.id,async()=>{
                    if(seat.done||seat.socket!==socket||this.users.get(socket.userId)!==seat)return null;
                    const room=this.rooms.get(seat.id);
                    if(!room)return null;
                    const result=await require("./wildTurnService").play(this.store,room,seat,input);
                    return result;
                }));
            }catch(error){ack({error:error.code||"INVALID_TURN"});}
        });
        socket.on('wild:resume',async ack=>{
            if(typeof ack!=='function')return;
            try{ack(await this.store.resume(socket));}catch{ack({retry:true});}
        });
        socket.on('wild:checkpoint',input=>this.store.checkpoint(socket,input).catch(console.error));
        socket.on('wild:join',async (data,ack)=>{
            if(typeof ack!=='function')return;
            try{
                let reason;
                const s=await this.join(socket,data,code=>{reason=code;return null;});
                if(!s)return ack(null,reason);
                ack({key:s.key,throws:s.throws,state:s.state});
            }catch{ack(null,"SERVER_ERROR");}
        });
        socket.on('wild:leave',id=>{
            if(typeof id==='string')this.leave(socket.userId,id,socket).catch(console.error);
        });
        socket.once('disconnect',()=>{
            const s=this.users.get(socket.userId);
            if(s?.socket===socket)this.disconnect(s).catch(console.error);
        });
    }
    async disconnect(s){
        if(this.store && this.rooms.get(s.id)?.spawn.tier>=2){
            return this.serial(s.id,async()=>{
                if(this.users.get(s.uid)!==s||s.deadline)return;
                s.socket=null;
                s.deadline=Date.now()+(this.rooms.get(s.id)?.spawn.grace||300)*1000;
                await this.store.save(this.rooms.get(s.id),s);
            });
        }
        return this.leave(s.uid,s.id,s.socket);
    }
}
module.exports=Encounters;
