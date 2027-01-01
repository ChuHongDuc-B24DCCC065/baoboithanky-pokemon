const {randomInt, randomUUID} = require('node:crypto');
const {maps,tiers} = require('../../public/res/pokemon/wildShared.json');
const world = require('./worldRegistryService');

// Chỉ đặt trong vùng trống rộng để không chặn hành lang, cổng và điểm tương tác.
function positions(map) {
    const entry = world.getMap(map);
    const {width,height,data} = world.getCollisionLayer(map);
    const reserved = [...Object.values(entry.spawnPoints), ...entry.transitions.map(t=>t.tile),
        ...world.npcDataFor(map).npcs.map(n=>n.position)];
    const tiles = [];
    for(let y=1;y<height-1;y++) for(let x=1;x<width-1;x++){
        if(reserved.some(p=>Math.abs(x-p.x)+Math.abs(y-p.y)<=1)) continue;
        const i=y*width+x;
        if([0,1,-1,width,-width,width+1,width-1,1-width,-1-width].every(d=>data[i+d]===2)) tiles.push({x,y});
    }
    return tiles;
}

class WildWorld {
    constructor(roll=randomInt) {
        this.roll=roll;
        this.live=new Map();
        this.tiles=new Map(Object.keys(maps).map(id=>[id,positions(id)]));
        this.last=-Infinity;
    }
    list(map) {
        return [...this.live.values()].filter(s=>s.mapId===map);
    }
    refresh(now,players=[],active=[]) {
        const settings=require('./settingsService');
        if(now<this.last+settings.get('spawnSeconds')*1000) return false;
        this.last=now;
        for(const s of this.live.values()) if(s.until<=now) this.live.delete(s.id);
        for(const [mapId,map] of Object.entries(maps)){
            const live=this.list(mapId);
            const taken=[...live,...players.filter(p=>p.mapId===mapId)];
            // Không đặt hai vật chắn sát nhau, tránh ghép thành một bức tường.
            const available=this.tiles.get(mapId).filter(p=>!taken.some(t=>Math.max(Math.abs(t.x-p.x),Math.abs(t.y-p.y))<=1));
            const put=(speciesId,tier)=>{
                if(live.length>=map.limit||!available.length) return false;
                const {x,y}=available[this.roll(available.length)];
                const range=map.levels?.[speciesId] || (tier<2 ? map : null);
                const level=range ? range.min+this.roll(range.max-range.min+1) : 1;
                const id=randomUUID();
                const spawn={id,mapId,x,y,speciesId,tier,level,created:now,until:now+tiers[tier][1]*1000,capacity:tiers[tier][2]};
                if(tier>=2)spawn.rates=tiers[tier].slice(3);
                if(tier===0)spawn.until=now+settings.get('commonLifetime')*1000;
                if(tier<2)spawn.catchPercent=settings.get('catchPercent');
                spawn.grace=settings.get('grace');
                this.live.set(id,spawn);
                live.push(spawn);
                for(let i=available.length-1;i>=0;i--){
                    if(Math.max(Math.abs(available[i].x-x),Math.abs(available[i].y-y))<=1) available.splice(i,1);
                }
                return true;
            };
            // Mỗi loài hiếm chỉ quay một lần trên 10.000, không nhân theo số ô trống.
            const entries=Object.entries(map.species);
            for(const [id,tier] of entries.sort((a,b)=>b[1]-a[1])){
                if(!tier || live.some(s=>s.speciesId===id) || (tier>=2 && active.some(s=>s.speciesId===id))) continue;
                if(this.roll(10000)<settings.spawnRate(tier)) put(id,tier);
            }
            const normal=entries.filter(e=>!e[1]).map(e=>e[0]);
            while(live.length<map.limit && available.length) put(normal[this.roll(normal.length)],0);
        }
        return true;
    }
}
module.exports={WildWorld,tiers,maps,positions};
