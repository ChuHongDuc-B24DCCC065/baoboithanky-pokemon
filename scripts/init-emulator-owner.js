const assert=require('node:assert/strict');
assert.equal(process.env.GCLOUD_PROJECT,'demo-poke-engine');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
Object.assign(process.env,{FIREBASE_ENV:'emulator',FIREBASE_PROJECT_ID:'demo-poke-engine',NODE_ENV:'test'});
// Chỉ tạo fixture khi yêu cầu rõ ràng. createUser từ chối UID đã có.
async function init(){
    const uid=process.env.POKE_OWNER_UID;
    assert.ok(uid&&!uid.includes('/'));
    if(process.argv.includes('--fixture')){
        const {getAuth,getFirestore}=require('../server/config/firebase');
        const db=getFirestore(),profile=db.collection('users').doc(uid);
        assert.ok(!(await profile.get()).exists&&!(await db.doc('adminSystem/owner').get()).exists);
        await getAuth().createUser({uid});
        await getAuth().setCustomUserClaims(uid,{admin:true});
        await profile.create({username:'LocalOwner',isActive:true});
    }
    await require('../server/services/adminPermissionService').change(null,uid,{expectedRevision:0},'init');
}
init()
    .then(()=>console.log('Owner initialized'))
    .catch(error=>{console.error(error.code||'INIT_FAILED');process.exitCode=1});
