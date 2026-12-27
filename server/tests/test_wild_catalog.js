const assert = require('node:assert/strict');
const fs = require('node:fs');
const {maps} = require('../../public/res/pokemon/wildShared.json');
const catalog = require('../../public/res/pokemon/species.json');
const Pokemon = require('../../public/js/engine/pokemon/pokemonInstance');
const {learnsets} = require('../services/pokemonMoveCatalogService').getCatalogData(catalog);
Pokemon.configureMoveCatalog(require('../../public/res/pokemon/moves.json'),learnsets,Pokemon.MOVE_VERSION_GROUP);
const counts = [0,0,0,0,0], seen = new Set();
const world = require('../services/worldRegistryService');
assert.deepEqual(Object.keys(maps).sort(), world.getMapIds().slice().sort());
for (const [map,m] of Object.entries(maps)) {
    assert(m.limit >= 3 && m.limit <= 10 && m.min <= m.max);
    for (const [id,tier] of Object.entries(m.species)) {
        assert(!seen.has(id));
        seen.add(id);
        counts[tier]++;
        if (tier >= 2) assert(['crystal_cave','ancient_forest','emerald_island','frozen_peak','ancient_sanctuary'].includes(map));
        const s = catalog.find(x=>x.id===id);
        assert(fs.statSync('public'+s.assets.front).size > 0);
        assert(learnsets.species.some(x=>x.speciesId===id));
        for(const level of tier>=2?[1]:[m.min,m.max]){
            const p=new Pokemon(s,level);
            assert(p.maxHp>0 && p.moves.length<=4 && p.moves.every(m=>m.currentPp>0));
        }
    }
}
assert.deepEqual(Object.keys(maps.test.species),['001','004','007']);
assert.deepEqual(counts,[53,15,6,3,2]);
console.log('PASS catalog',seen.size,counts);
