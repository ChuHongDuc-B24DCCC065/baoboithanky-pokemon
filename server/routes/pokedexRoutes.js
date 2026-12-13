const express = require("express");
const router = express.Router();
const { requireAuth } = require("../middleware/authMiddleware");
const { csrfProtection } = require("../middleware/csrfMiddleware");
const pokedexController = require("../controllers/pokedexController");

router.get("/", requireAuth, pokedexController.getPokedex);
router.post("/merge", requireAuth, csrfProtection, pokedexController.merge);

module.exports = router;
