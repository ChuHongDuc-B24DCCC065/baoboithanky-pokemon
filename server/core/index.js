const crypto = require("crypto");
const Move = require("./move.js");
const EVENTS = require("./events.json");
const worldRegistryService = require("../services/worldRegistryService");

const roomName = mapId => "map:" + mapId;
// Mã ngắn chỉ dùng để vẽ bước đi, đổi khi vào phòng mới. UUID vẫn nhận diện kết nối.
let nextMoveId = 1;

function playerState(socket) {
    return {
        uid: socket.playerUid,
        moveId: socket.moveId,
        mapId: socket.mapId,
        x: socket.position.x,
        y: socket.position.y,
        facing: socket.position.facing || "down",
        character: socket.character
    };
}

function getRoomPlayers(socket) {
    return Move.roomPeers(socket).map(playerState);
}

function isNearTransition(socket, tile) {
    if (!socket.position || !tile) return false;
    const distance = Math.abs(socket.position.x - tile.x) + Math.abs(socket.position.y - tile.y);
    return distance <= 1;
}

const Core = function () {};

Core.prototype.auth = function () {};

/**
 * Xử lý kết nối Socket.IO sau khi đã vượt qua Handshake Authentication
 * @param {import("socket.io").Socket} socket
 */
Core.prototype.conn = function (socket) {
    // 1. Cấp Player UID độc lập cho từng connection (mỗi tab có 1 UID riêng)
    if (!socket.playerUid) {
        socket.playerUid = crypto.randomUUID();
    }

    socket.mapId = socket.mapId || worldRegistryService.getDefaultPosition().map;
    socket.position = socket.position || worldRegistryService.getDefaultPosition();
    socket.mapTransitioning = false;
    socket.moveId = nextMoveId++;
    socket.on("move:v1", (pace) => {
        socket.compactMoves = true;
        socket.movePacing = pace === true;
    });

    socket.join(roomName(socket.mapId), (joinError) => {
        if (joinError) return;
        socket.broadcast.to(roomName(socket.mapId)).emit(EVENTS.PLAYER_JOIN, playerState(socket));
    });

    // 2. Đăng ký xử lý di chuyển PLAYER_MOVE
    socket.on(EVENTS.PLAYER_MOVE, (input) => {
        // Trong lúc đổi bản đồ, vẫn trả nhịp cho client nhưng không nhận bước.
        if (!socket.waitWorld) new Move(socket).walk(input);
        // Chỉ báo thời gian còn lại cho chính người gửi. Move.walk vẫn quyết định từng bước.
        if (socket.movePacing) {
            socket.emit("move:pace", Math.max(0, Math.ceil((socket.nextMoveAt || 0) - performance.now())));
        }
    });
    socket.on('world:sync',revision=>{
        if(revision!==(worldRegistryService.WORLD_REGISTRY.revision||0))
            require('../services/worldPublishService').notify(socket,[socket.mapId]);
    });
    socket.on('world:ready',revision=>{
        if(socket.waitWorld===revision)socket.waitWorld=null;
    });

    socket.on(EVENTS.MAP_SYNC, (ack) => {
        if (typeof ack !== "function") return;
        ack({ ok: true, movePacing: true, positionStale: socket.positionStale === true,
            mapId: socket.mapId, position: socket.position, players: getRoomPlayers(socket) });
    });

    const quests=require("../services/questService");
    // Client gửi mã NPC. Server dùng vị trí của socket để xác minh người chơi đang đứng cạnh NPC.
    socket.on("quest:npc",async (input,ack)=>{
        if(typeof ack!=="function")return;
        try{await quests.interact(socket,input?.npc,input?.quest);ack({ok:true})}
        catch(e){ack({ok:false,code:e.statusCode?e.code:"QUEST_ERROR"})}
    });
    socket.on(EVENTS.MAP_TRANSITION, async (input, ack) => {
        if (typeof ack !== "function") return;
        const destination = input?.fastTravelMapId;
        const fast = typeof destination === "string" && destination !== socket.mapId && !input.transitionId;
        if (socket.waitWorld || socket.mapTransitioning || !input || (!fast && typeof input.transitionId !== "string")) {
            ack({ ok: false, message: "Map transition request is invalid or already in progress." });
            return;
        }

        const transition = fast
            ? {targetMapId:destination,spawn:worldRegistryService.getSpawn(destination,"default")}
            : worldRegistryService.getTransition(socket.mapId, input.transitionId);
        if(!fast) console.log("[MAP TRANSITION DEBUG]", {
    mapId: socket.mapId,
    transitionId: input.transitionId,
    playerPosition: socket.position,
    portalTile: transition ? transition.tile : null,
    distance: transition && socket.position
        ? Math.abs(socket.position.x - transition.tile.x) +
          Math.abs(socket.position.y - transition.tile.y)
        : null
});
        if (!transition?.spawn || (!fast && !isNearTransition(socket, transition.tile))) {
            ack({ ok: false, message: "Player is not standing on or next to a valid portal for this map." });
            return;
        }

        // Khóa di chuyển trước khi chờ Firestore để người chơi không thể rời cổng hoặc yêu cầu chuyển map lần nữa trong lúc chờ.
        socket.mapTransitioning = true;
        try{
            if(!await quests.allowed(socket.userId,transition.targetMapId))throw new Error("locked");
        }catch{
            socket.mapTransitioning=false;
            return ack({ok:false,message:"Bản đồ chưa mở khóa."});
        }
        const oldMapId = socket.mapId;
        const oldRoom = roomName(oldMapId);
        const newRoom = roomName(transition.targetMapId);
        socket.leave(oldRoom, (leaveError) => {
            if (leaveError) {
                socket.mapTransitioning = false;
                ack({ ok: false, message: "Could not leave the current map room." });
                return;
            }

            socket.broadcast.to(oldRoom).emit(EVENTS.PLAYER_LEAVE, { uid: socket.playerUid, mapId: oldMapId });

            socket.join(newRoom, async (joinError) => {
                if (joinError) {
                    socket.join(oldRoom, () => {
                        socket.broadcast.to(oldRoom).emit(EVENTS.PLAYER_JOIN, playerState(socket));
                        socket.mapTransitioning = false;
                        ack({ ok: false, message: "Could not join the destination map room." });
                    });
                    return;
                }

                socket.mapId = transition.targetMapId;
                socket.moveId = nextMoveId++;
                Move.markActive(socket);
                socket.position = {
                    x: transition.spawn.x,
                    y: transition.spawn.y,
                    facing: transition.spawn.facing
                };
                // Chờ xử lý nhiệm vụ ghé thăm trước khi báo chuyển map xong, vì client sắp tải lại nhật ký.
                await quests.visit(socket.userId,socket.mapId).catch(()=>console.warn("Quest visit failed"));
                if (!socket.connected) return;
                const players = getRoomPlayers(socket);
                socket.broadcast.to(newRoom).emit(EVENTS.PLAYER_JOIN, playerState(socket));
                socket.mapTransitioning = false;
                ack({ ok: true, mapId: socket.mapId, players: players });
            });
        });
    });

    // 3. Đăng ký dọn dẹp khi socket ngắt kết nối (PLAYER_LEAVE)
    socket.on("dungeon:attach",async runId=>{
        if(typeof runId!=="string"||!socket.userId)return;
        const service=require("../services/battleSessionService");
        try {
            if(await service.attach(socket.userId,runId,socket.id)){
                socket.dungeonRun=runId;
                if(socket.disconnected)await service.disconnected(socket.userId,runId,socket.id);
            }
        } catch {console.warn("Không thể đồng bộ kết nối bí cảnh");}
    });
    socket.once("disconnect", () => {
        if(socket.dungeonRun)require("../services/battleSessionService").disconnected(socket.userId,
            socket.dungeonRun,socket.id).catch(()=>console.warn("Không thể lưu hạn bí cảnh"));
        if (socket.playerUid) {
            socket.broadcast.to(roomName(socket.mapId)).emit(EVENTS.PLAYER_LEAVE, {
                uid: socket.playerUid,
                mapId: socket.mapId
            });
        }
    });
};

module.exports = Core;
