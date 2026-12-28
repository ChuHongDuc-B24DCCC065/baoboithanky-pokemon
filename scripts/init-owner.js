// Lệnh vận hành một lần. Không tạo người dùng, cấp claim hoặc thay thế Owner đã có.
require('dotenv').config();
const firebase=require('../server/config/firebase');
async function init(){
    const uid=process.env.POKE_OWNER_UID;
    const [flag,project,...extra]=process.argv.slice(2);
    if(!uid||flag!=='--project'||!project||extra.length||
        project!==firebase.resolveFirebaseEnvironment().projectId){
        throw Object.assign(new Error(),{code:'CHECK_OWNER_UID_AND_PROJECT'});
    }
    // Kiểm tra tài khoản Admin, hồ sơ, revision và tính duy nhất trong dịch vụ phân quyền.
    await require('../server/services/adminPermissionService').change(null,uid,{expectedRevision:0},'init');
}
init().then(()=>console.log('Owner initialized'))
    .catch(error=>{console.error(error.code||'INIT_FAILED');process.exitCode=1})
    .finally(firebase.cleanupFirebase);
