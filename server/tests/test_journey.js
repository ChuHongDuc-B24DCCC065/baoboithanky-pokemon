const assert=require('node:assert/strict');
const world=require('../services/worldRegistryService');
const {build,legacy}=require('../data/quests/journey');
const catalog=require('../services/questCatalogService');
const {locked}=require('../services/questService');
const defs=build(world),all=Object.values(defs);
catalog.validate(defs);
assert.deepEqual(Object.keys(legacy).sort(),Object.keys(catalog.defaults()).sort());
assert.equal(new Set(Object.values(legacy)).size,60);
for(const id of Object.values(legacy))assert.ok(defs[id],id);
assert.equal(all.length,338);
assert.equal(new Set(all.map(q=>q.title)).size,338);
for(const map of world.getMapIds()){
    const entries=all.filter(q=>q.map===map);
    assert.equal(entries.filter(q=>q.kind==='npc').length,8);
    assert.equal(entries.filter(q=>q.kind==='side').length,5);
}
for(let chapter=1;chapter<=8;chapter++)assert.equal(all.filter(q=>q.chapter===chapter).length,10);
// Mô phỏng đạt cấp yêu cầu và mở từng bước. Nếu bị kẹt, in ID đầu tiên không thể nhận.
const state={schema:2,done:{}};
for(const q of all){
    assert.ok(!locked(state,25).includes(q.map),q.id);
    assert.ok(q.requires.every(id=>state.done[id]),q.id);
    state.done[q.id]=1;
}
assert.deepEqual(locked(state,25),[]);
assert.throws(()=>catalog.validate({...defs,story30:{...defs.story30,map:defs.story31.map,npc:defs.story31.npc}}),
    {code:'QUEST_CYCLE'});
console.log('PASS 338 unique quests, 60 mappings, chapter, NPC, dependency and gate traversal');
