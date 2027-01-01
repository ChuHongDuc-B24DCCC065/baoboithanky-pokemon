const express = require("express");
const router = express.Router();
const { requireAdmin } = require("../middleware/adminMiddleware");
const { validateOrigin } = require("../middleware/authMiddleware");
const { csrfProtection } = require("../middleware/csrfMiddleware");
const adminController = require("../controllers/adminController");

// Tất cả các route /api/admin/* đều được bảo vệ nghiêm ngặt bởi middleware requireAdmin
router.use(requireAdmin);
const permissions=require('../services/adminPermissionService');
// Kiểm tra trên từng yêu cầu để phiên cũ không giữ quyền sau khi bị thu hồi.
router.use(async(req,res,next)=>{
    try{
        const access=await permissions.access(req.adminUser.uid);
        req.adminAccess=access;
        const area=req.path.split('/')[1].toLowerCase();
        let action=req.method==='GET'||req.method==='HEAD'?'view':'edit';
        if(req.method==='POST'){
            if(['quests','maps','settings'].includes(area))action=({publish:'publish',rollback:'restore',restore:'restore'})[req.body?.action]||'edit';
            else action=/\/revoke\/?$/i.test(req.path)?'disable':/\/resume\/?$/i.test(req.path)?'edit':'create';
        }
        if(req.method==='PATCH'&&['players','reward-codes'].includes(area))action='disable';
        if(req.method==='PATCH'&&area==='players'&&req.path.split('/')[3]?.toLowerCase()==='progress')action='edit';
        const key=area==='roles'?'roles.manage':area+'.'+action;
        if(!['me','access'].includes(area)&&!access.permissions.includes(key))
            return res.status(403).json({success:false,code:'PERMISSION_DENIED'});
        next();
    }catch(error){res.status(error.statusCode||500).json({success:false,code:'ACCESS_ERROR'})}
});
const campaigns = require("../services/mailCampaignService");
// Các route bên dưới đã qua requireAdmin. Lệnh ghi còn phải kiểm tra nguồn yêu cầu và CSRF trước khi gọi service.
function adminAction(fn) {
    return async (req,res) => {
        try { res.json({success:true,data:await fn(req)}) }
        catch(e) { res.status(e.statusCode||500).json({success:false,code:e.statusCode?e.code:"ADMIN_ERROR"}) }
    };
}
const settings=require('../services/settingsService');
router.get('/access',adminAction(r=>({...r.adminAccess,title:settings.get('title')})));
router.get('/settings',adminAction(()=>settings.read()));
router.post('/settings',validateOrigin,csrfProtection,adminAction(r=>settings.edit(r.adminUser.uid,r.body)));
router.get('/audit',adminAction(async r=>{
    const db=require('../config/firebase').getFirestore();
    let query=db.collection('adminAudit').orderBy('at','desc').orderBy('__name__');
    if(r.query.after){
        const cursor=await db.collection('adminAudit').doc(r.query.after).get();
        if(cursor.exists)query=query.startAfter(cursor);
    }
    const page=await query.limit(settings.get('auditPage')).get();
    return page.docs.map(d=>({id:d.id,...d.data()}));
}));
router.get('/roles',adminAction(async r=>{
    const {getAuth,getFirestore}=require('../config/firebase');
    const db=getFirestore(),admins=[];
    let token=r.query.after||undefined;
    do{
        const page=await getAuth().listUsers(settings.get('rolePage')-admins.length,token);
        for(const user of page.users.filter(u=>u.customClaims?.admin===true)){
            const {uid}=user,role=await permissions.access(uid);
            const overrides=(await db.collection('adminRoles').doc(uid).get()).get('overrides')||{};
            admins.push({uid,role:role.role,overrides});
        }
        token=page.pageToken;
    }while(token&&admins.length<settings.get('rolePage'));
    return {admins,next:token||null,revision:r.adminAccess.revision};
}));
const publisher=require('../services/worldPublishService');
// Dùng UID đã xác thực và quyền maps.* ở middleware trên cả hai môi trường.
router.get('/maps',adminAction(r=>publisher.read(r.adminUser.uid)));
router.post('/maps/image',validateOrigin,csrfProtection,express.raw({type:'image/png',limit:'2mb'}),adminAction(r=>{
    return publisher.upload(r.body);
}));
router.post('/maps',validateOrigin,csrfProtection,adminAction(r=>publisher.edit(r.adminUser.uid,r.body)));
router.patch('/roles/:uid',validateOrigin,csrfProtection,adminAction(r=>
    permissions.change(r.adminUser.uid,r.params.uid,r.body,'assign')));
router.post('/roles/:uid/transfer',validateOrigin,csrfProtection,adminAction(r=>{
    if(r.body?.confirm!==r.params.uid)throw Object.assign(new Error(),{statusCode:400,code:'CONFIRM_REQUIRED'});
    return permissions.change(r.adminUser.uid,r.params.uid,r.body,'transfer');
}));
router.get("/mail",adminAction(r=>campaigns.history(r.query.after)));
router.get('/mail/receipts/:uid',adminAction(async r=>{
    const db=require('../config/firebase').getFirestore();
    const receipts=db.collection('users').doc(r.params.uid).collection('mailReceipts');
    let query=receipts.orderBy('claimedAt','desc').orderBy('__name__');
    if(r.query.after){
        const last=await receipts.doc(r.query.after).get();
        if(last.exists)query=query.startAfter(last);
    }
    return (await query.limit(30).get()).docs.map(doc=>({id:doc.id,...doc.data()}));
}));
const catalog=require("../services/questCatalogService");
router.get("/quests",adminAction(()=>catalog.read()));
router.get('/quests/:id/usage',adminAction(async r=>{
    const db=require('../config/firebase').getFirestore(),id=r.params.id;
    if(!/^[a-z][a-z0-9_-]{1,49}$/.test(id))throw Object.assign(new Error(),{code:'INVALID_ID',statusCode:400});
    // Chỉ trả số lượng, không trả hồ sơ người đang theo nhiệm vụ.
    const active=db.collectionGroup('gameState').where('active.'+id+'.version','>',0);
    const version=Number(r.query.version);
    const [total,older]=await Promise.all([active.count().get(),active.where('active.'+id+'.version','<',version).count().get()]);
    return {total:total.data().count,older:older.data().count};
}));
router.post("/quests",validateOrigin,csrfProtection,adminAction(r=>catalog.edit(r.adminUser.uid,r.body)));
router.post("/mail",validateOrigin,csrfProtection,adminAction(r=>campaigns.send(r.adminUser.uid,r.body)));
router.post("/mail/:id/revoke",validateOrigin,csrfProtection,adminAction(r=>campaigns.revoke(r.adminUser.uid,r.params.id)));
router.post("/mail/:id/resume",validateOrigin,csrfProtection,adminAction(r=>campaigns.resume(r.params.id)));

// 1. Quản trị viên hiện tại & Dashboard Tổng quan
router.get("/me", adminController.getMe);
router.get("/overview", adminController.getOverview);
router.get("/pokemon", adminController.getPokemonCatalog);
router.get('/pokemon/reference',adminAction(async()=>{
    const species=await require('../services/pokemonCatalogService').getEffectiveSpecies();
    const rules=require('../../public/js/engine/pokemon/evolutionRules');
    const names=new Map(species.map(p=>[p.id,p.name]));
    const catalog=require('../services/pokemonMoveCatalogService').getCatalogData(species);
    const {revision,moves:overrides}=require('../services/battleCatalogService').current();
    const {classify}=require('../../public/js/engine/pokemon/battleRules');
    const moves=catalog.moves.moves.map(move=>{
        const group=move.versionGroups['omega-ruby-alpha-sapphire'];
        const turns=overrides[move.id]?.cooldown??classify(move.id,group).turns;
        return [move.id,move.name,group.type,group.category,'Hồi '+turns+' lượt','Sức mạnh '+(group.power??'—')].join(' · ');
    });
    const branches=rules.list().map(r=>{
        const live=rules.branches(r.fromSpeciesId).find(x=>x.toSpeciesId===r.toSpeciesId);
        return {id:r.toSpeciesId,level:live.minimumLevel,quantity:live.quantity,stone:live.requiredItemId,from:r.fromSpeciesId};
    });
    const evolution=branches.map(b=>names.get(b.from)+' → '+names.get(b.id)+' · #'+b.id+' · Lv.'+b.level+' · '+b.quantity+' × '+b.stone);
    const records=catalog.moves.moves.map(m=>({id:m.id,name:m.name,cooldown:overrides[m.id]?.cooldown??null,...m.versionGroups['omega-ruby-alpha-sapphire']}));
    const labels={linear:'EXP cơ bản',curve:'Hệ số tăng trưởng',start:'Mốc tăng độ khó',candy:'EXP mỗi viên',rare:'Trần Kẹo hiếm',wild:'EXP hoang dã',training:'EXP sân luyện',dungeon:'EXP bí cảnh',solo:'Trần loài độc lập'};
    const growthRows=Object.entries(rules.settings()).map(([id,value])=>({id,value}));
    const capRows=species.filter(p=>Number(p.id)<=151&&!rules.branches(p.id).length).map(p=>({id:p.id,value:rules.cap(p.id)}));
    const history=await require('../services/battleCatalogService').history();
    const profiles=species.filter(s=>/^\d{3}$/.test(s.id)&&Number(s.id)<=151).map(s=>({
        id:s.id,name:s.name,types:s.types,cap:rules.cap(s.id),baseStats:s.baseStats,legendary:!!s.legendary
    }));
    return {moves,evolution,records,branches,revision,growthRows,capRows,profiles,history,
        growth:growthRows.map(r=>labels[r.id]+' · '+r.value),
        caps:capRows.map(r=>'#'+r.id+' · '+names.get(r.id)+' · Lv.'+r.value),
        types:[...new Set(records.map(m=>m.type))],stones:[...new Set(rules.list().map(r=>r.requiredItemId).filter(Boolean))]};
}));
router.patch('/pokemon/reference',validateOrigin,csrfProtection,adminAction(async r=>{
    return require('../services/battleCatalogService').edit(r.adminUser.uid,r.body);
}));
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
const progress=require('../services/adminProgressService');
router.get('/players/:uid/progress',adminAction(r=>progress.read(r.params.uid)));
router.patch('/players/:uid/progress',validateOrigin,csrfProtection,
    adminAction(r=>progress.edit(r.adminUser.uid,r.params.uid,r.body)));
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
