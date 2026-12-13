const pokedexService = require("../services/pokedexService");

function getSessionUid(req) {
    const uid = req.user && (req.user.uid || req.user.id);
    return typeof uid === "string" && uid.trim() ? uid : null;
}

async function getPokedex(req, res) {
    const uid = getSessionUid(req);
    if (!uid) return res.status(401).json({ success: false, message: "Authenticated session is required.", code: "UNAUTHORIZED" });
    try {
        const data = await pokedexService.getPokedex(uid);
        return res.status(200).json({ success: true, data });
    } catch (error) {
        if ((error.statusCode || 500) >= 500) console.error("[Pokédex Read Error]:", error.message);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode && error.statusCode < 500 ? error.message : "Unable to load Pokédex data.",
            code: error.code || "INTERNAL_ERROR"
        });
    }
}

async function merge(req, res) {
    const uid = getSessionUid(req);
    if (!uid) return res.status(401).json({ success: false, message: "Authenticated session is required.", code: "UNAUTHORIZED" });
    try {
        const entries = await pokedexService.mergePokedex(uid, req.body && req.body.entries);
        return res.status(200).json({ success: true, data: { schemaVersion: pokedexService.POKEDEX_SCHEMA_VERSION, entries } });
    } catch (error) {
        if ((error.statusCode || 500) >= 500) console.error("[Pokédex Merge Error]:", error.message);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode && error.statusCode < 500 ? error.message : "Unable to update Pokédex data.",
            code: error.code || "INTERNAL_ERROR"
        });
    }
}

module.exports = { getPokedex, merge };
