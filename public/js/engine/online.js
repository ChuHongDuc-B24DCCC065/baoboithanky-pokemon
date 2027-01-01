Game.prototype.socketListener = function () {
    const checkWorld=()=>this.socket.emit('world:sync',this.worldRegistry?.revision||0);
    this.socket.on('connect',checkWorld);
    if(this.socket.connected)checkWorld();
    this.socket.on('world:pending',()=>this.modalManager?.showToast('Bản đồ sẽ cập nhật sau 30 giây.'));
    this.socket.on('world:changed',packet=>{
        this.pendingWorld=packet;
        const update=async()=>{
            if(this.pendingWorld!==packet)return;
            // Giữ nguyên trận đấu. Chỉ thay lớp bản đồ khi nhân vật đã dừng ở một ô.
            if(!this.player||this.state!=='NORMAL'||this.player.walkInProgress)return setTimeout(update,250);
            const affected=packet.affected&&packet.mapId===this.savedData.map;
            if(affected)this.player.stop=true;
            try{
                const registry=await $.getJSON('/res/world.json');
                if(this.pendingWorld!==packet)return;
                this.maps=this.validateWorldRegistry(registry);
                this.worldRegistry=registry;
                if(affected){
                    const prepared=await this.prepareMap(packet.mapId);
                    if(this.pendingWorld!==packet)return;
                    this.applyPreparedMap(prepared);
                    const {x,y,facing}=packet.position;
                    this.player.setTilePosition(x,y,facing);
                    Object.assign(this.savedData,{x,y,facing});
                    this.cameraResetToPlayer();
                    this.requestMapSnapshot();
                    this.syncWild?.();
                    this.scheduleSavePosition();
                }
                this.socket.emit('world:ready',packet.revision);
                this.pendingWorld=null;
                this.atlas?.refresh();
            }catch(e){
                this.modalManager?.showToast('Đang thử tải lại bản đồ…');
                setTimeout(update,2000);
            }finally{if(affected)this.player.stop=false}
        };
        update();
    });
    this.socket.on("disconnect",()=>{
        this.movePacing = false;
        this.moveReadyAt = 0;
        this.wildJoining=false;
        this.awaitingPosition=true;
        clearTimeout(this._savePositionTimer);
        this._savePositionTimer=null;
    });
    this.socket.on("wild:ended",id=>{
        if(this.miniBattleUI?.wildPokemon?.overworldSpawnInstanceId!==id)return;
        this.miniBattleUI.endBattle("CANCELLED");
        this.modalManager?.showToast("Pokémon đã có người bắt được.");
    });
    this.socket.on("wild:delta", packet=>this.applyWildPacket?.(packet));
    this.socket.on("connect", ()=>this.syncWild?.());
    this.socket.on("wild:position", p=>{
        this.correctPosition(p);
        this.scheduleSavePosition();
    });
    this.socket.on("move:pace", remaining => {
        if (!this.movePacing || !Number.isFinite(remaining)) return;
        const waiting = this.moveReadyAt === Infinity;
        // Chừa 10 ms trong dung sai 80 ms của GAME-01. Không rút ngắn hoạt ảnh.
        this.moveReadyAt = performance.now() + Math.max(0, remaining - 70);
        // Nếu hoạt ảnh kết thúc trước phản hồi, lúc này mới được hẹn tự lưu.
        if (waiting && this.player && !this.player.walkInProgress) this.scheduleSavePosition();
    });
    this.socket.on(
        Game.EVENTS.PLAYER_MOVE,
        data => this.dispatchOnlinePlayer(data)
    );

    this.socket.on(
        Game.EVENTS.PLAYER_LEAVE,
        data => this.removeOnlinePlayer(data)
    );

    this.socket.on(
        Game.EVENTS.PLAYER_JOIN,
        data => this.addOnlinePlayer(data)
    );

    this.socket.on("connect", () => this.requestMapSnapshot());

    if (this.socket.connected) this.requestMapSnapshot();
};

Game.prototype.correctPosition = function (p) {
    if (p.mapId !== this.savedData.map || !this.player) return;
    const stopped = this.player.stop;
    this.player.setTilePosition(p.x,p.y,p.facing);
    this.player.stop = stopped;
    this.cameraResetToPlayer();
};

Game.prototype.clearOnlinePlayers = function () {
    if (!this.onlinePlayers) this.onlinePlayers = {};
    Object.keys(this.onlinePlayers).forEach(uid => {
        const player = this.onlinePlayers[uid];
        if (player && player.$el && player.$el.parentNode) {
            player.$el.parentNode.removeChild(player.$el);
        }
        delete this.onlinePlayers[uid];
    });
};

Game.prototype.addOnlinePlayer = function (data) {
    if (!data || !data.uid || data.mapId !== this.savedData.map) return;
    if (this.onlinePlayers[data.uid]) this.removeOnlinePlayer({ uid: data.uid });

    this.onlinePlayers[data.uid] = new Character(
        this,
        data.x,
        data.y,
        data.direction || data.facing || "down",
        { character: data.character, type: 1 }
    );
    this.onlinePlayers[data.uid].moveId = data.moveId;
    this.onlinePlayers[data.uid].addToScene();
};

Game.prototype.addOnlinePlayerSnapshot = function (players) {
    if (!Array.isArray(players)) return;
    players.forEach(player => this.addOnlinePlayer(player));
};

Game.prototype.requestMapSnapshot = function () {
    if (!this.socket || !this.socket.connected) return;
    const socketId = this.socket.id;
    this.socket.emit(Game.EVENTS.MAP_SYNC, function (result) {
        if (!this.socket.connected || this.socket.id !== socketId || !result?.ok) return;
        this.movePacing = result.movePacing === true;
        if (this.awaitingPosition) {
            // Mất mạng trước khi lưu cổng chuyển vùng. Nạp lại bản đồ từ checkpoint.
            if (result.mapId !== this.savedData.map) return window.location.reload();
            this.correctPosition({mapId: result.mapId, ...result.position});
            this.awaitingPosition = false;
            // Tab khác đang giữ checkpoint. GAME-01 sẽ chuyển quyền khi bước tiếp theo hợp lệ.
            if (!result.positionStale) this.scheduleSavePosition();
        }
        if (result.mapId !== this.savedData.map) return;
        this.clearOnlinePlayers();
        this.addOnlinePlayerSnapshot(result.players);
        this.socket.emit("move:v1", this.movePacing);
    }.bind(this));
};

Game.prototype.requestServerMapTransition = function (transitionId, fastTravelMapId) {
    const self = this;
    if (!this.socket || !this.socket.connected) {
        return Promise.reject(new Error("Socket.IO is disconnected; map transition was not applied."));
    }

    return new Promise(function (resolve, reject) {
        const timeout = setTimeout(function () {
            reject(new Error("Socket.IO map transition acknowledgement timed out."));
        }, 5000);

        const request = fastTravelMapId ? { fastTravelMapId } : { transitionId };
        self.socket.emit(Game.EVENTS.MAP_TRANSITION, request, function (result) {
            clearTimeout(timeout);
            if (!result || !result.ok) {
                reject(new Error((result && result.message) || "Server rejected map transition."));
                return;
            }
            resolve(result);
        });
    });
};

// When a online player moves
Game.prototype.dispatchOnlinePlayer = function (data) {
    if (Array.isArray(data)) {
        const [moveId, x, y, index] = data;
        const direction = ["up", "down", "left", "right"][index];
        if (!Number.isSafeInteger(moveId) || !direction || !Number.isInteger(x) || !Number.isInteger(y)) return;
        const uid = Object.keys(this.onlinePlayers).find(id => this.onlinePlayers[id].moveId === moveId);
        // Bỏ qua mã đã rời phòng khi đang chuyển bản đồ.
        if (!uid) return;
        data = { uid, x, y, direction, mapId: this.savedData.map };
    }
    if (!data || !data.uid || data.mapId !== this.savedData.map) return;

    if ( !(data.uid in this.onlinePlayers) ) {
        this.addOnlinePlayer(data);
        return;
    };

    this.onlinePlayers[data.uid].walk(data.direction);
    this.onlinePlayers[data.uid].position.x = data.x;
    this.onlinePlayers[data.uid].position.y = data.y;
    this.onlinePlayers[data.uid].position.facing = data.direction;
};

// When an online player disconnects / leaves
Game.prototype.removeOnlinePlayer = function (data) {
    if (!data || !data.uid) {
        return;
    }

    const uid = data.uid;
    const targetPlayer = this.onlinePlayers[uid];

    if (!targetPlayer) {
        return;
    }

    // Xóa phần tử DOM khỏi scene an toàn
    if (targetPlayer.$el) {
        if (typeof targetPlayer.$el.remove === "function") {
            targetPlayer.$el.remove();
        } else if (targetPlayer.$el.parentNode) {
            targetPlayer.$el.parentNode.removeChild(targetPlayer.$el);
        }
    }

    // Xóa khỏi danh sách theo dõi
    delete this.onlinePlayers[uid];
};
