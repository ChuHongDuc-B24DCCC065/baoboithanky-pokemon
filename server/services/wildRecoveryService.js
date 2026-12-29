const {randomUUID}=require('node:crypto');

// Chỉ lưu nhóm đặc biệt. Biên nhận giao dịch nằm riêng và không bị xóa khi kết thúc trận.
class Recovery {
    constructor(e,db){
        this.e=e;
        this.db=db;
        this.records=db.collection('wildEncounters');
        this.clock=db.collection('wildRuntime').doc('clock');
        this.known=new Set();
        this.last=0;
        e.store=this;
    }
    async persistNew(live){
        const added=[...live.values()].filter(s=>s.tier>=2&&!this.known.has(s.id));
        if(!added.length)return;
        const batch=this.db.batch();
        for(const spawn of added)batch.create(this.records.doc(spawn.id),{spawn,closed:false});
        await batch.commit();
        for(const s of added)this.known.add(s.id);
    }
    async heartbeat(now){
        if(now-this.last<10000)return;
        if(this.e.active().some(s=>s.tier>=2))await this.clock.set({now});
        this.last=now;
        for(const id of this.known){
            if(!this.e.rooms.has(id)&&!this.e.sync.world.live.has(id)){
                await this.records.doc(id).set({closed:true},{merge:true});
                this.known.delete(id);
            }
        }
    }
    async save(room,s){
        if(room.spawn.tier<2)return;
        const {id,uid,key,deadline,throws}=s;
        await this.records.doc(id).collection('participants').doc(uid).set({
            uid,id,key,deadline,throws,updated:Date.now(),state:s.state||null,done:false,
            ...(s.battle?{battle:s.battle}:{})
        },{mergeFields:["uid","id","key","deadline","throws","updated","state","done",...(s.battle?["battle"]:[])]});
    }
    async finish(room,s,last){
        if(room.spawn.tier<2)return;
        const ref=this.records.doc(s.id);
        const batch=this.db.batch();
        batch.set(ref.collection('participants').doc(s.uid),{done:true},{merge:true});
        if(last)batch.set(ref,{closed:true},{merge:true});
        await batch.commit();
    }
    async restore(now=Date.now()){
        const last=(await this.clock.get()).data()?.now||0;
        const open=await this.records.where('closed','==',false).get();
        for(const doc of open.docs){
            const {spawn}=doc.data();
            const room={spawn,seats:new Map()};
            const seats=await doc.ref.collection('participants').get();
            for(const p of seats.docs){
                const s=p.data();
                // Không cộng lại 5 phút sau mỗi lần khởi động.
                if(!s.deadline&&!s.done){
                    s.deadline=Math.max(last,s.updated)+(spawn.grace||300)*1000;
                    await p.ref.update({deadline:s.deadline});
                }
                if(s.deadline<=now)s.done=true;
                room.seats.set(s.uid,s);
                if(!s.done)this.e.users.set(s.uid,s);
            }
            if([...room.seats.values()].some(s=>!s.done))this.e.rooms.set(spawn.id,room);
            else if(room.seats.size||spawn.until<=now){
                await doc.ref.update({closed:true});
                continue;
            }
            this.known.add(spawn.id);
            if(spawn.until>now)this.e.sync.world.live.set(spawn.id,spawn);
        }
    }
    async resume(socket){
        const s=this.e.users.get(socket.userId);
        if(!s)return null;
        return this.e.serial(s.id,async()=>{
            const room=this.e.rooms.get(s.id);
            if(!room||s.done||socket.disconnected||socket.mapId!==room.spawn.mapId||
                (s.socket&&s.socket!==socket)|| (s.deadline&&Date.now()>=s.deadline))return null;
            if(!s.socket){
                const next={...s,key:randomUUID(),socket,deadline:0};
                await this.save(room,next);
                Object.assign(s,next);
                if(socket.disconnected)this.e.disconnect(s).catch(console.error);
            }
            return {spawn:room.spawn,key:s.key,throws:s.throws,state:s.state};
        });
    }
    async checkpoint(socket,input){
        const s=this.e.users.get(socket.userId);
        if(!s||s.socket!==socket||s.key!==input?.key||this.e.rooms.get(s.id)?.spawn.tier<2)return;
        const state=input.state;
        if(!state||!Number.isInteger(state.hp)||state.hp<1||JSON.stringify(state).length>5000)return;
        if(state.stages && Object.values(state.stages).some(stats=>!stats||typeof stats!=='object'||
            Object.values(stats).some(value=>!Number.isInteger(value)||Math.abs(value)>6)))return;
        await this.e.serial(s.id,async()=>{
            if(s.done||s.socket!==socket||this.e.users.get(s.uid)!==s||s.battle)return;
            const room=this.e.rooms.get(s.id);
            await this.save(room,{...s,state});
            s.state=state;
        });
    }
}
module.exports=Recovery;
