const assert=require('node:assert/strict');
module.exports=async function(browser,base,register){
    const pages=[];
    for(let i=0;i<2;i++) pages.push((await register(browser,base)).page);
    for(const p of pages) await p.waitForFunction(()=>window._pokeGameInstance.wildVersion && window._pokeGameInstance.overworldPokemon.length===3);
    const read=p=>p.evaluate(()=>window._pokeGameInstance.overworldPokemon.map(({id,x,y,level})=>({id,x,y,level})));
    assert.deepEqual(await read(pages[0]),await read(pages[1]));
    await pages[0].waitForFunction(()=>Object.keys(window._pokeGameInstance.onlinePlayers).length>0);
    console.log('PASS shared map and same tile');
    const db=require('../../config/firebase').getFirestore();
    const party=require('../../services/pokemonPartyService');
    const eco=require('../../services/economyService');
    const PI=require('../../../public/js/engine/pokemon/pokemonInstance');
    const species=require('../../../public/res/pokemon/species.json');
    const catalog=require('../../services/pokemonMoveCatalogService').getCatalogData(species);
    PI.configureMoveCatalog(catalog.moves,catalog.learnsets,PI.MOVE_VERSION_GROUP);
    const p=pages[0];
    const uid=await p.evaluate(()=>window._pokeGameInstance.savedData.userId);
    const user=db.collection('users').doc(uid);
    const mon=new PI(species[0],5).toJSON();
    await party.getPartyDocumentRef(db,uid).set({...party.createInitialPartyData(),revision:1,starterChosen:true,activePokemonId:mon.instanceId,pokemon:[mon],migration:{status:'completed',result:'imported'}});
    await eco.getEconomyDocumentRef(db,uid).set({...eco.createInitialEconomyData(),items:{poke_ball:10}});
    await user.collection('gameState').doc('quests').set({done:{main18:1}},{merge:true});
    await user.update({position:{map:'ancient_sanctuary',x:2,y:3,facing:'up'}});
    const path=require('node:path'),dir=require('node:os').tmpdir();
    try{
        await p.reload();
        await p.waitForSelector('.wild-info');
        await p.locator('#load_layer').waitFor({state:'hidden'});
        for(const [width,height] of [[1280,720],[390,844],[844,390],[1024,768]]){
            await p.setViewportSize({width,height});
            await p.waitForTimeout(200);
            await p.screenshot({path:path.join(dir,'wild-shared-'+width+'.png')});
            assert(await p.locator('.wild-info').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        }
        await p.keyboard.press('Space');
        await p.waitForSelector('#rpg-btn-throw-ball');
        await p.click('[data-move-id="GROWL"]');
        await p.waitForFunction(()=>window._pokeGameInstance.miniBattleUI.wildPokemon.shared.turn===1);
        assert.match(await p.locator('[data-move-id="GROWL"]').innerText(),/Còn 2 lượt/);
        assert.equal(await p.locator('[data-move-id="GROWL"]').isDisabled(),true);
        await p.waitForSelector('[data-move-id="basic"]:enabled');
        await p.screenshot({path:path.join(dir,'wild-cooldown.png')});
        assert.match(await p.locator('#rpg-btn-throw-ball').innerText(),/0,1%/);
        await p.click('#rpg-btn-throw-ball');
        await p.waitForSelector('.rpg-throw-fx');
        await p.screenshot({path:path.join(dir,'wild-throw.png')});
        await p.waitForSelector('.rpg-throw-fx',{state:'detached'});
        await p.waitForSelector('#rpg-btn-throw-ball:enabled, #rpg-battle-actions [data-capture-recovery-action]:visible');
        const won=await p.evaluate(()=>window._pokeGameInstance.miniBattleUI.wildPokemon.shared.caught);
        if(won)await p.getByRole('button',{name:'Thu nhận & Tiếp tục hành trình'}).waitFor();
        else await p.waitForFunction(()=>document.querySelector('.rpg-battle-name')?.textContent.includes('4/5') ||
            document.querySelector('#rpg-battle-container')?.textContent.includes('4/5'));
        assert.equal(await p.evaluate(()=>window._pokeGameInstance.miniBattleUI.wildPokemon.shared.throws),1);
        await p.screenshot({path:path.join(dir,'wild-battle.png')});
        if(!won){
            await p.reload();
            await p.waitForSelector('#rpg-btn-run');
            assert.match(await p.locator('[data-move-id="GROWL"]').innerText(),/Còn 2 lượt/);
            assert.equal(await p.evaluate(()=>window._pokeGameInstance.miniBattleUI.wildPokemon.shared.throws),1);
            await compete(browser,base,db,p,party,eco,mon);
            await p.waitForFunction(()=>window._pokeGameInstance.state==='NORMAL');
        }
        assert.equal((await eco.getEconomyDocumentRef(db,uid).get()).data().items.poke_ball,9);
        // Kiểm tra cả đường nhận Pokémon trên giao diện, không chỉ đọc biên nhận API.
        await user.update({position:{map:'ancient_sanctuary',x:6,y:3,facing:'up'}});
        await p.reload();
        await p.waitForSelector('.wild-info');
        await p.locator('#load_layer').waitFor({state:'hidden'});
        await p.keyboard.press('Space');
        await p.click('#rpg-btn-throw-ball');
        const finish=p.getByRole('button',{name:'Thu nhận & Tiếp tục hành trình'});
        await finish.waitFor();
        await p.screenshot({path:path.join(dir,'wild-caught.png')});
        await finish.click();
        await p.waitForFunction(()=>window._pokeGameInstance.state==='NORMAL');
        assert.equal((await party.getPartyDocumentRef(db,uid).get()).data().pokemon.at(-1).speciesId,'150');
        assert.equal((await eco.getEconomyDocumentRef(db,uid).get()).data().items.poke_ball,8);
        console.log('PASS Mewtwo captured via browser');
        console.log('PASS shared capture UI, economy, 4 viewports',won?'caught':'F5 and run');
    }catch(err){
        await p.screenshot({path:path.join(dir,'wild-failure.png')});
        console.error(await p.evaluate(()=>{const g=window._pokeGameInstance;return [g?.state,g?.savedData.map,g?.player?.position,g?.wildVersion,g?.miniBattleUI?.wildPokemon?.shared?.throws,document.body.innerText.slice(-180)]}));
        throw err;
    }
};
async function compete(browser,base,db,main,party,eco,mon){
    const {randomUUID}=require('node:crypto');
    const competitors=[];
    const id=await main.evaluate(()=>window._pokeGameInstance.miniBattleUI.wildPokemon.overworldSpawnInstanceId);
    // Dùng phiên đăng nhập riêng và cùng thư viện Socket.IO như game. Chỉ phiên chính tải toàn bộ đồ họa.
    for(let i=0;i<16;i++){
        const page=await browser.newPage();
        const request=page.request;
        const credentials={username:'qw'+randomUUID().replaceAll('-','').slice(0,10),password:randomUUID().slice(0,14)};
        for(const action of ['register','login']){
            const csrf=await (await request.get(base+'/api/auth/csrf-token')).json();
            const res=await request.post(base+'/api/auth/'+action,{headers:{Origin:base,'X-CSRF-Token':csrf.data.csrfToken},
                data:action==='register'?{...credentials,character:'red'}:credentials});
            assert(res.ok(),action+' '+res.status());
            if(action==='login'){
                const uid=(await res.json()).data.user.id;
                const ref=db.doc('users/'+uid);
                await ref.update({position:{map:'ancient_sanctuary',x:2,y:3,facing:'up'}});
                await ref.collection('gameState').doc('quests').set({done:{main18:1}},{merge:true});
                await party.getPartyDocumentRef(db,uid).set({...party.createInitialPartyData(),revision:1,starterChosen:true,activePokemonId:mon.instanceId,pokemon:[mon],migration:{status:'completed',result:'imported'}});
                await eco.getEconomyDocumentRef(db,uid).set({...eco.createInitialEconomyData(),items:{poke_ball:10}});
                competitors.push({uid,page});
            }
        }
        await page.goto(base+'/js/socket.io.js');
        await page.addScriptTag({url:base+'/js/socket.io.js'});
        await page.evaluate(()=>new Promise((resolve,reject)=>{
            const socket=window.peer=window.io();
            socket.on('connect',()=>resolve(true));
            socket.on('connect_error',()=>reject(Error('connect')));
            setTimeout(()=>reject(Error('peer timeout')),8000);
        }));
    }
    await main.waitForFunction(()=>Object.keys(window._pokeGameInstance.onlinePlayers).length===16);
    const join=page=>page.evaluate(id=>new Promise(resolve=>{
        window.peer.emit('wild:join',{id,facing:'up'},resolve);
        setTimeout(()=>resolve('timeout'),15000);
    }),id);
    const results=await Promise.all(competitors.map(c=>join(c.page)));
    assert.equal(results.filter(s=>s?.key).length,15);
    assert.equal(results.filter(s=>s===null).length,1);
    await main.waitForFunction(id=>window._pokeGameInstance.overworldPokemon.find(s=>s.id===id)?.used===16,id);
    console.log('PASS 17 sessions on same tile, 16 seats');
    const rejected=competitors[results.indexOf(null)];
    await main.click('#rpg-btn-run');
    await main.waitForFunction(()=>window._pokeGameInstance.state==='NORMAL');
    assert.equal(await join(rejected.page),null);
    const winners=await Promise.all(competitors.map(async({page,uid},i)=>{
        if(!results[i])return false;
        const csrf=await (await page.request.get(base+'/api/auth/csrf-token')).json();
        const res=await page.request.post(base+'/api/party/wild/throw',{
            headers:{Origin:base,'X-CSRF-Token':csrf.data.csrfToken,'X-Expected-Uid':uid},
            data:{id,key:results[i].key,turn:0,revision:1,captureId:randomUUID(),hp:1,ballId:'poke_ball'}
        });
        if(!res.ok())assert.equal((await res.json()).code,'CLOSED');
        return res.ok();
    }));
    assert.equal(winners.filter(Boolean).length,1);
    await main.waitForFunction(id=>!window._pokeGameInstance.overworldPokemon.some(s=>s.id===id),id);
    console.log('PASS one winner, no replacement, removed for everyone');
    // Dùng lại các phiên đã đăng nhập. Mỗi nhóm thử thêm một người ngoài giới hạn.
    for(const s of fixtures){
        const group=competitors.slice(0,s.capacity+1);
        const seats=await Promise.all(group.map(async({page,uid})=>{
            await page.evaluate(()=>window.peer.disconnect());
            const user=db.doc('users/'+uid);
            await user.collection('gameState').doc('quests').set({done:{main10:1,main15:1}},{merge:true});
            await user.update({position:{map:s.mapId,x:s.x,y:s.y+1,facing:'up'}});
            return page.evaluate(id=>new Promise((resolve,reject)=>{
                const socket=window.peer=window.io({forceNew:true});
                socket.on('connect',()=>socket.emit('wild:join',{id,facing:'up'},resolve));
                setTimeout(()=>reject(Error('slot test timeout')),15000);
            }),s.id);
        }));
        assert.equal(seats.filter(seat=>seat?.key).length,s.capacity);
        assert.equal(seats.filter(seat=>!seat).length,1);
        await Promise.all(group.map(({page})=>page.evaluate(id=>window.peer.emit('wild:leave',id)&&true,s.id)));
        console.log('PASS socket seats',s.capacity);
    }
}
const fixtures=[];
module.exports.seed=async()=>{
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
    assert.equal(process.env.GCLOUD_PROJECT,'demo-poke-engine');
    const db=require('../../config/firebase').getFirestore();
    const id=require('node:crypto').randomUUID();
    const second=require('node:crypto').randomUUID();
    await db.collection('wildEncounters').doc(second).set({closed:false,spawn:{id:second,mapId:'ancient_sanctuary',x:6,y:2,speciesId:'150',level:1,tier:4,created:Date.now(),until:Date.now()+900000,capacity:16,rates:[10,50,100]}});
    for(const [mapId,x,speciesId,tier,capacity] of [['forest_route',10,'128',1,2],['ancient_forest',2,'143',2,4],['frozen_peak',2,'144',3,8]]){
        const spawn={id:require('node:crypto').randomUUID(),mapId,x,y:2,speciesId,tier,level:tier===1?3:1,
            created:Date.now(),until:Date.now()+120000,capacity};
        fixtures.push(spawn);
        await db.collection('wildEncounters').doc(spawn.id).set({closed:false,spawn});
    }
    await db.collection('wildEncounters').doc(id).set({closed:false,spawn:{id,mapId:'ancient_sanctuary',x:2,y:2,speciesId:'151',level:1,tier:4,created:Date.now(),until:Date.now()+900000,capacity:16,rates:[10,50,100]}});
};
