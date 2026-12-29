// Chỉ trình diễn giao dịch đã ghi thành công. Bỏ qua hoặc tải lại không gửi thêm yêu cầu.
window.PokeGrowthFX={
    level(from,to,mon){
        if(!(to>from))return;
        let stack=document.querySelector('.growth-level');
        if(!stack){
            stack=document.createElement('div');
            stack.className='growth-level';
            stack.setAttribute('role','status');
            document.body.append(stack);
        }
        const el=document.createElement('div');
        el.textContent='✦ '+(mon?.name||'LÊN CẤP')+'   '+from+' → '+to;
        if(mon){
            const old=mon.constructor.calculateStats(mon.baseStats,from,mon.legendary);
            el.textContent+=' · HP +'+(mon.maxHp-old.maxHp)+' · ATK +'+(mon.stats.attack-old.stats.attack);
        }
        stack.append(el);
        if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
            el.animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}],220);
        setTimeout(()=>{el.remove();if(!stack.children.length)stack.remove();},1500);
    },
    evolve(species,receipt,mon){
        const pair=[receipt.fromSpeciesId,receipt.speciesId].map(id=>species.find(s=>s.id===id));
        if(pair.some(s=>!s))return;
        const el=document.createElement('dialog');
        el.className='growth-scene';
        const title=document.createElement('h2'),stage=document.createElement('div'),skip=document.createElement('button');
        title.textContent=pair[0].name+' đang tiến hóa…';
        stage.className='growth-orbit';
        for(const s of pair){
            const img=new Image();
            img.alt=s.name;
            img.src=s.assets?.front||'/res/pokemon/sprites/animated/'+s.id+'.gif';
            stage.append(img);
        }
        skip.textContent='Bỏ qua';
        skip.className='rpg-btn-primary';
        skip.onclick=()=>el.close();
        el.append(title,stage,skip);
        document.body.append(el);
        el.showModal();
        const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
        const reveal=setTimeout(()=>{
            title.textContent='✦ '+pair[1].name+' đã tiến hóa!';
            if(mon){
                const stats=document.createElement('p');
                stats.textContent='Lv.'+mon.level+' · HP '+mon.maxHp+' · ATK '+mon.stats.attack+' · DEF '+mon.stats.defense;
                el.insertBefore(stats,skip);
            }
            skip.textContent='Tiếp tục';
        },reduced?0:4600);
        const end=setTimeout(()=>el.close(),reduced?1500:6000);
        el.onclose=()=>{clearTimeout(reveal);clearTimeout(end);el.remove();};
    }
};
