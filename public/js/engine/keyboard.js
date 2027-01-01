Game.prototype.keyBoardListener = function () {
    this.keyup = e => this.key.onKeyUp(e);
    this.keydown = e => {
        if ([13,32,37,38,39,40,65,68,83,87].includes(e.keyCode)) this.cancelMapWalk();
        this.key.onKeyDown(e);
    };
    document.addEventListener("keyup", this.keyup, false);
    document.addEventListener("keydown", this.keydown, false);
    // Nếu thả phím ở cửa sổ khác, game có thể không nhận được keyup. Xóa phím đang giữ để nhân vật không tự chạy khi quay lại.
    window.addEventListener("blur", () => { this.key._pressed = {}; this.cancelMapWalk(); });
    this.$world[0].addEventListener("click", event => this.selectMapTile(event));
    this.$dialogueBox?.addEventListener("click", event => {
        if (this.state === "DIALOGUE" && !event.target.closest("button")) this.advanceDialogue();
    });
};

Game.prototype.cancelMapWalk = function () {
    this.mapWalk?.marker.remove();
    this.mapWalk = null;
};

Game.prototype.selectMapTile = async function (event) {
    if (this.state !== "NORMAL" || !this.mapLoaded || !this.player || this.wildJoining || this.awaitingPosition || !this.socket.connected) return;
    this.cancelMapWalk();
    const rect = this.$map.getBoundingClientRect();
    const {width,height} = this.mapData;
    // Tọa độ hiển thị đã bao gồm cả độ phóng trên điện thoại và độ dịch của camera.
    const sprite = event.target.closest(".overworld-pokemon, .npc");
    const x = sprite ? parseInt(sprite.style.left)/this.tileSize : Math.floor((event.clientX-rect.left)*width/rect.width);
    const y = sprite ? parseInt(sprite.style.top)/this.tileSize : Math.floor((event.clientY-rect.top)*height/rect.height);
    if (x<0 || y<0 || x>=width || y>=height) return;
    const map = this.savedData.map;
    const wild = this.getOverworldPokemonAt(x,y);
    const npc = this.getNpcAt(x,y);
    const portal = this.portals?.find(p=>p.tile.x===x && p.tile.y===y);
    if (wild) {
        const name = this.speciesCatalog.find(s=>s.id===wild.speciesId)?.name || '#'+wild.speciesId;
        const info = this.wildVersion ? WildBattle.labels[wild.tier]+' · '+wild.used+'/'+wild.capacity+' suất đã dùng' : 'Pokémon hoang dã';
        const ready = this.pokemonPartyService?.hasStarter();
        const proceed = await gameDialog(ready ? info : info+'\nHãy chọn Pokémon khởi đầu trước.',
            name+' · Lv.'+wild.level, ready ? 'Đến giao đấu' : '');
        if (!ready || !proceed || this.state!=="NORMAL" || map!==this.savedData.map) return;
    }
    const marker = document.createElement("div");
    marker.className = "map-walk-target";
    marker.style.left = x*this.tileSize+"px";
    marker.style.top = y*this.tileSize+"px";
    this.$world[0].append(marker);
    this.mapWalk = {map,x,y,wild,npc,portal,marker};
};

// Tìm bước đầu trên đường ngắn nhất. Tính lại sau mỗi bước vì Pokémon có thể xuất hiện giữa đường.
Game.prototype.followMapWalk = function () {
    const {map,x,y,wild,npc,portal} = this.mapWalk;
    if (map!==this.savedData.map || this.awaitingPosition || !this.socket.connected || this.player.stop)
        return this.cancelMapWalk();
    if (this.movePacing && performance.now()<this.moveReadyAt) return;
    const target = wild && this.getOverworldPokemonAt(x,y);
    if (wild && (!target || target.id!==wild.id)) {
        this.cancelMapWalk();
        return this.modalManager?.showToast("Pokémon này đã rời đi.");
    }
    const dirs = [["up",0,-1],["down",0,1],["left",-1,0],["right",1,0]];
    const {width,height} = this.mapData;
    const start = this.player.position;
    const queue = [{x:start.x,y:start.y}];
    const seen = new Set([start.y*width+start.x]);
    for (const tile of queue) {
        const facing = dirs.find(([,dx,dy])=>tile.x+dx===x && tile.y+dy===y);
        if ((wild || npc) ? facing : tile.x===x && tile.y===y) {
            if (tile.first) return this.player.walk(tile.first);
            this.cancelMapWalk();
            if (wild || npc) {
                start.facing = facing[0];
                this.player.switchStep("",start.facing);
                if (npc) return this.openDialogue(npc);
                if (this.wildVersion) return WildBattle.join(this,target);
                return this.handleInteraction();
            }
            if (portal) return this.transitionMap(portal.id);
            return;
        }
        for (const [dir,dx,dy] of dirs) {
            const nx=tile.x+dx, ny=tile.y+dy, key=ny*width+nx;
            if (nx<0 || ny<0 || nx>=width || ny>=height || seen.has(key)) continue;
            seen.add(key);
            const type=this.tileTypes[this.mapTiles[ny][nx]];
            if (!type || type.block || this.getNpcAt(nx,ny) || this.getOverworldPokemonAt(nx,ny)) continue;
            queue.push({x:nx,y:ny,first:tile.first||dir});
        }
    }
    this.cancelMapWalk();
    this.modalManager?.showToast("Không có đường đến ô này.");
};

Game.prototype.key = {
    _pressed: {},

    LEFT: 37,
    UP: 38,
    RIGHT: 39,
    DOWN: 40,
    W: 87,
    A: 65,
    S: 83,
    D: 68,

    isDown: function (keyCode) {
        return this._pressed[keyCode];
    },

    onKeyDown: function (e) {
        this._pressed[e.keyCode] = true;
    },

    onKeyUp: function (e) {
        delete this._pressed[e.keyCode];
    }
};
