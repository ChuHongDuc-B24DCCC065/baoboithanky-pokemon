const assert=require('node:assert/strict');
const {getFirestore}=require('../../config/firebase');
const service=require('../../services/questService');
const world=require('../../services/worldRegistryService');
const character=require('../../services/characterProgressService');
const eco=require('../../services/economyService');

module.exports=async(browser,base,register)=>{
    const {page:p}=await register(browser,base);
    const uid=await p.evaluate(()=>window._pokeGameInstance.savedData.userId);
    const db=getFirestore(),doc=db.doc('users/'+uid+'/gameState/quests');
    const defs=Object.values((await service.catalog(db).get()).get('quests'));
    assert.equal(defs.length,338);
    const inventory=eco.getEconomyDocumentRef(db,uid);
    const {maps}=require('../../../public/res/pokemon/wildShared.json');
    const initial=(await inventory.get()).data();
    assert.equal(initial.balance,0);
    assert.deepEqual(initial.items,{});
    assert.equal((await character.ref(db,uid).get()).get('level'),1);
    const ledger={wins:0,extra:0,income:0,oldIncome:0,spent:0,ballDrops:0,bought:0,throws:0};
    let level=1,region='test';
    const party=require('../../services/pokemonPartyService');
    const team=party.getPartyDocumentRef(db,uid);
    const {randomUUID}=require('node:crypto');
    const {Capture}=require('../../services/wildCaptureService');
    const Encounters=require('../../services/wildEncounterService');
    const species=require('../../../public/res/pokemon/species.json');
    const PI=require('../../../public/js/engine/pokemon/pokemonInstance');
    const starter=new PI(species[0],5).toJSON();
    await team.set({...party.createInitialPartyData(),revision:1,starterChosen:true,activePokemonId:starter.instanceId,
        pokemon:[starter],migration:{status:'completed',result:'imported'}});
    await party.getPartySnapshot(uid,db);
    async function capture(){
        const id=randomUUID(),speciesId=Object.keys(maps[region].species).find(k=>maps[region].species[k]===0);
        const spawn={id,mapId:region,speciesId,level,tier:0,capacity:1,until:Date.now()+60000,x:1,y:1};
        const encounters=new Encounters({world:{live:new Map([[id,spawn]])},publish(){}},async()=>true);
        const seat=await encounters.join({userId:uid,mapId:region,position:{x:0,y:1},emit(){}},{id,facing:'right'});
        // Dùng bộ sinh số ngẫu nhiên thật của Capture. Giả định mục tiêu thường đã yếu còn khoảng 10% HP.
        const c=new Capture(encounters,db,species);
        const hp=Math.max(1,Math.round(new PI(species.find(m=>m.id===speciesId),level).maxHp/10));
        const revision=(await team.get()).get('revision');
        for(let turn=0;;turn++){
            assert(turn<100,'Vượt giới hạn an toàn của bài thử');
            await stock('poke_ball',1);
            const result=await c.submit(uid,{id,key:seat.key,captureId:randomUUID(),ballId:'poke_ball',hp,turn,revision});
            ledger.throws++;
            if(result.status==='acquired')break;
            assert.equal(result.status,'missed');
        }
        await team.update({pokemon:[starter],revision:revision+2});
    }
    const operation=(route,body)=>p.evaluate(({route,body})=>window.gameApi(window._pokeGameInstance,
        '/api/economy/'+route,{operationId:crypto.randomUUID(),...body}),{route,body});
    async function win(extra=false){
        // Fixture hành trình thay cho lượt kết liễu. flows.cjs chơi trận thật qua Socket.IO.
        const battleToken=randomUUID();
        await team.collection('operations').doc('wildGrowth:'+battleToken).create({wildLevel:level});
        const {battleReward:r}=await operation('battle-reward',{battleToken,wildLevel:level});
        ledger.wins++;
        if(extra)ledger.extra++;
        ledger.income+=r.gold;
        // Tái tính theo công thức cũ trên đúng cấp và số ngẫu nhiên của từng trận.
        const roll=r.gold-Math.min(level,11)*10-Math.max(0,11-level);
        assert(roll>=0&&roll<=level*5);
        ledger.oldIncome+=level*10+roll+Math.max(0,11-level);
        if(level<=11)assert.equal(ledger.income,ledger.oldIncome);
        if(r.itemId==='poke_ball')ledger.ballDrops++;
    }
    async function stock(itemId,n,force=false){
        const state=(await inventory.get()).data();
        const quantity=n-(force?0:state.items[itemId]||0);
        if(quantity<=0)return;
        const cost=quantity*require('../../../public/js/engine/ui/itemCatalog').ITEMS[itemId].shop.buyPrice;
        // Nếu thiếu tiền, tính riêng số trận cần đánh thêm tại vùng hiện tại.
        const before=ledger.income;
        for(let i=0;state.balance+ledger.income-before<cost;i++){
            assert(i<200,'Không đủ vàng');
            await win(true);
        }
        await operation('buy-item',{itemId,quantity});
        ledger.spent+=cost;
        if(itemId==='poke_ball')ledger.bought+=quantity;
    }
    await p.evaluate(async()=>{
        const g=window._pokeGameInstance;
        g.modalManager.openModal('quests');
        await g.quests.pending;
    });
    const sync=()=>p.evaluate(async()=>{
        const j=window._pokeGameInstance.quests;
        await j.sync();
        return j.data;
    });
    async function click(q,accept){
        await p.evaluate(async({id,tab,label})=>{
            const j=window._pokeGameInstance.quests;
            await j.pending;
            const button=(el,name)=>Array.from(el.querySelectorAll('button')).find(b=>b.textContent.replace(/^● /,'')===name);
            button(j.panel,tab).click();
            const card=j.panel.querySelector('[data-quest-id="'+id+'"]');
            if(!card||!button(card,label))throw Error(id+' '+label+' '+j.status.textContent);
            button(card,label).click();
            await j.pending;
            const current=j.data.active[id];
            if(label==='Nhận nhiệm vụ'?!current:current||j.data.daily.some(x=>x.id===id&&!x.sent))throw Error(id+' '+j.status.textContent);
        },{id:q.id,tab:accept?{main:'Cốt truyện',npc:'NPC',side:'Nhiệm vụ phụ'}[q.kind]:
            q.kind==='daily'?'Hằng ngày':'Đang làm',label:accept?'Nhận nhiệm vụ':'Gửi quà vào thư'});
    }
    const seen=new Set(),events={};
    let gold=0,balls=0;
    async function complete(group){
        // Mô phỏng đầu vào ở biên dịch vụ. Một sự kiện có thể đáp ứng nhiều mục tiêu đang mở.
        const counts={};
        for(const q of group){
            assert(!seen.has(q.id),q.id);
            seen.add(q.id);
            if(q.type==='visit')await service.visit(uid,q.map);
            else if(['talk','deliver'].includes(q.type)){
                const npc=world.npcDataFor(q.map).npcs.find(x=>x.id===q.npc);
                await service.interact({userId:uid,mapId:q.map,position:{x:npc.position.x+1,y:npc.position.y}},npc.id,
                    q.type==='deliver'?q.id:undefined);
            }else if(q.type!=='collect')counts[q.type]=Math.max(counts[q.type]||0,q.goal-q.progress);
            gold+=q.reward.gold;
            balls+=q.reward.items.poke_ball||0;
        }
        for(const [type,n] of Object.entries(counts))if(n){
            if(type==='win')for(let i=0;i<n;i++)await win();
            else if(type==='buy')await stock('potion_standard',n,true);
            else if(type==='use'){
                await stock('potion_standard',n);
                for(let i=0;i<n;i++)await operation('use-item',{itemId:'potion_standard'});
            }else{
                assert.equal(type,'capture');
                await stock('poke_ball',n);
                for(let i=0;i<n;i++){
                    await capture();
                }
            }
            events[type]=(events[type]||0)+n;
        }
        const state=await sync();
        for(const q of group){
            const actual=state.active[q.id]||state.daily.find(x=>x.id===q.id);
            assert.equal(actual.progress,q.goal,q.id);
            await click(q,false);
        }
    }
    async function check(){
        await p.evaluate(()=>window.gameApi(window._pokeGameInstance,'/api/mailbox/claim-all',{}));
        const data=(await inventory.get()).data();
        assert.equal(data.balance,gold+ledger.income-ledger.spent);
        assert.equal(data.items.poke_ball||0,balls+ledger.bought+ledger.ballDrops-ledger.throws);
        console.log('PASS',seen.size,gold,balls,events,JSON.stringify(ledger),data.balance,'oldBalance',gold+ledger.oldIncome-ledger.spent);
    }
    try{
        // Tách lịch hằng ngày để không phát thưởng ngoài 338 mẫu cần đo.
        await sync();
        await doc.update({daily:[{...defs.find(q=>q.kind==='daily'),sent:true,start:0,progress:0}]});
        for(const map of new Set(defs.filter(q=>q.kind==='main').sort((a,b)=>a.id.localeCompare(b.id)).map(q=>q.map))){
            while((await sync()).locked.includes(map)){
                assert(ledger.extra<300,'Cổng không mở '+map);
                await win(true);
            }
            region=map;
            level=Math.floor((maps[map].min+maps[map].max)/2);
            if(map==='test'){
                const first=(await sync()).available.find(q=>q.id==='story01');
                await click(first,true);
                await complete([(await sync()).active.story01]);
                await check();
                assert.equal((await inventory.get()).get('items.potion_standard'),2);
            }
            await stock('potion_standard',2);
            for(let step=0;step<8;step++){
                const group=(await sync()).available.filter(q=>q.map===map&&!(step===0&&q.id==='story02'));
                assert(group.length,map+' '+step);
                if(group.some(q=>q.type==='collect'||q.type==='deliver'))await stock('potion_standard',Math.max(...group.map(q=>q.type==='collect'?q.goal:1)));
                for(const q of group)await click(q,true);
                const state=await sync();
                await complete(group.map(q=>state.active[q.id]));
            }
            await check();
        }
        console.log('PASS 16 maps',ledger);
        const daily=defs.filter(q=>q.kind==='daily').sort((a,b)=>a.id.localeCompare(b.id));
        for(let i=0;i<50;i+=5){
            const day=service.dayKey(Date.now());
            await doc.collection('counts').doc(day).set({});
            const group=daily.slice(i,i+5).map(q=>({...q,start:0,progress:0}));
            await doc.update({daily:group});
            await complete(group);
            await check();
        }
        assert.equal(seen.size,338);
        assert.equal((await db.collection('users/'+uid+'/mailReceipts').get()).size,338);
    }catch(e){
        await p.screenshot({path:require('node:path').join(require('node:os').tmpdir(),'journey-error.png')});
        throw e;
    }
};
