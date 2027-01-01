window.loadSettings=async function(api){
    const root=document.querySelector('#settings-workspace');
    if(root.dirty)return;
    root.innerHTML=`<div class="admin-tools"><input type="search" aria-label="Tìm thông số" placeholder="Tìm thông số…">
        <select aria-label="Lịch sử cấu hình"></select><button data-act="restore">Khôi phục</button>
        <button class="primary" data-act="publish">Xuất bản</button></div>
        <p role="status"></p><div class="settings-grid"></div>
        <div class="admin-tools"><button data-act="roles">Tài khoản quản trị</button><button data-act="audit">Nhật ký</button></div>
        <div class="system-list"></div>`;
    const $=s=>root.querySelector(s),status=$('[role=status]'),grid=$('.settings-grid'),list=$('.system-list');
    const options=$('select'),allowed=window.adminAccess.permissions;
    const state=await api('settings').catch(e=>{status.textContent=e.message});
    if(!state)return;
    const inputs={};
    for(const [key,[group,label,initial,min,max,scale=1]] of Object.entries(state.fields)){
        const card=document.createElement('label'),heading=document.createElement('strong'),input=document.createElement('input');
        heading.textContent=group;
        if(typeof initial==='number')Object.assign(input,{type:'number',min:min/scale,max:max/scale,step:1/scale});
        else input.maxLength=64;
        input.value=typeof initial==='number'?state.values[key]/scale:state.values[key];
        input.name=key;input.required=true;
        input.oninput=()=>{root.dirty=true;status.textContent='Có thay đổi chưa xuất bản'};
        card.append(heading,label,input,scale===100?'0–100% mỗi loài mỗi lượt · 0 để tắt':typeof initial==='number'?min+' – '+max:'Tối đa 64 ký tự');
        grid.append(card);
        inputs[key]=input;
    }
    $('input[type=search]').oninput=e=>{
        for(const card of grid.children)card.hidden=!card.textContent.toLowerCase().includes(e.target.value.toLowerCase().trim());
    };
    status.textContent='Đang áp dụng v'+state.revision;
    for(const h of state.history)options.add(new Option('v'+h.revision+(h.at?' · '+new Date(h.at).toLocaleString():' · Mặc định'),h.revision));
    for(const b of root.querySelectorAll('button')){
        const action=b.dataset.act;
        b.hidden=!allowed.includes(({roles:'roles.manage',audit:'audit.view'})[action]||'settings.'+action);
    }
    async function page(action,after=''){
        const data=await api(action+'?after='+encodeURIComponent(after));
        list.replaceChildren();
        for(const row of data.admins||data){
            const line=document.createElement('div');
            line.className='admin-tools';
            if(action==='audit'){
                line.textContent=[new Date(row.at).toLocaleString(),row.operation,row.actor,row.target,'v'+row.revision].filter(Boolean).join(' · ');
            }else{
                line.textContent=row.uid+' · '+row.role;
                if(row.role!=='owner'){
                    const role=document.createElement('select'),rules=document.createElement('details');
                    for(const name of ['admin','gm','mapEditor','questDesigner','contentManager','viewer'])role.add(new Option(name,name));
                    role.value=row.role;
                    role.setAttribute('aria-label','Vai trò');
                    const summary=document.createElement('summary');
                    summary.textContent='Quyền riêng';
                    rules.append(summary);
                    const overrides={...row.overrides};
                    const labels={overview:'Tổng quan',players:'Người chơi',pokemon:'Pokémon',items:'Vật phẩm',
                        'reward-codes':'Mã thưởng',mail:'Thư',quests:'Nhiệm vụ',maps:'Bản đồ',settings:'Cài đặt',audit:'Nhật ký'};
                    const verbs={view:'Xem',create:'Tạo',edit:'Sửa',disable:'Vô hiệu hóa',publish:'Xuất bản',restore:'Khôi phục'};
                    const actions={players:['disable'],pokemon:['edit'],items:['edit'],'reward-codes':['create','disable'],
                        mail:['create','edit','disable'],maps:['edit','publish','restore'],quests:['edit','publish','restore'],
                        settings:['publish','restore']};
                    for(const [area,label] of Object.entries(labels)){
                        for(const action of ['view',...(actions[area]||[])]){
                            const key=area+'.'+action,select=document.createElement('select'),field=document.createElement('label');
                            select.add(new Option('Theo vai trò',''));
                            select.add(new Option('Cho phép','true'));
                            select.add(new Option('Từ chối','false'));
                            select.value=String(overrides[key]??'');
                            select.onchange=()=>{
                                if(!select.value)delete overrides[key];
                                else overrides[key]=select.value==='true';
                            };
                            field.append(label+' · '+verbs[action]+' ',select);
                            rules.append(field);
                        }
                    }
                    line.append(role,rules);
                    for(const transfer of [false,true]){
                        const btn=document.createElement('button');
                        btn.textContent=transfer?'Chuyển Owner':'Lưu quyền';
                        btn.onclick=async()=>{
                            if(!await window.adminConfirm(btn.textContent+' cho '+row.uid+'?'))return;
                            try{
                                const body=transfer?{confirm:row.uid}:{role:role.value,overrides};
                                await api('roles/'+encodeURIComponent(row.uid)+(transfer?'/transfer':''),
                                    {...body,expectedRevision:data.revision},transfer?'POST':'PATCH');
                                if(transfer)location.reload();
                                else await page('roles');
                            }catch(e){status.textContent=e.message}
                        };
                        line.append(btn);
                    }
                }
            }
            list.append(line);
        }
        if(!list.children.length)list.textContent='Không có bản ghi.';
        const cursor=action==='audit'?data.at(-1)?.id:data.next;
        if(cursor){
            const more=document.createElement('button');
            more.textContent='Trang tiếp';
            more.onclick=()=>page(action,cursor).catch(e=>status.textContent=e.message);
            list.append(more);
        }
    }
    root.onclick=async e=>{
        const action=e.target.dataset.act;
        if(!action)return;
        try{
            if(action==='roles'||action==='audit')return await page(action);
            const version=Number(options.value);
            const values=action==='restore'?state.history.find(h=>h.revision===version)?.values:{};
            if(!values)throw Error('Chưa có phiên bản để khôi phục');
            if(action==='publish')for(const [key,input] of Object.entries(inputs)){
                if(!input.checkValidity()){input.parentElement.hidden=false;input.reportValidity();return}
                values[key]=input.type==='number'?Math.round(input.valueAsNumber*(state.fields[key][5]||1)):input.value.trim();
            }
            const changes=Object.keys(values).filter(k=>values[k]!==state.values[k]);
            if(!changes.length)throw Error('Không có thay đổi');
            const display=(key,value)=>state.fields[key][5]===100?value/100+'%':value;
            if(!await window.adminConfirm(changes.map(k=>state.fields[k][1]+': '+display(k,state.values[k])+' → '+display(k,values[k])).join('\n')))return;
            await api('settings',{action,version,values,expectedRevision:state.revision});
            document.querySelector('#dashboard-title').textContent=values.title;
            root.dirty=false;
            await window.loadSettings(api);
        }catch(e){status.textContent=e.message}
    };
};
