const router=require('express').Router();
const mail=require('../services/mailboxService');
const {requireAuth}=require('../middleware/authMiddleware');
const {csrfProtection}=require('../middleware/csrfMiddleware');
// Lấy UID từ phiên đăng nhập vì cùng một mã thư có thể xuất hiện trong hộp thư của nhiều người.
const handle=fn=>async(req,res)=>{
    try{res.json({success:true,data:await fn(req.user.uid,req)})}
    catch(e){res.status(e.statusCode||500).json({success:false,code:e.statusCode?e.code:'MAIL_ERROR',blocked:e.blocked})}
};
router.use(requireAuth);
router.get('/',handle((uid,r)=>mail.list(uid,r.query.cursor)));
router.post('/claim-all',csrfProtection,handle(uid=>mail.claimAll(uid)));
// Chỉ mở các thao tác của người nhận. Quyền thu hồi nằm ở route Admin.
for(const action of ['read','claim','delete']){
    router.post('/:id/'+action,csrfProtection,handle((uid,r)=>mail.change(uid,r.params.id,action,r.body?.revision)));
}
module.exports=router;
