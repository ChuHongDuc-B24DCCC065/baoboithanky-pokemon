const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');

module.exports = async (browser, base) => {
    assert.equal(process.env.GCLOUD_PROJECT,'demo-poke-engine');
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
    assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
    const auth = require('../../services/firebaseAuthService');
    const db = require('../../config/firebase').getFirestore();
    const codes = JSON.parse(process.env.BETA_USERS);
    const password = randomUUID();
    const page = await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(10000);
    await page.route('**/*',r=>new URL(r.request().url()).origin===base ? r.continue() : r.abort());
    await page.goto(base+'/register');
    async function submit(name,code,status){
        await page.fill('#username',name);
        await page.fill('#invite-code',code);
        await page.fill('#password',password);
        await page.fill('#confirm-password',password);
        const response=page.waitForResponse(r=>r.url()===base+'/api/auth/register');
        await page.click('#btn-register');
        assert.equal((await response).status(),status);
    }
    await submit('qaone','',403);
    await submit('qaone',codes.qatwo,403);
    await submit('qareturn',codes.qaone,403);
    await submit('qaoutside',codes.qaone,403);
    assert.equal((await db.collection('users').get()).empty,true);
    await submit('QAOne',codes.qaone,201);
    await page.waitForURL('**/login**');
    console.log('PASS mobile invite, missing, mismatched, login-only and outside names');

    async function login(name,pass){
        return page.evaluate(async ({name,pass})=>{
            const csrf=await (await fetch('/api/auth/csrf-token')).json();
            const r=await fetch('/api/auth/login',{method:'POST',headers:{
                'Content-Type':'application/json','X-CSRF-Token':csrf.data.csrfToken
            },body:JSON.stringify({username:name,password:pass})});
            return r.status;
        },{name,pass});
    }
    await page.addScriptTag({url:base+'/js/socket.io.js'});
    const socketStatus=transport=>page.evaluate(transport=>new Promise(resolve=>{
        const options=transport ? {transports:[transport],upgrade:false} : {};
        const socket=window.io({forceNew:true,reconnection:false,...options});
        const finish=result=>{clearTimeout(timer);socket.disconnect();resolve(result)};
        const timer=setTimeout(()=>finish('timeout'),5000);
        socket.once('connect',()=>finish(transport ? socket.io.engine.transport.name : 'connected'));
        socket.once('error',err=>finish(String(err)));
    }),transport);
    const apiStatus=async path=>(await page.request.get(base+path)).status();
    async function checkPublicAssets(){
        for(const path of ['/js/engine/index.js','/css/character.game.css','/img/loader.gif',
            '/res/items/ball/poke.png','/res/pokemon/sprites/animated/001.gif']){
            const asset=await page.request.get(base+path,{maxRedirects:0});
            assert.equal(asset.status(),200,path);
            assert.equal(asset.headers()['set-cookie'],undefined,path);
        }
    }
    await checkPublicAssets();
    for(const path of ['/','/index.html']){
        const guest=await page.request.get(base+path,{maxRedirects:0});
        assert.equal(guest.status(),302);
        assert.equal(guest.headers().location,'/login');
    }
    assert.equal(await login('qaone',randomUUID()),401);
    assert.equal(await login('qaone',password),200);
    await checkPublicAssets();
    console.log('PASS public assets without cookie changes and protected game pages');
    assert.equal(await apiStatus('/api/economy'),200);
    assert.equal(await socketStatus(),'connected');
    for(const transport of ['polling','websocket']) assert.equal(await socketStatus(transport),transport);
    console.log('PASS Socket.IO polling and WebSocket separately');
    console.log('PASS beta login, authenticated HTTP and Socket.IO');

    // Hồ sơ và cookie Firebase thật trên Emulator của một người đã rời nhóm.
    const {executeRegistration}=require('../../services/registrationSagaService');
    await executeRegistration({username:'qaoutside',password});
    await executeRegistration({username:'qareturn',password});
    await page.context().clearCookies();
    assert.equal(await login('qareturn',password),200);
    await page.context().clearCookies();
    assert.equal(await login('qaoutside',password),401);
    const signed=await auth.signInWithPasswordREST(auth.getSyntheticEmail('qaoutside'),password);
    const old=await auth.createSessionCookie(signed.idToken,3600000);
    assert.equal((await require('../../config/firebase').getAuth().verifySessionCookie(old,true)).uid,signed.localId);
    const install=()=>page.context().addCookies([{url:base,name:'poke.sid',value:old,httpOnly:true}]);
    await install();
    assert.equal(await socketStatus(),'UNAUTHORIZED');
    await install();
    assert.equal(await apiStatus('/api/economy'),401);
    await install();
    assert.equal(await apiStatus('/api/admin/me'),401);
    console.log('PASS existing member and excluded Firebase session on API, Admin and Socket.IO');
};
