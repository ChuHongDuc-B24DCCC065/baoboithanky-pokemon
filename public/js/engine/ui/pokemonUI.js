/**
 * Pokémon Party UI Component for Poké-Engine
 * Renders Pokémon team / party interface.
 * 
 * STRICT HONESTY REQUIREMENT (AGENTS.md):
 * - Does not invent fake Pokémon or pretend catching/battling already exists.
 * - Displays an honest empty state with extensible slot architecture.
 */
(function (global) {
    "use strict";

    const EvolutionRules = typeof module !== "undefined" && module.exports
        ? require("../pokemon/evolutionRules")
        : global.PokeEvolutionRules;

    const PokemonUI = function (game, modalManager) {
        this.game = game;
        this.modalManager = modalManager;

        this.init();
    };

    PokemonUI.prototype.init = function () {
        this.modalManager.registerModal("pokemon", {
            render: (onClose) => this.render(onClose)
        });
        this.modalManager.registerModal("pokemon_status", {
            render: (onClose) => this.renderStatus(onClose)
        });
        this.modalManager.registerModal("pokemon_box", {
            render: (onClose) => this.renderBox(onClose)
        });
        const partyService = this.game && this.game.pokemonPartyService;
        if (partyService && !this._partyChangeListener && typeof partyService.onChange === "function") {
            this._partyChangeListener = (party, reason) => {
                if (this.modalManager && this.modalManager.activeModal === "pokemon_status") {
                    if (reason === "recovery") {
                        const member = party.find(p => p?.instanceId === this.selectedPokemonInstanceId);
                        const hp = document.querySelector("#rpg-pokemon-status-modal .pokemon-status-hp");
                        if (member && hp) {
                            hp.textContent = "HP: " + member.currentHp + " / " + member.maxHp;
                            return;
                        }
                    }
                    this.modalManager.showModalContent("pokemon_status");
                } else if (this.modalManager && this.modalManager.activeModal === "pokemon") {
                    this.modalManager.showModalContent("pokemon");
                }
            };
            partyService.onChange(this._partyChangeListener);
        }
    };

    PokemonUI.prototype.destroy = function () {
        const partyService = this.game && this.game.pokemonPartyService;
        if (partyService && this._partyChangeListener && typeof partyService.offChange === "function") {
            partyService.offChange(this._partyChangeListener);
            this._partyChangeListener = null;
        }
    };

    PokemonUI.prototype.render = function (onClose) {
        const container = document.createElement("div");
        container.className = "rpg-modal-container";
        container.id = "rpg-pokemon-modal";

        // Check if game has real pokemon party data from pokemonPartyService
        const party = (this.game.pokemonPartyService && typeof this.game.pokemonPartyService.getParty === "function")
            ? this.game.pokemonPartyService.getParty()
            : ((this.game.party && Array.isArray(this.game.party)) ? this.game.party : []);
        const partyService = this.game.pokemonPartyService;
        const activePokemon = partyService && typeof partyService.getActivePokemon === "function"
            ? partyService.getActivePokemon()
            : (party.length > 0 ? party[0] : null);
        const activeIndex = partyService && typeof partyService.getActivePokemonIndex === "function"
            ? partyService.getActivePokemonIndex()
            : (activePokemon ? party.indexOf(activePokemon) : -1);
        const canReleasePokemon = this.game && (this.game.state === "NORMAL" || this.game.state === "MENU");

        let partySlotsHtml = "";
        const maxSlots = 6;

        for (let i = 0; i < maxSlots; i++) {
            const member = party[i] || null;
            if (member) {
                const hpPct = Math.round((member.currentHp / (member.maxHp || 1)) * 100);
                const hpColor = hpPct > 50 ? "#2ed573" : (hpPct > 20 ? "#ffa502" : "#ff4757");
                const isActive = i === activeIndex;
                const isFainted = !(member.currentHp > 0) ||
                    (typeof member.isFainted === "function" && member.isFainted());
                partySlotsHtml += `
                    <div class="rpg-party-member" style="display: grid; gap: 5px;">
                    <button type="button" class="rpg-pokemon-slot occupied" data-party-index="${i}" aria-pressed="${isActive}" ${isFainted ? "disabled" : ""} style="display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 10px; background: ${isActive ? "#263326" : "#1f1f1f"}; border: 1px solid ${isActive ? "#2ed573" : "#333"}; border-radius: 6px; color: inherit; text-align: left; font: inherit; cursor: ${isFainted ? "not-allowed" : "pointer"}; opacity: ${isFainted ? "0.55" : "1"};">
                        <img src="${member.sprite || `/res/pokemon/sprites/animated/${member.speciesId}.gif`}" alt="${member.name}" style="width: 36px; height: 36px; object-fit: contain; image-rendering: pixelated; flex-shrink: 0;">
                        <div style="flex: 1; min-width: 0;">
                            <div style="display: flex; justify-content: space-between; align-items: baseline;">
                                <span style="font-weight: 700; color: #f6b93b; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${member.name || "Pokémon"}</span>
                                <span style="font-size: 10px; color: #38d9a9; font-weight: bold; margin-left: 4px;">Cấp ${member.level || 1}</span>
                            </div>
                            <div style="font-size: 9px; color: #888; margin-top: 2px;">
                                HP: <span style="color: ${hpColor}; font-weight: bold;">${member.currentHp}</span>/${member.maxHp}
                            </div>
                            <div style="width: 100%; height: 4px; background: #333; border-radius: 2px; margin-top: 3px; overflow: hidden;">
                                <div style="width: ${hpPct}%; height: 100%; background: ${hpColor};"></div>
                            </div>
                            <div style="font-size: 9px; color: ${isActive ? "#2ed573" : (isFainted ? "#ff6b81" : "#aaa")}; margin-top: 4px;">
                                ${isActive ? "Đang xuất chiến" : (isFainted ? "Không thể chọn (HP 0)" : "Nhấn để chọn xuất chiến")}
                            </div>
                        </div>
                    </button>
                    <button type="button" data-pokemon-status-index="${i}" style="padding: 4px 8px; background: #282828; border: 1px solid #444; border-radius: 5px; color: #cbd5e1; cursor: pointer; font: inherit; font-size: 10px;">Thông tin</button>
                    <button type="button" data-pokemon-release-index="${i}" ${canReleasePokemon ? "" : "disabled"} style="padding: 4px 8px; background: #3a2020; border: 1px solid #6b3030; border-radius: 5px; color: #ffd6d6; cursor: ${canReleasePokemon ? "pointer" : "not-allowed"}; font: inherit; font-size: 10px;">Thả Pokémon</button>
                    </div>
                `;
            } else {
                partySlotsHtml += `
                    <div class="rpg-pokemon-slot" style="display: flex; align-items: center; justify-content: center; padding: 12px 6px; background: #181818; border: 1px dashed #333; border-radius: 6px; text-align: center;">
                        <div>
                            <div style="font-size: 16px; opacity: 0.3;">⚪</div>
                            <div style="font-size: 10px; color: #666; margin-top: 2px;">Ô ${i + 1}: Trống</div>
                        </div>
                    </div>
                `;
            }
        }

        const infoNotice = party.length === 0
            ? `<strong style="color: #f6b93b;">Chưa có Pokémon:</strong><br>
               Đội hình hiện đang trống. Hãy nói chuyện với <strong>Người hướng dẫn Leaf</strong> ở Làng Bình Minh (tọa độ x:3, y:1) để chọn Pokémon khởi đầu (Bulbasaur, Charmander hoặc Squirtle)!`
            : activePokemon
                ? `<strong style="color: #2ed573;">Đội hình đang hoạt động:</strong><br>
                   Bạn đang sở hữu ${party.length}/6 Pokémon. <strong>${activePokemon.name}</strong> đang xuất chiến; nhấn một Pokémon còn HP để đổi lựa chọn.`
                : `<strong style="color: #ff6b81;">Chưa có Pokémon đủ HP để xuất chiến.</strong><br>
                   Bạn đang sở hữu ${party.length}/6 Pokémon. Pokémon có HP bằng 0 không thể được chọn.`;

        container.innerHTML = `
            <div class="rpg-modal-header">
                <div class="rpg-modal-title">
                    <span class="rpg-modal-title-icon">⚡</span>
                    <span>Đội hình Pokémon (tối đa 6)</span>
                </div>
                <button type="button" class="rpg-pokedex-open-btn" title="Mở Pokédex">📖 Pokédex</button>
                <button type="button" class="rpg-btn-primary" data-open-pokemon-box>Hộp Pokémon</button>
                <button type="button" class="rpg-modal-close-btn" title="Đóng (ESC)">✕</button>
            </div>
            <div class="rpg-modal-body">
                ${partyService?.getPendingEvolution?.() ? `
                    <button type="button" class="rpg-btn-primary" data-retry-evolution ${this._evolutionBusy ? "disabled" : ""}>
                        Xác nhận lại lượt tiến hóa
                    </button>` : ""}
                <div class="rpg-party-grid" style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px;">
                    ${partySlotsHtml}
                </div>

                <div style="margin-top: 14px; background: rgba(0,0,0,0.3); border-left: 3px solid #f6b93b; padding: 10px 14px; border-radius: 4px; font-size: 11px; line-height: 1.5; color: #cbd5e1;">
                    ${infoNotice}
                </div>
            </div>
            <div class="rpg-modal-footer">
                <span>Số lượng hiện có: ${party.length}/6 Pokémon</span>
                <span>Nhấn ESC để đóng</span>
            </div>
        `;

        // attach close button
        container.querySelector(".rpg-modal-close-btn").addEventListener("click", onClose);
        const partySlots = container.querySelectorAll("[data-party-index]");
        partySlots.forEach((slot) => {
            slot.addEventListener("click", async () => {
                if (!partyService || typeof partyService.selectActivePokemon !== "function") return;
                slot.disabled = true;
                const result = await partyService.selectActivePokemon(Number(slot.getAttribute("data-party-index")));
                if (result.success && result.changed && this.modalManager &&
                    typeof this.modalManager.showModalContent === "function") {
                    this.modalManager.showModalContent("pokemon");
                } else if (!result.success && this.modalManager && typeof this.modalManager.showToast === "function") {
                    this.modalManager.showToast(result.message || "Không thể cập nhật Pokémon xuất chiến.", 3000);
                }
                slot.disabled = false;
            });
        });
        const statusButtons = container.querySelectorAll("[data-pokemon-status-index]");
        statusButtons.forEach((button) => {
            button.addEventListener("click", async () => {
                const index = Number(button.getAttribute("data-pokemon-status-index"));
                const selected = party[index];
                if (!selected) return;
                this.selectedPokemonInstanceId = selected.instanceId || null;
                this.modalManager.openModal("pokemon_status");
            });
        });
        const releaseButtons = container.querySelectorAll("[data-pokemon-release-index]");
        releaseButtons.forEach((button) => {
            button.addEventListener("click", async () => {
                if (!partyService || typeof partyService.releasePokemon !== "function" || !canReleasePokemon) return;
                const index = Number(button.getAttribute("data-pokemon-release-index"));
                const member = party[index];
                if (!member) return;
                const confirmed = await window.gameDialog(
                    `Bạn muốn thả ${member.name || "Pokémon"} khỏi đội hình? Không thể hoàn tác sau khi thả.`,
                    "Thả Pokémon", "Thả Pokémon", true);
                if (!confirmed) return;
                button.disabled = true;
                const result = await partyService.releasePokemon(member.instanceId);
                if (!result.success && this.modalManager && typeof this.modalManager.showToast === "function") {
                    this.modalManager.showToast(result.message || "Không thể thả Pokémon khi chưa xác nhận từ máy chủ.", 3000);
                }
                button.disabled = false;
            });
        });
        // open Pokedex button
        const pokedexBtn = container.querySelector('.rpg-pokedex-open-btn');
        if (pokedexBtn) {
            pokedexBtn.addEventListener('click', () => {
                if (this.modalManager) {
                    this.modalManager.openModal('pokedex');
                }
            });
        }
        container.querySelector("[data-open-pokemon-box]").addEventListener("click", () => {
            this.modalManager.openModal("pokemon_box");
        });
        container.querySelector("[data-retry-evolution]")?.addEventListener("click", () => this.submitEvolution(null));
        return container;
    };

    PokemonUI.prototype.submitEvolution = async function (selection) {
        const party = this.game?.pokemonPartyService;
        if (this._evolutionBusy || !party) return;
        this._evolutionBusy = true;
        const refresh = () => {
            const active = this.modalManager.activeModal;
            if (active === "pokemon" || active === "pokemon_status") this.modalManager.showModalContent(active);
        };
        refresh();
        try {
            const result = selection?.itemId
                ? await party.usePartyItem(selection,this.game.inventoryService)
                : await party.evolvePokemon(selection);
            this.modalManager.showToast(result.message);
        } catch {
            this.modalManager.showToast("Chưa xác nhận được lượt tiến hóa. Hãy kiểm tra lại trong Đội hình.");
        } finally {
            this._evolutionBusy = false;
            refresh();
        }
    };

    PokemonUI.prototype.renderBox = function (onClose) {
        const party = this.game?.pokemonPartyService;
        const container = document.createElement("div");
        container.className = "rpg-modal-container";
        container.id = "rpg-pokemon-box-modal";
        container.innerHTML = `
            <div class="rpg-modal-header">
                <span class="rpg-modal-title">Hộp Pokémon</span>
                <button type="button" class="rpg-btn-primary" data-box-back>Đội hình</button>
                <button type="button" class="rpg-modal-close-btn" title="Đóng (ESC)">✕</button>
            </div>
            <div class="rpg-modal-body">
                <p data-box-status role="status"></p>
                <button type="button" class="rpg-btn-primary" data-box-retry hidden>Xác nhận lại</button>
                <button type="button" class="rpg-btn-primary" data-box-refresh>Tải lại danh sách</button>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px">
                    <section><h3 data-box-party-title>Đội hình</h3><div data-box-party-list></div></section>
                    <section><h3 data-box-storage-title>Trong hộp</h3><div data-box-storage-list></div></section>
                </div>
            </div>
        `;

        const status = container.querySelector("[data-box-status]");
        const refresh = container.querySelector("[data-box-refresh]");
        const retry = container.querySelector("[data-box-retry]");
        const partyList = container.querySelector("[data-box-party-list]");
        const storageList = container.querySelector("[data-box-storage-list]");
        let busy = false;
        let loaded = false;

        const draw = () => {
            const snapshot = party?.boxSnapshot;
            const pending = party?.getPendingBoxTransfer();
            const members = party?.getParty() || [];
            const stored = snapshot?.pokemon || [];
            const healthy = members.filter((pokemon) => pokemon.currentHp > 0).length;
            const capacity = snapshot?.capacity || 30;
            const locked = busy || !loaded || Boolean(pending) || !party?.canAccessPokemonBox();
            retry.hidden = !pending;
            retry.disabled = busy;
            refresh.disabled = busy || !party;
            container.querySelector("[data-box-party-title]").textContent = `Đội hình · ${members.length}/6`;
            container.querySelector("[data-box-storage-title]").textContent = snapshot ? `Trong hộp · ${stored.length}/${capacity}` : "Trong hộp";

            const renderEntries = (list, pokemon, direction) => {
                list.replaceChildren();
                if (!pokemon.length) {
                    const empty = document.createElement("p");
                    empty.textContent = direction === "deposit" || snapshot ? "Chưa có Pokémon." : "Chưa tải dữ liệu hộp.";
                    list.appendChild(empty);
                    return;
                }
                for (const member of pokemon) {
                    const row = document.createElement("div");
                    row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;margin:6px 0";
                    const name = document.createElement("span");
                    const lead = direction === "deposit" && party.activePokemonId === member.instanceId ? " · Dẫn đầu" : "";
                    name.textContent = `${member.name} · Cấp ${member.level} · HP ${member.currentHp}/${member.maxHp}${lead}`;
                    const button = document.createElement("button");
                    button.type = "button";
                    button.className = "rpg-btn-primary";
                    button.textContent = direction === "deposit" ? "Gửi" : "Rút";
                    button.setAttribute("aria-label", `${button.textContent} ${member.name}`);
                    const disabledReason = direction === "deposit"
                        ? (stored.length >= capacity ? "Hộp đã đầy."
                            : healthy <= (member.currentHp > 0 ? 1 : 0) ? "Cần giữ ít nhất một Pokémon còn HP trong đội hình." : "")
                        : members.length >= 6 ? "Đội hình đã đầy." : "";
                    button.disabled = locked || Boolean(disabledReason);
                    if (disabledReason) button.title = disabledReason;
                    button.addEventListener("click", () => submit({ instanceId: member.instanceId, direction }));
                    row.append(name, button);
                    list.appendChild(row);
                }
            };
            renderEntries(partyList, members, "deposit");
            renderEntries(storageList, stored, "withdraw");
        };

        const load = async () => {
            if (busy || !party) return;
            busy = true;
            loaded = false;
            status.textContent = "Đang tải Hộp Pokémon…";
            draw();
            try {
                await party.loadPokemonBox();
                loaded = true;
                status.textContent = party.getPendingBoxTransfer() ? "Có một lượt chuyển đang chờ xác nhận." : "";
            } catch (error) {
                status.textContent = error.message || "Không thể tải hộp. Hãy thử lại.";
            } finally {
                busy = false;
                draw();
            }
        };

        const submit = async (selection) => {
            if (busy || !party) return;
            busy = true;
            status.textContent = "Đang xác nhận lượt chuyển…";
            draw();
            try {
                const result = await party.transferPokemonBox(selection);
                if (result.success) loaded = true;
                status.textContent = result.message;
            } catch {
                status.textContent = "Chưa xác nhận được lượt chuyển. Hãy kiểm tra lại.";
            } finally {
                busy = false;
                draw();
            }
        };

        container.querySelector(".rpg-modal-close-btn").addEventListener("click", onClose);
        container.querySelector("[data-box-back]").addEventListener("click", () => this.modalManager.openModal("pokemon"));
        refresh.addEventListener("click", load);
        retry.addEventListener("click", () => submit(null));
        if (party) load();
        else {
            status.textContent = "Đội hình chưa sẵn sàng.";
            draw();
        }
        return container;
    };

    PokemonUI.prototype.renderStatus = function (onClose) {
        const partyService = this.game && this.game.pokemonPartyService;
        const party = partyService && typeof partyService.getParty === "function" ? partyService.getParty() : [];
        const pokemon = party.find((member) => member && member.instanceId === this.selectedPokemonInstanceId) || null;
        const container = document.createElement("div");
        container.className = "rpg-modal-container";
        container.id = "rpg-pokemon-status-modal";

        const addText = (parent, tag, className, value) => {
            const element = document.createElement(tag);
            if (className) element.className = className;
            element.textContent = value == null ? "—" : String(value);
            parent.appendChild(element);
            return element;
        };
        const header = document.createElement("div");
        header.className = "rpg-modal-header";
        const title = addText(header, "div", "rpg-modal-title", pokemon ? pokemon.name : "Pokémon không còn trong đội hình");
        title.setAttribute("data-status-field", "name");
        const closeButton = addText(header, "button", "rpg-modal-close-btn", "✕");
        closeButton.type = "button";
        closeButton.setAttribute("aria-label", "Đóng thông tin Pokémon");
        closeButton.addEventListener("click", onClose);
        container.appendChild(header);

        const body = document.createElement("div");
        body.className = "rpg-modal-body";
        if (pokemon) {
            const summary = document.createElement("div");
            summary.style.cssText = "display: grid; gap: 8px; margin-bottom: 16px; color: #cbd5e1;";
            const level = addText(summary, "div", "pokemon-status-level", "Cấp: " + (pokemon.level || 1));
            level.setAttribute("data-status-field", "level");
            const currentLevel = Number.isInteger(pokemon.level) && pokemon.level > 0 ? pokemon.level : 1;
            const currentExp = Number.isFinite(pokemon.exp) && pokemon.exp >= 0 ? pokemon.exp : 0;
            const expToNextLevel = currentLevel >= EvolutionRules.cap(pokemon.speciesId) ? 0 : EvolutionRules.threshold(currentLevel);
            const expProgress = expToNextLevel > 0
                ? Math.max(0, Math.min(100, (currentExp / expToNextLevel) * 100))
                : 100;
            const nextStep=EvolutionRules.forSpecies(pokemon.speciesId);
            const hasStone=EvolutionRules.branches(pokemon.speciesId).some(r=>
                this.game.inventoryService?.getItemQuantity(r.requiredItemId)>=r.quantity);
            const exp = addText(summary, "div", "pokemon-status-exp", expToNextLevel > 0
                ? "EXP: " + currentExp + " / " + expToNextLevel
                : nextStep?(hasStone?"🔒 EXP · Sẵn sàng tiến hóa":"🔒 EXP · Thiếu đá tiến hóa"):"EXP: MAX");
            exp.setAttribute("data-status-field", "exp");
            const expTrack = document.createElement("div");
            expTrack.className = "pokemon-status-exp-track";
            expTrack.setAttribute("role", "progressbar");
            expTrack.setAttribute("aria-label", "EXP đến cấp tiếp theo");
            expTrack.setAttribute("aria-valuemin", "0");
            expTrack.setAttribute("aria-valuemax", String(expToNextLevel || 100));
            expTrack.setAttribute("aria-valuenow", String(expToNextLevel > 0 ? currentExp : 100));
            expTrack.style.cssText = "height: 8px; background: #333; border-radius: 5px; overflow: hidden;";
            const expFill = document.createElement("div");
            expFill.className = "pokemon-status-exp-fill";
            expFill.setAttribute("data-status-field", "exp-progress");
            expFill.style.cssText = "width: " + expProgress + "%; height: 100%; background: #38d9a9; transition: width 0.2s ease;";
            expFill.style.background=expToNextLevel?"#65b9ff":nextStep?(hasStone?"#ffdf69":"#fb923c"):"#c5a4ff";
            expTrack.appendChild(expFill);
            summary.appendChild(expTrack);
            const hp = addText(summary, "div", "pokemon-status-hp", "HP: " + pokemon.currentHp + " / " + pokemon.maxHp);
            hp.setAttribute("data-status-field", "hp");
            body.appendChild(summary);

            const stats = pokemon.stats || {};
            const baseStats = pokemon.baseStats || {};
            const statNames = [
                ["hp", "HP", pokemon.maxHp, baseStats.hp],
                ["attack", "Tấn công", stats.attack, baseStats.attack],
                ["defense", "Phòng thủ", stats.defense, baseStats.defense],
                ["specialAttack", "Tấn công đặc biệt", stats.specialAttack != null ? stats.specialAttack : stats.special, baseStats.specialAttack != null ? baseStats.specialAttack : baseStats.special],
                ["specialDefense", "Phòng thủ đặc biệt", stats.specialDefense != null ? stats.specialDefense : stats.special, baseStats.specialDefense != null ? baseStats.specialDefense : baseStats.special],
                ["speed", "Tốc độ", stats.speed, baseStats.speed]
            ];
            const heading = addText(body, "h3", "pokemon-status-heading", "Chỉ số hiện tại / Chỉ số gốc");
            heading.style.cssText = "margin: 0 0 8px; color: #f6b93b; font-size: 13px;";
            const table = document.createElement("div");
            table.style.cssText = "display: grid; grid-template-columns: 1fr auto auto; gap: 8px 14px; padding: 10px; background: rgba(0,0,0,0.25); border-radius: 6px; color: #cbd5e1;";
            addText(table, "strong", "", "Chỉ số");
            addText(table, "strong", "", "Hiện tại");
            addText(table, "strong", "", "Gốc");
            statNames.forEach(([key, label, current, base]) => {
                addText(table, "span", "", label);
                const currentCell = addText(table, "span", "", current);
                currentCell.setAttribute("data-status-stat", key);
                const baseCell = addText(table, "span", "", base);
                baseCell.setAttribute("data-status-base-stat", key);
            });
            body.appendChild(table);
        } else {
            addText(body, "p", "pokemon-status-empty", "Không tìm thấy Pokémon này trong đội hình.");
        }
        container.appendChild(body);

        const footer = document.createElement("div");
        footer.className = "rpg-modal-footer";
        const pending = partyService?.getPendingEvolution?.();
        const pendingMove=partyService?.pendingMoves?.find(q=>q.instanceId===pokemon?.instanceId);
        if(pendingMove){
            const select=document.createElement("select");
            select.setAttribute("aria-label","Chọn chiêu thay thế");
            select.add(new Option("Chọn cách xử lý "+pendingMove.moveId,""));
            select.options[0].disabled=true;
            if(pokemon.moves.length<4)select.add(new Option("Học "+pendingMove.moveId,"0"));
            else pokemon.moves.forEach((m,i)=>select.add(new Option("Thay "+m.moveId+" bằng "+pendingMove.moveId,String(i))));
            select.add(new Option("Bỏ qua "+pendingMove.moveId,"skip"));
            body.appendChild(select);
            const learn=addText(body,"button","rpg-btn-primary","Xác nhận chiêu chờ học");
            learn.type="button";
            learn.disabled=true;
            select.onchange=()=>{learn.disabled=!select.value;};
            learn.onclick=async()=>{
                if(!select.value || learn.disabled)return;
                const slot=select.value==="skip"?null:Number(select.value);
                const expectedRevision=partyService.revision;
                learn.disabled=select.disabled=true;
                try{
                    const {csrfToken}=await partyService._captureRequest("/api/auth/csrf-token");
                    const state=await partyService._captureRequest("/api/party/learn",{method:"POST",
                        headers:{"Content-Type":"application/json","X-CSRF-Token":csrfToken},
                        body:JSON.stringify({...pendingMove,slot,expectedRevision})});
                    if(!partyService.applySnapshot(state,true))throw new Error("PARTY_SYNC_FAILED");
                    this.modalManager.showToast((slot===null?"Đã bỏ qua ":pokemon.name+" đã học ")+pendingMove.moveId+".");
                }catch(error){
                    this.modalManager.showToast(error.status===409?"Hãy kết thúc trận đang chơi và tải lại đội hình.":"Chưa cập nhật được chiêu. Hãy tải lại đội hình.");
                    learn.disabled=select.disabled=false;
                }
            };
        }
        const branches=EvolutionRules.branches(pokemon?.speciesId);
        for(const rule of pending?[null]:branches){
            const target = this.game?.speciesCatalog?.find((entry) => entry.id === rule?.toSpeciesId);
            const selection = pending ? null : {
                instanceId: pokemon.instanceId,
                fromSpeciesId: pokemon.speciesId,itemId:rule.requiredItemId,
                expectedRevision: partyService.revision
            };
            const button = addText(footer, "button", "rpg-btn-primary",
                pending ? "Xác nhận lại lượt tiến hóa" : target ? `Tiến hóa thành ${target.name}` : "Chưa có dữ liệu dạng tiến hóa");
            button.type = "button";
            const stone=global.PokeItemCatalog?.getItem(rule?.requiredItemId);
            const owned=this.game.inventoryService?.getItemQuantity(rule?.requiredItemId)||0;
            if(!pending){
                const info=addText(body,"div","growth-preview","");
                addText(info,"strong","growth-title",target?.name+" · Lv."+rule.minimumLevel+" · "+stone?.name+" "+owned+"/"+rule.quantity);
                if(target && pokemon.constructor.calculateStats){
                    const next=pokemon.constructor.calculateStats(target.baseStats,pokemon.level,target.legendary===true);
                    const labels={attack:"ATK",defense:"DEF",specialAttack:"Sp.ATK",specialDefense:"Sp.DEF",speed:"SPD"};
                    addText(info,"span","growth-type",target.types.join(" / "));
                    addText(info,"span","","HP "+pokemon.maxHp+" → "+next.maxHp);
                    for(const key of Object.keys(next.stats))addText(info,"span","",(labels[key]||key)+" "+pokemon.stats[key]+" → "+next.stats[key]);
                }
                if(branches.length>1)body.appendChild(button);
            }
            button.disabled = Boolean(this._evolutionBusy || (!pending && (!target||pokemon.level<rule.minimumLevel||owned<rule.quantity)));
            button.addEventListener("click", async () => {
                if (pending || (target && await global.gameDialog(`Tiến hóa ${pokemon.name} thành ${target.name} với ${rule.quantity} ${stone.name}?`, "Tiến hóa", "Tiến hóa"))) {
                    this.submitEvolution(selection);
                }
            });
        }
        const backButton = addText(footer, "button", "pokemon-status-back", "Quay lại đội hình");
        backButton.type = "button";
        backButton.style.cssText = "padding: 6px 10px; background: #282828; border: 1px solid #444; border-radius: 5px; color: #cbd5e1; cursor: pointer; font: inherit;";
        backButton.addEventListener("click", () => this.modalManager.openModal("pokemon"));
        container.appendChild(footer);
        return container;
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = PokemonUI;
    } else {
        global.PokePokemonUI = PokemonUI;
    }
})(typeof window !== "undefined" ? window : global);
