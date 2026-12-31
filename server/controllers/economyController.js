const economyService = require("../services/economyService");
const { activeSocketsByUid } = require("../socket/activeSockets");
const Move = require("../core/move");

function syncMovementSpeed(uid, snapshot) {
    for (const socket of activeSocketsByUid.get(uid) || []) {
        socket.canRun = Move.hasRunningShoes(snapshot);
    }
}
const itemCatalogService = require("../services/itemCatalogService");
const pokemonCatalogService = require("../services/pokemonCatalogService");
const pokemonMoveCatalogService = require("../services/pokemonMoveCatalogService");

async function getItemCatalog(req, res) {
    try {
        const items = await itemCatalogService.getClientMetadata();
        return res.status(200).json({ success: true, data: { items } });
    } catch (error) {
        console.error("[Economy Item Catalog Error]:", error.message);
        return res.status(500).json({
            success: false,
            message: "Không thể tải dữ liệu vật phẩm mới nhất.",
            code: "ITEM_CATALOG_UNAVAILABLE"
        });
    }
}

async function getPokemonCatalog(req, res) {
    try {
        const pokemon = await pokemonCatalogService.getEffectiveSpecies();
        const { moves, learnsets } = pokemonMoveCatalogService.getCatalogData(pokemon);
        const current=require("../services/battleCatalogService").current();
        const rules=require("../../public/js/engine/pokemon/battleRules").snapshot(moves,current.moves);
        const turn=require("../services/battleTurnService");
        const battleSkills=Object.fromEntries(Object.entries(rules).map(([id,m])=>
            [id,{turns:m.turns,reason:turn.unavailable(id,m)}]));
        return res.status(200).json({ success: true, data: { pokemon, moves, learnsets, battleSkills, evolution: current.evolution, growth:current.growth, caps:current.caps, growthRevision:current.revision } });
    } catch (error) {
        console.error("[Economy Pokémon Catalog Error]:", error.message);
        const isMoveCatalogError = error && typeof error.code === "string" && error.code.startsWith("POKEMON_MOVE_CATALOG_");
        return res.status(500).json({
            success: false,
            message: isMoveCatalogError
                ? `Không thể tải Move Catalog hoặc Learnset Gen 6: ${error.message}`
                : "Không thể tải dữ liệu Pokémon mới nhất.",
            code: isMoveCatalogError ? error.code : "POKEMON_CATALOG_UNAVAILABLE"
        });
    }
}

async function getSnapshot(req, res) {
    const uid = req.user && (req.user.uid || req.user.id);
    if (typeof uid !== "string" || !uid.trim()) {
        return res.status(401).json({
            success: false,
            message: "Authenticated session is required.",
            code: "UNAUTHORIZED"
        });
    }

    try {
        const snapshot = await economyService.getEconomySnapshot(uid);
        return res.status(200).json({ success: true, data: snapshot });
    } catch (error) {
        console.error("[Economy Snapshot Error]:", error.message);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode && error.statusCode < 500 ? error.message : "Unable to load economy data.",
            code: error.code || "INTERNAL_ERROR"
        });
    }
}

async function migrateLegacyInventory(req, res) {
    const uid = req.user && req.user.uid;
    if (typeof uid !== "string" || !uid.trim()) {
        return res.status(401).json({
            success: false,
            message: "Authenticated session is required.",
            code: "UNAUTHORIZED"
        });
    }

    try {
        const result = await economyService.migrateLegacyInventory(uid, req.body);
        syncMovementSpeed(uid, result);
        return res.status(200).json({ success: true, data: result });
    } catch (error) {
        const statusCode = error.statusCode || 500;
        if (statusCode >= 500) {
            console.error("[Economy Migration Error]:", error.message);
        }
        return res.status(statusCode).json({
            success: false,
            message: statusCode < 500 ? error.message : "Unable to migrate legacy inventory.",
            code: error.code || "INTERNAL_ERROR"
        });
    }
}

async function runInventoryOperation(req, res, operation, options) {
    const uid = req.user && (req.user.uid || req.user.id);
    if (typeof uid !== "string" || !uid.trim()) {
        return res.status(401).json({ success: false, message: "Authenticated session is required.", code: "UNAUTHORIZED" });
    }
    try {
        const snapshot = await operation(uid, req.body);
        if (operation === economyService.equipInventoryItem || operation === economyService.unequipInventoryItem)
            syncMovementSpeed(uid, snapshot);
        return res.status(200).json({ success: true, data: snapshot });
    } catch (error) {
        if (options && options.businessErrorsAsOk === true && error.code === "INSUFFICIENT_FUNDS") {
            return res.status(200).json({
                success: false,
                message: error.message,
                code: error.code
            });
        }
        const statusCode = error.statusCode || 500;
        if (statusCode >= 500) console.error("[Economy Inventory Mutation Error]:", error.message);
        return res.status(statusCode).json({
            success: false,
            message: statusCode < 500 ? error.message : "Unable to update inventory.",
            code: error.code || "INTERNAL_ERROR"
        });
    }
}

function useItem(req, res) {
    return runInventoryOperation(req, res, economyService.useInventoryItem);
}

function equipItem(req, res) {
    return runInventoryOperation(req, res, economyService.equipInventoryItem);
}

function unequipItem(req, res) {
    return runInventoryOperation(req, res, economyService.unequipInventoryItem);
}

function buyShopItem(req, res) {
    return runInventoryOperation(req, res, economyService.buyShopItem, { businessErrorsAsOk: true });
}

function sellShopItem(req, res) {
    return runInventoryOperation(req, res, economyService.sellShopItem);
}

function awardBattleReward(req, res) {
    return runInventoryOperation(req, res, economyService.awardBattleReward);
}

function resolveCaptureBall(req, res) {
    return runInventoryOperation(req, res, economyService.resolveCaptureBall);
}

function redeemRewardCode(req, res) {
    return runInventoryOperation(req, res, economyService.redeemRewardCode);
}

module.exports = {
    redeemRewardCode,
    getItemCatalog,
    getPokemonCatalog,
    getSnapshot,
    migrateLegacyInventory,
    useItem,
    equipItem,
    unequipItem,
    buyShopItem,
    sellShopItem,
    awardBattleReward,
    resolveCaptureBall
};
