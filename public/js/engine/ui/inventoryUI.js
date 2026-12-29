/**
 * Inventory UI Component for Poké-Engine
 * Renders 4-category inventory, item details, and handles item usage with anti-spam locks.
 */
(function (global) {
    "use strict";

    const Catalog = (typeof require !== "undefined")
        ? require("./itemCatalog")
        : (global.PokeItemCatalog || {});

    const createItemIconElement = function (item, className) {
        if (!item || !item.sprite) {
            const fallback = document.createElement("span");
            fallback.className = className;
            fallback.textContent = item && item.icon ? item.icon : "📦";
            return fallback;
        }

        const image = document.createElement("img");
        image.className = className;
        image.src = item.sprite;
        image.alt = item.name || "";
        image.width = 32;
        image.height = 32;
        image.style.objectFit = "contain";
        image.style.imageRendering = "pixelated";
        image.addEventListener("error", () => {
            const fallback = document.createElement("span");
            fallback.className = className;
            fallback.textContent = item.icon || "📦";
            image.replaceWith(fallback);
        }, { once: true });
        return image;
    };

    const InventoryUI = function (modalManager, inventoryService, hudInstance) {
        this.modalManager = modalManager;
        this.inventoryService = inventoryService;
        this.hud = hudInstance;

        this.selectedCategory = Catalog.CATEGORIES.RECOVERY;
        this.selectedItemId = null;
        this._isUsingItem = false;

        this.init();
    };

    InventoryUI.prototype.init = function () {
        if (this.modalManager && typeof this.modalManager.registerModal === "function") {
            this.modalManager.registerModal("inventory", {
                render: (onClose) => this.render(onClose),
                onClose: () => this.onClose()
            });
        }

        // Listen for data changes to update active inventory UI reactively
        if (this.inventoryService && typeof this.inventoryService.onChange === "function") {
            this.inventoryService.onChange(() => {
                if (this.modalManager && this.modalManager.activeModal === "inventory") {
                    this.refreshUI();
                }
            });
        }
    };

    InventoryUI.prototype.onClose = function () {
        this.selectedItemId = null;
        // LƯU Ý: Không reset this._isUsingItem ở đây trong lúc mutation server vẫn đang chạy
        // để bảo toàn cơ chế anti-spam và tránh gửi request trùng khi người dùng mở lại modal.
    };

    /**
     * Helper tính toán tổng số loại vật phẩm và tổng số lượng có trong kho.
     * Dùng chung cho cả render footer và test assertion độc lập với DOM.
     */
    InventoryUI.prototype.getInventorySummary = function () {
        if (!this.inventoryService || typeof this.inventoryService.getItems !== "function") {
            return { totalTypes: 0, totalQuantity: 0 };
        }
        const allItems = this.inventoryService.getItems();
        const totalTypes = allItems.length;
        const totalQuantity = allItems.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
        return { totalTypes, totalQuantity };
    };

    /**
     * Helper kiểm tra trạng thái trang bị thực tế dựa trên dữ liệu authoritative từ service.
     */
    InventoryUI.prototype.getItemEquippedStatus = function (itemId) {
        if (!this.inventoryService || typeof this.inventoryService.isEquipped !== "function" || !itemId) {
            return false;
        }
        return this.inventoryService.isEquipped(itemId);
    };

    /**
     * Helper trích xuất thông tin hiển thị chi tiết (effect, stats, equipment) an toàn
     * mà không tự suy diễn hoặc làm crash khi thiếu metadata tùy chọn.
     */
    InventoryUI.prototype.getItemDetailDisplay = function (itemId) {
        if (!itemId) return null;
        const itemDef = Catalog.getItem(itemId);
        if (!itemDef) return null;

        const isItemEquipped = this.getItemEquippedStatus(itemId);
        const slotName = itemDef.isEquipment && itemDef.equipmentSlot
            ? (Catalog.EQUIPMENT_SLOT_NAMES && Catalog.EQUIPMENT_SLOT_NAMES[itemDef.equipmentSlot]
                ? Catalog.EQUIPMENT_SLOT_NAMES[itemDef.equipmentSlot]
                : itemDef.equipmentSlot)
            : null;

        const effectDesc = itemDef.effect && typeof itemDef.effect.description === "string"
            ? itemDef.effect.description
            : null;

        const stats = itemDef.isEquipment && itemDef.stats && typeof itemDef.stats === "object"
            ? { ...itemDef.stats }
            : null;

        return {
            id: itemDef.id,
            name: itemDef.name,
            category: itemDef.category,
            description: itemDef.description,
            effectDescription: effectDesc,
            isEquipment: Boolean(itemDef.isEquipment),
            equipmentSlot: itemDef.equipmentSlot || null,
            equipmentSlotName: slotName,
            isEquipped: isItemEquipped,
            stats: stats,
            isUsable: itemDef.isUsable === true,
            unusableReason: itemDef.unusableReason || null
        };
    };

    InventoryUI.prototype.render = function (onClose) {
        const container = document.createElement("div");
        container.className = "rpg-modal-container";
        container.id = "rpg-inventory-modal";

        container.innerHTML = `
            <div class="rpg-modal-header">
                <div class="rpg-modal-title">
                    <span class="rpg-modal-title-icon">🎒</span>
                    <span>Túi đồ</span>
                </div>
                <button type="button" id="rpg-btn-open-shop" class="rpg-btn-primary" title="Mở Cửa hàng Pokémon">🛒 Cửa hàng</button>
                <button type="button" id="rpg-btn-open-item-encyclopedia" class="rpg-btn-primary" title="Tra cứu tất cả vật phẩm">📖 Bách khoa vật phẩm</button>
                <button type="button" class="rpg-modal-close-btn" title="Đóng (ESC)">✕</button>
            </div>
            <div class="rpg-modal-body">
                <form id="rpg-reward-code-form">
                    <label for="rpg-reward-code">Mã thưởng</label>
                    <input id="rpg-reward-code" name="code" type="text" maxlength="40"
                        required autocomplete="off" autocapitalize="characters" spellcheck="false">
                    <button type="submit" class="rpg-btn-primary">Nhận thưởng</button>
                    <p id="rpg-reward-code-status" role="status"></p>
                </form>
                <button type="button" id="rpg-retry-party-item" class="rpg-btn-primary" style="display: none;">
                    Xác nhận lại lượt hồi PP
                </button>
                <!-- Categories Tabs -->
                <div class="rpg-tabs">
                    <button type="button" class="rpg-tab-btn ${this.selectedCategory === Catalog.CATEGORIES.RECOVERY ? "active" : ""}" data-cat="${Catalog.CATEGORIES.RECOVERY}">
                        <span>🧪</span>
                        <span>${Catalog.CATEGORY_NAMES[Catalog.CATEGORIES.RECOVERY]}</span>
                    </button>
                    <button type="button" class="rpg-tab-btn ${this.selectedCategory === Catalog.CATEGORIES.POKEBALL ? "active" : ""}" data-cat="${Catalog.CATEGORIES.POKEBALL}">
                        <span>🔴</span>
                        <span>${Catalog.CATEGORY_NAMES[Catalog.CATEGORIES.POKEBALL]}</span>
                    </button>
                    <button type="button" class="rpg-tab-btn ${this.selectedCategory === Catalog.CATEGORIES.KEY_ITEM ? "active" : ""}" data-cat="${Catalog.CATEGORIES.KEY_ITEM}">
                        <span>🗝️</span>
                        <span>${Catalog.CATEGORY_NAMES[Catalog.CATEGORIES.KEY_ITEM]}</span>
                    </button>
                    <button type="button" class="rpg-tab-btn ${this.selectedCategory === Catalog.CATEGORIES.OTHER ? "active" : ""}" data-cat="${Catalog.CATEGORIES.OTHER}">
                        <span>📦</span>
                        <span>${Catalog.CATEGORY_NAMES[Catalog.CATEGORIES.OTHER]}</span>
                    </button>
                </div>

                <!-- Main Inventory Layout -->
                <div class="rpg-inventory-layout">
                    <div class="rpg-items-grid" id="rpg-items-grid"></div>
                    <div class="rpg-item-detail" id="rpg-item-detail"></div>
                </div>
            </div>
            <div class="rpg-modal-footer">
                <span>Nhấn ESC hoặc bấm [✕] để đóng túi đồ</span>
                <span id="rpg-inventory-total-items" style="color: #4bcffa;">Tổng vật phẩm: 0</span>
            </div>
        `;

        // Bind Close Button
        container.querySelector(".rpg-modal-close-btn").addEventListener("click", onClose);
        const shopBtn = container.querySelector("#rpg-btn-open-shop");
        if (shopBtn) {
            shopBtn.addEventListener("click", () => {
                this.modalManager.openModal("shop");
            });
        }
        const encyclopediaBtn = container.querySelector("#rpg-btn-open-item-encyclopedia");
        if (encyclopediaBtn) {
            encyclopediaBtn.addEventListener("click", () => {
                this.modalManager.openModal("item_encyclopedia");
            });
        }

        const rewardForm = container.querySelector("#rpg-reward-code-form");
        rewardForm.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") event.stopPropagation();
        });
        rewardForm.addEventListener("submit", (event) => {
            event.preventDefault();
            this.submitRewardCode(rewardForm);
        });

        // Bind Tab Clicks
        const tabBtns = container.querySelectorAll(".rpg-tab-btn");
        tabBtns.forEach(btn => {
            btn.addEventListener("click", (e) => {
                const cat = btn.getAttribute("data-cat");
                if (cat && cat !== this.selectedCategory) {
                    this.selectedCategory = cat;
                    this.selectedItemId = null;
                    tabBtns.forEach(b => b.classList.remove("active"));
                    btn.classList.add("active");
                    this.renderItemsGrid(container);
                    this.renderItemDetail(container);
                }
            });
        });

        container.querySelector("#rpg-retry-party-item").addEventListener("click", () => this.submitPartyItem(null));
        this.syncPartyItemRetry(container);
        this.renderItemsGrid(container);
        this.renderItemDetail(container);
        // Chỉ cập nhật nhãn khi phản hồi về để không làm mất số lượng người chơi đang nhập.
        if (global.gameApi && this.hud?.game?.savedData) {
            global.gameApi(this.hud.game, "/api/economy/limits").then(({itemStack})=>{
                this.itemStack=itemStack;
                this.showCapacity(container);
            }).catch(()=>this.showCapacity(container));
        }
        return container;
    };

    InventoryUI.prototype.submitRewardCode = async function (form) {
        const input = form.elements.code;
        const button = form.querySelector("button");
        const status = form.querySelector("[role='status']");
        if (button.disabled) return;
        button.disabled = true;
        input.readOnly = true;
        status.textContent = "Đang xác nhận mã thưởng…";
        try {
            const result = await this.inventoryService.redeemRewardCode(input.value);
            if (!result.success) {
                const messages = {
                    REWARD_CODE_NOT_FOUND: "Không tìm thấy mã thưởng.",
                    REWARD_CODE_DISABLED: "Mã thưởng đã được tắt.",
                    REWARD_CODE_EXPIRED: "Mã thưởng đã hết hạn.",
                    REWARD_CODE_EXHAUSTED: "Mã thưởng đã hết lượt nhận.",
                    INVENTORY_LIMIT_EXCEEDED: "Túi đồ vượt giới hạn khi nhận thưởng. Hãy dọn túi rồi thử lại.",
                    BALANCE_LIMIT_EXCEEDED: "Số dư vàng sẽ vượt giới hạn nếu nhận thưởng.",
                    EXPECTED_UID_MISMATCH: "Tài khoản đã thay đổi. Hãy tải lại game trước khi thử lại."
                };
                status.textContent = result.status === 401 || result.status === 403
                    ? "Hãy tải lại hoặc đăng nhập lại rồi nhập cùng mã."
                    : messages[result.code] || (result.status >= 500 || (!result.code && result.status === undefined && result.retriedAfterAmbiguousFailure)
                        ? "Chưa xác nhận được kết quả. Hãy thử lại cùng mã." : result.message);
                return;
            }
            // Đây là nội dung quà từ mã. Chỉ cập nhật số lượng trong túi khi người chơi nhận thư thành công.
            const reward = result.snapshot.reward;
            const parts = reward.gold > 0 ? [`${reward.gold.toLocaleString("vi-VN")} vàng`] : [];
            for (const [id, quantity] of Object.entries(reward.items)) {
                parts.push(`${quantity} × ${Catalog.getItem(id)?.name || id}`);
            }
            status.textContent = (result.alreadyProcessed ? "Mã này đã được ghi nhận. " : "Đã gửi vào Hộp thư · ") + parts.join(", ") + ".";
            const link=document.createElement("button");
            link.type="button";
            link.className="mail-action";
            link.textContent="Mở Hộp thư";
            link.onclick=()=>this.modalManager.openModal("mailbox");
            status.append(" ",link);
            input.value = "";
        } catch (error) {
            status.textContent = "Chưa xác nhận được kết quả. Hãy thử lại cùng mã.";
        } finally {
            input.readOnly = false;
            button.disabled = false;
        }
    };

    InventoryUI.prototype.syncPartyItemRetry = function (container) {
        const retry = container.querySelector("#rpg-retry-party-item");
        if (!retry) return;
        const pending = this.hud?.game?.pokemonPartyService?.getPendingPartyItem?.();
        retry.style.display = pending ? "" : "none";
        retry.disabled = this._isUsingItem;
        const item = Catalog.getItem(pending?.itemId);
        const hasNamedRetry = ["RARE_CANDY", "EXP_CANDY", "EVOLUTION_STONE"].includes(item?.effect?.type);
        retry.textContent = hasNamedRetry ? `Xác nhận lượt dùng ${item.name}` : "Xác nhận lượt hồi PP";
    };

    InventoryUI.prototype.submitPartyItem = async function (selection) {
        const party = this.hud?.game?.pokemonPartyService;
        if (this._isUsingItem || !party) return;
        this._isUsingItem = true;
        this.refreshUI();
        try {
            const result = await this.inventoryService.usePartyItem(party, selection);
            this.modalManager.showToast(result.message);
        } catch {
            this.modalManager.showToast("Chưa xác nhận được lượt dùng vật phẩm. Hãy kiểm tra trong Túi đồ.");
        } finally {
            this._isUsingItem = false;
            this.refreshUI();
        }
    };

    InventoryUI.prototype.renderPpRecovery = function (controls, item, party) {
        if (!party) return;
        const pokemonSelect = document.createElement("select");
        const moveSelect = document.createElement("select");
        pokemonSelect.setAttribute("aria-label", "Pokémon hồi PP");
        moveSelect.setAttribute("aria-label", "Chiêu hồi PP");
        const label = document.createElement("p");
        label.textContent = item.effect.target === "move" ? "Chọn Pokémon và chiêu để hồi PP" : "Chọn Pokémon để hồi PP cho các chiêu";
        const preview = document.createElement("p");
        preview.setAttribute("aria-live", "polite");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "rpg-btn-primary";
        button.textContent = this._isUsingItem ? "Đang xử lý…" : "Hồi PP";
        const members = party.getParty();
        const moveById = new Map((this.hud?.game?.moveCatalog?.moves || []).map((move) => [move.id, move]));
        for (const pokemon of members) pokemonSelect.append(new Option(pokemon.name, pokemon.instanceId));
        const singleMove = item.effect.target === "move";
        moveSelect.hidden = !singleMove;
        let previews = [];

        const updatePreview = () => {
            const selected = singleMove ? previews.filter((move) => move.id === moveSelect.value) : previews;
            const missing = selected.filter((move) => move.after > move.before);
            const pending = party.getPendingPartyItem();
            preview.textContent = pending ? "Hãy xác nhận lượt dùng vật phẩm đang chờ."
                : missing.length ? missing.map((move) => `${move.name} ${move.before} → ${move.after}/${move.maxPp} PP`).join(" · ")
                    : "Pokémon này không có chiêu cần hồi PP.";
            button.disabled = this._isUsingItem || Boolean(pending) || missing.length === 0;
        };
        const updateMoves = () => {
            const selected = members.find((pokemon) => pokemon.instanceId === pokemonSelect.value);
            previews = [];
            moveSelect.replaceChildren();
            for (const move of selected?.moves || []) {
                const data = moveById.get(move.moveId);
                const maxPp = data?.versionGroups?.["omega-ruby-alpha-sapphire"]?.pp;
                if (!Number.isSafeInteger(maxPp)) continue;
                const name = data.name || move.moveId;
                const before = move.currentPp;
                previews.push({ id: move.moveId, name, before, after: Math.min(maxPp, before + item.effect.amount), maxPp });
                moveSelect.append(new Option(`${name} · ${before}/${maxPp} PP`, move.moveId));
            }
            if (singleMove) {
                moveSelect.value = previews.find((move) => move.after > move.before)?.id || moveSelect.value;
            }
            updatePreview();
        };
        pokemonSelect.addEventListener("change", updateMoves);
        moveSelect.addEventListener("change", updatePreview);
        button.addEventListener("click", () => this.submitPartyItem({
            itemId: item.id,
            instanceId: pokemonSelect.value,
            moveId: singleMove ? moveSelect.value : null
        }));
        controls.replaceChildren(label, pokemonSelect, moveSelect, preview, button);
        updateMoves();
    };

    InventoryUI.prototype.renderGrowthCandy = function (controls, item, party) {
        const Instance = global.PokePokemonInstance;
        const isExpCandy = item.effect.type === "EXP_CANDY";
        const pokemonSelect = document.createElement("select");
        pokemonSelect.setAttribute("aria-label", `Pokémon dùng ${item.name}`);
        const preview = document.createElement("p");
        preview.setAttribute("aria-live", "polite");
        const amount=document.createElement("input");
        amount.type="number"; amount.min="1"; amount.max=String(Math.min(999,this.inventoryService.getItemQuantity(item.id)));
        amount.value="1"; amount.setAttribute("aria-label","Số kẹo EXP");
        const movePanel = document.createElement("div");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "rpg-btn-primary";
        button.textContent = this._isUsingItem ? "Đang xử lý…" : `Dùng 1 ${item.name}`;
        const members = party?.getParty() || [];
        const expectedRevision = party?.revision;
        pokemonSelect.append(new Option("Chọn Pokémon", ""));
        for (const member of members) {
            pokemonSelect.append(new Option(`${member.name} · Cấp ${member.level}`, member.instanceId));
        }
        const moveNames = new Map((this.hud?.game?.moveCatalog?.moves || []).map((move) => [move.id, move.name]));
        const choices = new Map();
        const renderPreview = (focusMoveId) => {
            movePanel.replaceChildren();
            button.disabled = true;
            const member = members.find((entry) => entry.instanceId === pokemonSelect.value);
            if (party?.getPendingPartyItem()) {
                preview.textContent = "Hãy xác nhận lượt dùng vật phẩm đang chờ.";
                return;
            }
            if (!Instance || !party?.isReady || !party.isSynchronized) {
                preview.textContent = "Đội hình chưa sẵn sàng.";
                return;
            }
            if(member && !isExpCandy && member.level>=global.PokeEvolutionRules.settings().rare){preview.textContent="Đã đạt giới hạn Kẹo hiếm. Hãy dùng Kẹo EXP.";return;}
            if (!member || member.level >= member.levelCap()) {
                preview.textContent = member ? "Pokémon đã đạt cấp tối đa." : "Chọn Pokémon để xem cấp mới và chiêu có thể học.";
                return;
            }
            const target = Instance.fromJSON({ ...member.toJSON(), legendary: member.legendary });
            if (!target) {
                preview.textContent = "Chưa đọc được dữ liệu chiêu của Pokémon.";
                return;
            }
            if(isExpCandy&&!amount.checkValidity()){preview.textContent="Số kẹo phải từ 1 đến "+amount.max;return;}
            const growth = isExpCandy ? target.gainExp(global.PokeEvolutionRules.settings().candy*Number(amount.value)) : target.gainRareCandyLevel();
            preview.textContent = `Cấp ${member.level} → ${growth.newLevel} · EXP ${member.exp} → ${growth.exp}`;
            if (isExpCandy) {
                const used=Math.ceil(growth.expGained/global.PokeEvolutionRules.settings().candy);
                button.textContent="Dùng "+used+" viên";
                preview.textContent="Cấp "+member.level+" → "+growth.newLevel+" · +"+growth.expGained+" EXP · Còn "+(Number(amount.max)-used)+" viên"+
                    (used*global.PokeEvolutionRules.settings().candy>growth.expGained?" · EXP dư của viên cuối sẽ mất":"");
                if(!used)return;
            }
            for (const [index, moveId] of growth.movesToLearn.entries()) {
                const name = moveNames.get(moveId) || moveId;
                const row = document.createElement("p");
                movePanel.append(row);
                if (target.moves.length < Instance.MAX_MOVES) {
                    row.textContent = `Sẽ học ${name}`;
                    target.learnMove(moveId);
                    continue;
                }
                row.textContent = `Học ${name}`;
                const replaceSelect = document.createElement("select");
                replaceSelect.setAttribute("aria-label", `Thay chiêu để học ${name}`);
                replaceSelect.append(new Option("Bỏ qua", ""));
                target.moves.forEach((move, index) => {
                    replaceSelect.append(new Option(`Thay ${moveNames.get(move.moveId) || move.moveId}`, String(index)));
                });
                if (choices.has(moveId)) {
                    replaceSelect.value = String(choices.get(moveId));
                    target.learnMove(moveId, choices.get(moveId));
                }
                replaceSelect.addEventListener("change", () => {
                    if (replaceSelect.value === "") choices.delete(moveId);
                    else choices.set(moveId, Number(replaceSelect.value));
                    for (const laterMoveId of growth.movesToLearn.slice(index + 1)) choices.delete(laterMoveId);
                    renderPreview(moveId);
                });
                row.append(" ", replaceSelect);
                if (focusMoveId === moveId) replaceSelect.focus();
            }
            button.disabled = this._isUsingItem;
        };
        pokemonSelect.addEventListener("change", () => {
            choices.clear();
            renderPreview();
        });
        button.addEventListener("click", () => this.submitPartyItem({
            itemId: item.id,
            instanceId: pokemonSelect.value,
            expectedRevision,
            quantity:Number(amount.value),moveChoices: Object.fromEntries(choices)
        }));
        controls.replaceChildren(pokemonSelect, preview, movePanel, button);
        if(isExpCandy){
            amount.required=true;
            const change=()=>{choices.clear();renderPreview();};
            amount.oninput=change;
            const row=document.createElement("div");
            row.append(amount);
            for(const n of [1,5,10,50,"Tối đa"]){
                const b=document.createElement("button");
                b.type="button"; b.textContent=n;b.className="rpg-btn-primary";
                b.onclick=()=>{amount.value=String(Math.min(Number(amount.max),Number(n)||Number(amount.max)));change();};
                row.append(b);
            }
            controls.insertBefore(row,preview);
        }
        renderPreview();
    };

    InventoryUI.prototype.renderEvolutionStone = function (controls, item, party) {
        const rules = typeof module !== "undefined" && module.exports
            ? require("../pokemon/evolutionRules") : global.PokeEvolutionRules;
        const pokemonSelect = document.createElement("select");
        pokemonSelect.setAttribute("aria-label", `Pokémon dùng ${item.name}`);
        pokemonSelect.append(new Option("Chọn Pokémon", ""));
        const targets = new Map();
        const species = this.hud?.game?.speciesCatalog || [];
        const expectedRevision = party?.revision;
        for (const member of party?.getParty() || []) {
            const rule = rules?.forStone(member.speciesId, item.id);
            if (!rule) continue;
            const target = species.find((entry) => entry.id === rule.toSpeciesId);
            if (!target) continue;
            targets.set(member.instanceId, { member, target });
            pokemonSelect.append(new Option(`${member.name} · Cấp ${member.level}`, member.instanceId));
        }
        const preview = document.createElement("p");
        preview.setAttribute("aria-live", "polite");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "rpg-btn-primary";
        button.textContent = this._isUsingItem ? "Đang xử lý…" : `Dùng 1 ${item.name}`;
        const updatePreview = () => {
            const selected = targets.get(pokemonSelect.value);
            const pending = party?.getPendingPartyItem();
            const ready = party?.isReady && party.isSynchronized;
            if (pending) preview.textContent = "Hãy xác nhận lượt dùng vật phẩm đang chờ.";
            else if (!ready) preview.textContent = "Đội hình chưa sẵn sàng.";
            else if (!targets.size) preview.textContent = `Đội hình chưa có Pokémon có thể dùng ${item.name}.`;
            else preview.textContent = selected ? `${selected.member.name} → ${selected.target.name}` : "Chọn Pokémon cần tiến hóa.";
            const rule=selected&&rules.forStone(selected.member.speciesId,item.id);
            if(rule){
                button.textContent="Dùng "+rule.quantity+" "+item.name;
                preview.textContent+=" · Cấp "+rule.minimumLevel+" · Cần "+rule.quantity+" viên";
            }
            button.disabled = this._isUsingItem || Boolean(pending) || !ready || !selected ||
                selected.member.level<rule.minimumLevel || this.inventoryService.getItemQuantity(item.id)<rule.quantity;
        };
        pokemonSelect.addEventListener("change", updatePreview);
        button.addEventListener("click", () => {
            const selected = targets.get(pokemonSelect.value);
            if (!selected || button.disabled) return;
            this.submitPartyItem({
                itemId: item.id,
                instanceId: selected.member.instanceId,
                fromSpeciesId: selected.member.speciesId,
                expectedRevision
            });
        });
        controls.replaceChildren(pokemonSelect, preview, button);
        updatePreview();
    };

    InventoryUI.prototype.refreshUI = function () {
        const modal = document.getElementById("rpg-inventory-modal");
        if (modal) {
            this.syncPartyItemRetry(modal);
            this.renderItemsGrid(modal);
            this.renderItemDetail(modal);
        }
    };

    InventoryUI.prototype.showCapacity = function(container) {
        const limit=this.itemStack;
        const summary=container.querySelector(".bag-limit");
        if(summary)summary.textContent=limit?" · Tối đa "+limit.toLocaleString("vi-VN")+"/loại":"";
        const detail=container.querySelector(".bag-space");
        if(detail && limit){
            const space=limit-Number(detail.dataset.qty);
            detail.textContent=(space<0?"Vượt giới hạn ":"Có thể nhận thêm ")+Math.abs(space).toLocaleString("vi-VN");
        }
    };

    InventoryUI.prototype.renderItemsGrid = function (container) {
        const gridEl = container.querySelector("#rpg-items-grid");
        const totalItemsEl = container.querySelector("#rpg-inventory-total-items");
        if (!gridEl) return;

        gridEl.innerHTML = "";
        const items = this.inventoryService.getItems(this.selectedCategory);

        if (totalItemsEl) {
            const summary = this.getInventorySummary();
            totalItemsEl.textContent = summary.totalTypes+" loại · "+summary.totalQuantity.toLocaleString("vi-VN")+" món · Không giới hạn tổng";
            const label=document.createElement("span");
            label.className="bag-limit";
            totalItemsEl.append(label);
            this.showCapacity(container);
        }

        if (items.length === 0) {
            gridEl.innerHTML = `
                <div class="rpg-empty-state">
                    <span class="rpg-empty-icon">📭</span>
                    <span>Không có vật phẩm nào trong mục này.</span>
                </div>
            `;
            return;
        }

        // Auto select first item if none is selected or current selection is no longer in this category
        if (!this.selectedItemId || !items.find(i => i.id === this.selectedItemId)) {
            this.selectedItemId = items[0].id;
        }

        items.forEach(item => {
            const card = document.createElement("div");
            card.className = `rpg-item-card ${item.id === this.selectedItemId ? "selected" : ""}`;
            card.setAttribute("data-item-id", item.id);

            const isEquipped = item.isEquipped === true;
            const equippedBadge = isEquipped
                ? `<span class="rpg-item-equipped-badge" style="position: absolute; top: 3px; left: 5px; font-size: 8px; font-weight: 700; color: #2ed573; background: rgba(0, 0, 0, 0.75); padding: 1px 3px; border-radius: 3px; border: 1px solid rgba(46, 213, 115, 0.6); line-height: 1;">Trang bị</span>`
                : "";

            card.innerHTML = `
                ${equippedBadge}
                <span class="rpg-item-qty">x${item.quantity}</span>
                <span class="rpg-item-name" title="${item.name}">${item.name}</span>
            `;
            card.insertBefore(createItemIconElement(item, "rpg-item-icon"), card.querySelector(".rpg-item-name"));

            card.addEventListener("click", () => {
                this.selectedItemId = item.id;
                const cards = gridEl.querySelectorAll(".rpg-item-card");
                cards.forEach(c => c.classList.remove("selected"));
                card.classList.add("selected");
                this.renderItemDetail(container);
            });

            gridEl.appendChild(card);
        });
    };

    InventoryUI.prototype.renderItemDetail = function (container) {
        const detailEl = container.querySelector("#rpg-item-detail");
        if (!detailEl) return;

        if (!this.selectedItemId) {
            detailEl.innerHTML = `
                <div class="rpg-empty-state" style="height: 100%;">
                    <span>Chọn một vật phẩm để xem chi tiết.</span>
                </div>
            `;
            return;
        }

        const itemDef = Catalog.getItem(this.selectedItemId);
        const qty = this.inventoryService.getItemQuantity(this.selectedItemId);

        if (!itemDef || qty <= 0) {
            detailEl.innerHTML = `
                <div class="rpg-empty-state" style="height: 100%;">
                    <span>Vật phẩm không khả dụng.</span>
                </div>
            `;
            return;
        }

        const detailData = this.getItemDetailDisplay(this.selectedItemId) || {};
        const isUsable = detailData.isUsable === true;
        const categoryName = Catalog.CATEGORY_NAMES[itemDef.category] || itemDef.category;
        const game = this.hud && this.hud.game;
        const partyService = game && game.pokemonPartyService;
        const activePokemon = partyService && typeof partyService.getActivePokemon === "function"
            ? partyService.getActivePokemon()
            : null;
        const targetsPokemonHp = itemDef.effect && itemDef.effect.type === "HEAL_HP";

        let equipmentHtml = "";
        if (detailData.isEquipment) {
            let statsHtml = "";
            if (detailData.stats) {
                const statEntries = Object.entries(detailData.stats);
                if (statEntries.length > 0) {
                    const statItems = statEntries.map(([stat, val]) => `<span>${stat}: +${val}</span>`).join(", ");
                    statsHtml = `<div class="rpg-detail-stats" style="font-size: 11px; color: #2ed573; margin-top: 4px;"><strong>Chỉ số:</strong> ${statItems}</div>`;
                }
            }
            equipmentHtml = `
                <div class="rpg-detail-equipment" style="margin-top: 6px; font-size: 11px; color: #eccc68;">
                    <strong>Trang bị:</strong> Vị trí ${detailData.equipmentSlotName || "Không xác định"} ${detailData.isEquipped ? '<span style="color: #2ed573; font-weight: bold;">(Đang trang bị)</span>' : '<span style="color: #a4b0be;">(Chưa trang bị)</span>'}
                    ${statsHtml}
                </div>
            `;
        }

        let effectHtml = "";
        if (detailData.effectDescription) {
            effectHtml = `
                <div class="rpg-detail-effect" style="margin-top: 6px; font-size: 11px; color: #70a1ff;">
                    <strong>Hiệu ứng:</strong> ${detailData.effectDescription}
                </div>
            `;
        }

        const isButtonDisabled = !isUsable || this._isUsingItem;
        const buttonText = this._isUsingItem ? "Đang xử lý..." : (isUsable ? "Sử Dụng" : "Không Thể Dùng");

        detailEl.innerHTML = `
            <div>
                <div class="rpg-detail-header">
                    <span class="rpg-detail-icon"></span>
                    <div>
                        <div class="rpg-detail-title">${itemDef.name}</div>
                        <div class="rpg-detail-category">${categoryName}</div>
                    </div>
                </div>
                <div class="rpg-detail-meta">
                    <strong>Số lượng sở hữu:</strong> x${qty.toLocaleString("vi-VN")}<div class="bag-space" data-qty="${qty}"></div>
                </div>
                <div class="rpg-detail-desc">${itemDef.description}</div>
                ${effectHtml}
                ${equipmentHtml}
                ${targetsPokemonHp ? `
                    <div class="rpg-detail-meta" style="margin-top: 8px;">
                        <strong>Pokémon mục tiêu:</strong>
                        ${activePokemon
                            ? `${activePokemon.name} — HP ${activePokemon.currentHp}/${activePokemon.maxHp}`
                            : "Không có Pokémon đủ điều kiện đang xuất chiến"}
                    </div>
                ` : ""}
                ${!isUsable && itemDef.unusableReason ? `
                    <div style="font-size: 10px; color: #ff6b6b; margin-top: 6px; margin-bottom: 8px;">
                        ⚠️ ${itemDef.unusableReason}
                    </div>
                ` : ""}
            </div>
            <div>
                ${detailData.isEquipment ? `
                    <button type="button" id="rpg-btn-go-equipment" class="rpg-btn-primary" style="width: 100%; margin-bottom: 6px;">
                        Xem trong Trang bị ⚔️
                    </button>
                ` : ""}
                <button type="button" id="rpg-btn-use-item" class="rpg-btn-primary" style="width: 100%;" ${isButtonDisabled ? "disabled" : ""}>
                    ${buttonText}
                </button>
            </div>
        `;

        this.showCapacity(container);
        detailEl.querySelector(".rpg-detail-icon").appendChild(createItemIconElement(itemDef, "rpg-detail-icon-image"));

        // Switch to equipment modal if clicked
        const goEquipBtn = detailEl.querySelector("#rpg-btn-go-equipment");
        if (goEquipBtn) {
            goEquipBtn.addEventListener("click", () => {
                this.modalManager.openModal("equipment");
            });
        }

        // Handle Item Usage with Concurrency Lock (Anti-spam / Anti-double-click)
        const useBtn = detailEl.querySelector("#rpg-btn-use-item");
        if (useBtn && itemDef.effect?.type === "EVOLUTION_STONE") {
            this.renderEvolutionStone(useBtn.parentElement, itemDef, partyService);
            return;
        }
        if (useBtn && ["RARE_CANDY", "EXP_CANDY"].includes(itemDef.effect?.type)) {
            this.renderGrowthCandy(useBtn.parentElement, itemDef, partyService);
            return;
        }
        if (useBtn && itemDef.effect?.type === "RESTORE_PP") {
            this.renderPpRecovery(useBtn.parentElement, itemDef, partyService);
            return;
        }
        if (useBtn && isUsable) {
            useBtn.addEventListener("click", async () => {
                if (this._isUsingItem) return;
                if (targetsPokemonHp && partyService?.getPendingPartyItem?.()) {
                    this.modalManager.showToast("Hãy xác nhận lượt dùng vật phẩm đang chờ trước khi hồi HP.");
                    return;
                }
                if (targetsPokemonHp && partyService?.getPendingBoxTransfer?.()) {
                    this.modalManager.showToast("Hãy xác nhận lượt chuyển trong Hộp Pokémon trước khi hồi HP.");
                    return;
                }
                if (targetsPokemonHp && partyService?.getPendingEvolution?.()) {
                    this.modalManager.showToast("Hãy xác nhận lượt tiến hóa trước khi hồi HP.");
                    return;
                }
                this._isUsingItem = true;
                useBtn.disabled = true;
                useBtn.textContent = "Đang xử lý...";

                const targetContext = {
                    canHealPokemon: () => {
                        const game = this.hud && this.hud.game;
                        const partyService = game && game.pokemonPartyService;
                        const pokemon = partyService && partyService.getActivePokemon();
                        return Boolean(pokemon && (game.state === "NORMAL" || game.state === "MENU") &&
                            pokemon.currentHp > 0 && pokemon.currentHp < pokemon.maxHp);
                    },
                    healPokemon: (amount) => {
                        const game = this.hud && this.hud.game;
                        const partyService = game && game.pokemonPartyService;
                        if (!partyService || typeof partyService.healActivePokemon !== "function") {
                            return {
                                success: false,
                                reason: "PARTY_SERVICE_UNAVAILABLE",
                                message: "Không tìm thấy đội hình Pokémon để hồi phục."
                            };
                        }
                        return partyService.healActivePokemon(amount);
                    },
                    openMap: () => {
                        this.modalManager.openModal("map");
                    }
                };

                try {
                    const result = await this.inventoryService.useItem(this.selectedItemId, targetContext);

                    if (result && result.success) {
                        this.modalManager.showToast(result.message);
                        this.refreshUI();
                    } else {
                        const msg = (result && result.message) ? result.message : "Sử dụng vật phẩm thất bại.";
                        this.modalManager.showToast(msg, 3000);
                    }
                } catch (error) {
                    if (this.modalManager && typeof this.modalManager.showToast === "function") {
                        this.modalManager.showToast("Lỗi khi sử dụng vật phẩm.", 3000);
                    }
                } finally {
                    // Small debounce to protect against rapid clicking
                    setTimeout(() => {
                        this._isUsingItem = false;
                        this.refreshUI();
                    }, 300);
                }
            });
        }
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = InventoryUI;
    } else {
        global.PokeInventoryUI = InventoryUI;
    }
})(typeof window !== "undefined" ? window : global);
