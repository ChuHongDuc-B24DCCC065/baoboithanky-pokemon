const router=require('express').Router();
const {requireAuth}=require('../middleware/authMiddleware');
const {csrfProtection}=require('../middleware/csrfMiddleware');
const quests=require('../services/questService');
router.post('/character',requireAuth,csrfProtection,async(req,res)=>{
    try{
        const data=await require('../services/characterProgressService').importLegacy(req.user.uid,req.body);
        res.json({success:true,data});
    }catch(e){res.status(e.statusCode||500).json({success:false,code:e.statusCode?e.code:'CHARACTER_ERROR'})}
});
// Mở nhật ký có thể phát sinh ghi dữ liệu khi chốt thưởng ngày cũ, nên cả đồng bộ và thao tác đều dùng POST có CSRF.
router.post('/',requireAuth,csrfProtection,async(req,res)=>{
    try{
        const body=req.body||{};
        if(body.type && (typeof body.id!=='string'||!/^[a-z][a-z0-9_-]{1,60}$/.test(body.id)))return res.status(400).json({success:false});
        res.json({success:true,data:await quests.journal(req.user.uid,body)});
    }catch(e){res.status(e.statusCode||500).json({success:false,code:e.statusCode?e.code:'QUEST_ERROR'})}
});
module.exports=router;
