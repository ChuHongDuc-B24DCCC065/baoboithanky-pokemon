// Giao tiếp với trận chung. Không gửi kết quả bắt hay tự cộng Pokémon ở trình duyệt.
(function(){
    const labels=['Thường','Hiếm','Đặc biệt','Huyền thoại','Cực hiếm'];
    function notify(game,message){game.modalManager?.showToast(message);}
    function stats(p){
        return {hp:p.currentHp,pp:p.moves.map(m=>m.currentPp)};
    }
    function restore(p,s){
        if(!p||!s)return;
        p.currentHp=Math.max(0,Math.min(p.maxHp,s.hp));
        p.moves.forEach((m,i)=>{if(Number.isInteger(s.pp?.[i]))m.currentPp=Math.max(0,Math.min(m.currentPp,s.pp[i]));});
    }
    function start(game,spawn,seat){
        const ui=game.miniBattleUI;
        const species=game.speciesCatalog.find(s=>s.id===spawn.speciesId);
        if(!species || !ui || game.state!=='NORMAL')return false;
        const target=new window.PokePokemonInstance(species,spawn.level);
        target.instanceId='wild_'+spawn.id;
        target.overworldSpawnInstanceId=spawn.id;
        target.overworldSpawnMapId=spawn.mapId;
        target.shared={key:seat.key,throws:seat.throws,tier:spawn.tier,rates:spawn.rates};
        const state=seat.state;
        target.shared.turn=state?.turn||0;
        target.shared.clocks=state?.clocks||{};
        target.shared.effects=state;
        if(state){
            restore(target,state);
            for(const member of ui.partyService.party)restore(member,state.party?.[member.instanceId]);
        }
        target.shared.restoring=!!state;
        if(ui.startBattle(target)===false)return false;
        target.shared.restoring=false;
        if(state){
            ui._statStages=new Map(Object.entries(state.stages||{}));
            ui._participantPokemon=ui.partyService.party.find(p=>p.instanceId===state.lead)||ui._participantPokemon;
            ui.render();
        }
        return true;
    }
    const joinErrors={
        GONE:'Pokémon này đã biến mất hoặc hết thời gian tham gia.',
        POSITION:'Hãy đứng sát, quay về phía Pokémon rồi thử lại.',
        PENDING:'Pokémon đang đồng bộ. Hãy thử lại sau ít giây.',
        BATTLE_BUSY:'Bạn còn trận chưa kết thúc. Mở Luyện tập để kiểm tra.',
        NO_STARTER:'Bạn cần chọn Pokémon khởi đầu trước khi vào trận.',
        IN_BATTLE:'Bạn đang có trận hoang dã khác. Hãy kiểm tra cả tab khác.',
        ALREADY_JOINED:'Bạn đã tham gia trận này.',
        FULL:'Trận này đã hết suất.'
    };
    function join(game,s){
        if(game.wildJoining||!game.socket.connected)return;
        game.wildJoining=true;
        game.socket.emit('wild:join',{id:s.id,facing:game.player.position.facing},(seat,reason)=>{
            game.wildJoining=false;
            if(!seat)return notify(game,joinErrors[reason]||'Máy chủ chưa thể mở trận. Hãy thử lại sau.');
            if(!start(game,s,seat))game.socket.emit('wild:leave',s.id);
        });
    }
    function resume(game){
        clearTimeout(game.wildResumeTimer);
        if(!game.socket.connected||!game.wildVersion)return;
        const retry=()=>{game.wildResumeTimer=setTimeout(()=>resume(game),500);};
        if(!game.miniBattleUI||!game.pokemonPartyService?.isReady||!['NORMAL','BATTLE'].includes(game.state))return retry();
        game.socket.emit('wild:resume',seat=>{
            if(seat?.retry)return retry();
            const current=game.miniBattleUI.wildPokemon;
            if(current?.shared){
                if(!seat||current.overworldSpawnInstanceId!==seat.spawn.id){
                    if(!current.shared.caught)game.miniBattleUI.endBattle('CANCELLED');
                }else Object.assign(current.shared,{key:seat.key,throws:seat.throws});
            }else if(seat && !start(game,seat.spawn,seat))retry();
        });
    }
    function checkpoint(ui){
        const target=ui.wildPokemon;
        if(!target?.shared||target.shared.turn||target.shared.restoring||target.shared.tier<2||!target.currentHp||!ui.game.socket.connected)return;
        const state={...stats(target),lead:ui._participantPokemon?.instanceId,
            party:Object.fromEntries(ui.partyService.party.map(p=>[p.instanceId,stats(p)])),
            stages:Object.fromEntries(ui._statStages)};
        const json=JSON.stringify(state);
        if(target.shared.saved===json)return;
        target.shared.saved=json;
        ui.game.socket.emit('wild:checkpoint',{key:target.shared.key,state});
    }
    async function submit(ui,ballId){
        const target=ui.wildPokemon,shared=target.shared,party=ui.partyService;
        const request=shared.pending||{id:target.overworldSpawnInstanceId,key:shared.key,
            captureId:ui.createOperationToken('wild'),turn:shared.throws,hp:target.currentHp,ballId,revision:party.revision,
            party:Object.fromEntries(party.party.map(m=>[m.instanceId,stats(m)]))};
        shared.pending=request;
        try{
            const csrf=await party._captureRequest('/api/auth/csrf-token');
            const result=await party._captureRequest('/api/party/wild/throw',{method:'POST',
                headers:{'Content-Type':'application/json','X-CSRF-Token':csrf.csrfToken},body:JSON.stringify(request)});
            shared.throws=result.throws;
            shared.caught=result.status==='acquired';
            if(!(await ui.inventoryService.refreshCaptureEconomy(party.userId)).success)throw Error('SYNC');
            if(shared.caught){
                await party.refreshCaptureParty();
                ui.progressService?.markCaught(target.speciesId);
            }
            if(ui.wildPokemon!==target)return;
            shared.pending=null;
            await ui.animateThrow(request.ballId,result,request.captureId);
            if(ui.wildPokemon!==target || ui._battleResolved)return;
            if(result.exhausted){
                notify(ui.game,'Đã hết 5 lượt ném.');
                return ui.endBattle('RUN');
            }
            ui.render();
            ui.showCaptureResult(result,ui._activeBattleId,ui._activeBattleToken,request.captureId);
        }catch(error){
            if(ui.wildPokemon!==target)return;
            if(error.status===409){
                shared.pending=null;
                if(error.code==='CLOSED')return ui.endBattle('CANCELLED');
                ui.isProcessing=false;
                ui.syncActionButtons();
                ui.logMessage('Kiểm tra số bóng và chỗ trống trong đội hình.');
                return;
            }
            // Giữ mã cũ khi mất phản hồi để không trừ thêm bóng.
            ui.logMessage('Chưa xác nhận được lượt ném. Đang thử lại…');
            setTimeout(()=>{if(ui.wildPokemon===target && shared.pending===request)submit(ui,ballId);},3000);
        }
    }
    function hint(game){
        const p=game.player?.position;
        const root=document.querySelector('.rpg-sidebar');
        if(!root||!p)return;
        let box=root.querySelector('.wild-info');
        const s=game.state==='NORMAL' && game.overworldPokemon?.find(m=>Math.abs(m.x-p.x)+Math.abs(m.y-p.y)===1);
        if(!s){box?.remove();return;}
        if(!box){
            box=document.createElement('div');
            box.className='wild-info';
            root.prepend(box);
        }
        const seconds=Math.max(0,Math.ceil((s.until-Date.now()-game.wildClockOffset)/1000));
        const name=game.speciesCatalog.find(m=>m.id===s.speciesId)?.name;
        const remaining=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
        const text=name+' · Lv.'+s.level+'\n'+labels[s.tier]+' · '+s.used+'/'+s.capacity+' suất · '+remaining;
        if(box.textContent!==text)box.textContent=text;
    }
    function turn(ui,kind,moveId,operationId){
        const target=ui.wildPokemon,lead=ui._participantPokemon,s=target.shared;
        const input={key:s.key,lead:lead.instanceId,turn:s.turn||0,kind,moveId,operationId};
        ui.isProcessing=true;
        ui.syncActionButtons();
        let done=false;
        const timeout=setTimeout(()=>{
            if(done||ui.wildPokemon!==target)return;
            done=true;
            ui.isProcessing=false;
            ui.syncActionButtons();
            ui.logMessage("Chưa nhận được kết quả. Thử lại để đồng bộ lượt.");
        },8000);
        ui.game.socket.emit("wild:turn",input,state=>{
            if(done||ui.wildPokemon!==target||ui._battleResolved)return;
            clearTimeout(timeout);
            done=true;
            if(!state||state.error){
                ui.isProcessing=false;
                ui.syncActionButtons();
                ui.logMessage("Chưa thể dùng chiêu này. Hãy chọn đánh thường.");
                return;
            }
            s.turn=state.turn;
            s.clocks=state.clocks;
            s.effects=state;
            for(const p of [...ui.partyService.party,target]){
                const hp=p===target?state.hp:state.party[p.instanceId]?.hp;
                if(Number.isInteger(hp)&&hp<p.currentHp)p.takeDamage(p.currentHp-hp);
                else if(Number.isInteger(hp))p.currentHp=hp;
            }
            ui.render();
            ui.logMessage(state.events.map(e=>(e.i?"Đối thủ":"Bạn")+(e.skipped?" mất lượt":e.missed?" đánh trượt":
                e.damage!=null?" gây "+e.damage+" sát thương"+(e.critical?" chí mạng":""):" dùng "+(ui.getMoveData(e.id)?.name||e.id))).join(" · "));
            const sprites=ui.containerEl?.querySelectorAll(".rpg-battle-sprite");
            if(!window.matchMedia("(prefers-reduced-motion: reduce)").matches)state.events.forEach((e,i)=>{
                if(e.skipped)return;
                sprites?.[1-e.i]?.animate([{translate:"0"},{translate:(e.i?12:-12)+"px"},{translate:"0"}],{duration:140,delay:i*150});
                if(e.damage)sprites?.[e.i]?.animate([{filter:"brightness(3)"},{opacity:0.6},{opacity:1}],{duration:140,delay:70+i*150});
            });
            if(!target.currentHp)return ui.finishWithResult("WIN",target.name+" đã bị hạ!");
            if(!lead.currentHp)return ui.handlePlayerFaint(lead,lead.name+" đã hết HP.");
            ui.scheduleTurnUnlock(ui._activeBattleId,350);
        });
    }
    window.WildBattle={join,resume,checkpoint,submit,labels,hint,turn};
})();
