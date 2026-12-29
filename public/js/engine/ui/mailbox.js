(function(){
    async function api(game,url,body){
        // Gửi UID mà tab đang hiển thị để server phát hiện trường hợp người dùng vừa đổi tài khoản ở tab khác.
        const headers={'X-Expected-Uid':game.savedData.userId};
        const options={headers,cache:'no-store'};
        if(body){
            const token=await (await fetch('/api/auth/csrf-token',{headers})).json();
            headers['X-CSRF-Token']=token.data.csrfToken;
            headers['Content-Type']='application/json';
            Object.assign(options,{method:'POST',body:JSON.stringify(body)});
        }
        const response=await fetch(url,options);
        const result=await response.json();
        if(!result.success)throw Object.assign(new Error(result.code),{blocked:result.blocked});
        return result.data;
    }
    function capacityMessage(blocked){
        const fmt=n=>n.toLocaleString('vi-VN');
        const details=blocked.map(({id,owned,amount,limit,excess})=>{
            const name=window.PokeItemCatalog.getItem(id)?.name||id;
            const hint=amount>limit?'Cần Admin tăng giới hạn lên ít nhất '+fmt(amount)+'.':
                'Hãy bán hoặc dùng bớt '+fmt(excess)+'.';
            return name+' ('+fmt(owned)+'/'+fmt(limit)+', nhận thêm '+fmt(amount)+'). '+hint;
        });
        return 'Túi đầy · '+details.join(' ')+' Quà vẫn trong thư.';
    }
    window.gameApi=api;
    window.renderMailbox=function(game,close){
        const el=document.createElement('div');
        el.className='rpg-modal-container';
        el.innerHTML='<header class="rpg-modal-header"><strong>✉ Hộp thư</strong><button class="rpg-modal-close-btn">✕</button></header><div class="rpg-modal-body"></div><footer role="status" class="rpg-modal-footer mail-status"></footer>';
        el.querySelector('button').onclick=close;
        const list=el.querySelector('.rpg-modal-body'), note=el.querySelector('footer');
        const base='/api/mailbox';
        // Lưu con trỏ đầu mỗi trang như một ngăn xếp. Sang trang thì thêm con trỏ, quay lại thì bỏ con trỏ cuối.
        const pages=[''];
        let busy=false;
        function button(parent,text,fn){
            const b=document.createElement('button');
            b.className='mail-action';
            b.textContent=text;
            parent.append(b);
            b.onclick=()=>run(fn);
        }
        // Khóa nút trong lúc chờ phản hồi để hạn chế bấm liên tiếp. Giao dịch trên server vẫn cần chống nhận trùng từ tab khác.
        async function run(fn){
            if(busy)return;
            busy=true;
            note.textContent='Đang tải…';
            try{note.textContent=await fn() || 'Thư đã nhận được lưu 30 ngày.'}
            catch(e){note.textContent=e.message==='INVENTORY_LIMIT_EXCEEDED'?capacityMessage(e.blocked||[]):'Không thể xử lý thư. Hãy mở lại hộp thư.'}
            finally{busy=false}
        }
        async function receive(url,payload){
            const result=await api(game,base+url,payload);
            const inventory=game.inventoryService;
            // Sau khi nhận, đọc lại túi từ server thay vì tự cộng trên giao diện. Khi nhận tất cả, có thể chỉ một số thư thành công.
            const sync=await inventory.refreshCaptureEconomy(inventory.userId);
            pages.splice(1);
            await load();
            if(!sync.success)return 'Hãy tải lại để đồng bộ túi đồ.';
            if(Array.isArray(result)&&result.some(r=>r.error))return result.some(r=>r.error==='INVENTORY_LIMIT_EXCEEDED')?
                result.filter(r=>r.blocked).map(r=>capacityMessage(r.blocked)).join(' '):'Một số thư chưa nhận được.';
            return 'Đã nhận quà';
        }
        async function load(){
            const page=await api(game,base+'?cursor='+encodeURIComponent(pages.at(-1)));
            list.replaceChildren();
            const head=document.createElement('p');
            head.textContent=page.unread+' chưa đọc · '+page.pending+' chờ nhận ';
            list.append(head);
            if(page.pending)button(head,'Nhận tất cả',()=>receive('/claim-all',{}));
            for(const m of page.letters){
                const card=document.createElement('article');
                card.className='rpg-map-info-card';
                const title=document.createElement('strong'), body=document.createElement('p'), gift=document.createElement('p');
                title.textContent=(m.read?'':'● ')+m.title;
                body.textContent=m.body;
                gift.textContent=[m.reward.gold+' vàng',...Object.entries(m.reward.items).map(([id,n])=>n+' × '+(window.PokeItemCatalog.getItem(id)?.name||id))].join(' · ');
                card.append(title,body,gift);
                const url='/'+encodeURIComponent(m.id)+'/';
                const payload={revision:m.revision};
                if(!m.read)button(card,'Đánh dấu đã đọc',async()=>{await api(game,base+url+'read',payload);await load()});
                if(m.status==='pending')button(card,'Nhận quà',()=>receive(url+'claim',payload));
                else if(m.status==='claimed')button(card,'Xóa thư đã nhận',async()=>{await api(game,base+url+'delete',payload);pages.splice(1);await load()});
                else card.append('Đã thu hồi');
                list.append(card);
            }
            if(pages.length>1)button(list,'Trang trước',()=>{pages.pop();return load()});
            if(page.next)button(list,'Trang sau',()=>{pages.push(page.next);return load()});
        }
        run(load);
        return el;
    };
})();
