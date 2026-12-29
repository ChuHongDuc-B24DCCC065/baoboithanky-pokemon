"use strict";
window.renderTraining=function(game,close) {
    const root=document.createElement("div");
    root.className="rpg-modal-container";
    root.id="training";
    root.innerHTML=`<style>
        #training{width:min(640px,96vw);max-height:92dvh}
        #training .rpg-modal-body{display:grid;gap:12px;overflow:auto}
        #training .field{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
        #training .unit{background:#123348;border-bottom:4px solid #267469;padding:8px;text-align:center;overflow-wrap:anywhere}
        #training .unit img{display:block;width:100%;height:clamp(50px,14vh,110px);object-fit:contain;image-rendering:pixelated}
        #training .board{display:grid;grid-template-columns:repeat(9,1fr);width:min(100%,48vh,430px);margin:auto;border:3px solid #101e2e}
        #training .board>div{display:grid;place-items:center;aspect-ratio:1;min-width:0;position:relative;
          background:linear-gradient(135deg,#ffffff0b,#0001),var(--ground);box-shadow:inset 0 0 0 1px #0001}
        #training .board>div:nth-child(3n){background-color:color-mix(in srgb,var(--ground),black 8%)}
        #training .board>div.rock{background:#233447;box-shadow:inset 2px 3px #465466,inset -3px -5px #132334}
        #training .board img{position:absolute;width:100%;height:100%;object-fit:contain;image-rendering:pixelated}
        #training .board .champion{outline:2px solid #ffd859;outline-offset:-2px}
        #training .board .hero{outline:2px solid #70ffcf;outline-offset:-2px;z-index:1;image-rendering:pixelated}
        #training .board .hero span{display:block;filter:drop-shadow(0 2px 1px #0008)}
        #training .pad{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
        #training select{background:#102539;color:#fff;padding:8px;margin:8px 0;max-width:100%}
        #training summary{cursor:pointer;color:#7fffe1;font-weight:600}
        #training .actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:6px}
        #training button.mail-action{white-space:normal;min-height:42px;margin:0;overflow-wrap:anywhere}
        #training button:disabled{opacity:.55}
        #training input{width:5em;font:inherit;color:#172534;background:#fff;padding:6px}
        #training progress{width:100%;accent-color:#52e9b3}
        #training footer{overflow-wrap:anywhere;white-space:normal}
    </style><header class="rpg-modal-header"><strong>⚔ Sân luyện</strong><button class="rpg-modal-close-btn" aria-label="Đóng">✕</button></header>
    <div class="rpg-modal-body"></div><footer class="rpg-modal-footer" role="status"></footer>`;
    root.querySelector("button").onclick=close;
    const body=root.querySelector(".rpg-modal-body"),note=root.querySelector("footer");
    let busy=false,run,clock,options,offset=0;
    function add(parent,tag,text,css="") {
        const el=document.createElement(tag);
        el.className=css;
        el.textContent=text;
        parent.append(el);
        return el;
    }
    function button(parent,label,fn,reason) {
        const b=add(parent,"button",label+(reason?" · "+reason:""),"mail-action");
        b.disabled=!!reason;
        b.onclick=fn;
        return b;
    }
    async function request(op="state",args) {
        if(busy)return;
        busy=true;
        body.inert=true;
        note.textContent="Đang đồng bộ…";
        try {
            const data=await window.gameApi(game,"/api/battle/"+op,args);
            run=data.run;
            offset=data.now-Date.now();
            if(data.dungeons)options=data.dungeons;
            if(run?.mode==="dungeon"&&!run.closed && ["start","state","resume"].includes(op))
                game.socket?.emit("dungeon:attach",run.runId);
            if(run?.reward||run?.closed) {
                const before=new Map(game.pokemonPartyService.party.map(p=>[p.instanceId,p.level]));
                await Promise.all([game.pokemonPartyService.refreshCaptureParty(),
                    game.inventoryService.refreshCaptureEconomy(game.savedData.userId),game.quests.sync()]);
                for(const p of game.pokemonPartyService.party)window.PokeGrowthFX?.level(before.get(p.instanceId),p.level,p);
            }
            if(run?.closed) {
                const fresh=await window.gameApi(game,"/api/battle/state");
                options=fresh.dungeons;
                render({...fresh,run});
            } else render(data);
        } catch(e) {
            note.textContent=({NO_TEAM:"Hãy chọn Pokémon còn HP.",PARTY_CHANGED:"Đội đã thay đổi. Hãy rời lượt cũ.",
                MOVE_UNAVAILABLE:"Chiêu không dùng được trong lượt này.",STALE_BATTLE:"Phiên đã thay đổi."})[e.message]||"Chưa xác nhận được thao tác.";
            button(note,"Đồng bộ lại",()=>request());
        } finally {busy=false;body.inert=false;}
    }
    function send(kind,args={}) {
        return request(["leave","resume"].includes(kind)?kind:"action",{actionId:crypto.randomUUID(),kind,
            runId:run.runId,expectedRevision:run.revision,...args});
    }
    function chooseDungeon(data) {
        const zone=add(body,"details","");
        add(zone,"summary","Bí cảnh cá nhân · "+Math.max(0,5-data.progress.freeUsed)+" lượt miễn phí");
        const select=add(zone,"select","");
        for(const map of options)add(select,"option",map.name).value=map.id;
        const choices=add(zone,"div","","actions");
        function show(){
            choices.replaceChildren();
            const map=options[select.selectedIndex];
            for(const [difficulty,d] of map.levels.entries()){
                const useTicket=data.progress.freeUsed>=5;
                const cost=useTicket?"1 vé":"1 lượt";
                const reason=!map.done?"Cần "+map.quest:!d.open?"Cần đủ cấp và hạ Boss trước":
                    useTicket&&!data.items.dungeon_ticket?"Hết vé":"";
                button(choices,`${d.name} · Lv.${d.level} · ${d.minutes} phút · ${cost}`,()=>{
                    choices.replaceChildren();
                    add(choices,"p",`Hạ ${d.normal} quái và ${d.elite} tinh anh để tìm Boss. Trừ ${cost} khi vào.`);
                    button(choices,"Xác nhận vào",()=>request("start",{actionId:crypto.randomUUID(),mode:"dungeon",
                        difficulty,dungeonId:map.id,useTicket}));
                    button(choices,"Quay lại",show);
                },reason);
            }
        }
        select.onchange=show;
        show();
    }
    function bag(data) {
        const list=add(body,"details","");
        add(list,"summary","Túi bí cảnh");
        const controls=add(list,"div","","actions");
        for(const [itemId,count] of Object.entries(data.items)){
            if(itemId==="dungeon_ticket")continue;
            for(const p of run.team) {
                const targetId=p.instanceId;
                const name=window.PokeItemCatalog.getItem(itemId).name+" ×"+count+" · "+p.name;
                if(itemId==="ether"){
                    for(const moveId of Object.keys(run.clocks[targetId]||{}))
                        button(controls,name+" · "+moveId,()=>send("item",{itemId,targetId,moveId}));
                }else if((p.currentHp===0)===itemId.includes("revive"))
                    button(controls,name,()=>send("item",{itemId,targetId}));
            }
        }
    }
    function dungeon(data) {
        const time=add(body,"strong","");
        const now=()=>Date.now()+offset;
        const label=()=>time.textContent=run.name+" · "+Math.max(0,Math.ceil((run.expiresAt-now())/1000))+"s · "+
            run.kills.normal+"/"+run.goal.normal+" thường · "+run.kills.elite+"/"+run.goal.elite+" tinh anh";
        label();
        const earned=run.total?.gold||0;
        const pct=earned<1500?100:earned<2250?50:earned<2700?25:earned<3000?10:0;
        add(body,"small",`Vàng lượt này ${earned}/3.000 · ${pct}% vàng · EXP và vật phẩm giữ nguyên`);
        bag(data);
        if(!run.enemy) {
            const grid=add(body,"div","");
            grid.className="board";
            const color=["#843627","#485d82","#85662d","#235535","#594880"][run.id];
            grid.style.setProperty("--ground",color);
            const skin=game.savedData.character || "red";
            let previous;
            const paint=()=>{
                const ready=run.slots.map(s=>s.ready<=now()).join();
                if(previous===ready)return;
                previous=ready;
                grid.replaceChildren();
                for(let pos=0;pos<63;pos++){
                    const wall=pos<9||pos>=54||pos%9===0||pos%9===8||run.walls.includes(pos);
                    const slot=run.slots.find(s=>s.pos===pos && s.ready<=now());
                    const cell=add(grid,"div","",wall?"rock":"");
                    if(pos===run.position){
                        cell.className="hero";
                        add(cell,"span","",skin+" "+skin+"_down");
                    }else if(slot){
                        const sprite=add(cell,"img","");
                        sprite.src="/res/pokemon/sprites/animated/"+slot.speciesId+".gif";
                        sprite.alt=slot.rank==="boss"?"Boss":slot.rank==="elite"?"Tinh anh":"Quái";
                        if(slot.rank!=="normal")cell.className="champion";
                    }
                }
            };
            paint();
            add(body,"small","◆ Bạn · Viền vàng là tinh anh hoặc Boss · Dùng phím mũi tên để di chuyển.");
            const pad=add(body,"div","","pad");
            const controls={};
            for(const [delta,arrow] of [[-9,"↑"],[-1,"←"],[1,"→"],[9,"↓"]]){
                const n=run.position+delta;
                const disabled=n<9||n>=54||n%9===0||n%9===8||run.walls.includes(n);
                controls[delta]=button(pad,arrow,()=>send("move",{delta}));
                controls[delta].disabled=disabled;
            }
            const engage=button(body,"Giao chiến",()=>send("engage"));
            const update=()=>{
                const enemy=run.slots.find(s=>s.pos===run.position && s.ready<=now());
                engage.disabled=!enemy;
                const name=game.speciesCatalog.find(p=>p.id===enemy?.speciesId)?.name;
                engage.textContent=enemy?"Giao chiến · "+name:"Đến ô có quái để giao chiến";
            };
            root.onkeydown=e=>{
                const delta={ArrowUp:-9,ArrowDown:9,ArrowLeft:-1,ArrowRight:1}[e.key];
                if(!delta||!root.isConnected)return;
                e.preventDefault();
                controls[delta].click();
            };
            root.tabIndex=-1;
            root.focus({preventScroll:true});
            update();
            clock=setInterval(()=>{paint();update();tick();},1000);
        } else clock=setInterval(tick,1000);
        function tick(){
            if(!root.isConnected)return clearInterval(clock);
            label();
            if(now()>=run.expiresAt&&!busy)send("resume");
        }
        button(body,"Rời bí cảnh",()=>send("leave"));
    }
    function render(data) {
        clearInterval(clock);
        root.onkeydown=null;
        root.querySelector("strong").textContent=run&&!run.closed?(run.mode==="dungeon"?"Bí cảnh":"Sân luyện"):"Sân luyện & bí cảnh";
        body.replaceChildren();
        note.textContent="Đóng cửa sổ để tạm rời. Mở lại để tiếp tục.";
        if(!run||run.closed) {
            if(run?.closed && run.total)add(body,"p",`Tổng thưởng · ${run.total.pokemon} EXP Pokémon · ${run.total.character} EXP nhân vật · ${run.total.gold} vàng`);
            if(data.refunded)add(body,"p","Không thể khôi phục phiên. Đã hoàn lượt hoặc gửi vé qua thư.");
            chooseDungeon(data);
            const wave=data.progress.waves+1;
            add(body,"strong",run?.closed==="lost"?"Đội đã bị hạ. EXP đã nhận được giữ lại.":"4 đối thủ thường · 1 tinh anh");
            add(body,"div",`Đợt ${wave} · ${data.rates[0]}% EXP · ${data.rates[1]}% vàng`);
            const label=add(body,"label","Cấp đối thủ ");
            const level=add(label,"input","");
            Object.assign(level,{type:"number",min:1,max:data.level||1,value:1,required:true});
            button(body,"Bắt đầu luyện tập",()=>{
                if(level.reportValidity())request("start",{mode:"training",trainingLevel:level.valueAsNumber,actionId:crypto.randomUUID()});
            });
            note.textContent="Nhận EXP từng trận. Hạ tinh anh để nhận vàng và hồi đầy đội.";
            return;
        }
        const solo=run.mode==="dungeon";
        if(solo) {
            dungeon(data);
            if(run.reward)add(body,"div",`+${run.reward.pokemon} EXP Pokémon · +${run.reward.character} EXP nhân vật · +${run.reward.gold} vàng`);
            if(run.reward?.items){
                for(const [id,n] of Object.entries(run.reward.items))
                    add(body,"div",window.PokeItemCatalog.getItem(id).name+" ×"+n+(run.reward.mailed?" · Đã gửi qua thư":""));
            }
            if(!run.enemy)return;
            if(run.wiped){note.textContent="Đội đã bị hạ. Mở túi để hồi sinh một lần.";return;}
        }
        const lead=run.team[run.lead];
        const field=add(body,"div","","field");
        for (const p of [lead,run.enemy]) {
            const unit=add(field,"div",p.name+" · Lv."+p.level,"unit");
            const img=add(unit,"img","");
            img.src=p.sprite;
            const hp=add(unit,"progress","");
            hp.max=p.maxHp;
            hp.value=p.currentHp;
            const status=window.BattleRules.statusLabel(p);
            add(unit,"div",p.currentHp+"/"+p.maxHp+" HP"+(status?" · "+status:""));
        }
        add(body,"strong",solo?"Lượt "+(run.turn+1):run.cleared?"Hoàn thành đợt":`Đối thủ ${run.index}/5 · Lượt ${run.turn+1}`);
        if(run.reward)add(body,"div",`+${run.reward.pokemon} EXP Pokémon · +${run.reward.character} EXP nhân vật · +${run.reward.gold} vàng`);
        const actions=add(body,"div","","actions");
        if(run.cleared)button(actions,"Đợt tiếp theo",()=>send("nextWave"));
        else {
            button(actions,"Đánh thường",()=>send("basic"));
            for(const {moveId} of lead.moves) {
                const skill=run.skills.find(s=>s.id===moveId);
                const cd=run.clocks[lead.instanceId]?.[moveId];
                button(actions,skill.name+(cd||skill.reason?"":" · Hồi "+skill.turns+" lượt"),()=>send("skill",{moveId}),skill.reason||(cd?"Còn "+cd+" lượt":""));
            }
            for(const p of run.team)if(p!==lead&&p.currentHp>0)
                button(actions,"Đổi sang "+p.name,()=>send("switch",{targetId:p.instanceId}));
        }
        if(!solo)button(actions,"Rời sân",()=>send("leave"));
        const messages=run.events.map(e=>(e.i?"Đối thủ":"Bạn")+(e.skipped?" mất lượt":e.missed?" đánh trượt":e.guarded?" bị chặn":
            e.damage!=null?" gây "+e.damage+" sát thương"+(e.critical?" chí mạng":""):" dùng "+(game.moveCatalog.moves.find(m=>m.id===e.id)?.name||e.id)));
        if(messages.length)note.textContent=messages.join(" · ");
    }
    request();
    return root;
};
