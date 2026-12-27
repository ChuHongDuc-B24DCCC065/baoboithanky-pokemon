const assert=require('node:assert/strict');
const {WildWorld,maps,tiers}=require('../services/wildSpawnService');
const w=new WildWorld(()=>0);
for(let t=0;t<86400000;t+=30000){
    assert(w.refresh(t));
    assert(!w.refresh(t));
    for(const [id,m] of Object.entries(maps)){
        const a=w.list(id);
        assert.equal(a.length,m.limit,id);
        assert.equal(new Set(a.map(s=>s.x+','+s.y)).size,a.length);
        for(const s of a) assert(s.until>t && (s.tier<2 || s.level===1));
    }
}
for(const [tier,[threshold]] of tiers.entries()){
    if(!tier) continue;
    for(const value of [threshold-1,threshold]){
        const world=new WildWorld(n=>n===10000?value:0);
        world.refresh(0);
        assert.equal([...world.live.values()].some(s=>s.tier===tier),value<threshold);
    }
}
console.log('PASS 24h, 16 maps, 4 thresholds');
