const Game = function () {

    // Tạo mới mỗi lần mở trang. Socket.IO giữ mã này qua các lần tự nối lại.
    const tabId = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
    this.socket = io({query: {tabId}});
    document.addEventListener("visibilitychange", () => {
        if (document.hidden && this._savePositionTimer && !this.player?.walkInProgress) {
            // Cố gắng ghi sớm khi rời tab. Giữ timer để thử lại nếu lần này lỗi.
            this.savePosition(undefined, true).catch(function () {});
        }
    });

    this.$loader = document.querySelector("#load_layer");
    
    this.$level = document.querySelector("#level");
    this.$world = $("#world");
    this.$map = document.querySelector("#map");
    this.$overlay = document.querySelector("#map-overlay");
    this.$player = document.querySelector("#player");

    this.level.size = {
        width: this.$level.clientWidth,
        height: this.$level.clientHeight
    };

    this.level.scale = {
        x: (this.level.size.width / 2) - 7,
        y: (this.level.size.height / 2) - 7
    };

    this.state = "NORMAL";
    this.npcs = [];
    this.activeDialogue = null;
    this._positionSavePromise = Promise.resolve();
    this.$dialogueBox = document.querySelector("#dialogue-box");
    this.$dialogueText = document.querySelector("#dialogue-text");
};

Game.prototype.load = function () {
    const self = this;
    if (!Array.isArray(this.speciesCatalog)) this.speciesCatalog = [];
    return this.fetchSavedData()
        .then(function () {
            if (!self.speciesCatalogPromise) self.speciesCatalogPromise = self.loadSpeciesCatalog();
            return Promise.all([self.loadItemCatalog(), self.speciesCatalogPromise]);
        })
        .then(function () {
            return self.migrateLegacyInventory();
        })
        .then(function () {
            return self.migrateLegacyParty();
        })
        .then(function () {
            return self.fetchMapData();
        });
};

Game.prototype.resolveErrorMessage = function (errorInfo) {
    if (!errorInfo) {
        return "Đã xảy ra lỗi khi khởi tạo trò chơi. Vui lòng làm mới trang (F5).";
    }

    // 1. Ưu tiên userMessage nếu có nội dung hợp lệ
    if (typeof errorInfo.userMessage === "string" && errorInfo.userMessage.trim().length > 0) {
        return errorInfo.userMessage.trim();
    }

    // 2. Ánh xạ theo mã type chuẩn hóa (B6)
    if (typeof errorInfo.type === "string") {
        switch (errorInfo.type) {
            case "UNAUTHORIZED":
                return "Phiên đăng nhập đã hết hạn. Đang chuyển hướng đến trang đăng nhập...";
            case "AUTH_TIMEOUT":
                return "Xác thực danh tính quá thời gian chờ (10s). Vui lòng kiểm tra mạng và làm mới trang.";
            case "AUTH_NETWORK_ERROR":
                return "Không thể kết nối đến máy chủ để xác thực tài khoản. Vui lòng kiểm tra mạng.";
            case "AUTH_SERVER_ERROR":
                return "Máy chủ gặp sự cố khi xác thực danh tính. Vui lòng thử lại sau.";
            case "AUTH_DATA_ERROR":
                return "Dữ liệu xác thực không hợp lệ. Vui lòng thử đăng nhập lại.";
            case "INVALID_MAP_NAME":
                return "Bản đồ yêu cầu không tồn tại trong hệ thống. Vui lòng kiểm tra cấu hình.";
            case "STORAGE_ACCESS_ERROR":
                return "Không thể truy cập bộ nhớ trình duyệt. Vui lòng kiểm tra cài đặt quyền riêng tư.";
            case "SAVED_DATA_PARSE_ERROR":
                return "Dữ liệu lưu trữ bị lỗi định dạng. Vui lòng xóa dữ liệu trang hoặc liên hệ hỗ trợ.";
            case "MAP_DATA_ERROR":
                return "Dữ liệu bản đồ không hợp lệ. Vui lòng liên hệ nhà phát triển.";
            case "NETWORK_ERROR":
                return "Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng.";
            case "REQUEST_ABORTED":
                return "Quá trình tải dữ liệu đã bị hủy. Vui lòng tải lại trang.";
            case "JSON_PARSE_ERROR":
                return "Tệp dữ liệu trò chơi bị lỗi định dạng.";
            case "HTTP_ERROR":
                return "Không thể tải tài nguyên trò chơi từ máy chủ.";
        }
    }

    // 3. Fallback theo message của Error thông thường nếu có
    if (typeof errorInfo.message === "string" && errorInfo.message.trim().length > 0) {
        return errorInfo.message.trim();
    }

    if (typeof errorInfo === "string" && errorInfo.trim().length > 0) {
        return errorInfo.trim();
    }

    // 4. Mặc định an toàn, tuyệt đối không bao giờ hiển thị rỗng, undefined hay null
    return "Đã xảy ra lỗi khi khởi tạo trò chơi. Vui lòng làm mới trang (F5).";
};

Game.prototype.showInitError = function (errorInfo) {
    const errorType = (errorInfo && typeof errorInfo.type === "string") ? errorInfo.type : "INIT_ERROR";
    const detail = (errorInfo && typeof errorInfo.technicalDetail === "string")
        ? errorInfo.technicalDetail
        : ((errorInfo && errorInfo.message) || "Unknown error");

    console.error("[Poké-Engine - " + errorType + "]:", detail, errorInfo);

    if (this.$loader) {
        this.$loader.textContent = this.resolveErrorMessage(errorInfo);
        this.$loader.style.display = "flex";
        this.$loader.style.alignItems = "center";
        this.$loader.style.justifyContent = "center";
        this.$loader.style.color = "#ffffff";
        this.$loader.style.fontFamily = "monospace";
        this.$loader.style.fontSize = "14px";
        this.$loader.style.padding = "20px";
        this.$loader.style.textAlign = "center";
    }
};

Game.prototype.start = function () {
    this.player = new Player(
        this, 
        this.savedData.x, 
        this.savedData.y, 
        this.savedData.facing, 
        {
            character: this.savedData.character,
            type: 0
        }
    );

    this.player.addToScene();
    this.atlas?.refresh();
    if (this.player.position.x * this.tileSize >= this.level.size.width ||
        this.player.position.y * this.tileSize >= this.level.size.height) {
        this.cameraResetToPlayer();
    }
};

Game.prototype.update = function () {
    if (this.state !== "NORMAL") {
        if (this.mapWalk) this.cancelMapWalk();
        return;
    }
    if (this.mapWalk) {
        this.followMapWalk();
        this.updatePortalHint();
        return;
    }

    if (this.key.isDown(this.key.UP) || this.key.isDown(this.key.W))
        this.player.walk("up");
    else if (this.key.isDown(this.key.DOWN) || this.key.isDown(this.key.S))
        this.player.walk("down");

    if (this.key.isDown(this.key.LEFT) || this.key.isDown(this.key.A))
        this.player.walk("left");
    else if (this.key.isDown(this.key.RIGHT) || this.key.isDown(this.key.D)) 
        this.player.walk("right");

    this.updatePortalHint();
};

// Tìm NPC theo tọa độ ô tile (x, y)
Game.prototype.getNpcAt = function (x, y) {
    if (!this.npcs || !Array.isArray(this.npcs)) return null;
    for (let i = 0; i < this.npcs.length; i++) {
        const npc = this.npcs[i];
        if (npc && npc.collision !== false && npc.position && npc.position.x === x && npc.position.y === y) {
            return npc;
        }
    }
    return null;
};

// Tính tọa độ ô ngay trước mặt người chơi dựa theo hướng nhìn
Game.prototype.getTileInFrontOfPlayer = function () {
    if (!this.player || !this.player.position) return { x: 0, y: 0 };
    const pos = { x: this.player.position.x, y: this.player.position.y };
    switch (this.player.position.facing) {
        case "up":
            pos.y--;
            break;
        case "down":
            pos.y++;
            break;
        case "left":
            pos.x--;
            break;
        case "right":
            pos.x++;
            break;
    }
    return pos;
};

// Lấy đối tượng NPC đang đứng đối diện người chơi nếu có
Game.prototype.getNpcInFront = function () {
    const frontTile = this.getTileInFrontOfPlayer();
    return this.getNpcAt(frontTile.x, frontTile.y);
};

// Lấy portal người chơi đang đứng trên hoặc đứng cạnh (theo hướng nhìn)
Game.prototype.getTransitionAtPlayer = function () {
    if (!Array.isArray(this.portals) || !this.player || !this.player.position) return null;
    const position = this.player.position;
    let target = { x: position.x, y: position.y };
    for (let i = 0; i < this.portals.length; i++) {
        const portal = this.portals[i];
        if (portal.tile.x === target.x && portal.tile.y === target.y) return portal;
    }

    switch (position.facing) {
        case "up": target.y--; break;
        case "down": target.y++; break;
        case "left": target.x--; break;
        case "right": target.x++; break;
        default: return null;
    }

    for (let i = 0; i < this.portals.length; i++) {
        const portal = this.portals[i];
        if (portal.tile.x === target.x && portal.tile.y === target.y) return portal;
    }
    return null;
};

// Hiển thị tên nơi đến khi người chơi đứng trên hoặc cạnh portal.

// Hiển thị tên nơi đến khi người chơi đứng trên hoặc cạnh portal.
// Tên đọc từ world.json qua this.portals[i].displayName — không hardcode.
Game.prototype.updatePortalHint = function () {
    if (!this.$portalHint || !this.$portalHint.parentNode) {
        this.$portalHint = document.querySelector("#portal-hint");
    }
    if (!this.$portalHint) return;

    if (this.$portalHint.getAttribute("data-disabled") === "true") {
        this.$portalHint.style.display = "none";
        return;
    }

    if (this.state !== "NORMAL") {
        this.$portalHint.style.display = "none";
        return;
    }

    const portal = this.getTransitionAtPlayer();
    if (portal && portal.displayName) {
        const next = this.lockedMaps?.includes(portal.target.mapId) ?
            "🔒 " + portal.displayName + " · Hoàn thành nhiệm vụ cốt truyện" : portal.displayName + " · Chạm cổng hoặc Space";
        if (this.$portalHint.textContent !== next) {
            this.$portalHint.textContent = next;
        }
        this.$portalHint.style.display = "block";
    } else {
        this.$portalHint.style.display = "none";
    }
};

// Mở khung thoại với NPC
Game.prototype.openDialogue = function (npc) {
    if (!npc) return;
    this.quests?.talk(npc);
    this.state = "DIALOGUE";
    if (this.player) this.player.stop = true;
    if (this.key && this.key._pressed) this.key._pressed = {};

    if (npc.setFacing && this.player && this.player.position) {
        const oppositeFacing = { up:"down", down:"up", left:"right", right:"left" };
        const newFacing = oppositeFacing[this.player.position.facing];
        if (newFacing) npc.setFacing(newFacing);
    }

    let lines = (npc.dialogue && Array.isArray(npc.dialogue) && npc.dialogue.length > 0)
        ? [...npc.dialogue]
        : ["..."];

    const hasChosenStarter = (this.pokemonPartyService && typeof this.pokemonPartyService.isStarterChosen === "function")
        ? this.pokemonPartyService.isStarterChosen()
        : (this.pokemonPartyService ? this.pokemonPartyService.hasStarter() : false);

    if (npc.id === "guide-leaf" && !hasChosenStarter) {
        lines = [
            "Chào mừng bạn đến với thế giới Pokémon!",
            "Bạn vẫn chưa có người bạn đồng hành nào đúng không?",
            "Hãy chọn 1 trong 3 Pokémon khởi đầu để bắt đầu cuộc hành trình nhé!"
        ];
    } else if (npc.id === "guide-leaf" && hasChosenStarter) {
        const lead = this.pokemonPartyService ? this.pokemonPartyService.getLeadPokemon() : null;
        lines = [
            `Chào bạn! Bạn và ${lead ? lead.name : "Pokémon của bạn"} trông rất hòa hợp đấy!`,
            "Thị trấn này rất yên bình. Hãy dùng các phím WASD để dạo quanh và phím X để xem Pokédex nhé!",
            "Chúc bạn có một chuyến hành trình tuyệt vời!"
        ];
    }
    this.activeDialogue = { npc: npc, lines: lines, index: 0 };

    // Đảm bảo $dialogueBox có trước khi append #dialogue-name
    if (!this.$dialogueBox) this.$dialogueBox = document.querySelector("#dialogue-box");

    // Tạo & hiển thị tên NPC (không hardcode tên — đọc từ npc.name)
    let nameEl = document.querySelector("#dialogue-name");
    if (!nameEl && this.$dialogueBox) {
        nameEl = document.createElement("div");
        nameEl.id = "dialogue-name";
        this.$dialogueBox.appendChild(nameEl);
    }
    if (nameEl) {
        nameEl.textContent = (typeof npc.name === "string" && npc.name.trim())
            ? npc.name.trim()
            : "NPC";
    }

    // Dùng lại nhật ký để nhận và trả nhiệm vụ của đúng NPC, không làm gián đoạn chọn starter.
    if(this.$dialogueBox){
        this.$dialogueBox.querySelector('.npc-jobs')?.remove();
        if(this.quests&&hasChosenStarter){
            const jobs=document.createElement('button');
            jobs.className='npc-jobs';
            jobs.textContent='Nhiệm vụ';
            jobs.onclick=e=>{
                e.stopPropagation();
                this.closeDialogue();
                this.quests.focusNpc={id:npc.id,map:this.savedData.map,name:npc.name};
                this.modalManager.openModal('quests');
            };
            this.$dialogueBox.append(jobs);
        }
    }
    this.renderDialogueText(lines[0]);
    if (this.$dialogueBox) this.$dialogueBox.style.display = "block";
};
// Hiển thị nội dung câu thoại
Game.prototype.renderDialogueText = function (text) {
    if (!this.$dialogueText) {
        this.$dialogueText = document.querySelector("#dialogue-text");
    }
    if (this.$dialogueText) {
        this.$dialogueText.textContent = text || "";
    }
};

// Chuyển sang câu thoại kế tiếp hoặc đóng khung thoại khi hết câu
Game.prototype.advanceDialogue = function () {
    if (!this.activeDialogue) {
        this.closeDialogue();
        return;
    }

    this.activeDialogue.index++;
    if (this.activeDialogue.index < this.activeDialogue.lines.length) {
        this.renderDialogueText(this.activeDialogue.lines[this.activeDialogue.index]);
    } else {
        this.closeDialogue();
    }
};

// Đóng khung thoại và trả quyền điều khiển cho người chơi
Game.prototype.closeDialogue = function () {
    const hasChosenStarter = (this.pokemonPartyService && typeof this.pokemonPartyService.isStarterChosen === "function")
        ? this.pokemonPartyService.isStarterChosen()
        : (this.pokemonPartyService ? this.pokemonPartyService.hasStarter() : false);
    const wasStarterPrompt = this.activeDialogue && this.activeDialogue.npc && this.activeDialogue.npc.id === "guide-leaf" && !hasChosenStarter;

    this.state = "NORMAL";
    this.activeDialogue = null;

    // Trả lại quyền di chuyển cho người chơi (DLG-05)
    if (this.player) {
        this.player.stop = false;
    }

    if (!this.$dialogueBox) {
        this.$dialogueBox = document.querySelector("#dialogue-box");
    }
    if (this.$dialogueBox) {
        this.$dialogueBox.style.display = "none";
    }
    if (this.key && this.key._pressed) {
        this.key._pressed = {};
    }

    if (wasStarterPrompt && this.modalManager) {
        setTimeout(() => {
            this.modalManager.openModal("starter_select");
        }, 50);
    }
};

// Nạp danh mục species thật để dựng Pokémon hoang dã trên overworld.
Game.prototype.loadSpeciesCatalog = function () {
    const self = this;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(function () { controller.abort(); }, 10000) : null;
    return fetch("/api/economy/pokemon-catalog", {
        method: "GET",
        headers: { "Accept": "application/json", "X-Expected-Uid": this.savedData.userId },
        credentials: "same-origin",
        signal: controller ? controller.signal : undefined
    })
        .then(function (res) {
            return res.json().catch(function () { return null; }).then(function (payload) {
                if (timeoutId) clearTimeout(timeoutId);
                if (res.status === 401) {
                    window.location.href = "/login";
                    throw { type: "POKEMON_CATALOG_LOAD_ERROR", status: 401, userMessage: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tải dữ liệu Pokémon mới nhất." };
                }
                if (payload?.code === "EXPECTED_UID_MISMATCH") {
                    throw { type: "POKEMON_CATALOG_LOAD_ERROR", status: 409, userMessage: "Tài khoản đã thay đổi. Hãy tải lại game để tiếp tục." };
                }
                const moveCatalogFailure = payload && typeof payload.code === "string" && payload.code.indexOf("POKEMON_MOVE_CATALOG_") === 0;
                if (moveCatalogFailure) {
                    throw {
                        type: "POKEMON_CATALOG_LOAD_ERROR",
                        status: res.status,
                        technicalDetail: payload.code + ": " + (payload.message || "Move data is unavailable."),
                        userMessage: "Không thể tải Move Catalog hoặc Learnset Gen 6 vì dữ liệu bị thiếu hoặc không hợp lệ. Game chưa được mở; vui lòng báo quản trị viên kiểm tra dữ liệu chiêu thức."
                    };
                }
                if (!res.ok || !payload || payload.success !== true || !payload.data || !Array.isArray(payload.data.pokemon)) {
                    throw { type: "POKEMON_CATALOG_LOAD_ERROR", status: res.status, userMessage: "Không thể tải dữ liệu Pokémon mới nhất. Game chưa được mở để tránh dùng metadata cũ. Vui lòng thử tải lại." };
                }
                const moveCatalog = payload.data.moves;
                const learnsets = payload.data.learnsets;
                const versionGroups = ["x-y", "omega-ruby-alpha-sapphire"];
                const validCatalogDocument = function (data, collectionName) {
                    return data && typeof data === "object" && data.schemaVersion === 1 && data.generation === 6 &&
                        Array.isArray(data.versionGroups) && versionGroups.every((group, index) => data.versionGroups[index] === group) &&
                        Array.isArray(data[collectionName]);
                };
                if (!validCatalogDocument(moveCatalog, "moves") || !validCatalogDocument(learnsets, "species")) {
                    throw {
                        type: "POKEMON_CATALOG_LOAD_ERROR",
                        status: res.status,
                        technicalDetail: "POKEMON_MOVE_CATALOG_INVALID: response is missing a valid Gen 6 Move Catalog or Learnset.",
                        userMessage: "Move Catalog hoặc Learnset Gen 6 bị thiếu hoặc không hợp lệ. Game chưa được mở; vui lòng báo quản trị viên kiểm tra dữ liệu chiêu thức."
                    };
                }
                return payload.data;
            });
        })
        .then(function (catalogData) {
            self.speciesCatalog = catalogData.pokemon;
            self.moveCatalog = catalogData.moves;
            self.battleSkills = catalogData.battleSkills;
            self.growthRevision=catalogData.growthRevision;
            self.pokemonLearnsets = catalogData.learnsets;
            window.PokeEvolutionRules?.applyOverrides(catalogData.evolution,catalogData.caps,catalogData.growth);
            if (typeof PokePokemonInstance !== "undefined" && typeof PokePokemonInstance.configureMoveCatalog === "function") {
                PokePokemonInstance.configureMoveCatalog(self.moveCatalog, self.pokemonLearnsets, "omega-ruby-alpha-sapphire");
            }
            return catalogData.pokemon;
        })
        .catch(function (error) {
            if (timeoutId) clearTimeout(timeoutId);
            if (error && error.type === "POKEMON_CATALOG_LOAD_ERROR") throw error;
            const timedOut = (error && error.name === "AbortError") || (controller && controller.signal.aborted);
            throw {
                type: "POKEMON_CATALOG_LOAD_ERROR",
                status: 0,
                technicalDetail: timedOut ? "Pokémon catalog request timed out" : (error && error.message ? error.message : "Network error"),
                userMessage: timedOut
                    ? "Tải dữ liệu Pokémon quá thời gian chờ. Game chưa được mở; vui lòng thử lại."
                    : "Không thể kết nối để tải dữ liệu Pokémon. Game chưa được mở; vui lòng kiểm tra mạng rồi thử lại."
            };
        });
};

Game.CHARACTER_MAX_LEVEL = 100;
Game.CHARACTER_EXP_PER_LEVEL = 50;

Game.prototype.getCharacterExpToNextLevel = function (level) {
    const currentLevel = Number.isInteger(level)
        ? level
        : (this.savedData && Number.isInteger(this.savedData.characterLevel) ? this.savedData.characterLevel : 1);
    return currentLevel >= Game.CHARACTER_MAX_LEVEL ? 0 : currentLevel * Game.CHARACTER_EXP_PER_LEVEL;
};

Game.prototype.getCharacterProgressStorageKey = function (userId) {
    const ownerId = userId || (this.savedData && this.savedData.userId) || "guest";
    return "poke_proto_" + ownerId + "_character_progress";
};

Game.prototype.applyServerCharacter = function (progress) {
    // Phản hồi chậm của nhật ký hoặc biên nhận cũ không được hạ cấp hiển thị.
    if (!progress || progress.revision < (this.characterRevision || 0)) return;
    this.characterRevision = progress.revision;
    this.savedData.characterLevel = progress.level;
    this.savedData.characterExp = progress.exp;
    this.hud?.updateCharacterProgress?.();
};

Game.prototype.loadCharacterProgress = function (userId) {
    this.characterRevision = 0;
    if (!this.savedData) this.savedData = {};
    this.savedData.userId = userId || this.savedData.userId || null;
    this.savedData.characterLevel = 1;
    this.savedData.characterExp = 0;

    if (typeof localStorage !== "undefined") {
        try {
            const raw = localStorage.getItem(this.getCharacterProgressStorageKey(userId));
            if (raw) {
                const progress = JSON.parse(raw);
                if (progress && Number.isFinite(progress.level)) {
                    this.savedData.characterLevel = Math.min(Game.CHARACTER_MAX_LEVEL, Math.max(1, Math.floor(progress.level)));
                }
                if (progress && Number.isFinite(progress.exp) && progress.exp >= 0) {
                    this.savedData.characterExp = Math.floor(progress.exp);
                }
            }
        } catch (err) {
            console.warn("[Game] Không thể đọc tiến trình cấp nhân vật:", err && (err.message || err));
        }
    }

    if (this.savedData.characterLevel >= Game.CHARACTER_MAX_LEVEL) this.savedData.characterExp = 0;
    if (this.hud && typeof this.hud.updateCharacterProgress === "function") {
        this.hud.updateCharacterProgress();
    }
    return {
        level: this.savedData.characterLevel,
        exp: this.savedData.characterExp
    };
};

Game.prototype.saveCharacterProgress = function () {
    if (!this.savedData) return false;
    const progress = {
        level: Math.min(Game.CHARACTER_MAX_LEVEL, Math.max(1, Math.floor(this.savedData.characterLevel || 1))),
        exp: Math.max(0, Math.floor(this.savedData.characterExp || 0))
    };
    if (progress.level >= Game.CHARACTER_MAX_LEVEL) progress.exp = 0;
    this.savedData.characterLevel = progress.level;
    this.savedData.characterExp = progress.exp;

    if (typeof localStorage === "undefined") return false;
    try {
        localStorage.setItem(this.getCharacterProgressStorageKey(), JSON.stringify(progress));
    } catch (err) {
        console.warn("[Game] Không thể lưu tiến trình cấp nhân vật:", err && (err.message || err));
        return false;
    }
    return true;
};

Game.prototype.gainCharacterExperience = function (amount) {
    if (!this.savedData) return null;
    let level = Number.isInteger(this.savedData.characterLevel)
        ? Math.min(Game.CHARACTER_MAX_LEVEL, Math.max(1, this.savedData.characterLevel)) : 1;
    let exp = Number.isFinite(this.savedData.characterExp) && this.savedData.characterExp >= 0
        ? Math.floor(this.savedData.characterExp) : 0;
    const previousLevel = level;
    const gained = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
    let expGained = gained;

    if (level >= Game.CHARACTER_MAX_LEVEL) {
        exp = 0;
        expGained = 0;
    } else {
        exp += gained;
        while (level < Game.CHARACTER_MAX_LEVEL && exp >= level * Game.CHARACTER_EXP_PER_LEVEL) {
            exp -= level * Game.CHARACTER_EXP_PER_LEVEL;
            level++;
        }
        if (level >= Game.CHARACTER_MAX_LEVEL) exp = 0;
    }

    this.savedData.characterLevel = level;
    this.savedData.characterExp = exp;
    if (expGained > 0) this.saveCharacterProgress();
    if (this.hud && typeof this.hud.updateCharacterProgress === "function") {
        this.hud.updateCharacterProgress();
    }
    return {
        expGained: expGained,
        previousLevel: previousLevel,
        newLevel: level,
        levelsGained: level - previousLevel,
        exp: exp,
        atLevelCap: level >= Game.CHARACTER_MAX_LEVEL
    };
};

// Xử lý sự kiện sau khi người chơi bước đi hoàn chỉnh một ô tile (Wild Encounter Hook)
Game.prototype.onPlayerStep = function (pos) {
    // Random step encounters are disabled: wild Pokémon now come only from the
    // per-map configuration and are visible/interactable on the overworld.
    void pos;
};

// Xử lý khi nhấn phím tương tác Space hoặc Enter
Game.prototype.handleInteraction = function () {
    if (this.state === "DIALOGUE") {
        this.advanceDialogue();
    } else if (this.state === "NORMAL") {
        if (this.player && this.player.walkInProgress) {
            return;
        }
        const transition = this.getTransitionAtPlayer();
        if (transition) {
            this.transitionMap(transition.id);
            return;
        }
        const npc = this.getNpcInFront();
        if (npc) {
            this.openDialogue(npc);
        }
    }
};

Game.prototype.transitionMap = function (transitionId, fastTravelMapId) {
    const self = this;
    if (this.state !== "NORMAL" || !this.player || this.player.walkInProgress || !this.worldRegistry) {
        return Promise.resolve(false);
    }

    const currentMap = this.worldRegistry.maps[this.savedData.map];
    const transitions = currentMap && Array.isArray(currentMap.transitions) ? currentMap.transitions : [];
    const transition = fastTravelMapId
        ? { target: { mapId: fastTravelMapId, spawnId: "default" } }
        : transitions.find(item => item.id === transitionId);
    if (!transition || (!fastTravelMapId && this.getTransitionAtPlayer()?.id !== transitionId)) {
        return Promise.resolve(false);
    }

    const targetMap = this.worldRegistry.maps[transition.target.mapId];
    const spawn = targetMap && targetMap.spawnPoints && targetMap.spawnPoints[transition.target.spawnId];
    if (!targetMap || !spawn) {
        return Promise.resolve(false);
    }

    this.state = "TRANSITION";
    this.player.stop = true;
    if (this.key && this.key._pressed) this.key._pressed = {};
    if (this._savePositionTimer) {
        clearTimeout(this._savePositionTimer);
        this._savePositionTimer = null;
    }

    let committed = false;
    let preparedState = null;
    const pendingSave = this._positionSavePromise || Promise.resolve();
    return Promise.resolve(pendingSave)
        .then(function () {
            return self.prepareMap(transition.target.mapId);
        })
        .then(function (prepared) {
            if (!self.isPreparedTileWalkable(prepared, spawn.x, spawn.y)) {
                throw new Error("Spawn đích không đi được trên collision map.");
            }
            preparedState = prepared;
            return self.requestServerMapTransition(transitionId, fastTravelMapId);
        })
        .then(function (serverState) {
            if (!serverState || serverState.mapId !== transition.target.mapId) {
                throw new Error("Server returned an unexpected destination map.");
            }
            self.cancelCameraMotion();
            self.activeDialogue = null;
            if (self.$dialogueBox) self.$dialogueBox.style.display = "none";
            self.clearOnlinePlayers();
            self.applyPreparedMap(preparedState);
            self.player.setTilePosition(spawn.x, spawn.y, spawn.facing);
            self.savedData.x = spawn.x;
            self.savedData.y = spawn.y;
            self.savedData.facing = spawn.facing;
            self.cameraResetToPlayer();
            self.atlas?.refresh();
            self.quests?.schedule();
            self.addOnlinePlayerSnapshot(serverState.players || []);
            committed = true;
            self.key._pressed = {};
            return self.savePosition().then(function () {
                return true;
            }).catch(function (saveError) {
                console.warn("[Poké-Engine] Position save after map transition failed:", saveError.message || saveError);
                self.scheduleSavePosition();
                return true;
            }).finally(function () {
                // Giữ ô xuất hiện cho đến khi server kiểm tra xong lần lưu chuyển map.
                self.state = "NORMAL";
                self.player.stop = false;
            });
        })
        .catch(function (err) {
            if (!committed) {
                self.state = "NORMAL";
                if (self.player) self.player.stop = false;
                if (self.key && self.key._pressed) self.key._pressed = {};
                console.warn("[Poké-Engine] Map transition rejected:", err && (err.message || err));
            }
            return false;
        });
};

// Thiết lập lắng nghe phím Space / Enter an toàn, chống auto-repeat
Game.prototype.setupInteractionListener = function () {
    const self = this;
    document.addEventListener("keydown", function (e) {
        if (e.keyCode === 32 || e.keyCode === 13) {
            const target = e.target;
            if (target?.closest?.("#btn-logout, [data-capture-recovery-action]"))
                return;

            e.preventDefault();
            if (!e.repeat) {
                self.handleInteraction();
            }
        }
    }, false);
};

Game.prototype.$release = function () {
    // Tạo #portal-hint nếu HTML chưa có — tránh phải sửa file HTML.
    if (!document.querySelector("#portal-hint")) {
        const hint = document.createElement("div");
        hint.id = "portal-hint";
        const levelEl = document.querySelector("#level");
        if (levelEl) levelEl.appendChild(hint);
    }
    this.$portalHint = document.querySelector("#portal-hint");

    this.keyBoardListener();
    this.setupInteractionListener();
    this.socketListener();

    // Khởi tạo hệ thống Modern RPG UI (HUD, Inventory, Equipment, Character, Pokémon)
    if (typeof PokeInventoryService !== "undefined" && typeof PokeModalManager !== "undefined") {
        this.inventoryService = new PokeInventoryService(
            this.savedData ? this.savedData.userId : null,
            this.economySnapshot
        );
        this.modalManager = new PokeModalManager(this);
        this.hud = new PokeModernHUD(this, this.modalManager, this.inventoryService);
        this.inventoryUI = new PokeInventoryUI(this.modalManager, this.inventoryService, this.hud);
        this.shopUI = (typeof PokeShopUI !== "undefined")
            ? new PokeShopUI(this.modalManager, this.inventoryService)
            : null;
        this.itemEncyclopediaUI = (typeof PokeItemEncyclopediaUI !== "undefined")
            ? new PokeItemEncyclopediaUI(this.modalManager, this.inventoryService)
            : null;
        this.equipmentUI = new PokeEquipmentUI(this.modalManager, this.inventoryService);
        this.characterUI = new PokeCharacterUI(this, this.modalManager, this.inventoryService);
        const userId = this.savedData ? this.savedData.userId : "guest";
        this.pokedexProgressService = (typeof PokePokedexProgressService !== "undefined") ? new PokePokedexProgressService(userId) : null;
        if (this.pokedexProgressService && typeof this.pokedexProgressService.syncWithServer === "function") {
            this.pokedexProgressService.syncWithServer().then(() => {
                if (this.modalManager && this.modalManager.activeModal === "pokedex") {
                    this.modalManager.showModalContent("pokedex");
                }
            });
        }
        this.pokemonPartyService = (typeof PokePokemonPartyService !== "undefined")
            ? new PokePokemonPartyService(this, this.pokedexProgressService, userId, this.speciesCatalog, this.partySnapshot, {
                deferLegacyMoves: typeof PokeCaptureRecoveryService !== "undefined" && userId !== "guest"
            })
            : null;
        // Chỉ so sánh thành viên, loài và cấp độ. Hồi HP thụ động không cần tải lại nhiệm vụ mỗi lần HP thay đổi.
        if (this.pokemonPartyService && this.quests) {
            let previous="";
            this.pokemonPartyService.onChange(()=>{
                const signature=this.pokemonPartyService.party.map(m=>[m.instanceId,m.speciesId,m.level].join(":")).join(",");
                if (signature!==previous) this.quests.schedule();
                previous=signature;
            });
        }
        if (typeof PokeCaptureRecoveryService !== "undefined" && this.pokemonPartyService && userId !== "guest") {
            this.captureRecovery = new PokeCaptureRecoveryService({
                userId,
                partyService: this.pokemonPartyService,
                inventoryService: this.inventoryService,
                progressService: this.pokedexProgressService,
                isCurrentSession: () => this.savedData?.userId === userId
            });
        }
        this.pokemonUI = new PokePokemonUI(this, this.modalManager);
        this.pokedexUI = new PokePokedexUI(this, this.modalManager, this.pokedexProgressService);
        this.starterSelectionUI = (typeof PokeStarterSelectionUI !== "undefined") ? new PokeStarterSelectionUI(this, this.modalManager, this.pokemonPartyService, this.pokedexProgressService) : null;
        this.miniBattleUI = (typeof PokeMiniBattleUI !== "undefined") ? new PokeMiniBattleUI(
            this, this.pokemonPartyService, this.pokedexProgressService, this.inventoryService, this.captureRecovery
        ) : null;
        if (this.captureRecovery) this.setupCaptureRecoveryNotice();
        this.encounterCooldown = 5;
        if (!Array.isArray(this.speciesCatalog)) this.speciesCatalog = [];
        if (!this.speciesCatalogPromise) {
            this.speciesCatalogPromise = this.loadSpeciesCatalog();
        }
    }

    const frame = () => {
        // Vẽ nốt bước hiện tại trước khi đọc hướng mới. Giữ phím liên tục vẫn chỉ bắt đầu bước kế khi đã tới đúng ô.
        this.player?.renderStep(performance.now());
        if (!this.player?.walkInProgress && !document.hidden) this.update();
        this._frame = requestAnimationFrame(frame);
    };
    cancelAnimationFrame(this._frame);
    this._frame = requestAnimationFrame(frame);
};

Game.prototype.hasBlockingCapture = function () {
    try {
        return Boolean(this.captureRecovery?.hasBlockingPending());
    } catch (_) {
        // If storage is unavailable, the coordinator refuses new Capture writes.
        return false;
    }
};

Game.prototype.setupCaptureRecoveryNotice = function () {
    const panel = document.createElement("div");
    const status = document.createElement("span");
    const retry = document.createElement("button");
    panel.hidden = true;
    panel.setAttribute("role", "status");
    retry.type = "button";
    retry.setAttribute("data-capture-recovery-action", "");
    retry.textContent = "Thử lại";
    panel.append(status, retry);
    (document.getElementById("trainer-hud") || document.body).appendChild(panel);
    this.captureRecoveryNotice = { panel, status, retry };

    const resume = async (allowConsume) => {
        if (this.state === "BATTLE" || this.captureRecovery.inFlight) return;
        retry.disabled = true;
        try {
            const result = await this.captureRecovery.resume({ allowConsume });
            this.updateCaptureRecoveryNotice(result);
        } finally {
            retry.disabled = false;
        }
    };
    retry.addEventListener("click", () => resume(true));
    const pendingPrefix = "poke_proto_" + encodeURIComponent(this.captureRecovery.userId) + "_capture_";
    window.addEventListener("storage", (event) => {
        if ((event.key === null || event.key.startsWith(pendingPrefix)) &&
            this.state !== "BATTLE" && !this.captureRecovery.inFlight) {
            this.pokemonPartyService.setCapturePending(this.hasBlockingCapture());
            this.updateCaptureRecoveryNotice();
        }
    });
    this.pokemonPartyService.setCapturePending(this.hasBlockingCapture());
    this.updateCaptureRecoveryNotice();
    if (!panel.hidden) resume(false);
};

Game.prototype.updateCaptureRecoveryNotice = function (result) {
    if (!this.captureRecoveryNotice || this.captureRecovery.userId !== this.savedData?.userId) return;
    const { panel, status, retry } = this.captureRecoveryNotice;
    let hasPending = false;
    try {
        hasPending = this.captureRecovery.listPending().length > 0;
    } catch (_) {
        // Capture checks storage again before a new throw. Ordinary gameplay remains available.
    }
    const endMessages = {
        acquired: "Đã đồng bộ Pokémon vừa bắt.",
        missed: "Lượt ném đã kết thúc. Pokémon thoát khỏi bóng.",
        refunded: "Bóng đã được hoàn lại."
    };
    panel.hidden = this.state === "BATTLE" || (!hasPending && !endMessages[result?.status]);
    retry.hidden = !hasPending;
    retry.textContent = result?.status === "awaiting_confirmation" ? "Tiếp tục lượt đã lưu" : "Thử lại";
    status.textContent = result?.message || (hasPending
        ? "Lượt bắt Pokémon còn chờ đồng bộ. "
        : endMessages[result?.status] || "");
};

// ===========================================================================
// POSITION PERSISTENCE – Lưu vị trí người chơi lên Firestore (POS-01)
// Debounce 2000ms với server cũ. Khi có điều phối bước, phân tán lượt ghi sau khi dừng.
// Tọa độ được tính theo đơn vị tile (integer), không phải pixel
// ===========================================================================

Game.prototype._savePositionTimer = null;
Game.prototype._lastSavedPosition = null;

// Gửi vị trí hiện tại lên server ngay lập tức (dùng khi logout)
Game.prototype.savePosition = function (callback, scheduled = false) {
    if (!this.player || !this.player.position) {
        if (typeof callback === "function") callback(null);
        return Promise.resolve(null);
    }

    const pos = {
        x: this.player.position.x,
        y: this.player.position.y,
        map: this.savedData ? (this.savedData.map || "test") : "test",
        facing: this.player.position.facing || "down"
    };

    function getCsrfToken() {
        var match = document.cookie.match(/(?:^|;\s*)poke\.csrf=([^;]+)/);
        if (match && match[1]) {
            return decodeURIComponent(match[1].trim());
        }
        return "";
    }

    var self = this;
    const previousSave = this._positionSavePromise || Promise.resolve();
    const socketId = this.socket?.id;
    const savePromise = Promise.resolve(previousSave).catch(function () {}).then(function () {
        // Một lần tự lưu có thể đã chờ ghi trước đó qua cả lần đổi ô hoặc đổi socket.
        if (scheduled && (!self.socket?.connected || self.socket.id !== socketId ||
            self.awaitingPosition || self.player.walkInProgress || self.savedData.map !== pos.map ||
            self.player.position.x !== pos.x || self.player.position.y !== pos.y)) return null;
        // Không gửi nếu vị trí không thay đổi so với lần lưu cuối.
        // So sánh sau khi lần ghi trước đã hoàn tất, kể cả khi vừa quay về ô cũ.
        if (socketId === self._savedSocketId && JSON.stringify(self._lastSavedPosition) === JSON.stringify(pos)) {
            if (typeof callback === "function") callback(null);
            return null;
        }
        return fetch("/api/auth/position", {
            method: "POST",
            keepalive: document.hidden === true,
            headers: {
                "Content-Type": "application/json",
                "x-socket-id": socketId || "",
                "x-csrf-token": getCsrfToken()
            },
            credentials: "same-origin",
            body: JSON.stringify(pos)
        });
    }).then(function (res) {
        if (res === null) return null;
        if (!res.ok) throw new Error("HTTP " + res.status + " while saving player position.");
        self._lastSavedPosition = pos;
        self._savedSocketId = socketId;
        self._positionSavedAt = performance.now();
        if (typeof callback === "function") callback(null);
        return pos;
    }).catch(function (err) {
        console.warn("[Poké-Engine] savePosition failed:", err ? err.message : err);
        if (typeof callback === "function") callback(err);
        throw err;
    });
    // Hàng đợi chỉ chờ lần ghi kết thúc. Lỗi vẫn được trả cho nơi gọi savePosition.
    this._positionSavePromise = savePromise.catch(function () {});
    return savePromise;
};

// Lên lịch lưu sau mỗi bước đi. Tránh để cả phòng cùng xác thực và ghi trong một lượt CPU.
Game.prototype.scheduleSavePosition = function () {
    var self = this;
    if (self.awaitingPosition || !self.socket?.connected || self.moveReadyAt === Infinity) return;
    if (self._savePositionTimer) {
        clearTimeout(self._savePositionTimer);
    }
    const recent = self.movePacing && self._savedSocketId === self.socket?.id &&
        self._lastSavedPosition?.map === self.savedData?.map &&
        performance.now() - self._positionSavedAt < 25000;
    // Gộp các lần nghỉ ngắn. Sau 25 giây, lần dừng kế tiếp lại lưu nhanh.
    const delay = self.movePacing ? (recent ? 12000 : 900) + Math.floor(Math.random() * 600) : 2000;
    self._savePositionTimer = setTimeout(function () {
        self._savePositionTimer = null;
        if (self.awaitingPosition || !self.socket?.connected || self.player?.walkInProgress) return;
        self.savePosition(undefined, true).catch(function () {});
    }, delay);
};
