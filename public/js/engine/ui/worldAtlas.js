(function () {
    const layout = [
        ["test","forest_route","village_pine","forest_path"],
        ["crystal_cave","wind_valley","cave_entrance","lake_route"],
        ["ancient_forest","sun_city","coral_beach","emerald_island"],
        ["mist_mountain","frozen_peak","sunset_city","ancient_sanctuary"]
    ];
    // Mỗi map là một đỉnh, mỗi cổng là một cạnh có chi phí bằng 1. BFS tìm đường ít lần chuyển map nhất, không tính số ô phải đi trong từng map.
    function route(maps, from, to, locked) {
        // Map lưu đường đi đến từng khu vực theo thứ tự phát hiện. Khi duyệt, các khu vực mới được thêm ở cuối, giống hàng đợi.
        const paths = new Map([[from, [from]]]);
        for (const [id,path] of paths) {
            if (id === to) return path;
            for (const {target} of maps[id].transitions) {
                // Bỏ qua khu vực khóa và khu vực đã thăm trong lần tìm đường này để không lặp vô hạn giữa hai cổng đối ứng.
                if (!paths.has(target.mapId) && !locked.includes(target.mapId))
                    paths.set(target.mapId, path.concat(target.mapId));
            }
        }
        return [];
    }
    class WorldAtlas {
        constructor(game) {
            this.game = game;
            // Đánh dấu đã ghé theo tài khoản trên trình duyệt. Dữ liệu này chỉ để hiển thị, quyền mở map do server quyết định.
            this.key = 'atlas.visited.' + game.savedData.userId;
            this.visited = new Set();
            try { this.visited = new Set(JSON.parse(localStorage.getItem(this.key) || '[]')); } catch {}
            this.root = document.createElement('details');
            this.root.className = 'world-mini';
            this.root.open = true;
            this.root.ontoggle=()=>{ if (this.root.open) this.refresh(); };
            this.root.innerHTML = '<summary>Bản đồ nhỏ</summary><div class="mini-terrain"></div><small>● Bạn　◆ NPC　▣ Cổng</small>';
            document.getElementById('modern-hud-root').append(this.root);
            this.terrain = this.root.querySelector('div');
            this.refresh();
        }
        get locks() { return this.game.lockedMaps || []; }
        refresh() {
            const g=this.game, id=g.savedData.map, map=g.worldRegistry?.maps[id];
            if (!map || !g.player || !g.mapLoaded) return;
            this.visited.add(id);
            try { localStorage.setItem(this.key,JSON.stringify([...this.visited])); } catch {}
            const {width,height}=g.mapData;
            const area=this.terrain;
            area.replaceChildren();
            area.style.aspectRatio=width+'/'+height;
            area.style.backgroundImage='url('+map.assets.background+')';
            this.root.querySelector('summary').textContent=map.displayName;
            // Cộng nửa ô để đánh dấu vào tâm ô rồi đổi sang phần trăm theo kích thước map. Dấu vẫn đúng chỗ khi thay đổi kích thước minimap.
            const mark=(pos,text,color,title)=>{
                const dot=document.createElement('span');
                dot.textContent=text;
                dot.title=title;
                Object.assign(dot.style,{left:((pos.x+.5)*100/width)+'%',top:((pos.y+.5)*100/height)+'%',color});
                area.append(dot);
                return dot;
            };
            // Phần tử 0 là map hiện tại. Phần tử 1 là map cần tới tiếp theo, nên chỉ làm nổi cổng dẫn tới map đó.
            const next=this.destination && route(g.worldRegistry.maps,id,this.destination,this.locks)[1];
            for(const t of map.transitions) {
                const active=t.target.mapId===next;
                mark(t.tile,active?'➤':'▣',active?'#ffe063':'#6cdfff',t.displayName);
            }
            for(const npc of g.npcs || []) mark(npc.position,npc.$el.dataset.quest||'◆','#ffbc46',npc.name);
            this.dot=mark(g.player.position,'●','white','Bạn');
        }
        move(x,y) {
            if (!this.dot || !this.root.open) return;
            this.dot.style.left=((x+.5)*100/this.game.mapData.width)+'%';
            this.dot.style.top=((y+.5)*100/this.game.mapData.height)+'%';
        }
        render(parent) {
            const g=this.game, maps=g.worldRegistry.maps, here=g.savedData.map;
            const panel=document.createElement('section');
            panel.innerHTML='<div class="atlas-grid"><svg viewBox="0 0 400 400" preserveAspectRatio="none"></svg></div><p aria-live="polite"></p>';
            const grid=panel.firstChild, svg=grid.firstChild, info=panel.lastChild;
            const travel=document.createElement('button');
            travel.type='button';
            travel.className='rpg-btn-primary';
            travel.hidden=true;
            panel.append(travel);
            const ids=layout.flat();
            for(const id of Object.keys(maps))if(!ids.includes(id))ids.push(id);
            svg.setAttribute('viewBox','0 0 400 '+100*Math.ceil(ids.length/4));
            const point=i=>[50+100*(i%4),50+100*Math.floor(i/4)];
            ids.forEach((id,i)=>{
                const m=maps[id];
                if (!m) return;
                for(const t of m.transitions) {
                    const j=ids.indexOf(t.target.mapId);
                    // Mỗi cặp map có hai cổng ngược chiều nhưng sơ đồ chỉ cần vẽ một đường nối. Chỉ vẽ từ chỉ số nhỏ sang lớn.
                    if(j<=i)continue;
                    const line=document.createElementNS(svg.namespaceURI,'polyline');
                    const via = i===4 && j===6 ? '50,96 250,96' : i===5 && j===7 ? '150,200 350,200' : '';
                    line.setAttribute('points',[point(i),via,point(j)].join(' '));
                    line.setAttribute('fill','none');
                    svg.append(line);
                }
                const button=document.createElement('button');
                const locked=this.locks.includes(id);
                button.type='button';
                const objective = [...Object.values(g.quests?.data?.active||{}),...(g.quests?.data?.daily||[])]
                    .some(q=>q.map===id && q.progress<q.goal && (q.kind!=='daily'||q.type==='visit'));
                button.textContent=(locked?'🔒 ':here===id?'● ':this.visited.has(id)?'✓ ':'')+m.displayName+(objective?' ◆':'');
                button.setAttribute('aria-current',String(here===id));
                button.onclick=()=>{
                    const path=route(maps,here,id,this.locks);
                    info.textContent=path.length ? path.map(k=>maps[k].displayName).join(' → ') : 'Cần mở khóa cốt truyện.';
                    const gate=g.quests?.data?.requirements?.[id];
                    if(locked&&gate)info.textContent='Nhiệm vụ chính '+gate.id.slice(-2)+(gate.completed?' ✓':' chưa xong')+
                        ' · Cấp nhân vật '+gate.level+'/'+gate.min;
                    this.destination=path.length?id:null;
                    travel.hidden=locked || id===here || !path.length || !m.spawnPoints?.default;
                    travel.textContent='Dịch chuyển đến '+m.displayName;
                    travel.onclick=async()=>{
                        if(travel.hidden || g.modalManager.activeModal!=='map')return;
                        g.modalManager.closeActiveModal();
                        if(await g.transitionMap(null,id))this.destination=null;
                        else g.modalManager.showToast('Không thể dịch chuyển. Hãy kiểm tra kết nối và điều kiện mở bản đồ.');
                    };
                    this.refresh();
                };
                grid.append(button);
            });
            info.textContent='Chọn điểm đến để xem đường đi hoặc dịch chuyển. ✓ Đã ghé thăm';
            parent.prepend(panel);
        }
    }
    window.WorldAtlas=WorldAtlas;
})();
