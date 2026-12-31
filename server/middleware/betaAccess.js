const { timingSafeEqual } = require("node:crypto");

// Cấu hình chỉ đọc khi khởi động. Không in nội dung biến hoặc lỗi parse chứa mã mời.
function readMembers(env) {
    const required = env.RENDER || [env.NODE_ENV, env.FIREBASE_ENV].some(v => v?.toLowerCase() === "production");
    if (!required && env.BETA_USERS === undefined) return null;
    const invalid = new Error("BETA_USERS phải chứa từ 1 đến 10 tên hợp lệ và mã mời riêng hoặc null.");
    let data;
    try { data = JSON.parse(env.BETA_USERS); } catch { throw invalid; }
    if (!data || typeof data !== "object" || Array.isArray(data)) throw invalid;
    const members = new Map();
    const codes = new Set();
    for (const [key, code] of Object.entries(data)) {
        const name = key.toLowerCase();
        if (!/^[a-z0-9_]{3,20}$/.test(name) || members.has(name)) throw invalid;
        if (code !== null) {
            if (typeof code !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(code) || codes.has(code)) throw invalid;
            codes.add(code);
        }
        members.set(name, code);
    }
    if (!members.size || members.size > 10) throw invalid;
    return members;
}

const members = readMembers(process.env);
const allows = name => !members || members.has(name);

function rejectLimit(res, until, now) {
    const seconds = Math.ceil((until - now) / 1000);
    res.setHeader("Retry-After", String(seconds));
    return res.status(429).json({
        success: false, code: "AUTH_RATE_LIMITED",
        message: "Quá nhiều yêu cầu. Vui lòng thử lại sau " + seconds + " giây."
    });
}

// Một instance. Mỗi tuyến có bộ đếm riêng. Không tin header chuyển tiếp do client gửi.
function guard(action) {
    const peers = new Map();
    const accounts = new Map();
    let sweepAt = 0;
    return (req, res, next) => {
        const now = Date.now();
        if (now >= sweepAt) {
            sweepAt = now + 60000;
            for (const map of [peers, accounts]) {
                for (const [key, bucket] of map) if (bucket.until <= now) map.delete(key);
            }
        }
        const ip = req.socket.remoteAddress;
        if (!peers.has(ip) && peers.size >= 4096) return rejectLimit(res, sweepAt, now);
        let peer = peers.get(ip);
        if (!peer || peer.until <= now) peer = { count: 0, until: now + 60000 };
        if (peer.count >= 60) return rejectLimit(res, peer.until, now);
        peer.count++;
        peers.set(ip, peer);

        const { username, inviteCode } = req.body || {};
        const name = typeof username === "string" ? username.trim().toLowerCase() : "";
        if (!/^[a-z0-9_]{3,20}$/.test(name)) {
            return res.status(400).json({ success: false, code: "INVALID_USERNAME", message: "Tên đăng nhập không hợp lệ." });
        }
        // Tính cả yêu cầu đang chờ Firebase. Một lần thành công không xóa lỗi của các yêu cầu song song.
        if (!accounts.has(name) && accounts.size >= 4096) return rejectLimit(res, sweepAt, now);
        let account = accounts.get(name);
        if (!account || account.until <= now) account = { count: 0, until: now + 300000 };
        if (account.count >= 5) return rejectLimit(res, account.until, now);
        account.count++;
        accounts.set(name, account);
        res.once("finish", () => {
            if (res.statusCode < 400 || res.statusCode >= 500) account.count--;
        });

        if (members && action === "register") {
            const expected = members.get(name);
            if (!expected || typeof inviteCode !== "string" || Buffer.byteLength(inviteCode) !== expected.length ||
                !timingSafeEqual(Buffer.from(expected), Buffer.from(inviteCode))) {
                return res.status(403).json({ success: false, code: "INVITE_REQUIRED", message: "Tên đăng nhập hoặc mã mời không hợp lệ." });
            }
        } else if (!allows(name)) {
            return res.status(401).json({ success: false, code: "INVALID_CREDENTIALS", message: "Tên đăng nhập hoặc mật khẩu không chính xác." });
        }
        return next();
    };
}

module.exports = { guard, allows, enabled: !!members };
