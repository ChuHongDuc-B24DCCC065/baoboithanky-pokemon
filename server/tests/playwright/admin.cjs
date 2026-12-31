const assert=require('node:assert/strict');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {getAuth,getFirestore}=require('../../config/firebase');
const permissions=require('../../services/adminPermissionService');

module.exports=async function(browser,base,register){
    const [a,b,account]=await Promise.all([register(browser,base),register(browser,base),register(browser,base)]);
    const admin=account.page;
    const db=getFirestore();
    const uid=await admin.evaluate(()=>window._pokeGameInstance.savedData.userId);
    const pages=[a.page,b.page];
    try{
        await admin.click('#btn-logout');
        await admin.click('#game-dialog [value="accept"]');
        await admin.waitForURL('**/login**');
        await getAuth().setCustomUserClaims(uid,{admin:true});
        await permissions.change(null,uid,{expectedRevision:0},'init');
        const staff=(await getAuth().createUser({})).uid;
        await getAuth().setCustomUserClaims(staff,{admin:true});
        await db.collection('users').doc(staff).create({username:'qa_editor',isActive:true});
        await account.login();
        const widths=[360,768,1366,1920];
        if(process.env.POKE_ADMIN_BASELINE==='1'){
            // Đọc tệp UI từ HEAD mà không checkout hoặc ghi đè thay đổi local.
            const routes=[];
            for(const file of ['index.html','css/admin.css','js/admin.js','js/quests.js']){
                const url=base+'/admin'+(file==='index.html'?'':'/'+file);
                const body=require('node:child_process').execFileSync('git',['show','HEAD:public/admin/'+file],{windowsHide:true});
                await admin.route(url,r=>r.fulfill({body,contentType:file.endsWith('.js')?'application/javascript':
                    file.endsWith('.css')?'text/css':'text/html; charset=utf-8'}));
                routes.push(url);
            }
            await admin.goto(base+'/admin',{waitUntil:'domcontentloaded'});
            await admin.click('[data-tab="maps"]');
            for(const width of widths){
                await admin.setViewportSize({width,height:850});
                await admin.screenshot({path:join(tmpdir(),'poke-map-before-'+width+'.png')});
            }
            for(const url of routes)await admin.unroute(url);
        }
        await admin.goto(base+'/admin',{waitUntil:'domcontentloaded'});
        await admin.click('[data-tab="players"]');
        await admin.selectOption('#player-scope','online');
        await admin.click('[data-tab="pokemon"]');
        await admin.click('#species-reference summary');
        await admin.waitForSelector('#species-reference p');
        const panel=admin.locator('#species-reference');
        async function changeRule(pattern,key,value,status=200){
            await panel.locator('p').filter({hasText:pattern}).first().getByText('Sửa',{exact:true}).click();
            const form=panel.locator('.rule-editor');
            if(value)await form.locator('[name="'+key+'"]').fill(value);
            await form.getByText(value?'Lưu':'Khôi phục gốc',{exact:true}).click();
            const saved=admin.waitForResponse(r=>r.url().endsWith('/pokemon/reference')&&r.request().method()==='PATCH');
            await admin.click('.admin-confirm [value=yes]');
            assert.equal((await saved).status(),status);
            if(status===200)await form.waitFor({state:'detached'});
        }
        const gameCatalog=()=>a.page.evaluate(async()=> (await (await fetch('/api/economy/pokemon-catalog')).json()).data);
        const power=async()=> (await gameCatalog()).moves.moves.find(m=>m.id==='POUND').versionGroups['omega-ruby-alpha-sapphire'].power;
        await changeRule(/^POUND ·/,'power','47');
        await changeRule(/^POUND ·/,'cooldown','4');
        await panel.locator('p').filter({hasText:/^POUND ·.*Hồi 4 lượt/}).waitFor();
        assert.equal(await power(),47);

        await admin.selectOption('#species-reference select','evolution');
        await changeRule(/Bulbasaur → Ivysaur/,'level','65',400);
        await changeRule(/Bulbasaur → Ivysaur/,'level','31');
        assert.equal((await gameCatalog()).evolution['002'].minimumLevel,31);
        async function verifyClient(power,level){
            await b.page.reload({waitUntil:'domcontentloaded'});
            await b.page.waitForFunction(()=>window._pokeGameInstance?.pokemonPartyService?.isReady);
            assert.deepEqual(await b.page.evaluate(()=>[
                window._pokeGameInstance.moveCatalog.moves.find(m=>m.id==='POUND').versionGroups['omega-ruby-alpha-sapphire'].power,
                window.PokeEvolutionRules.forSpecies('001').minimumLevel
            ]),[power,level]);
        }
        await verifyClient(47,31);
        await changeRule(/Bulbasaur → Ivysaur/);
        assert.deepEqual((await gameCatalog()).evolution,{});
        await admin.selectOption('#species-reference select','moves');
        await changeRule(/^POUND ·/);
        await panel.locator('p').filter({hasText:/^POUND ·.*Hồi 1 lượt/}).waitFor();
        assert.equal(await power(),40);
        await verifyClient(40,30);
        await admin.selectOption('#species-reference select','growth');
        await changeRule(/^EXP mỗi viên/,'value','250');
        assert.equal((await gameCatalog()).growth.candy,250);
        await changeRule(/^EXP mỗi viên/);
        await admin.click('#growth-tools summary');
        const projection=admin.locator('#growth-tools p');
        await projection.filter({hasText:/582460 EXP.*HP .*ATK .*SPD/}).waitFor();
        await admin.locator('#growth-tools').getByLabel('Cấp đích').fill('30');
        await projection.filter({hasText:/Ivysaur Lv\.30.*22320 EXP.*1 × evolution_stone/}).waitFor();
        await admin.click('#growth-tools summary');
        console.log('PASS growth configuration and projection');
        console.log('PASS edit and reset move and evolution, reject reversed levels');
        await admin.selectOption('#species-reference select','evolution');
        await admin.getByText(/Bulbasaur → Ivysaur/).first().waitFor();
        await admin.click('[data-tab="settings"]');
        const workspace=admin.locator('#settings-workspace');
        const title=workspace.locator('input[name=title]');
        const originalTitle=await title.inputValue();
        async function saveSettings(action,expected,revision){
            await workspace.locator('[data-act="'+action+'"]').click();
            await admin.click('.admin-confirm [value=yes]');
            await workspace.getByText('Đang áp dụng v'+revision,{exact:true}).waitFor();
            assert.equal(await title.inputValue(),expected);
            assert.equal((await db.doc('settingsSystem/current').get()).get('values.title'),expected);
        }
        await title.fill('Kiểm thử cấu hình');
        await saveSettings('publish','Kiểm thử cấu hình',1);
        await workspace.locator('select[aria-label="Lịch sử cấu hình"]').selectOption('0');
        await saveSettings('restore',originalTitle,2);
        console.log('PASS publish and restore Admin settings');
        await admin.click('[data-act="roles"]');
        await admin.locator('#settings-workspace .system-list').getByText(/owner/).waitFor();
        await admin.selectOption('.system-list select[aria-label="Vai trò"]','viewer');
        await admin.click('.system-list details summary');
        await admin.locator('.system-list label').filter({hasText:'Bản đồ · Xem'}).locator('select').selectOption('true');
        await admin.getByText('Lưu quyền',{exact:true}).click();
        await admin.click('.admin-confirm [value=yes]');
        await admin.waitForFunction(()=>[...document.querySelectorAll('#settings-workspace .system-list .admin-tools')]
            .some(el=>el.firstChild?.nodeValue?.endsWith(' · viewer')));
        assert.deepEqual((await permissions.access(staff)).permissions,['overview.view','maps.view']);
        await admin.click('[data-tab="mail"]');
        await admin.click('#panel-mail summary');
        await admin.fill('#receipt-uid',uid);
        await admin.click('#receipt-search');
        await admin.getByText('Không có biên nhận.',{exact:true}).waitFor();
        await admin.click('[data-tab="quests"]');
        await admin.waitForFunction(()=>document.querySelector('#quest-list').options.length===339);
        await admin.selectOption('#quest-tools select:first-of-type','npc');
        assert.equal(await admin.locator('#quest-list option').count(),129);
        await admin.click('#quest-usage');
        await admin.getByText(/người đang làm/).waitFor();
        // Người chơi thường vẫn bị từ chối dù trình biên tập đã hỗ trợ cả hai môi trường.
        const denied=await a.page.request.get(base+'/api/admin/maps');
        assert.equal(denied.status(),403);
        assert.equal((await denied.json()).code,'FORBIDDEN');
        const loaded=admin.waitForResponse(r=>r.url().endsWith('/api/admin/maps')&&r.request().method()==='GET');
        await admin.click('[data-tab="maps"]');
        assert.equal((await loaded).status(),200);
        await admin.waitForSelector('.map-grid i');
        for(const width of widths){
            await admin.setViewportSize({width,height:850});
            await admin.screenshot({path:join(tmpdir(),'poke-map-admin-'+width+'.png')});
            const overflow=await admin.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
            assert.ok(overflow<=1,'Tràn '+overflow+'px ở '+width);
        }
        for(const page of pages){
            await page.waitForFunction(()=>window._pokeGameInstance.state==='NORMAL');
            await page.evaluate(()=>{window.sameSession=true});
        }
        // Mô phỏng tài khoản trước khi server quản lý cấp, chỉ thay đổi hồ sơ QA vừa đăng ký.
        const oldId=await a.page.evaluate(()=>window._pokeGameInstance.savedData.userId);
        const character=db.collection('users').doc(oldId).collection('gameState').doc('character');
        assert.equal((await character.get()).get('source'),'registration');
        await character.delete();
        await a.page.evaluate(async()=>{
            const game=window._pokeGameInstance;
            localStorage.setItem(game.getCharacterProgressStorageKey(),JSON.stringify({level:12,exp:43}));
            await game.quests.sync();
        });
        await a.page.keyboard.press('j');
        await a.page.getByText('Nhập cấp cũ',{exact:true}).click();
        await a.page.click('#game-dialog [value="accept"]');
        await a.page.waitForFunction(()=>window._pokeGameInstance.savedData.characterLevel===12);
        assert.equal((await character.get()).get('exp'),43);
        await a.page.keyboard.press('j');
        await a.page.waitForFunction(()=>window._pokeGameInstance.state==='NORMAL');
        console.log('PASS legacy character confirmation in journal');
        // Đo các lượt đồng bộ sau khi đã tải xong tài nguyên ban đầu, không tính thời gian đăng nhập.
        async function profile(){
            return a.page.evaluate(async()=>{
                const game=window._pokeGameInstance,frames=[],journal=[];
                let last=performance.now();
                for(let i=0;i<60;i++){
                    await new Promise(resolve=>requestAnimationFrame(resolve));
                    const now=performance.now();
                    frames.push(now-last);last=now;
                }
                for(let i=0;i<5;i++){
                    const start=performance.now();
                    await game.quests.sync();
                    journal.push(performance.now()-start);
                }
                return {frameP95:frames.sort((x,y)=>x-y)[56],journalMedian:journal.sort((x,y)=>x-y)[2],
                    heap:performance.memory?.usedJSHeapSize};
            });
        }
        console.log('Before publish',await profile());
        const original=await admin.inputValue('#world-name');
        const originalOverlay=await a.page.evaluate(()=>window._pokeGameInstance.worldRegistry.maps.test.assets.overlay);
        const uploaded=admin.waitForResponse(r=>r.url().endsWith('/api/admin/maps/image'));
        await admin.setInputFiles('#world-editor [data-layer="overlay"]',join(__dirname,'../../../public/img/maps/test.png'));
        assert.equal((await uploaded).status(),200);
        await admin.locator('#world-editor [role=status]').filter({hasText:'public/img/maps/test.png'}).waitFor();
        await admin.fill('#world-name','Làng QA');
        await admin.click('[data-action="publish"]');
        await admin.click('.admin-confirm [value=yes]');
        await admin.getByText(/Đã lên lịch/).waitFor();
        async function changed(name){
            await Promise.all(pages.map(p=>p.waitForFunction(expected=>{
                const game=window._pokeGameInstance;
                return window.sameSession&&!game.pendingWorld&&game.worldRegistry.maps.test.displayName===expected;
            },name,{timeout:45000})));
        }
        await changed('Làng QA');
        assert.equal(await a.page.evaluate(()=>window._pokeGameInstance.worldRegistry.maps.test.assets.overlay),'/img/maps/test.png');
        await admin.click('[data-action="refresh"]');
        await admin.waitForSelector('#world-history option[value="0"]',{state:'attached'});
        await admin.selectOption('#world-history','0');
        await admin.click('#world-editor [data-action="restore"]');
        await admin.click('.admin-confirm [value=yes]');
        await changed(original);
        assert.equal(await a.page.evaluate(()=>window._pokeGameInstance.worldRegistry.maps.test.assets.overlay),originalOverlay);
        console.log('PASS packaged PNG selection, publish and rollback on live client');
        console.log('After rollback',await profile());
        assert.equal((await db.doc('worldState/current').get()).get('revision'),2);
        await admin.reload({waitUntil:'domcontentloaded'});
        await admin.waitForSelector('[data-tab="maps"]');
        // Kiểm tra trường hợp hồ sơ bị vô hiệu hóa sau khi đã mở trang.
        const adminDoc=db.collection('users').doc(uid);
        await adminDoc.update({isActive:false});
        try{
            await admin.click('[data-tab="maps"]');
            await admin.waitForSelector('#state-forbidden.active');
            assert.match(await admin.textContent('#forbidden-message'),/vô hiệu hóa/);
        }finally{await adminDoc.update({isActive:true})}
        console.log('PASS Admin session denied after page load');
        console.log('PASS owner, references, NPC filter, four widths, two live clients, publish and restore');
    }catch(e){
        await admin.screenshot({path:join(tmpdir(),'poke-admin-error.png'),mask:[admin.locator('.system-list')]});
        throw e;
    }
};
