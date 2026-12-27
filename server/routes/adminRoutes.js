const express = require("express");
const router = express.Router();
const { requireAdmin } = require("../middleware/adminMiddleware");
const { validateOrigin } = require("../middleware/authMiddleware");
const { csrfProtection } = require("../middleware/csrfMiddleware");
const adminController = require("../controllers/adminController");

// Tất cả các route /api/admin/* đều được bảo vệ nghiêm ngặt bởi middleware requireAdmin
router.use(requireAdmin);
const campaigns = require("../services/mailCampaignService");
// Các route bên dưới đã qua requireAdmin. Lệnh ghi còn phải kiểm tra nguồn yêu cầu và CSRF trước khi gọi service.
function adminAction(fn) {
    return async (req,res) => {
        try { res.json({success:true,data:await fn(req)}) }
        catch(e) { res.status(e.statusCode||500).json({success:false,code:e.statusCode?e.code:"ADMIN_ERROR"}) }
    };
}
router.get("/mail",adminAction(r=>campaigns.history(r.query.after)));
const catalog=require("../services/questCatalogService");
router.get("/quests",adminAction(()=>catalog.read()));
router.post("/quests",validateOrigin,csrfProtection,adminAction(r=>catalog.edit(r.adminUser.uid,r.body)));
router.post("/mail",validateOrigin,csrfProtection,adminAction(r=>campaigns.send(r.adminUser.uid,r.body)));
router.post("/mail/:id/revoke",validateOrigin,csrfProtection,adminAction(r=>campaigns.revoke(r.adminUser.uid,r.params.id)));
router.post("/mail/:id/resume",validateOrigin,csrfProtection,adminAction(r=>campaigns.resume(r.params.id)));

// 1. Quản trị viên hiện tại & Dashboard Tổng quan
router.get("/me", adminController.getMe);
router.get("/overview", adminController.getOverview);
router.get("/pokemon", adminController.getPokemonCatalog);
router.patch(
    "/pokemon/:speciesId",
    validateOrigin,
    csrfProtection,
    adminController.updatePokemonCatalogEntry
);
router.get("/items", adminController.getItemCatalog);
router.patch(
    "/items/:itemId",
    validateOrigin,
    csrfProtection,
    adminController.updateItemCatalogEntry
);

// 2. Module Quản lý người chơi (Players)
router.get("/players", adminController.getPlayers);
router.get("/players/:uid", adminController.getPlayerDetail);
router.patch(
    "/players/:uid/status",
    validateOrigin,
    csrfProtection,
    adminController.updatePlayerStatus
);

router.get("/reward-codes", adminController.listRewardCodes);
router.post("/reward-codes", validateOrigin, csrfProtection, adminController.createRewardCode);
router.patch("/reward-codes/:code/status", validateOrigin, csrfProtection, adminController.setRewardCodeStatus);

module.exports = router;
