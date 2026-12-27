window.loadQuestEditor=async function load(api,selected){
    const list=document.getElementById('quest-list'),form=document.getElementById('quest-form');
    const status=form.querySelector('p'),f=form.elements;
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
        f.type.replaceChildren(...['talk','visit','win','capture','buy','use','evolve','level','collect','deliver'].map(id=>new Option(id,id)));
        list.onchange=()=>{
            const q=defs[list.value]||{id:'',title:'',map:'test',kind:'side',goal:1,type:'talk',item:'potion_standard',requires:[],reward:{gold:25,items:{}}};
            // Dùng namedItem vì tên trường item trùng với phương thức item() của bộ sưu tập phần tử HTML.
            for(const k of ['id','title','map','kind','type','item','goal'])f.namedItem(k).value=q[k];
            f.id.readOnly=Boolean(q.id);
            f.requires.value=q.requires.join(',');
            f.gold.value=q.reward.gold;
            f.items.value=JSON.stringify(q.reward.items);
            f.disabledQuest.checked=!!q.disabled;
            f.version.value='';
        };
        list.value=selected||'';
        list.onchange();
        form.onsubmit=async event=>{
            event.preventDefault();
            const action=event.submitter.value;
            try{
                const quest={};
                for(const k of ['id','title','map','kind','type','item'])quest[k]=f.namedItem(k).value;
                quest.goal=Number(f.goal.value);
                quest.reward={gold:Number(f.gold.value),items:JSON.parse(f.items.value)};
                quest.requires=f.requires.value.split(',').map(s=>s.trim()).filter(Boolean);
                quest.npc=data.npcs[quest.map];
                quest.disabled=f.disabledQuest.checked;
                if(action!=='draft'&&!confirm('Xác nhận thay đổi '+quest.id+'?'))return;
                // revision là phiên bản danh mục khi mở form. version là số phiên bản cũ muốn khôi phục khi chọn thao tác khôi phục.
                await api('quests',{action,quest,revision:data.revision,version:Number(f.version.value)});
                status.textContent='Đã cập nhật.';
                await load(api,quest.id);
            }catch(e){status.textContent=e.message}
        };
    }catch(e){status.textContent=e.message}
};
