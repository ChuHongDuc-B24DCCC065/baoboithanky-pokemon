const assert=require('node:assert/strict');
module.exports=async(browser,base)=>{
    const page=await browser.newPage();
    await page.goto(base+'/login');
    await page.addScriptTag({url:base+'/js/engine/pokemon/evolutionRules.js'});
    const {rules,caps}=await page.evaluate(()=>({
        rules:PokeEvolutionRules.list(),
        caps:Array.from({length:151},(_,i)=>PokeEvolutionRules.cap(String(i+1).padStart(3,'0')))
    }));
    assert.equal(rules.length,72);
    assert.equal(new Set(rules.map(r=>r.toSpeciesId)).size,72);
    const ids=new Set(Object.values(require('../../../public/res/pokemon/wildShared.json').maps).flatMap(m=>Object.keys(m.species)));
    for(const r of rules){
        assert(ids.has(r.fromSpeciesId)&&!ids.has(r.toSpeciesId));
        assert.equal(r.minimumLevel,r.quantity*30);
        ids.add(r.toSpeciesId);
    }
    assert.equal(ids.size,151);
    assert.equal(caps.filter(v=>v===50).length,20);
    assert.equal(caps[149],100);
    await page.addScriptTag({url:base+'/js/engine/pokemon/pokemonInstance.js'});
    const stats=await page.evaluate(species=>{
        let checks=0;
        for(const s of species)for(let l=1;l<=100;l++){
            const p=new PokePokemonInstance(s,l),cap=p.levelCap();
            p.gainExp(1000000);
            if(p.level!==Math.max(l,cap)||p.exp!==0)throw Error(s.id+' '+l);
            checks++;
        }
        const p=new PokePokemonInstance(species[0],19);
        p.gainRareCandyLevel();p.gainRareCandyLevel();
        if(p.level!==20)throw Error('Rare Candy');
        p.level=29;p.exp=PokePokemonInstance.threshold(29)-350;
        if(p.gainExp(20000).expGained!==350||p.gainExp(1).expGained)throw Error('Overflow');
        return checks;
    },require('../../../public/res/pokemon/species.json').slice(0,151));
    assert.equal(stats,15100);
    console.log('PASS 15100 level boundaries, Rare Candy and overflow');
    console.log('PASS 151 species, 72 branches, 20 independent, legendary cap');
    const {page:p}=await require('./flows.cjs').register(browser,base);
    const uid=await p.evaluate(()=>window._pokeGameInstance.savedData.userId);
    const db=require('../../config/firebase').getFirestore();
    const party=require('../../services/pokemonPartyService');
    const eco=require('../../services/economyService');
    const species=await require('../../services/pokemonCatalogService').getEffectiveSpecies(db);
    const catalog=require('../../services/pokemonMoveCatalogService').getCatalogData(species);
    const PI=require('../../../public/js/engine/pokemon/pokemonInstance');
    PI.configureMoveCatalog(catalog.moves,catalog.learnsets,PI.MOVE_VERSION_GROUP);
    const mon=new PI(species[3],29);
    mon.exp=PI.threshold(29)-350;
    const ref=party.getPartyDocumentRef(db,uid),wallet=eco.getEconomyDocumentRef(db,uid);
    await ref.set({...party.createInitialPartyData(),pokemon:[mon.toJSON()],starterChosen:true,activePokemonId:mon.instanceId,migration:{status:'completed',result:'imported'}});
    await wallet.set({...eco.createInitialEconomyData(),items:{exp_candy:100,evolution_stone:1,rare_candy:1},migration:{status:'completed',result:'imported'}});
    try{
        await p.reload();
        await p.waitForFunction(()=>window._pokeGameInstance?.pokemonPartyService?.isReady);
        await p.locator('#load_layer').waitFor({state:'hidden'});
        await p.click('[title="Mở Túi đồ"]');
        await p.click('[data-cat="other"]');
        await p.click('[data-item-id="exp_candy"]');
        await p.selectOption('select[aria-label*="Kẹo EXP"]',mon.instanceId);
        await p.fill('[aria-label="Số kẹo EXP"]','100');
        await p.getByRole('button',{name:'Dùng 2 viên',exact:true}).click();
        await p.waitForFunction(()=>window._pokeGameInstance.pokemonPartyService.party[0].level===30);
        assert.equal((await wallet.get()).get('items.exp_candy'),98);
        await p.keyboard.press('Escape');
        await p.click('[title="Mở Pokémon"]');
        await p.click('[data-pokemon-status-index="0"]');
        await p.getByRole('button',{name:/Tiến hóa thành/}).click();
        await p.click('#game-dialog [value="accept"]');
        await p.waitForSelector('.growth-scene[open]');
        for(const [width,height] of [[360,800],[390,844],[768,1024],[1366,768],[1920,1080],[2560,1440]]){
            await p.setViewportSize({width,height});
            assert(await p.locator('.growth-scene').evaluate(el=>el.getBoundingClientRect().width<=innerWidth&&el.scrollWidth<=el.clientWidth+1));
        }
        await p.screenshot({path:require('node:path').join(require('node:os').tmpdir(),'growth-evolution.png')});
        await p.reload();
        await p.waitForFunction(()=>window._pokeGameInstance?.pokemonPartyService?.party[0]?.speciesId==='005');
        assert.equal((await wallet.get()).get('items.evolution_stone'),undefined);
        console.log('PASS bulk EXP candy, evolution animation six sizes, F5 and debit');
    }catch(error){
        await p.screenshot({path:require('node:path').join(require('node:os').tmpdir(),'growth-error.png')});
        throw error;
    }
};
