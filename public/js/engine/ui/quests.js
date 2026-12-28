(function(){
    const labels={talk:'Trò chuyện',visit:'Ghé thăm',win:'Thắng trận',capture:'Bắt quái',buy:'Mua vật phẩm',
        use:'Dùng vật phẩm',evolve:'Tiến hóa',level:'Đạt cấp',collect:'Sưu tầm',deliver:'Giao vật phẩm'};
    function describe(game,q){
        let text=labels[q.type];
        if(q.speciesId)text+=' #'+q.speciesId+' · '+game.worldRegistry.maps[q.map].displayName;
        if(['collect','deliver'].includes(q.type))text+=' · '+(window.PokeItemCatalog.getItem(q.item)?.name||q.item);
        if(['talk','visit','deliver'].includes(q.type))text+=' · '+game.worldRegistry.maps[q.map].displayName;
        return text+' '+(q.progress||0)+'/'+q.goal;
    }
    function button(parent,label,click){
        const btn=document.createElement('button');
        btn.className='mail-action';
        btn.textContent=label;
        btn.onclick=click;
        parent.append(btn);
    }
    class QuestJournal{
        constructor(game){
            this.game=game;
            this.tracker=document.createElement('aside');
            this.tracker.className='quest-tracker';
            document.getElementById('modern-hud-root').append(this.tracker);
            game.modalManager.registerModal('quests',{render:close=>this.render(close)});
            document.addEventListener('keydown',e=>{
                if(e.code==='KeyJ'&&!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&
                    !e.target.closest('input,textarea,select,[contenteditable]')&&
                    (game.state==='NORMAL'||game.modalManager.activeModal==='quests'))game.modalManager.openModal('quests');
            });
            game.inventoryService.onChange(()=>this.schedule());
            this.schedule();
        }
        // Gộp các thông báo liên tiếp từ túi và đội thành một lần đồng bộ sau 250 ms kể từ thay đổi cuối.
        schedule(){
            clearTimeout(this.timer);
            this.timer=setTimeout(()=>this.sync(),250);
        }
        sync(body={}){
            clearTimeout(this.timer);
            // Xếp yêu cầu thành chuỗi Promise. Phản hồi tải nhật ký cũ phải xử lý xong trước khi áp dụng kết quả nhận hoặc ghim nhiệm vụ.
            this.pending=(this.pending||Promise.resolve()).then(()=>this.update(body));
            return this.pending;
        }
        async update(body){
            try{
                const data=await window.gameApi(this.game,'/api/quests',body);
                this.game.applyServerCharacter(data.character);
                this.data=data;
                clearTimeout(this.rollover);
                // Lấy đầu ngày Việt Nam do server trả về rồi cộng 24 giờ. Đồng hồ máy chỉ dùng để hẹn tải lại, server mới quyết định đổi ngày.
                const midnight=Date.parse(data.day+'T00:00:00+07:00')+86400000;
                this.rollover=setTimeout(()=>this.sync(),Math.max(60000,midnight-Date.now()+1000));
                this.game.lockedMaps=data.locked;
                this.mark();
                if(this.panel?.isConnected)this.draw();
            }catch(e){
                console.warn('Quest update failed',e.message);
                if(this.status)this.status.textContent='Không thể cập nhật nhiệm vụ. Mở lại nhật ký để thử lại.';
            }
        }
        mark(){
            const g=this.game,d=this.data;
            if(!g.worldRegistry||!d)return;
            this.tracker.replaceChildren();
            for(const id of d.pins){
                const q=d.active[id]||d.daily.find(x=>x.id===id);
                if(!q)continue;
                const row=document.createElement('p');
                row.textContent=q.title+' · '+describe(g,q);
                this.tracker.append(row);
            }
            for(const npc of g.npcs||[]){
                const quest=Object.values(d.active).find(q=>q.npc===npc.id && q.map===g.savedData.map);
                const available=d.available.some(q=>q.npc===npc.id && q.map===g.savedData.map);
                npc.$el.dataset.quest=quest?(quest.progress===quest.goal?'✓':'?'):available?'!':'';
            }
            g.atlas.refresh();
        }
        async talk(npc){
            const jobs=Object.values(this.data?.active||{}).filter(q=>q.map===this.game.savedData.map&&q.npc===npc.id&&q.progress<q.goal);
            // Khi trò chuyện chỉ cần mã NPC. Khi giao đồ, gửi thêm mã nhiệm vụ để server biết phải kiểm tra và trừ món nào.
            const send=quest=>this.game.socket.emit('quest:npc',{npc:npc.id,quest},async result=>{
                if(!result.ok){this.tracker.textContent='Chưa thể giao vật phẩm. Hãy kiểm tra túi đồ.';return}
                if(quest)await this.game.inventoryService.refreshCaptureEconomy(this.game.savedData.userId);
                this.schedule();
            });
            if(jobs.some(q=>q.type==='talk'))send(null);
            const delivery=jobs.find(q=>q.type==='deliver');
            if(delivery && await window.gameDialog(describe(this.game,delivery)+'?', 'Giao vật phẩm', 'Giao đồ'))send(delivery.id);
        }
        render(close){
            const el=document.createElement('div');
            el.className='rpg-modal-container';
            el.innerHTML='<header class="rpg-modal-header"><strong>Nhật ký nhiệm vụ · J</strong><button class="rpg-modal-close-btn">✕</button></header><div class="rpg-modal-body"></div><footer class="rpg-modal-footer">Đang tải…</footer>';
            el.querySelector('button').onclick=close;
            this.panel=el.querySelector('div');
            this.status=el.querySelector('footer');
            this.speaker=this.focusNpc;
            this.focusNpc=null;
            this.tab=this.speaker?'speaker':'active';
            if(this.data&&(!this.data.character||this.data.character.source==='pending')){
                button(el.querySelector('header'),'Nhập cấp cũ',async()=>{
                    try{
                        const old=JSON.parse(localStorage.getItem(this.game.getCharacterProgressStorageKey()));
                        if(!old)throw new Error();
                        if(!await window.gameDialog('Dùng cấp '+old.level+' và '+old.exp+' EXP từ thiết bị này? Chỉ nhập một lần.',
                            'Xác nhận bản lưu','Nhập cấp'))return;
                        const result=await window.gameApi(this.game,'/api/quests/character',{level:old.level,exp:old.exp});
                        this.game.applyServerCharacter(result);
                        await this.sync();
                        this.status.textContent='Đã đồng bộ cấp '+result.level+' từ máy chủ.';
                    }catch(e){this.status.textContent='Chưa nhập được. Kiểm tra bản lưu trên thiết bị cũ.'}
                });
            }
            this.sync();
            return el;
        }
        draw(){
            const d=this.data,area=this.panel;
            area.replaceChildren();
            const tabs={active:'Đang làm',main:'Cốt truyện',npc:'NPC',side:'Nhiệm vụ phụ',daily:'Hằng ngày',done:'Hoàn tất'};
            if(this.speaker)tabs.speaker=this.speaker.name;
            for(const [key,title] of Object.entries(tabs))button(area,(this.tab===key?'● ':'')+title,()=>{this.tab=key;this.draw()});
            let entries=this.tab==='daily'?d.daily:this.tab==='active'?Object.values(d.active):
                d.available.filter(q=>q.kind===this.tab);
            if(this.tab==='speaker')entries=[...Object.values(d.active),...d.available]
                .filter(q=>q.npc===this.speaker.id&&q.map===this.speaker.map);
            if(this.tab==='npc'||this.tab==='side'){
                const filter=document.createElement('select');
                filter.setAttribute('aria-label','Lọc bản đồ');
                filter.add(new Option('Tất cả bản đồ',''));
                for(const [id,map] of Object.entries(this.game.worldRegistry.maps))filter.add(new Option(map.displayName,id));
                filter.value=this.mapFilter||'';
                filter.onchange=()=>{this.mapFilter=filter.value;this.draw()};
                area.append(filter);
                if(filter.value)entries=entries.filter(q=>q.map===filter.value);
            }
            if(this.tab==='done'){
                for(const id of Object.keys(d.done)){
                    const row=document.createElement('p');
                    row.textContent='✓ '+(d.titles?.[id]||id)+' · v'+d.done[id];area.append(row);
                }
            }else if(!entries.length)area.append(' Chưa có nhiệm vụ trong mục này.');
            for(const q of entries){
                const card=document.createElement('article');
                card.className='rpg-map-info-card';
                card.dataset.questId=q.id;
                const title=document.createElement('strong'),desc=document.createElement('p');
                title.textContent=q.title+' · v'+q.version;
                desc.textContent=describe(this.game,q)+' · '+q.reward.gold+' vàng '+Object.entries(q.reward.items).map(([id,n])=>n+' × '+(window.PokeItemCatalog.getItem(id)?.name||id)).join(', ');
                card.append(title,desc);
                if(q.giver){
                    const note=document.createElement('p');
                    note.textContent=(q.chapter?'Chương '+q.chapter+' · ':q.chainId?'Bước '+q.order+'/8 · ':'')+
                        q.giver+' · '+q.hint+' · '+((q.progress===q.goal?q.outro:q.intro)||'');
                    card.append(note);
                }
                const action=async type=>{
                    if(type==='accept'&&this.tab!=='speaker')this.tab='active';
                    // Gửi cả phiên bản nhiệm vụ, phiên bản nhật ký và ngày để server phát hiện thao tác từ giao diện đã cũ.
                    await this.sync({type,id:q.id,revision:d.revision,day:d.day,version:q.version});
                };
                if(q.sent)card.append('Đã gửi thư');
                else if(q.progress===undefined)button(card,'Nhận nhiệm vụ',()=>action('accept'));
                else{
                    if(q.progress===q.goal)button(card,'Gửi quà vào thư',()=>action('claim'));
                    button(card,d.pins.includes(q.id)?'Bỏ ghim':'Ghim',()=>action('pin'));
                    if(['visit','talk','deliver'].includes(q.type))button(card,'Chỉ đường',()=>{
                        this.game.atlas.destination=q.map;
                        this.game.atlas.refresh();
                        this.game.modalManager.closeActiveModal();
                    });
                }
                area.append(card);
            }
            this.status.textContent='Đổi nhiệm vụ lúc 00:00 giờ Việt Nam · '+d.day+' · Tối đa '+d.pinLimit+' ghim';
        }
    }
    window.QuestJournal=QuestJournal;
})();
