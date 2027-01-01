window.loadWorldEditor=async function(api){
    const root=document.getElementById('world-editor');
    if(root.dirty)return;
    root.textContent='Đang tải bản đồ…';
    let state;
    try{state=await api('maps')}catch(e){
        root.textContent=e.message==='PERMISSION_DENIED'?'Tài khoản thiếu quyền Bản đồ · Xem (maps.view).':e.message;
        return;
    }
    root.innerHTML=`
    <div class="admin-tools">
      <select aria-label="Bản đồ" id="world-id"></select>
      <select aria-label="Công cụ" id="world-tool">
        <option value="inspect">Quan sát</option><option value="1">Chặn</option><option value="2">Mở đường</option>
        <option value="npc">Đặt NPC</option><option value="spawn">Điểm vào</option><option value="portal">Cổng</option>
      </select>
      <label>Ô <input type="range" min="10" max="48" value="20"></label>
      <label><input type="checkbox" checked> Lưới</label>
      <button data-action="undo">Hoàn tác</button><button data-action="redo">Làm lại</button>
      <button data-action="refresh">Làm mới</button>
    </div>
    <div class="map-workspace">
      <div class="map-scroll"><div class="map-grid"></div></div>
      <div class="map-props">
        <strong id="world-coords"></strong>
        <small>Đỏ · chặn　Ｎ · NPC　↗ · cổng　◆ · điểm vào　● · người chơi　✦ · Pokémon</small>
        <label>Tên vùng<input id="world-name"></label>
        <label>Ảnh nền PNG<input type="file" accept="image/png" data-layer="background"></label>
        <label>Lớp phủ PNG<input type="file" accept="image/png" data-layer="overlay"></label>
        <small>${state.localUploads?'Ảnh mới lưu trên máy này. Giữ nguyên tên tệp khi đưa vào Git.':'Chọn đúng tệp PNG đã triển khai từ public/img/maps trong Git.'}</small>
        <label>NPC<select id="world-npc"></select></label>
        <label>Tên NPC<input id="world-actor-name" maxlength="64"></label>
        <label>Hội thoại<textarea id="world-lines" rows="3"></textarea></label>
        <small id="world-gate"></small>
        <details><summary>Nhiệm vụ của NPC</summary><div id="world-jobs"></div></details>
        <details id="world-wild" open><summary>Pokémon hoang dã</summary>
          <label>Loài trong vùng<select id="world-species"></select></label>
          <label>Độ hiếm<select id="world-tier"></select></label>
          <small id="world-wild-note"></small>
          <label><input id="world-custom" type="checkbox"> Đặt cấp riêng cho loài</label>
          <div class="wild-range">
            <label>Cấp từ<input id="world-low" type="number" min="1" max="30" required></label>
            <label>Đến cấp<input id="world-high" type="number" min="1" max="30" required></label>
          </div>
          <small>Nhập hai cấp bằng nhau để cố định cấp. Giới hạn 1–30.</small>
          <label>Chuyển tới<select id="world-region"></select></label>
          <button data-action="relocate">Chuyển loài</button>
          <div class="wild-range">
            <label>Cấp thấp nhất vùng<input id="world-min" type="number" min="1" max="30"></label>
            <label>Cấp cao nhất vùng<input id="world-max" type="number" min="1" max="30"></label>
          </div>
          <label>Số Pokémon tối đa<input id="world-limit" type="number" min="3" max="10"></label>
        </details>
        <label>Điểm vào<select id="world-spawn"></select></label>
        <label>Cổng<select id="world-portal"></select></label>
        <label>Đích<select id="world-target"></select></label>
        <label>Đến điểm<select id="world-dest"></select></label>
        <div class="admin-tools"><button data-action="addPortal">+ Cổng</button><button data-action="addNpc">+ NPC</button></div>
        <label>ID bản đồ mới<input id="world-new" placeholder="vd. lake_north"></label>
        <button data-action="clone">Tạo từ vùng này</button>
        <details><summary>Ảnh, điểm vào, NPC, cổng và Pokémon</summary>
        <textarea rows="14" aria-label="Thuộc tính bản đồ" id="world-json"></textarea>
        <button data-action="apply">Áp dụng thuộc tính</button></details>
      </div>
    </div>
    <div class="admin-tools">
      <button data-action="draft">Lưu nháp</button><button data-action="validate">Kiểm tra</button>
      <button data-action="publish">Xuất bản</button><select id="world-history" aria-label="Lịch sử"></select>
      <button data-action="restore">Khôi phục</button>
    </div><p role="status"></p>`;
    const $=s=>root.querySelector(s),field=id=>$('#world-'+id);
    const grid=$('.map-grid'),status=$('[role=status]'),select=field('id'),tool=field('tool');
    const maps=new Map(state.maps.map(m=>[m.id,m])),dirty=new Set(),undo=[],redo=[];
    if(state.draft?.expectedRevision===state.revision){
        for(const m of JSON.parse(state.draft.json)){maps.set(m.id,m);dirty.add(m.id)}
    }
    const options=(el,entries,selected=el.value)=>{
        el.replaceChildren(...entries.map(([key,label])=>new Option(label,key)));
        if(entries.some(([id])=>id===selected))el.value=selected;
    };
    options(field('history'),state.history.map(h=>[String(h.id),'v'+h.id+' · '+h.maps.join(', ')]));
    const current=()=>maps.get(select.value);
    const npc=()=>current().actors.npcs.find(n=>n.id===field('npc').value);
    const portal=()=>current().entry.transitions.find(t=>t.id===field('portal').value);
    const layer=()=>current().data.layers.find(l=>l.name==='collision').data;
    function remember(){
        undo.push(structuredClone(current()));
        if(undo.length>60)undo.shift();
        redo.length=0;
        dirty.add(select.value);
        root.dirty=true;
    }
    const tiers=['Thường','Hiếm','Đặc biệt','Huyền thoại','Cực hiếm'];
    const starters=['001','004','007'];
    const gated=id=>state.wildGates.includes(id);
    const rangeFor=(wild,code)=>wild.levels?.[code] ||
        (wild.species[code]>=2 ? {min:1,max:1} : wild);
    function renderWild(m){
        const wild=m.wild;
        options(field('species'),Object.entries(wild.species).map(([code,tier])=>{
            const {min,max}=rangeFor(wild,code);
            return [code,'#'+code+' '+state.wildNames[code]+' · '+tiers[tier]+' · Lv.'+min+(min===max?'':'–'+max)];
        }));
        const code=field('species').value,tier=wild.species[code];
        const lastCommon=tier===0&&Object.values(wild.species).filter(t=>t===0).length===1;
        options(field('tier'),tiers.map((label,i)=>[String(i),label]),String(tier));
        for(const option of field('tier').options)
            option.disabled=(Number(option.value)>=2&&!gated(m.id))||(lastCommon&&option.value!=='0');
        const range=rangeFor(wild,code);
        field('custom').checked=!!wild.levels?.[code];
        field('low').value=range.min;
        field('high').value=range.max;
        field('low').disabled=field('high').disabled=!field('custom').checked;
        field('wild-note').textContent=lastCommon?'Vùng cần ít nhất một loài Thường.':
            !gated(m.id)?'Vùng tự do chỉ có Thường và Hiếm.':'Từ Đặc biệt trở lên, cấp mặc định là 1.';
        options(field('region'),[...maps].filter(([key,v])=>key!==m.id&&v.wild&&(tier<2||gated(key)))
            .map(([key,v])=>[key,v.entry.displayName]));
        field('region').disabled=$('[data-action=relocate]').disabled=starters.includes(code)||lastCommon||!field('region').value;
        if(starters.includes(code))field('wild-note').textContent+=' Pokémon khởi đầu phải ở làng đầu tiên.';
    }
    field('species').onchange=()=>renderWild(current());
    field('tier').onchange=()=>{
        remember();
        current().wild.species[field('species').value]=Number(field('tier').value);
        render();
    };
    field('custom').onchange=()=>{
        const wild=current().wild,code=field('species').value;
        remember();
        if(field('custom').checked){
            const {min,max}=rangeFor(wild,code);
            (wild.levels??={})[code]={min,max};
        }else delete wild.levels[code];
        render();
    };
    for(const id of ['low','high'])field(id).onchange=()=>{
        const input=field(id),range=current().wild.levels[field('species').value];
        const key=id==='low'?'min':'max';
        if(!input.reportValidity()){input.value=range[key];return}
        remember();
        range[key]=input.valueAsNumber;
        if(range.min>range.max)range[key==='min'?'max':'min']=range[key];
        render();
    };
    function render(id){
        options(select,[...maps].map(([k,m])=>[k,m.entry.displayName]),id);
        const m=current(),entry=m.entry,{width:w,height:h}=m.data;
        field('name').value=entry.displayName;
        options(field('npc'),m.actors.npcs.map(n=>[n.id,n.name]));
        field('lines').value=npc()?.dialogue.join('\n')||'';
        field('actor-name').value=npc()?.name||'';
        const gate=state.gates[m.id];
        field('gate').textContent=gate?'Mở sau '+gate[0]+' · cấp '+gate[1]:'Vùng tự do';
        field('jobs').replaceChildren(...state.quests.filter(q=>q.map===m.id&&q.npc===npc()?.id).map(q=>{
            const row=document.createElement('p');
            row.textContent=q.id+' · '+q.title;
            return row;
        }));
        field('wild').hidden=!m.wild;
        if(m.wild){
            for(const k of ['min','max','limit'])field(k).value=m.wild[k];
            renderWild(m);
        }
        options(field('spawn'),Object.keys(entry.spawnPoints).map(k=>[k,k]));
        options(field('portal'),entry.transitions.map(t=>[t.id,t.id]));
        options(field('target'),[...maps].map(([k,v])=>[k,v.entry.displayName]),portal()?.target.mapId);
        options(field('dest'),Object.keys(maps.get(field('target').value).entry.spawnPoints).map(k=>[k,k]),portal()?.target.spawnId);
        field('json').value=JSON.stringify({entry,actors:m.actors,wild:m.wild},null,2);
        grid.style.gridTemplateColumns='repeat('+w+',var(--cell))';
        grid.style.backgroundImage='url("'+entry.assets.overlay+'"),url("'+entry.assets.background+'")';
        const cells=Array.from({length:w*h},(_,i)=>{
            const cell=document.createElement('i');
            cell.dataset.i=i;
            cell.classList.toggle('blocked',layer()[i]<2);
            return cell;
        });
        const mark=(p,s)=>{const cell=cells[p.y*w+p.x];if(cell)cell.textContent=s};
        Object.values(entry.spawnPoints).forEach(p=>mark(p,'◆'));
        entry.transitions.forEach(t=>mark(t.tile,'↗'));
        m.actors.npcs.forEach(n=>mark(n.position,'Ｎ'));
        state.players.filter(p=>p.mapId===m.id).forEach(p=>mark(p,'●'));
        state.live.filter(p=>p.mapId===m.id).forEach(p=>mark(p,'✦'));
        grid.replaceChildren(...cells);
        status.textContent='v'+state.revision+' · '+dirty.size+' vùng trong nháp'+(state.pending?' · Đang chờ xuất bản':'')+(state.error?' · '+state.error:'');
    }
    select.onchange=()=>render(select.value);
    for(const input of root.querySelectorAll('[data-layer]'))input.onchange=async()=>{
        const m=current(),file=input.files[0];
        if(!file)return;
        try{
            const image=await createImageBitmap(file);
            const valid=image.width===m.data.width*16&&image.height===m.data.height*16;
            image.close();
            if(!valid||file.size>2097152)throw Error('Cần PNG '+m.data.width*16+' × '+m.data.height*16+' px, tối đa 2 MB');
            const result=await api('maps/image',file);
            if(m!==current())throw Error('Vùng đã đổi, hãy chọn lại ảnh');
            remember();m.entry.assets[input.dataset.layer]=result.url;render();
            status.textContent+=' · public'+result.url;
        }catch(e){status.textContent=e.message==='IMAGE_NOT_DEPLOYED'
            ?'Ảnh chưa có trong bản triển khai. Thêm PNG vào public/img/maps trên Git, triển khai lại rồi chọn đúng tệp này.'
            :e.message}
        finally{input.value=''}
    };
    for(const k of ['npc','portal'])field(k).onchange=()=>render(select.value);
    field('name').onchange=()=>{remember();current().entry.displayName=field('name').value;render()};
    field('lines').onchange=()=>{if(npc()){remember();npc().dialogue=field('lines').value.split('\n');render()}};
    field('actor-name').onchange=()=>{if(npc()){remember();npc().name=field('actor-name').value;render()}};
    for(const key of ['min','max','limit'])field(key).onchange=()=>{
        if(!field(key).checkValidity()||!field(key).value)return field(key).reportValidity();
        remember();current().wild[key]=field(key).valueAsNumber;render();
    };
    field('target').onchange=()=>{
        if(!portal())return;
        remember();
        const mapId=field('target').value;
        portal().target={mapId,spawnId:'default'};
        render();
    };
    field('dest').onchange=()=>{if(portal()){remember();portal().target.spawnId=field('dest').value;render()}};
    $('input[type=range]').oninput=e=>grid.style.setProperty('--cell',e.target.value+'px');
    $('input[type=checkbox]').onchange=e=>grid.classList.toggle('preview',!e.target.checked);
    // Một nét kéo chỉ tạo một mốc hoàn tác, lấy tọa độ từ chỉ số ô nên zoom không làm lệch vị trí.
    let paint=false;
    function draw(e){
        if(!e.target.matches('i'))return;
        const i=Number(e.target.dataset.i),w=current().data.width,p={x:i%w,y:Math.floor(i/w)};
        field('coords').textContent='X '+p.x+' · Y '+p.y;
        if(!paint)return;
        if(['1','2'].includes(tool.value)){
            layer()[i]=Number(tool.value);
            e.target.classList.toggle('blocked',tool.value==='1');
        }else{
            if(tool.value==='npc'&&npc())npc().position=p;
            if(tool.value==='spawn')Object.assign(current().entry.spawnPoints[field('spawn').value],p);
            if(tool.value==='portal'&&portal())portal().tile=p;
            paint=false;render();
        }
    }
    tool.onchange=()=>{grid.style.touchAction=tool.value==='inspect'?'auto':'none'};
    tool.onchange();
    grid.onpointerdown=e=>{
        if(tool.value!=='inspect'){
            if(e.target.hasPointerCapture(e.pointerId))e.target.releasePointerCapture(e.pointerId);
            remember();paint=true;
        }
        draw(e);
    };
    grid.onpointerover=e=>{if(!e.buttons)paint=false;draw(e)};
    grid.onpointerup=()=>{if(paint){paint=false;render()}};
    root.onclick=async e=>{
        const action=e.target.dataset.action;
        if(!action)return;
        try{
            const m=current();
            if(action==='relocate'){
                const code=field('species').value,target=maps.get(field('region').value);
                const tier=m.wild.species[code];
                if(starters.includes(code)||tier>=2&&!gated(target.id))
                    throw Error('Loài này không thể chuyển đến vùng đó');
                if(tier===0&&Object.values(m.wild.species).filter(v=>v===0).length===1)
                    throw Error('Cần giữ ít nhất một loài thường');
                // Chuyển cả hai vùng trong một lần lưu và một thao tác hoàn tác.
                remember();
                undo.at(-1).paired=structuredClone(target);
                target.wild.species[code]=tier;
                if(m.wild.levels?.[code]){
                    (target.wild.levels??={})[code]=m.wild.levels[code];
                    delete m.wild.levels[code];
                }
                delete m.wild.species[code];
                dirty.add(target.id);return render();
            }
            if(action==='refresh'){
                if(root.dirty&&!await window.adminConfirm('Bỏ chỉnh sửa chưa lưu?'))return;
                root.dirty=false;return window.loadWorldEditor(api);
            }
            if(action==='undo'||action==='redo'){
                const [from,to]=action==='undo'?[undo,redo]:[redo,undo];
                if(!from.length)return;
                const previous=from.pop();
                const saved=structuredClone(maps.get(previous.id));
                if(previous.paired){
                    saved.paired=structuredClone(maps.get(previous.paired.id));
                    maps.set(previous.paired.id,previous.paired);
                    delete previous.paired;
                }
                to.push(saved);
                maps.set(previous.id,previous);dirty.add(previous.id);root.dirty=true;return render(previous.id);
            }
            if(action==='clone'){
                const id=field('new').value.trim();
                if(!/^[a-z][a-z0-9_]{1,40}$/.test(id)||maps.has(id))throw Error('ID mới không hợp lệ');
                const copy=structuredClone(m);
                copy.id=copy.actors.mapId=id;
                Object.assign(copy.entry,{displayName:id,data:'/res/live/'+id+'.json',npcs:'/res/npcs/live-'+id+'.json'});
                copy.wild=null;
                maps.set(id,copy);dirty.add(id);root.dirty=true;return render(id);
            }
            if(action==='addPortal'||action==='addNpc'){
                remember();
                const id='new_'+Date.now();
                if(action==='addPortal')m.entry.transitions.push({id,tile:{x:0,y:0},target:{mapId:m.id,spawnId:'default'}});
                else m.actors.npcs.push({id,name:'Người dân',position:{x:0,y:0},facing:'down',sprite:'leaf',collision:true,dialogue:['Xin chào!']});
                render();field(action==='addNpc'?'npc':'portal').value=id;render();
                tool.value=action==='addNpc'?'npc':'portal';tool.onchange();return;
            }
            if(action==='apply'){
                const next=JSON.parse(field('json').value);
                if(!next.entry?.assets||!Array.isArray(next.actors?.npcs)||!Array.isArray(next.entry.transitions)||
                    !Object.values(next.entry.assets).every(x=>/^\/img\/maps\/[\w-]+\.png$/.test(x)))throw Error('Kiểm tra lại cấu trúc và ảnh');
                remember();Object.assign(m,{entry:next.entry,actors:next.actors,wild:next.wild});return render();
            }
            if(['publish','restore'].includes(action)&&!await window.adminConfirm('Áp dụng thay đổi sau 30 giây?'))return;
            const result=await api('maps',{action,maps:[...(dirty.size?dirty:[m.id])].map(id=>maps.get(id)),
                expectedRevision:state.revision,draftRevision:state.draft?.draftRevision||0,version:Number(field('history').value)});
            if(action==='draft'){state.draft=result;root.dirty=false}
            if(result.at){root.dirty=false;state.pending=result.at}
            status.textContent=result.at?'Đã lên lịch · '+new Date(result.at).toLocaleTimeString():result.valid?'Bản đồ hợp lệ':'Đã lưu nháp';
        }catch(err){status.textContent='Không thể áp dụng · '+err.message}
    };
    render([...dirty][0]||state.maps[0].id);
};
