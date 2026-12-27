const {WildWorld,maps}=require('../services/wildSpawnService');
const {randomUUID}=require('node:crypto');

class WildSync {
    constructor(io,world=new WildWorld()){
        this.io=io;
        this.world=world;
        this.epoch=randomUUID();
        this.cache=new Map();
    }
    async start(){
        await this.tick();
        this.timer=setInterval(()=>this.tick().catch(e=>console.error('wild tick',e.message)),1000);
        this.timer.unref();
    }
    async tick(){
        if(this.busy) return;
        this.busy=true;
        try{
            const players=Object.values(this.io.sockets.connected).map(s=>({...s.position,mapId:s.mapId}));
            const now=Date.now();
            await this.encounters?.expire(now);
            this.world.refresh(now,players,this.encounters?.active());
            await this.encounters?.persistNew();
            await this.encounters?.store?.heartbeat(now);
            for(const id of Object.keys(maps)) this.publish(id,now);
        }finally{this.busy=false;}
    }
    // Chỉ tăng phiên bản khi danh sách công khai đổi, không phát dữ liệu riêng của trận.
    publish(mapId,now=Date.now()){
        const items=this.world.list(mapId).filter(s=>s.until>now).map(s=>({...s,used:this.encounters?.used(s.id)||0}));
        const old=this.cache.get(mapId);
        const json=JSON.stringify(items);
        if(old?.json===json) return;
        const revision=(old?.snapshot.revision||0)+1;
        const header={mapId,epoch:this.epoch,revision};
        this.cache.set(mapId,{json,snapshot:{...header,items}});
        if(!old) return;
        const removed=old.snapshot.items.filter(s=>!items.some(i=>i.id===s.id)).map(s=>s.id);
        const changed=items.filter(s=>!old.snapshot.items.some(i=>i.id===s.id&&i.used===s.used));
        this.io.to('map:'+mapId).emit('wild:delta',{...header,removed,changed,now});
    }
    connect(socket){
        socket.wild=this;
        socket.on('wild:sync',ack=>{
            if(typeof ack==='function') ack({...this.cache.get(socket.mapId)?.snapshot,now:Date.now()});
        });
        this.encounters?.connect(socket);
    }
}
module.exports=WildSync;
