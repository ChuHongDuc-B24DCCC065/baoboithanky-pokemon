const fs = require("fs");
const path = require("path");

const PUBLIC_ROOT = path.resolve(__dirname, "../../public");
const REGISTRY_PATH = path.join(PUBLIC_ROOT, "res", "world.json");
const WORLD_REGISTRY = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
const published=new Map();
function npcDataFor(id){
    return published.get(id)?.actors||require('../../public'+getMap(id).npcs);
}
function install(id,snapshot){
    WORLD_REGISTRY.maps[id]=snapshot.entry;
    published.set(id,snapshot);
    collisionCache.delete(id);
}

function getMap(mapId) {
    if (typeof mapId !== "string" || !WORLD_REGISTRY.maps ||
        !Object.prototype.hasOwnProperty.call(WORLD_REGISTRY.maps, mapId)) return null;
    return WORLD_REGISTRY.maps[mapId];
}

function getMapIds() {
    return Object.keys(WORLD_REGISTRY.maps || {});
}

function resolvePublicResource(publicPath) {
    if (typeof publicPath !== "string" || !publicPath.startsWith("/res/") ||
        publicPath.indexOf("..") !== -1 || publicPath.indexOf("\\") !== -1 ||
        publicPath.indexOf("?") !== -1 || publicPath.indexOf("#") !== -1) {
        throw new Error("World Registry contains an invalid public resource path.");
    }
    const fullPath = path.resolve(PUBLIC_ROOT, publicPath.slice(1));
    if (!fullPath.startsWith(PUBLIC_ROOT + path.sep)) {
        throw new Error("World Registry resource escaped the public directory.");
    }
    return fullPath;
}

function readMapData(mapId) {
    if(published.has(mapId))return published.get(mapId).data;
    const map = getMap(mapId);
    if (!map) return null;
    return JSON.parse(fs.readFileSync(resolvePublicResource(map.data), "utf8"));
}

// Giữ lớp va chạm trong bộ nhớ sau lần đọc đầu để mỗi bước qua Socket.IO không phải đọc lại JSON.
const collisionCache = new Map();
function getCollisionLayer(mapId) {
    if (collisionCache.has(mapId)) return collisionCache.get(mapId);
    const data = readMapData(mapId);
    if (!data || !Number.isInteger(data.width) || !Number.isInteger(data.height) || !Array.isArray(data.layers)) return null;
    const layer = data.layers.find(item => item && item.name === "collision");
    if (!layer || layer.width !== data.width || layer.height !== data.height ||
        !Array.isArray(layer.data) || layer.data.length !== data.width * data.height) return null;
    const npcData = npcDataFor(mapId);
    // Mảng ô xếp theo hàng. Với map rộng 20 ô, tọa độ (3, 2) có chỉ số 2 × 20 + 3 = 43. Set giúp tra nhanh ô có NPC chặn.
    const occupied = new Set(npcData.npcs.filter(npc => npc.collision !== false)
        .map(({ position }) => position.y * data.width + position.x));
    const result = { width: data.width, height: data.height, data: layer.data, occupied };
    collisionCache.set(mapId, result);
    return result;
}

function isWalkable(mapId, x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) return false;
    const layer = getCollisionLayer(mapId);
    if (!layer || x >= layer.width || y >= layer.height) return false;
    const value = layer.data[y * layer.width + x];
    return (value === 2 || value === 3) && !layer.occupied.has(y * layer.width + x);
}

function getSpawn(mapId, spawnId) {
    const map = getMap(mapId);
    const spawn = map && map.spawnPoints && map.spawnPoints[spawnId];
    if (!spawn || !isWalkable(mapId, spawn.x, spawn.y) ||
        !["up", "down", "left", "right"].includes(spawn.facing)) return null;
    return { x: spawn.x, y: spawn.y, map: mapId, facing: spawn.facing };
}

function getDefaultPosition() {
    const mapId = WORLD_REGISTRY.defaultMapId;
    const position = getSpawn(mapId, "default");
    if (!position) throw new Error("World Registry default spawn is invalid.");
    return position;
}

function normalizeSavedPosition(position) {
    if (!position || typeof position !== "object") return getDefaultPosition();
    const normalized = {
        x: position.x,
        y: position.y,
        map: position.map || WORLD_REGISTRY.defaultMapId,
        facing: position.facing
    };
    const layer = getCollisionLayer(normalized.map);
    if (!layer) return getDefaultPosition();
    if (!["up", "down", "left", "right"].includes(normalized.facing)) normalized.facing = "down";
    const { map, x, y } = normalized;
    if (isWalkable(map, x, y)) return normalized;
    if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < layer.width && y < layer.height) {
        // Scan in breadth-first order around a tile blocked by a map revision.
        // Duyệt theo chiều rộng (BFS). Set giữ thứ tự thêm và loại ô trùng, nên xét hết ô cách 1 bước trước khi xét ô cách 2 bước.
        // Khi sửa bản lưu, có thể tìm xuyên qua vật cản nhưng chỉ chọn ô đất trống ngoài cổng.
        const queue = new Set([y * layer.width + x]);
        const gates = getMap(map).transitions.map(t => t.tile.y * layer.width + t.tile.x);
        for (const i of queue) {
            // Chia lấy dư để tìm cột, lấy phần nguyên để tìm hàng. Kiểm tra biên trái và phải để không nhảy sang hàng bên cạnh.
            const col = i % layer.width, row = Math.floor(i / layer.width);
            if (layer.data[i] === 2 && isWalkable(map, col, row) && !gates.includes(i)) {
                return { ...normalized, x: col, y: row };
            }
            if (col > 0) queue.add(i - 1);
            if (col + 1 < layer.width) queue.add(i + 1);
            if (row > 0) queue.add(i - layer.width);
            if (row + 1 < layer.height) queue.add(i + layer.width);
        }
    }
    return getSpawn(map, "default") || getDefaultPosition();
}

function getTransition(mapId, transitionId) {
    const map = getMap(mapId);
    if (!map || !Array.isArray(map.transitions)) return null;
    const transition = map.transitions.find(item => item && item.id === transitionId);
    if (!transition || !transition.target || !isWalkable(mapId, transition.tile && transition.tile.x, transition.tile && transition.tile.y)) return null;
    const spawn = getSpawn(transition.target.mapId, transition.target.spawnId);
    if (!spawn) return null;
    return {
        id: transition.id,
        tile: { x: transition.tile.x, y: transition.tile.y },
        targetMapId: transition.target.mapId,
        spawnId: transition.target.spawnId,
        spawn: spawn
    };
}

module.exports = {
    install,readMapData,npcDataFor,
    WORLD_REGISTRY,
    getMap,
    getMapIds,
    getCollisionLayer,
    isWalkable,
    getSpawn,
    getDefaultPosition,
    normalizeSavedPosition,
    getTransition
};
