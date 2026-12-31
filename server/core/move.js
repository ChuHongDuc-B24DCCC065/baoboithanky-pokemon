const EVENTS = require("./events.json");
const worldRegistryService = require("../services/worldRegistryService");
const { markPositionOwner } = require("../socket/activeSockets");
const directions = ["up", "down", "left", "right"];

const Move = function (socket, now = performance.now()) {
    this.socket = socket;
    this.now = now;
};

Move.hasRunningShoes = data => data?.equipment?.shoes === "running_shoes" && data.items?.running_shoes > 0;

Move.roomPeers = function (socket) {
    const room = socket.nsp.adapter.rooms["map:" + socket.mapId];
    return Object.keys(room?.sockets || {}).map(id => socket.nsp.connected[id])
        .filter(peer => peer && peer !== socket && peer.userId && peer.playerUid && peer.mapId === socket.mapId);
};

// Chỉ tab di chuyển gần nhất được ghi checkpoint. Các tab vẫn có nhân vật riêng.
Move.markActive = markPositionOwner;

Move.prototype.correct = function () {
    this.socket.emit("wild:position", { mapId: this.socket.mapId, ...this.socket.position });
};

/**
 * Xử lý sự kiện di chuyển an toàn từ client
 * @param {Object} input - Dữ liệu di chuyển nhận từ client
 */
Move.prototype.walk = function (input) {
    // 1. Xác thực Socket: Chỉ xử lý khi socket có đầy đủ danh tính server cấp
    if (!this.socket || !this.socket.userId || !this.socket.character || !this.socket.playerUid ||
        !this.socket.mapId || !this.socket.position || this.socket.mapTransitioning) {
        return;
    }

    // 2. Kiểm tra tính hợp lệ của Payload
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return;
    }

    const { x, y, direction } = input;

    // 3. Kiểm tra tọa độ: Số nguyên hữu hạn, không âm
    // Lưu ý: Giới hạn biên bản đồ phía server chưa được xác minh (server hiện tại là relay, chưa nạp dữ liệu map)
    if (!Number.isInteger(x) || !Number.isFinite(x) || x < 0) {
        return;
    }

    if (!Number.isInteger(y) || !Number.isFinite(y) || y < 0) {
        return;
    }

    // 4. Kiểm tra hướng di chuyển
    const directionId = directions.indexOf(direction);
    if (directionId < 0) {
        return;
    }

    if(this.socket.wild?.world.list(this.socket.mapId).some(s=>s.x===x&&s.y===y)){
        return this.correct();
    }
    const expected = { x: this.socket.position.x, y: this.socket.position.y };
    if (direction === "up") expected.y--;
    else if (direction === "down") expected.y++;
    else if (direction === "left") expected.x--;
    else expected.x++;

    if (x !== expected.x || y !== expected.y || !worldRegistryService.isWalkable(this.socket.mapId, x, y)) {
        return this.correct();
    }

    // Dung sai mạng chỉ áp dụng cho thời điểm nhận, không trừ vào chu kỳ từng bước.
    const due = this.socket.nextMoveAt ?? this.now;
    if (this.now + 80 < due) return this.correct();
    this.socket.nextMoveAt = Math.max(this.now, due) + (this.socket.canRun ? 180 : 270);

    // 5. Tạo Safe Payload: Tuyệt đối không tin tưởng input.character hay input.uid từ client
    // Giữ gói cũ nếu còn trình duyệt chưa xác nhận hỗ trợ move:v1.
    const compact = this.socket.moveId && Move.roomPeers(this.socket).every(peer => peer.compactMoves);
    const safePayload = compact ? [this.socket.moveId, x, y, directionId] : {
        x: x,
        y: y,
        direction: direction,
        character: this.socket.character,
        uid: this.socket.playerUid,
        moveId: this.socket.moveId,
        mapId: this.socket.mapId
    };

    this.socket.position = { x: x, y: y, facing: direction };
    Move.markActive(this.socket);

    // 6. Broadcast only to peers in the authenticated current-map room.
    this.socket.broadcast.to("map:" + this.socket.mapId).emit(EVENTS.PLAYER_MOVE, safePayload);
};

module.exports = Move;
