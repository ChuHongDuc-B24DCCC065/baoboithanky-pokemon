const Character = function (game, x, y, facing, data) {
    this.position = {
        x,
        y,
        facing
    };

    this.game = game; 

    data = data || {};

    this.character = data.character || "red";
    this.type = data.type;
    this.stepFlag = 0;
};

// Add character to scene
Character.prototype.addToScene = function () {
    this.$el = document.createElement("div");
    this.$el.setAttribute("class", `${this.character} ${this.character}_${this.position.facing}`);

    // putting position according to tile size
    this.$el.style.left = this.position.x * this.game.tileSize + "px";
    this.$el.style.top = this.position.y * this.game.tileSize + "px";

    // if is an online player
    if (this.type == 1)
        this.$el.setAttribute("online", true);

    if(this.isPlayer) this.$el.style.zIndex="5";
    this.game.$world.append(this.$el);
};

// Move character (walk)
Character.prototype.walk = function (direction, callback) {


    if (this.isPlayer) {
        if (this.walkInProgress || this.stop || this.game.awaitingPosition || this.game.socket?.connected === false ||
            (this.game.movePacing && performance.now() < this.game.moveReadyAt))
            return;
    };


    switch (this.execCollision(direction)) {
        case 0: {
            this.position.facing = direction;
            this.switchStep("", direction);
            return;
        };
    };

    if (this.isPlayer) {
        this.walkInProgress = true;
        this.position.facing = direction;
        const running = this.game.key.isDown(16) && this.game.inventoryService?.isEquipped("running_shoes");
        const now = performance.now();
        // Sau kiểm tra va chạm, vị trí logic đã là ô đích. Chỉ nội suy hình ảnh, không gửi tọa độ lẻ lên server.
        this.motion = {
            // Nếu bước mới nối ngay bước cũ, dùng lại thời điểm kết thúc dự kiến để phần lẻ của mỗi khung hình không làm nhân vật chậm dần.
            start: now - this.lastStepEnd < 20 ? this.lastStepEnd : now,
            duration: this.game.stepTime * (running ? 2 : 3),
            dx: direction === "left" ? -1 : direction === "right" ? 1 : 0,
            dy: direction === "up" ? -1 : direction === "down" ? 1 : 0,
            callback
        };
        this.switchStep(this.stepFlag, direction);
        this.sendWalk(direction);
        return;
    };

    async.series([
        this.syncWalk[0].bind([this, direction]),
        this.syncWalk[1].bind([this, direction]),
        this.syncWalk[2].bind([this, direction]),
        this.syncWalk[3].bind([this, direction, callback])
    ]);
};

// Walk animation
Character.prototype.syncWalk = [
    function (c) {
        this[0].setPosition(this[1]);
        this[0].switchStep(this[0].stepFlag, this[1]);
        setTimeout(c, this[0].game.stepTime);
    },
    function (c) {
        this[0].setPosition(this[1]);
        setTimeout(c, this[0].game.stepTime);
    },
    function (c) {
        this[0].setPosition(this[1]);
        this[0].switchStep("", this[1]);
        setTimeout(c, this[0].game.stepTime);
    },
    function () {
        this[0].setPosition(this[1]);

        if (this[0].isPlayer) {
            this[0].walkInProgress = false;

            // Trigger player step completion hook (Wild Encounter check)
            if (this[0].game && typeof this[0].game.onPlayerStep === "function") {
                this[0].game.onPlayerStep(this[1]);
            }

            // Lên lịch lưu vị trí lên Firestore sau khi bước đi hoàn chỉnh (Debounce 2s)
            if (this[0].game && typeof this[0].game.scheduleSavePosition === "function") {
                this[0].game.scheduleSavePosition();
            }
        }

        if (this[2] && typeof(this[2] == "function")) 
            this[2]();
    }
];

// Collision check
Character.prototype.execCollision = function (direction) {

    const position = { ... this.position};

    switch (direction) {
        case "right":{
            position.x ++;
            break;
        };
        case "left":{
            position.x --;
            break;
        };
        case "up":{
            position.y --;
            break;
        };
        case "down": {
            position.y ++;
            break;
        };
    };

    if (!this.isPlayer) {

        if (this.type == 1)
            return 1;

        const collision = position.x == this.game.player.position.x && position.y == this.game.player.position.y;
        
        if (!collision) {
            this.position.x = position.x;
            this.position.y = position.y;
        };

        return collision ? 0 : 1;
    };

    // Kiểm tra va chạm với NPC nếu người chơi đang di chuyển (NPC-02)
    if (this.game.getNpcAt && this.game.getNpcAt(position.x, position.y)) {
        return 0;
    }
    if (this.game.getOverworldPokemonAt && this.game.getOverworldPokemonAt(position.x, position.y)) {
        return 0;
    }

    const 
        checkY = this.game.mapTiles[position.y],
        checkXY = checkY ? this.game.tileTypes[checkY[position.x]] : 0;

    if (!checkXY)
        return 0;

    if (checkXY.block)
        return 0;

    this.position.x = position.x;
    this.position.y = position.y;

    return 1;
};

// Set position (raw)
Character.prototype.setPosition = function (direction) {

    switch (direction) {
        case "up": {
            this.$el.style.top = parseInt(this.$el.style.top) - 4 + "px";
            break;
        };
        case "right": {
            this.$el.style.left = parseInt(this.$el.style.left) + 4 + "px";
            break;
        };
        case "down": {
            this.$el.style.top = parseInt(this.$el.style.top) + 4 + "px";
            break;
        };
        case "left": {
            this.$el.style.left = parseInt(this.$el.style.left) - 4 + "px";
            break;
        };
    };
};

// switch step flag
Character.prototype.switchStep = function (flag, direction) {

    if (typeof(flag) == "number") {
        flag = flag ? 0 : 1;
        this.stepFlag = flag;
    };

    this.$el.setAttribute("class", this.character + " " + this.character + "_" + direction + (flag));
};

// Player
const Player = function (game, x, y, facing, data) {
    Character.call(this, game, x, y, facing, data);
    this.isPlayer = true;
    this.walkInProgress = false;
    this.stop = false;
};

Player.prototype = Object.create(Character.prototype);

Player.prototype.renderStep = function (now) {
    const step = this.motion;
    if (!step) return;
    // Tỉ lệ hoàn thành = thời gian đã trôi qua chia thời lượng bước. Giới hạn trong [0, 1] để khung hình trễ không làm đi quá ô.
    const progress = Math.max(0, Math.min(1, (now - step.start) / step.duration));
    const size = this.game.tileSize;
    // Lấy đích trừ phần đường còn lại. Ví dụ đi từ x = 4 sang 5, khi được 25% thì x hiển thị là 5 − 0,75 = 4,25.
    const x = this.position.x - step.dx * (1 - progress);
    const y = this.position.y - step.dy * (1 - progress);
    // Camera và bản đồ nhỏ dùng chung vị trí nội suy để không nhảy trước nhân vật một ô.
    const { left, top } = this.game.cameraOffset(x, y);
    this.game.atlas?.move(x, y);
    const world = this.game.$world[0].style;
    world.left = world.top = "0px";
    world.transform = `translate3d(${left}px,${top}px,0)`;
    const style = this.$el.style;
    style.transform = `translate3d(${size * step.dx * progress}px,${size * step.dy * progress}px,0)`;
    if (progress >= 0.5 && !step.idle) {
        this.switchStep("", this.position.facing);
        step.idle = true;
    }
    if (progress < 1) return;
    // Kết thúc bước, chuyển độ dịch tạm thành tọa độ pixel cố định. Xóa transform để bước tiếp theo không cộng độ dịch hai lần.
    style.transform = "";
    style.left = this.position.x * size + "px";
    style.top = this.position.y * size + "px";
    this.lastStepEnd = step.start + step.duration;
    this.motion = null;
    this.walkInProgress = false;
    this.game.onPlayerStep?.(this.position.facing);
    this.game.scheduleSavePosition?.();
    step.callback?.();
};

// Khi chuyển map, hủy bước đang vẽ và mốc thời gian cũ để khung hình sau không kéo nhân vật khỏi điểm xuất hiện.
Player.prototype.setTilePosition = function (x, y, facing) {
    this.game.cancelMapWalk?.();
    this.motion = null;
    this.lastStepEnd = null;
    this.position.x = x;
    this.position.y = y;
    this.position.facing = facing || "down";
    this.walkInProgress = false;
    this.stop = false;
    if (this.$el) {
        this.$el.style.transform = "";
        this.$el.style.left = x * this.game.tileSize + "px";
        this.$el.style.top = y * this.game.tileSize + "px";
        this.$el.setAttribute("class", this.character + " " + this.character + "_" + this.position.facing);
    }
};

// add player to gameworld
Player.prototype.addToScene = function () {
    this.$el = document.createElement("div");
    this.$el.setAttribute("class", `${this.character} ${this.character}_${this.position.facing}`);
    this.$el.setAttribute("id", "character");

    // putting position according to tile size
    this.$el.style.left = this.position.x * this.game.tileSize + "px";
    this.$el.style.top = this.position.y * this.game.tileSize + "px";

    this.game.$player.append(this.$el);
};

// send walk to socket.io
Player.prototype.sendWalk = function (direction) {
    if (this.game.movePacing) {
        // Chờ move:pace hoặc disconnect. Tự mở sau một giây có thể dồn hai bước vào cùng nhịp server.
        this.game.moveReadyAt = Infinity;
        clearTimeout(this.game._savePositionTimer);
        this.game._savePositionTimer = null;
    }
    this.game.socket.emit(Game.EVENTS.PLAYER_MOVE, {
        x: this.position.x,
        y: this.position.y,
        direction
    });
};

// NPC (Non-Player Character)
const NPC = function (game, x, y, facing, data) {
    Character.call(this, game, x, y, facing, data);
    data = data || {};
    this.id = data.id || ("npc_" + Math.random().toString(36).substr(2, 9));
    this.name = data.name || "NPC";
    this.dialogue = Array.isArray(data.dialogue) ? data.dialogue : (data.dialogue ? [data.dialogue] : []);
    this.isNPC = true;
};

NPC.prototype = Object.create(Character.prototype);
NPC.prototype.constructor = NPC;

// add NPC to gameworld
NPC.prototype.addToScene = function () {
    this.$el = document.createElement("div");
    this.$el.setAttribute("class", `npc ${this.character} ${this.character}_${this.position.facing}`);
    this.$el.setAttribute("data-npc-id", this.id);

    // putting position according to tile size
    this.$el.style.left = this.position.x * this.game.tileSize + "px";
    this.$el.style.top = this.position.y * this.game.tileSize + "px";

    this.game.$world.append(this.$el);
};

// change NPC facing direction
NPC.prototype.setFacing = function (direction) {
    this.position.facing = direction;
    this.$el.setAttribute("class", `npc ${this.character} ${this.character}_${direction}`);
};
