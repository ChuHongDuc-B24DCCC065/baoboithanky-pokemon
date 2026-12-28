window.loadQuestEditor=async function load(api,selected){
    const list=document.getElementById('quest-list'),form=document.getElementById('quest-form');
    const status=form.querySelector('p'),f=form.elements;
    const controls=document.querySelectorAll('#quest-tools input,#quest-tools select,#quest-list,#quest-form button');
    controls.forEach(control=>control.disabled=true);
    try{
        const data=await api('quests');
        // Chồng bản nháp lên danh sách để Admin tiếp tục sửa. Thao tác này chỉ đổi dữ liệu trong trình soạn thảo, chưa xuất bản cho người chơi.
        const defs={...data.quests};
        for(const q of data.drafts)defs[q.id]=q;
        list.replaceChildren(new Option('Tạo mới',''));
        for(const q of Object.values(defs)){
            const draft=data.drafts.some(d=>d.id===q.id);
            list.add(new Option(q.id+' · '+q.title+' v'+q.version+(draft?' (nháp)':''),q.id));
        }
        f.map.replaceChildren(...Object.keys(data.npcs).map(id=>new Option(id,id)));
        f.map.onchange=()=>f.npc.replaceChildren(...data.npcs[f.map.value].map(n=>new Option(n.name,n.id)));
        const tools=document.querySelector('#quest-tools');
        const [search,kind,chapter,region,draft,count]=tools.children;
        chapter.replaceChildren(new Option('Mọi chương',''),...Array.from({length:8},(_,i)=>new Option('Chương '+(i+1),i+1)));
        region.replaceChildren(new Option('Mọi vùng',''),...Object.keys(data.npcs).map(id=>new Option(id,id)));
        const options=[...list.options].slice(1);
        tools.oninput=()=>{
            const filtered=options.filter(o=>{
                const q=defs[o.value];
                return (!kind.value||kind.value===q.kind)&&(!chapter.value||+chapter.value===q.chapter)&&
                    (!region.value||region.value===q.map)&&(!draft.firstElementChild.checked||data.drafts.some(d=>d.id===q.id))&&
                    [q.id,q.title,q.npc,q.giver].join(' ').toLowerCase().includes(search.value.trim().toLowerCase());
            });
            list.replaceChildren(new Option('Tạo mới',''),...filtered);
            count.textContent=filtered.length+' / '+options.length;
            list.selectedIndex=filtered.length?1:0;
            list.onchange();
        };
        search.value=kind.value='';
        draft.firstElementChild.checked=false;
        count.textContent=options.length+' nhiệm vụ';
        f.type.replaceChildren(...['talk','visit','win','capture','buy','use','evolve','level','collect','deliver'].map(id=>new Option(id,id)));
        list.onchange=()=>{
            const stats=document.getElementById('quest-stats'),usage=document.getElementById('quest-usage');
            const published=data.quests[list.value];
            stats.textContent='';
            usage.disabled=!published||published.kind==='daily';
            usage.onclick=async()=>{
                try{
                    const result=await api('quests/'+published.id+'/usage?version='+published.version);
                    if(list.value===published.id)stats.textContent=result.total+' người đang làm · '+result.older+' dùng bản cũ';
                }catch(e){stats.textContent=e.message}
            };
            const q=defs[list.value]||{id:'',title:'',map:'test',kind:'side',goal:1,type:'talk',item:'potion_standard',requires:[],reward:{gold:25,items:{}}};
            // Dùng namedItem vì tên trường item trùng với phương thức item() của bộ sưu tập phần tử HTML.
            for(const k of ['id','title','map','kind','type','item','goal'])f.namedItem(k).value=q[k];
            for(const k of ['intro','outro','speciesId'])f.namedItem(k).value=q[k]||'';
            f.id.readOnly=Boolean(q.id);
            f.map.onchange();
            if(q.npc)f.npc.value=q.npc;
            f.requires.value=q.requires.join(',');
            f.gold.value=q.reward.gold;
            f.items.value=JSON.stringify(q.reward.items);
            f.disabledQuest.checked=!!q.disabled;
            f.version.value='';
        };
        list.value=selected||'';
        list.onchange();
        controls.forEach(control=>control.disabled=false);
        form.onsubmit=async event=>{
            event.preventDefault();
            const action=event.submitter.value;
            try{
                const quest={...defs[list.value]};
                for(const k of ['id','title','map','kind','type','item'])quest[k]=f.namedItem(k).value;
                quest.goal=Number(f.goal.value);
                for(const k of ['intro','outro','speciesId']){
                    const text=f.namedItem(k).value.trim();
                    if(text)quest[k]=text;
                    else delete quest[k];
                }
                quest.reward={gold:Number(f.gold.value),items:JSON.parse(f.items.value)};
                quest.requires=f.requires.value.split(',').map(s=>s.trim()).filter(Boolean);
                quest.npc=f.npc.value;
                quest.giver=f.npc.selectedOptions[0].text;
                quest.disabled=f.disabledQuest.checked;
                if(action!=='draft'&&!await window.adminConfirm('Xác nhận thay đổi '+quest.id+'?'))return;
                // revision là phiên bản danh mục khi mở form. version là số phiên bản cũ muốn khôi phục khi chọn thao tác khôi phục.
                await api('quests',{action,quest,revision:data.revision,version:Number(f.version.value)});
                status.textContent='Đã cập nhật.';
                await load(api,quest.id);
            }catch(e){status.textContent=e.message}
        };
    }catch(e){status.textContent=e.message}
};
