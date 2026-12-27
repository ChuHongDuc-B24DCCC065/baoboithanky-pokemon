const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const world = require('../services/worldRegistryService');
const wild = require('../../public/res/pokemon/wildPokemon.json');
const resource = url => path.join(__dirname, '../../public', url);

function inspect(id) {
  const map = world.getMap(id);
  const { width, height, data } = world.getCollisionLayer(id);
  for (const url of Object.values(map.assets)) {
    const png = fs.readFileSync(resource(url));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width*16, height*16], url);
  }
  assert(data.every(v => [1, 2, 3].includes(v)), id);
  const index = ({x,y}) => {
    assert(Number.isInteger(x) && x >= 0 && x < width && Number.isInteger(y) && y >= 0 && y < height, id);
    return y*width+x;
  };
  const actors = require(resource(map.npcs)).npcs;
  const npcs = actors.map(n => index(n.position));
  const occupied = actors.filter(n => n.collision !== false).map(n => index(n.position));
  const portals = map.transitions.map(t => {
    assert(world.getTransition(id, t.id), t.id);
    assert(world.getMap(t.target.mapId).transitions.some(back => back.target.mapId === id), t.id);
    return index(t.tile);
  });
  const spawns = Object.keys(map.spawnPoints).map(key => index(world.getSpawn(id, key)));
  const monsters = wild.maps[id].initialSpawns.map(m => index(m.position));
  // Mỗi ô có chỉ số y × chiều rộng + x. Loại ô vật cản và NPC chặn đường trước khi tìm vùng đi được.
  const free = new Set(data.map((v,i) => v === 1 ? -1 : i));
  free.delete(-1);
  occupied.forEach(i => free.delete(i));
  const neighbors = i => [i-width, i+width, i%width ? i-1 : -1, (i+1)%width ? i+1 : -1];
  // Bắt đầu từ điểm xuất hiện mặc định, lần lượt mở rộng theo bốn hướng. Không dùng cổng làm lối đi xuyên sang phần khác của cùng map.
  const reachable = new Set([index(world.getSpawn(id, 'default'))]);
  for (const i of reachable) {
    if (!free.has(i) || portals.includes(i)) continue;
    for (const n of neighbors(i)) if (free.has(n)) reachable.add(n);
  }
  const isolated = [...free].filter(i => !reachable.has(i));
  const blocked = [...spawns,...portals,...monsters].filter(i => !free.has(i) || !reachable.has(i));
  // Người chơi đứng cạnh NPC để nói chuyện. Chỉ cần một ô chung cạnh có đường tới và không phải ô cổng.
  const inaccessible = npcs.filter(i => !neighbors(i).some(n => reachable.has(n) && !portals.includes(n)));
  return { id, width, height, data, npcs, portals, spawns, monsters, isolated, blocked, inaccessible };
}

if (require.main === module) {
  assert.deepEqual(world.normalizeSavedPosition({map:'missing', x:1, y:1}), world.getDefaultPosition());
  assert.deepEqual(world.normalizeSavedPosition({map:'forest_route', x:0, y:3, facing:'up'}),
    {map:'forest_route', x:1, y:3, facing:'up'});
  for (const id of world.getMapIds()) {
    const { isolated, blocked, inaccessible, data, width, npcs } = inspect(id);
    const spawn = world.getSpawn(id,'default');
    assert.deepEqual(world.normalizeSavedPosition({map:id,x:-1,y:0}), spawn);
    data.forEach((tile,i) => {
      const original = {map:id,x:i%width,y:Math.floor(i/width),facing:'left'};
      const restored = world.normalizeSavedPosition(original);
      assert.equal(restored.map,id);
      assert(world.isWalkable(id,restored.x,restored.y));
      if (tile !== 1 && !npcs.includes(i)) assert.deepEqual(restored,original);
    });
    console.log(id, { isolated: isolated.length, blocked, inaccessible });
    if (isolated.length || blocked.length || inaccessible.length) process.exitCode = 1;
  }
}
module.exports = inspect;
