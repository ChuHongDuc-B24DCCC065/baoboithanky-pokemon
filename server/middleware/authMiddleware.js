const { getFirestore } = require("../config/firebase");
const { verifySessionCookie } = require("../services/firebaseAuthService");
const { extractCookie, validateRequestOrigin } = require("./csrfMiddleware");

const EXPECTED_UID_PATHS = [
    "/api/auth/me",
    "/api/auth/csrf-token",
    "/api/economy",
    // Nếu tab cũ gửi X-Expected-Uid, đối chiếu với phiên hiện tại để tránh nhận quà hoặc sửa nhiệm vụ nhầm tài khoản.
    "/api/mailbox",
    "/api/quests",
    "/api/party",
    "/api/pokedex"
];

// Nhận diện sớm Firebase Session Cookie cho các HTTP request.
// Giúp ensureCsrfCookie nhận biết chính xác trạng thái đã đăng nhập (scope = UID).
const identifySession = async (req, res, next) => {
    const sessionCookie = extractCookie(req, "poke.sid");
    if (!sessionCookie) {
        req.user = null;
        return next();
    }

    try {
        const decoded = await verifySessionCookie(sessionCookie, true);
        req.user = {
            uid: decoded.uid,
            id: decoded.uid
        };
    } catch (err) {
        const isInfra = err && (
            err.code === "ECONNREFUSED" ||
            err.code === "ETIMEDOUT" ||
            err.code === "ENOTFOUND" ||
            err.code === "auth/internal-error"
        );

        if (isInfra) {
            req.user = undefined;
            req.authFailure = { type: "INFRASTRUCTURE_ERROR", code: err.code };
        } else {
            res.clearCookie("poke.sid", {
                path: "/",
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: "lax"
            });
            req.user = null;
        }
    }
    return next();
};

// Apply after identifySession and before CSRF provisioning or route-level profile reads.
const requireExpectedUid = (req, res, next) => {
    const expectedUid = req.headers["x-expected-uid"];
    if (expectedUid === undefined) return next();

    res.setHeader("Cache-Control", "no-store");
    // Node joins repeated values of custom headers with a comma.
    if (typeof expectedUid !== "string" || !expectedUid || expectedUid.length > 128 ||
        /[\s,\x00-\x1f\x7f]/.test(expectedUid)) {
        return res.status(400).json({
            success: false,
            code: "INVALID_EXPECTED_UID",
            message: "UID mong đợi không hợp lệ."
        });
    }

    if (req.authFailure && req.authFailure.type === "INFRASTRUCTURE_ERROR") {
        return res.status(503).json({
            success: false,
            code: "AUTH_UNAVAILABLE",
            message: "Chưa thể xác thực phiên đăng nhập. Vui lòng thử lại."
        });
    }

    const verifiedUid = req.user && req.user.uid;
    if (typeof verifiedUid !== "string" || !verifiedUid) {
        return res.status(401).json({
            success: false,
            code: "UNAUTHORIZED",
            message: "Bạn cần đăng nhập để tiếp tục."
        });
    }

    if (expectedUid !== verifiedUid) {
        return res.status(409).json({
            success: false,
            code: "EXPECTED_UID_MISMATCH",
            message: "Phiên đăng nhập không khớp với tài khoản của yêu cầu."
        });
    }

    return next();
};

/**
 * Phân biệt request từ API hay từ trình duyệt điều hướng trang
 * @param {import("express").Request} req
 * @returns {boolean}
 */
const isApiRequest = (req) => {
    const url = req.originalUrl || req.path || "";
    return Boolean(
        url.startsWith("/api/") ||
        req.path.startsWith("/api/") ||
        req.xhr ||
        (req.headers.accept && req.headers.accept.includes("application/json"))
    );
};

/**
 * Middleware yêu cầu người dùng phải đăng nhập và tài khoản đang hoạt động
 * Xác thực Firebase Session Cookie (poke.sid) với checkRevoked=true.
 */
const requireAuth = async (req, res, next) => {
    try {
        const sessionCookie = extractCookie(req, "poke.sid");

        // 1. ƯU TIÊN SỐ 1: Xác thực Firebase Session Cookie
        if (sessionCookie) {
            try {
                const decoded = await verifySessionCookie(sessionCookie, true);
                const db = getFirestore();
                const userDoc = await db.collection("users").doc(decoded.uid).get();

                if (!userDoc.exists) {
                    res.clearCookie("poke.sid", { path: "/" });
                    if (isApiRequest(req)) {
                        return res.status(401).json({
                            success: false,
                            message: "Tài khoản không tồn tại trên hệ thống.",
                            code: "UNAUTHORIZED"
                        });
                    }
                    return res.redirect("/login");
                }

                const userData = userDoc.data() || {};
                if (userData.isActive === false) {
                    res.clearCookie("poke.sid", { path: "/" });
                    if (isApiRequest(req)) {
                        return res.status(401).json({
                            success: false,
                            message: "Tài khoản của bạn đã bị vô hiệu hóa.",
                            code: "UNAUTHORIZED"
                        });
                    }
                    return res.redirect("/login");
                }

                // Gắn user profile vào req.user
                req.user = {
                    uid: decoded.uid,
                    id: decoded.uid,
                    username: userData.username,
                    character: userData.character || "red",
                    isActive: userData.isActive !== false,
                    createdAt: userData.createdAt || null
                };

                return next();
            } catch (firebaseErr) {
                // Cookie bị thu hồi hoặc không hợp lệ -> xóa cookie và từ chối
                res.clearCookie("poke.sid", { path: "/" });
                if (isApiRequest(req)) {
                    return res.status(401).json({
                        success: false,
                        message: "Phiên đăng nhập đã hết hạn hoặc bị thu hồi.",
                        code: "UNAUTHORIZED"
                    });
                }
                return res.redirect("/login");
            }
        }

        // 2. Không có session hợp lệ
        if (isApiRequest(req)) {
            return res.status(401).json({
                success: false,
                message: "Bạn cần đăng nhập để tiếp tục.",
                code: "UNAUTHORIZED"
            });
        }
        return res.redirect("/login");
    } catch (err) {
        console.error("[Auth Middleware Error]:", err.message);
        if (isApiRequest(req)) {
            return res.status(500).json({
                success: false,
                message: "Lỗi hệ thống khi xác thực tài khoản.",
                code: "INTERNAL_ERROR"
            });
        }
        return res.status(500).send("Lỗi hệ thống khi xác thực tài khoản.");
    }
};

/**
 * Middleware chỉ cho phép khách (chưa đăng nhập) truy cập trang Login/Register
 */
const requireGuest = async (req, res, next) => {
    try {
        const sessionCookie = extractCookie(req, "poke.sid");

        if (sessionCookie) {
            try {
                const decoded = await verifySessionCookie(sessionCookie, true);
                const db = getFirestore();
                const userDoc = await db.collection("users").doc(decoded.uid).get();

                if (userDoc.exists && userDoc.data().isActive !== false) {
                    if (isApiRequest(req)) {
                        return res.status(400).json({
                            success: false,
                            message: "Bạn đã đăng nhập rồi.",
                            code: "ALREADY_AUTHENTICATED"
                        });
                    }
                    return res.redirect("/");
                }
            } catch {
                res.clearCookie("poke.sid", { path: "/" });
            }
        }

        return next();
    } catch (err) {
        console.error("[Guest Middleware Error]:", err.message);
        return next();
    }
};

/**
 * Middleware kiểm tra tính hợp lệ của Origin đối với các API thay đổi dữ liệu
 */
const validateOrigin = (req, res, next) => {
    const secFetchSite = req.headers && req.headers["sec-fetch-site"];
    if (secFetchSite === "cross-site") {
        return res.status(403).json({
            success: false,
            message: "Yêu cầu bị từ chối do nguồn gốc chéo trang (Cross-site request blocked).",
            code: "INVALID_ORIGIN"
        });
    }

    if (!validateRequestOrigin(req)) {
        return res.status(403).json({
            success: false,
            message: "Yêu cầu bị từ chối do nguồn gốc không hợp lệ (Origin mismatch).",
            code: "INVALID_ORIGIN"
        });
    }

    return next();
};

module.exports = {
    EXPECTED_UID_PATHS,
    identifySession,
    requireExpectedUid,
    requireAuth,
    requireGuest,
    validateOrigin,
    isApiRequest
};
