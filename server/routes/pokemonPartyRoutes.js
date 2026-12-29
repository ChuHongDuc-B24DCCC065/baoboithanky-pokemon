const express = require("express");
const router = express.Router();
const { requireAuth } = require("../middleware/authMiddleware");
const { csrfProtection } = require("../middleware/csrfMiddleware");
const pokemonPartyController = require("../controllers/pokemonPartyController");

router.get("/", requireAuth, pokemonPartyController.getSnapshot);
router.get("/capture/:captureId", requireAuth, pokemonPartyController.getCaptureStatus);
router.post("/wild/throw", requireAuth, csrfProtection, pokemonPartyController.throwWild);
router.get("/box", requireAuth, pokemonPartyController.getBox);
router.post("/mutation", requireAuth, csrfProtection, pokemonPartyController.mutate);
router.post("/migration", requireAuth, csrfProtection, pokemonPartyController.migrate);
router.post("/restore-pp", requireAuth, csrfProtection, pokemonPartyController.restorePp);
router.post("/learn", requireAuth, csrfProtection, pokemonPartyController.resolveMove);
router.post("/rare-candy", requireAuth, csrfProtection, pokemonPartyController.useRareCandy);
router.post("/exp-candy", requireAuth, csrfProtection, pokemonPartyController.useExpCandy);
router.post("/evolve", requireAuth, csrfProtection, pokemonPartyController.evolve);
router.post("/evolve-with-stone", requireAuth, csrfProtection, pokemonPartyController.evolveWithStone);
router.post("/box/transfer", requireAuth, csrfProtection, pokemonPartyController.transferBox);

module.exports = router;
