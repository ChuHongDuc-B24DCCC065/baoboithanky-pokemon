const pokemonPartyService = require("../services/pokemonPartyService");
const economyService = require("../services/economyService");

function getSessionUid(req) {
    const uid = req.user && (req.user.uid || req.user.id);
    return typeof uid === "string" && uid.trim() ? uid : null;
}

async function getSnapshot(req, res) {
    const uid = getSessionUid(req);
    if (!uid) return res.status(401).json({ success: false, message: "Authenticated session is required.", code: "UNAUTHORIZED" });
    try {
        const snapshot = await pokemonPartyService.getPartySnapshot(uid);
        return res.status(200).json({ success: true, data: snapshot });
    } catch (error) {
        console.error("[Party Snapshot Error]:", error.message);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode && error.statusCode < 500 ? error.message : "Unable to load Party data.",
            code: error.code || "INTERNAL_ERROR"
        });
    }
}

async function getCaptureStatus(req, res) {
    res.set("Cache-Control", "no-store");
    const uid = getSessionUid(req);
    if (!uid) return res.status(401).json({ success: false, message: "Authenticated session is required.", code: "UNAUTHORIZED" });
    try {
        const result = await pokemonPartyService.getCaptureStatus(uid, req.params.captureId);
        return res.status(200).json({ success: true, data: result });
    } catch (error) {
        const status = error.statusCode || 500;
        if (status >= 500) console.error("[Capture Status Error]:", error.message);
        return res.status(status).json({
            success: false,
            message: status < 500 ? error.message : "Unable to load capture status.",
            code: error.code || "INTERNAL_ERROR"
        });
    }
}

async function mutate(req, res) {
    const uid = getSessionUid(req);
    if (!uid) return res.status(401).json({ success: false, message: "Authenticated session is required.", code: "UNAUTHORIZED" });
    try {
        const result = await pokemonPartyService.mutateParty(uid, req.body);
        return res.status(200).json({ success: true, data: result });
    } catch (error) {
        if ((error.statusCode || 500) >= 500) console.error("[Party Mutation Error]:", error.message);
        const body = {
            success: false,
            message: error.statusCode && error.statusCode < 500 ? error.message : "Unable to update Party.",
            code: error.code || "INTERNAL_ERROR"
        };
        if (error.snapshot) body.data = error.snapshot;
        return res.status(error.statusCode || 500).json(body);
    }
}

async function migrate(req, res) {
    const uid = getSessionUid(req);
    if (!uid) return res.status(401).json({ success: false, message: "Authenticated session is required.", code: "UNAUTHORIZED" });
    try {
        const result = await pokemonPartyService.migrateParty(uid, req.body);
        return res.status(200).json({ success: true, data: result.snapshot, migrationOutcome: result.migrationOutcome });
    } catch (error) {
        if ((error.statusCode || 500) >= 500) console.error("[Party Migration Error]:", error.message);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode && error.statusCode < 500 ? error.message : "Unable to migrate Party data.",
            code: error.code || "INTERNAL_ERROR"
        });
    }
}

async function restorePp(req, res) {
    return sendPartyItemResponse(req, res, economyService.restorePartyPp, "PP Restore", "Unable to confirm PP restoration.");
}

function useRareCandy(req, res) {
    return sendPartyItemResponse(req, res, economyService.useRareCandy, "Rare Candy", "Chưa thể xác nhận lượt dùng Kẹo hiếm.");
}

function useExpCandy(req, res) {
    return sendPartyItemResponse(req, res, economyService.useExpCandy, "EXP Candy", "Chưa thể xác nhận lượt dùng Kẹo EXP.");
}

function evolveWithStone(req, res) {
    return sendPartyItemResponse(req, res, economyService.evolveWithStone, "Stone Evolution", "Chưa thể xác nhận lượt dùng đá tiến hóa.");
}

async function sendPartyItemResponse(req, res, operation, label, fallbackMessage) {
    const uid = getSessionUid(req);
    if (!uid) return res.status(401).json({ success: false, code: "UNAUTHORIZED" });
    res.set("Cache-Control", "no-store");
    try {
        const data = await operation(uid, req.body);
        return res.status(200).json({ success: true, data });
    } catch (error) {
        const status = error.statusCode || 500;
        if (status >= 500) console.error(`[Party ${label} Error]:`, error.message);
        return res.status(status).json({
            success: false,
            code: status < 500 ? error.code : "INTERNAL_ERROR",
            message: status < 500 ? error.message : fallbackMessage,
            ...(error.snapshot ? { data: error.snapshot } : {})
        });
    }
}

async function sendBoxResponse(req, res, operation) {
    res.set("Cache-Control", "no-store");
    const uid = getSessionUid(req);
    if (!uid) return res.status(401).json({ success: false, code: "UNAUTHORIZED" });
    try {
        const data = await operation(uid);
        return res.status(200).json({ success: true, data });
    } catch (error) {
        const status = error.statusCode || 500;
        if (status >= 500) console.error("[Party Box Error]:", error.message);
        return res.status(status).json({
            success: false,
            code: status < 500 ? error.code : "INTERNAL_ERROR",
            message: status < 500 ? error.message : "Chưa thể xác nhận dữ liệu Hộp Pokémon.",
            ...(error.snapshot ? { data: error.snapshot } : {})
        });
    }
}

function getBox(req, res) {
    return sendBoxResponse(req, res, pokemonPartyService.getPokemonBox);
}

function transferBox(req, res) {
    return sendBoxResponse(req, res, (uid) => pokemonPartyService.transferPokemonBox(uid, req.body));
}

async function evolve(req, res) {
    res.set("Cache-Control", "no-store");
    const uid = getSessionUid(req);
    if (!uid) return res.status(401).json({ success: false, code: "UNAUTHORIZED" });
    try {
        const data = await pokemonPartyService.evolvePartyPokemon(uid, req.body);
        return res.status(200).json({ success: true, data });
    } catch (error) {
        const status = error.statusCode || 500;
        if (status >= 500) console.error("[Party Evolution Error]:", error.message);
        return res.status(status).json({
            success: false,
            code: status < 500 ? error.code : "INTERNAL_ERROR",
            message: status < 500 ? error.message : "Chưa thể xác nhận tiến hóa.",
            ...(error.snapshot ? { data: error.snapshot } : {})
        });
    }
}

async function throwWild(req,res){
    const uid=getSessionUid(req);
    const service=req.app.locals.wildCapture;
    if(!service || !uid || req.get("X-Expected-Uid")!==uid) return res.sendStatus(403);
    try{
        const data=await service.submit(uid,req.body||{});
        return res.json({success:true,data});
    }catch(err){
        const known=['INPUT','PARTY','BALL','CLOSED','REUSED','HP'].includes(err.message);
        return res.status(known?409:503).json({success:false,code:known?err.message:'PENDING'});
    }
}

async function resolveMove(req,res){
    const uid=getSessionUid(req);
    if(!uid||req.get('X-Expected-Uid')!==uid)return res.sendStatus(403);
    try{return res.json({success:true,data:await pokemonPartyService.resolveMove(uid,req.body||{})});}
    catch(e){return res.status(e.statusCode||500).json({success:false,code:e.code||'MOVE_ERROR'});}
}
module.exports = { resolveMove, throwWild, getSnapshot, getCaptureStatus, mutate, migrate, restorePp, useRareCandy, useExpCandy, getBox, transferBox, evolve, evolveWithStone };
