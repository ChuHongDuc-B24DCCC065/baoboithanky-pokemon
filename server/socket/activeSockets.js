/**
 * ACTIVE SOCKET REGISTRY (IN-MEMORY)
 * 
 * Quản lý và theo dõi các kết nối Socket.IO đang hoạt động theo Firebase UID.
 * Phục vụ ngắt kết nối cưỡng chế (Physical Disconnection) khi người chơi thực hiện logout-all.
 */

// Map ánh xạ từ Firebase UID sang tập hợp các Socket instances đang kết nối
// Map<string, Set<Socket>>
const activeSocketsByUid = new Map();
// Một ô đã được server chấp nhận cho mỗi UID, không giữ tham chiếu socket khi mất mạng.
const pendingPositions = new Map();

function forgetPosition(uid) {
    clearTimeout(pendingPositions.get(uid)?.timer);
    pendingPositions.delete(uid);
}

function markPositionOwner(socket) {
    forgetPosition(socket.userId);
    socket.positionStale = false;
    for (const peer of activeSocketsByUid.get(socket.userId) || []) {
        peer.positionStale = peer !== socket;
    }
}

function rememberPosition(socket) {
    if (!socket.tabId || socket.positionStale !== false || !socket.position) return;
    const {userId, tabId, mapId, position, nextMoveAt} = socket;
    forgetPosition(userId);
    pendingPositions.set(userId, {
        tabId, position: {...position, map: mapId}, nextMoveAt,
        timer: setTimeout(() => forgetPosition(userId), 60000).unref()
    });
}

// Gọi sau kiểm tra cookie và tài khoản. Mã tab không chứa tọa độ hay quyền truy cập.
function takePosition(socket) {
    const uid = socket.userId;
    const tab = socket.handshake?.query?.tabId;
    if (typeof tab !== 'string' || !/^[a-f0-9]{32}$/.test(tab)) return;
    socket.tabId = tab;
    for (const peer of activeSocketsByUid.get(uid) || []) {
        if (peer.tabId === tab) {
            // Transport cũ có thể chưa hết ping timeout khi mạng trở lại.
            rememberPosition(peer);
            peer.disconnect(true);
        }
    }
    const saved = pendingPositions.get(uid);
    if (saved?.tabId !== tab) return;
    // Kiểm tra quyền map còn có thể thất bại. Chỉ tiêu thụ khi đăng ký thành công.
    socket.resumeCandidate = saved;
    socket.nextMoveAt = saved.nextMoveAt;
    return saved.position;
}

/**
 * Đăng ký một socket instance vào danh sách hoạt động của user
 * @param {string} uid - Firebase User ID
 * @param {import("socket.io").Socket} socket - Socket instance
 */
function registerSocket(uid, socket) {
    if (!uid || !socket) return false;
    if (socket.resumeCandidate) {
        const current = pendingPositions.get(uid) === socket.resumeCandidate;
        delete socket.resumeCandidate;
        // Hết hạn, bị thu hồi hoặc một kết nối khác đã nhận ô trong lúc chờ.
        if (!current) return false;
        forgetPosition(uid);
        socket.positionStale = false;
    }

    if (!activeSocketsByUid.has(uid)) {
        activeSocketsByUid.set(uid, new Set());
    }

    const userSockets = activeSocketsByUid.get(uid);
    if (pendingPositions.has(uid) || [...userSockets].some(peer => peer.positionStale === false)) {
        socket.positionStale = true;
    }
    userSockets.add(socket);

    // Tự động lắng nghe sự kiện disconnect nếu chưa được đăng ký trước đó
    if (!socket._hasActiveSocketDisconnectListener) {
        socket._hasActiveSocketDisconnectListener = true;
        socket.once("disconnect", (reason) => {
            if (["transport close", "transport error", "ping timeout"].includes(reason)) {
                rememberPosition(socket);
            }
            unregisterSocket(uid, socket);
        });
    }
    return true;
}

/**
 * Hủy đăng ký một socket instance khi socket đóng kết nối
 * @param {string} uid - Firebase User ID
 * @param {import("socket.io").Socket} socket - Socket instance
 */
function unregisterSocket(uid, socket) {
    if (!uid || !socket) return;

    const userSockets = activeSocketsByUid.get(uid);
    if (userSockets) {
        userSockets.delete(socket);
        if (userSockets.size === 0) {
            activeSocketsByUid.delete(uid);
        }
    }
}

/**
 * Cưỡng chế ngắt toàn bộ kết nối Socket.IO của một người chơi (cho sự kiện logout-all)
 * @param {string} uid - Firebase User ID
 * @returns {number} Số lượng socket đã bị ngắt
 */
function disconnectAllSocketsForUser(uid) {
    if (!uid) return 0;
    forgetPosition(uid);

    const userSockets = activeSocketsByUid.get(uid);
    if (!userSockets || userSockets.size === 0) {
        activeSocketsByUid.delete(uid);
        return 0;
    }

    let disconnectedCount = 0;
    // Tạo bản sao mảng để lặp an toàn khi các socket trigger disconnect handler
    const socketsToDisconnect = Array.from(userSockets);

    for (const socket of socketsToDisconnect) {
        try {
            if (typeof socket.emit === "function") {
                socket.emit("AUTH_REVOKED", {
                    message: "Phiên đăng nhập đã bị thu hồi từ xa. Vui lòng đăng nhập lại."
                });
            }
            if (typeof socket.disconnect === "function") {
                socket.disconnect(true);
            }
            disconnectedCount++;
        } catch (err) {
            console.error(`[ActiveSockets] Error disconnecting socket for uid ${uid}:`, err.message);
        }
    }

    activeSocketsByUid.delete(uid);
    return disconnectedCount;
}

/**
 * Lấy số lượng socket đang kết nối của một user
 * @param {string} uid - Firebase User ID
 * @returns {number}
 */
function getActiveSocketCount(uid) {
    if (!uid) return 0;
    const userSockets = activeSocketsByUid.get(uid);
    return userSockets ? userSockets.size : 0;
}

/**
 * Xóa sạch registry (dùng cho test suite cleanup)
 */
function clearAllSockets() {
    for (const uid of pendingPositions.keys()) forgetPosition(uid);
    activeSocketsByUid.clear();
}

module.exports = {
    takePosition,
    markPositionOwner,
    activeSocketsByUid,
    registerSocket,
    unregisterSocket,
    disconnectAllSocketsForUser,
    getActiveSocketCount,
    clearAllSockets
};
