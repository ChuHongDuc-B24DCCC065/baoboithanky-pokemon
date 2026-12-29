"use strict";
const router=require("express").Router();
const {requireAuth}=require("../middleware/authMiddleware");
const {csrfProtection}=require("../middleware/csrfMiddleware");
const session=require("../services/battleSessionService");
const training=require("../services/trainingService");
const dungeon=require("../services/dungeonService");
function dispatch(ctx) {
    if(ctx.run.mode==="dungeon")return dungeon.handle(ctx);
    if(ctx.operation==="resume")return;
    return training.handle(ctx);
}
function route(operation) {
    return async (req,res)=>{
        try {
            const uid=req.user.uid;
            session.check(uid && (!req.get("X-Expected-Uid") || req.get("X-Expected-Uid")===uid),"WRONG_USER",403);
            if(operation==="start")session.check(!req.app.locals.wildCapture?.encounters.users.has(uid),"BATTLE_BUSY");
            const data=operation==="state"?await session.read(uid):
                await session.transact(uid,operation,req.body,dispatch);
            res.set("Cache-Control","no-store").json({success:true,data});
        } catch(error) {
            if (!error.statusCode) console.error("battle",operation,error.message);
            res.status(error.statusCode||500).json({success:false,code:error.statusCode?error.code:"BATTLE_ERROR"});
        }
    };
}
router.get("/state",requireAuth,route("state"));
for (const key of ["start","action","leave","resume"])router.post("/"+key,requireAuth,csrfProtection,route(key));
module.exports=router;
