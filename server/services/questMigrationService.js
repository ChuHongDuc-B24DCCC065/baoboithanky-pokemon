const {isDeepStrictEqual}=require('node:util');
const world=require('./worldRegistryService');
const {gates}=require('./questService');
const {defaults}=require('./questCatalogService');

// Đọc bản cũ mà không thay thế nội dung do Admin sửa hoặc tính lại thưởng đã nhận.
function inspectLegacy(quests,state={},maps=world.WORLD_REGISTRY.maps,actors=id=>require('../../public'+maps[id].npcs).npcs){
    const original=defaults(), changed=[], conflicts=[], ids=new Set();
    const npcs=new Map();
    let portals=0;
    for(const [id,map] of Object.entries(maps)){
        portals+=map.transitions.length;
        const list=actors(id).map(n=>n.id);
        const unique=new Set(list);
        if(!list.length||unique.size!==list.length||list.some(x=>!x)) conflicts.push('npc:'+id);
        npcs.set(id,unique);
    }
    for(const [key,q] of Object.entries(quests)){
        if(!q||key!==q.id||ids.has(q.id)) conflicts.push('id:'+key);
        ids.add(q?.id);
        if(!npcs.get(q?.map)?.has(q?.npc)) conflicts.push('target:'+key);
        if(!isDeepStrictEqual(q,original[key])) changed.push(key);
    }
    for(const id of Object.keys(original)) if(!Object.hasOwn(quests,id)) conflicts.push('missing:'+id);
    const active=Object.keys(state.active||{});
    for(const id of active){
        const entry=state.active[id];
        // Hoàn thành nhưng chưa bấm gửi quà vẫn nằm trong active và done cùng lúc.
        if(!quests[id]||entry?.id!==id||(state.done?.[id]&&entry.progress!==entry.goal))conflicts.push('progress:'+id);
    }
    // Quyền vào vùng cũ độc lập với số nhiệm vụ đã làm trong tuyến mới.
    const unlocked=Object.keys(gates).filter(map=>state.done?.[gates[map]]);
    return {maps:npcs.size,npcs:[...npcs.values()].reduce((sum,set)=>sum+set.size,0),
        portals,quests:ids.size,changed,conflicts,unlocked,active,done:Object.keys(state.done||{})};
}
module.exports={inspectLegacy};
