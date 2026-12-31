/**
 * Mini Battle & Capture UI Component for Poké-Engine
 * Provides a streamlined battle scene against wild Pokémon:
 * - Displays animated front sprites for wild and lead Pokémon.
 * - Supports throwing capture balls with exact inventory tracking.
 * - Prevents ball loss or Pokémon loss when party is full (6/6).
 * - Correctly marks SEEN on encounter and CAUGHT only on successful capture.
 * - Restores movement state and keyboard inputs cleanly upon exit.
 */
(function (global) {
    "use strict";

    const getTypeEffectiveness = typeof module !== "undefined" && module.exports
        ? require("../pokemon/typeEffectiveness")
        : global.PokeTypeEffectiveness;
    const getCaptureChance = typeof module !== "undefined" && module.exports
        ? require("../pokemon/captureChance")
        : global.PokeCaptureChance;
    const ItemCatalog = typeof module !== "undefined" && module.exports
        ? require("./itemCatalog")
        : global.PokeItemCatalog;
    const STAT_LOWERING_MOVES = new Map([["GROWL", "attack"], ["TAIL_WHIP", "defense"]]);
    const MIN_STAT_STAGE = -6;
    const AVERAGE_DAMAGE_FACTOR = 0.925;
    const STAT_MOVE_HP_WEIGHT = 0.12;

    function describeStatEffect(target, effect) {
        const stat = effect.stat === "attack" ? "Tấn công" : "Phòng thủ";
        return effect.changed ? `${stat} của ${target.name} giảm một bậc.`
            : `${stat} của ${target.name} đã ở bậc thấp nhất.`;
    }

    const MiniBattleUI = function (game, partyService, progressService, inventoryService, captureRecovery) {
        this.game = game;
        this.partyService = partyService;
        this.progressService = progressService;
        this.inventoryService = inventoryService;
        this.captureRecovery = captureRecovery;

        this.wildPokemon = null;
        this._statStages = new Map();
        this.isProcessing = false;
        this.containerEl = null;
        this._throwTimer = null;
        this._runTimer = null;
        this._turnTimer = null;
        this._keyListener = null;
        this.pendingResult = null;
        this.lastResult = null;
        this._battleSequence = 0;
        this._activeBattleId = null;
        this._activeBattleToken = null;
        this._captureSequence = 0;
        this._pendingCaptureId = null;
        this._battleResolved = false;
        this._participantPokemon = null;
        this._expAwardedBattleId = null;
        this._characterExpAwardedBattleId = null;
        this._rewardAwardedBattleId = null;
        this.isBagOpen = false;

        this.init();
    };

    MiniBattleUI.prototype.init = function () {
        this.setupDOM();
    };

    MiniBattleUI.prototype.setupDOM = function () {
        if (typeof document === "undefined") return;
        let container = document.getElementById("rpg-battle-container");
        if (!container) {
            container = document.createElement("div");
            container.id = "rpg-battle-container";
            container.style.display = "none";
            // Attach directly to document.body to avoid inheriting pointer-events: none from #modern-hud-root
            const root = document.body || document.getElementById("modern-hud-root");
            root.appendChild(container);
        } else if (container.parentElement && container.parentElement.id === "modern-hud-root") {
            // Relocate to document.body if previously nested inside #modern-hud-root
            document.body.appendChild(container);
        }
        this.containerEl = container;
    };

    /**
     * Launch a wild battle
     * @param {PokemonInstance} wildPokemon
     */
    MiniBattleUI.prototype.startBattle = function (wildPokemon) {
        if (!wildPokemon || this._pendingBattleEnd || (this._activeBattleId !== null && !this._battleResolved)) return false;
        if (this.game?.hasBlockingCapture?.()) return false;
        if (this.partyService?.getPendingPartyItem?.()) {
            this.game?.modalManager?.showToast("Hãy xác nhận lượt dùng vật phẩm đang chờ trong Túi đồ trước khi chiến đấu.");
            return false;
        }
        if (this.partyService?.getPendingBoxTransfer?.()) {
            this.game?.modalManager?.showToast("Hãy xác nhận lượt chuyển Pokémon đang chờ trước khi chiến đấu.");
            return false;
        }
        if (this.partyService?.getPendingEvolution?.()) {
            this.game?.modalManager?.showToast("Hãy xác nhận lượt tiến hóa đang chờ trước khi chiến đấu.");
            return false;
        }
        this._statStages = new Map();
        const heldItem = this.inventoryService?.getEquipment?.()?.held_item;
        this._battlePokemonExpBonusPercent = heldItem?.id === "lucky_egg" ? (heldItem.stats?.expBonus ?? 0) : 0;
        this._activeBattleId = ++this._battleSequence;
        this._battleParticipants = new Set();
        this._switchMode = null;
        this._activeBattleToken = this.createOperationToken("battle");
        this._captureSequence = 0;
        this._pendingCaptureId = null;
        this._battleResolved = false;
        this._expAwardedBattleId = null;
        this._characterExpAwardedBattleId = null;
        this._rewardAwardedBattleId = null;
        this._participantPokemon = this.partyService && typeof this.partyService.getLeadPokemon === "function"
            ? this.partyService.getLeadPokemon()
            : null;
        this.recordBattleParticipant(this._participantPokemon);
        this.wildPokemon = wildPokemon;
        this.isProcessing = false;
        this.isBagOpen = false;
        this.pendingResult = null;
        this.lastResult = null;

        // Ensure container is attached directly to document.body
        if (this.containerEl && this.containerEl.parentElement && this.containerEl.parentElement.id === "modern-hud-root") {
            document.body.appendChild(this.containerEl);
        }

        // 1. Mark as SEEN immediately in Pokédex
        if (this.progressService && typeof this.progressService.markSeen === "function") {
            this.progressService.markSeen(this.wildPokemon.speciesId);
        }

        // 2. Halt player and lock game state
        if (this.game) {
            this.game.state = "BATTLE";
            this.game.lastBattleResult = null;
            if (this.game.player) {
                this.game.player.stop = true;
            }
            if (this.game.key && this.game.key._pressed) {
                this.game.key._pressed = {};
            }
        }

        if (!this._participantPokemon && this.getBattleReserves().length) this._switchMode = "forced";
        this.render();
        if (this.containerEl) {
            this.containerEl.style.display = "flex";
        }

        // Register keyboard shortcuts during battle
        this.setupKeyboard();
        return true;
    };

    MiniBattleUI.prototype.createOperationToken = function (prefix) {
        const randomPart = (global.crypto && typeof global.crypto.randomUUID === "function")
            ? global.crypto.randomUUID()
            : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
        return `${prefix}_${Date.now().toString(36)}_${randomPart}`;
    };

    MiniBattleUI.prototype.setupKeyboard = function () {
        this.removeKeyboard();
        if (typeof document === "undefined") return;
        this._keyListener = (e) => {
            if (!this.wildPokemon || (this.game && this.game.state !== "BATTLE")) return;
            if (!this.canTakeBattleTurn()) return;
            if (e.key === "1" || e.key === "Enter") {
                e.preventDefault();
                this.chooseCaptureBall();
            } else if (e.key === "2" || e.key === "Escape" || e.key.toLowerCase() === "r") {
                e.preventDefault();
                this.runAway();
            }
        };
        document.addEventListener("keydown", this._keyListener);
    };

    MiniBattleUI.prototype.canTakeBattleTurn = function () {
        return Boolean(this.wildPokemon && !this.isProcessing && !this.pendingResult &&
            !this._battleResolved && !this._switchMode && !this._pendingCaptureId &&
            (!this.game || (this.game.state === "BATTLE" && !this.game.hasBlockingCapture?.())));
    };

    MiniBattleUI.prototype.recordBattleParticipant = function (pokemon) {
        if (pokemon?.instanceId && pokemon.currentHp > 0) this._battleParticipants?.add(pokemon.instanceId);
    };

    MiniBattleUI.prototype.getBattleReserves = function () {
        if (typeof this.partyService?.selectBattlePokemon !== "function") return [];
        return (this.partyService.getParty?.() || []).filter((pokemon) => pokemon?.instanceId &&
            pokemon.instanceId !== this._participantPokemon?.instanceId && pokemon.currentHp > 0 && !pokemon.isFainted?.());
    };

    MiniBattleUI.prototype.openBattleSwitch = function () {
        if (!this.canTakeBattleTurn() || !this.getBattleReserves().length) return;
        this._switchMode = "voluntary";
        this.isBagOpen = false;
        this.render();
    };

    MiniBattleUI.prototype.chooseBattlePokemon = function (instanceId, battleId) {
        if (battleId !== this._activeBattleId || !this._switchMode || !this.wildPokemon || this.isProcessing ||
            this.pendingResult || this._battleResolved || this._pendingCaptureId || this.game?.hasBlockingCapture?.() ||
            (this.game && this.game.state !== "BATTLE") ||
            !this.getBattleReserves().some((pokemon) => pokemon.instanceId === instanceId)) return false;
        const incoming = this.partyService.selectBattlePokemon(instanceId);
        if (!incoming) {
            this.logMessage("Không thể đổi Pokémon. Hãy thử lại khi đội hình đã đồng bộ.");
            return false;
        }
        const outgoing = this._participantPokemon;
        if (outgoing) this._statStages?.delete(outgoing.instanceId || outgoing);
        const voluntary = this._switchMode === "voluntary";
        this._switchMode = null;
        this._participantPokemon = incoming;
        this.recordBattleParticipant(incoming);
        this.isProcessing = voluntary;
        this.render();
        this.logMessage(`${incoming.name} vào sân!`);
        if (voluntary) this.scheduleWildResponse(battleId, incoming, "switch");
        return true;
    };

    MiniBattleUI.prototype.handlePlayerFaint = function (pokemon, message) {
        if (pokemon && !(pokemon.faintedAt > 0)) pokemon.faintedAt = Date.now();
        if (!this.getBattleReserves().length) {
            this.finishWithResult("LOSE", message);
            return;
        }
        if (this._turnTimer) clearTimeout(this._turnTimer);
        this._turnTimer = null;
        this._switchMode = "forced";
        this.isBagOpen = false;
        this.isProcessing = false;
        this.render();
        this.logMessage(message);
    };

    MiniBattleUI.prototype.removeKeyboard = function () {
        if (this._keyListener && typeof document !== "undefined") {
            document.removeEventListener("keydown", this._keyListener);
            this._keyListener = null;
        }
    };

    MiniBattleUI.prototype.logMessage = function (msg) {
        if (typeof document === "undefined") return;
        const msgEl = document.getElementById("rpg-battle-msg");
        if (msgEl) {
            msgEl.textContent = msg;
        }
    };

    MiniBattleUI.prototype.getMoveData = function (moveId) {
        const catalog = this.game && this.game.moveCatalog;
        return catalog && Array.isArray(catalog.moves)
            ? catalog.moves.find((move) => move && move.id === moveId) || null
            : null;
    };

    MiniBattleUI.prototype.getOrasMoveMetadata = function (moveId) {
        const move = this.getMoveData(moveId);
        return move && move.versionGroups && move.versionGroups["omega-ruby-alpha-sapphire"] || null;
    };

    MiniBattleUI.prototype.isUsableBattleMove = function (moveEntry) {
        if(this.wildPokemon?.shared && this.game.battleSkills){
            const id=moveEntry?.moveId;
            const skill=this.game.battleSkills[id];
            return !!skill && !skill.reason && !this.wildPokemon.shared.clocks?.[this._participantPokemon.instanceId]?.[id];
        }
        if (!moveEntry || typeof moveEntry.moveId !== "string" || !Number.isSafeInteger(moveEntry.currentPp) || moveEntry.currentPp <= 0) return false;
        const metadata = this.getOrasMoveMetadata(moveEntry.moveId);
        if (!metadata || !(metadata.accuracy === null ||
            Number.isSafeInteger(metadata.accuracy) && metadata.accuracy >= 0 && metadata.accuracy <= 100)) return false;
        if (metadata.category === "status") return STAT_LOWERING_MOVES.has(moveEntry.moveId);
        return (metadata.category === "physical" || metadata.category === "special") &&
            Number.isSafeInteger(metadata.power) && metadata.power > 0;
    };

    MiniBattleUI.prototype.selectWildMove = function (pokemon, target) {
        const available = pokemon && Array.isArray(pokemon.moves)
            ? pokemon.moves.filter((move) => this.isUsableBattleMove(move))
            : [];
        if (available.length === 0) return null;
        let choices = available;
        if (Number.isFinite(target?.currentHp) && target.currentHp > 0) {
            const candidates = available.map((move) => {
                const metadata = this.getOrasMoveMetadata(move.moveId);
                const hitChance = metadata.accuracy === null ? 1 : metadata.accuracy / 100;
                const damage = metadata.category === "status" ? 0 :
                    this.getBattleDamage(pokemon, target, metadata, undefined, AVERAGE_DAMAGE_FACTOR) ?? 0;
                return { move, metadata, hitChance, damage };
            });
            const hasPhysicalAttack = candidates.some(({ metadata, hitChance, damage }) =>
                metadata.category === "physical" && hitChance > 0 && damage > 0);
            const targetHasPhysicalAttack = Array.isArray(target.moves) && target.moves.some((move) => {
                if (!this.isUsableBattleMove(move)) return false;
                const metadata = this.getOrasMoveMetadata(move.moveId);
                return metadata.category === "physical" && metadata.accuracy !== 0 &&
                    getTypeEffectiveness(metadata.type, pokemon.types) > 0;
            });
            const stages = this._statStages?.get(target.instanceId || target);
            let bestScore = -1;
            choices = [];
            for (const { move, metadata, hitChance, damage } of candidates) {
                let score = Math.min(damage, target.currentHp) * hitChance;
                if (metadata.category === "status") {
                    const stat = STAT_LOWERING_MOVES.get(move.moveId);
                    const stage = stages?.[stat] ?? 0;
                    const useful = stat === "attack" ? targetHasPhysicalAttack : hasPhysicalAttack;
                    if (useful && stage > MIN_STAT_STAGE) {
                        const hp = stat === "attack" ? Math.min(pokemon.currentHp, target.currentHp) : target.currentHp;
                        score = STAT_MOVE_HP_WEIGHT * hp * hitChance / (1 - stage);
                    }
                }
                if (score > bestScore) {
                    bestScore = score;
                    choices = [move];
                } else if (score === bestScore) {
                    choices.push(move);
                }
            }
        }
        // Keep a single selection roll whenever at least one move is usable.
        return choices[Math.floor(Math.random() * choices.length)];
    };

    MiniBattleUI.prototype.getEffectiveBattleStat = function (pokemon, stat) {
        const base = pokemon?.stats?.[stat];
        const stage = this._statStages?.get(pokemon?.instanceId || pokemon)?.[stat] ?? 0;
        return stage === 0 || !Number.isFinite(base) ? base : base * 2 / (2 - stage);
    };

    MiniBattleUI.prototype.getBattleDamage = function (attacker, defender, moveMetadata, effectiveness, varianceFactor) {
        const isSpecial = moveMetadata?.category === "special";
        const attack = this.getEffectiveBattleStat(attacker, isSpecial ? "specialAttack" : "attack");
        const defense = this.getEffectiveBattleStat(defender, isSpecial ? "specialDefense" : "defense");
        if (!Number.isFinite(attack) || !Number.isFinite(defense) || attack < 0 || defense < 0) return null;
        if (!moveMetadata) return Math.max(1, Math.floor((attack * 5) / Math.max(1, defense)));
        if (!Number.isSafeInteger(moveMetadata.power) || moveMetadata.power <= 0 || !Number.isFinite(attacker.level) || attacker.level < 1) return null;
        const multiplier = effectiveness ?? getTypeEffectiveness(moveMetadata.type, defender.types);
        if (multiplier === 0) return 0;
        const sameType = Array.isArray(attacker.types) && attacker.types.some((type) =>
            typeof type === "string" && type.toUpperCase() === String(moveMetadata.type || "").toUpperCase());
        const stab = sameType ? 1.5 : 1;
        const randomFactor = varianceFactor ?? (0.85 + Math.random() * 0.15);
        const damage = Math.floor((((2 * attacker.level / 5 + 2) * moveMetadata.power * attack) /
            (Math.max(1, defense) * 50) + 2) * stab * randomFactor * multiplier);
        return Math.max(1, damage);
    };

    MiniBattleUI.prototype.performMoveAction = function (attacker, defender, moveEntry) {
        if (!this.isUsableBattleMove(moveEntry) || !attacker || !defender ||
            attacker.currentHp <= 0 || defender.currentHp <= 0) {
            return { success: false, reason: "MOVE_UNAVAILABLE" };
        }
        const metadata = this.getOrasMoveMetadata(moveEntry.moveId);
        const stat = metadata.category === "status" ? STAT_LOWERING_MOVES.get(moveEntry.moveId) : null;
        const isSpecial = metadata.category === "special";
        const attack = attacker.stats && (isSpecial ? attacker.stats.specialAttack : attacker.stats.attack);
        const defense = defender.stats && (isSpecial ? defender.stats.specialDefense : defender.stats.defense);
        if ((!stat && (!Number.isFinite(attack) || attack < 0 || !Number.isFinite(defense) || defense < 0 ||
            !Number.isFinite(attacker.level) || attacker.level < 1 || typeof defender.takeDamage !== "function")) ||
            typeof attacker.consumeMovePp !== "function" || !attacker.consumeMovePp(moveEntry.moveId)) {
            return { success: false, reason: "BATTLE_STATS_UNAVAILABLE" };
        }
        // Gen VI checks type immunity before accuracy, after the move has spent PP.
        const effectiveness = stat ? undefined : getTypeEffectiveness(metadata.type, defender.types);
        if (effectiveness === 0) {
            return { success: true, missed: false, damage: 0, moveId: moveEntry.moveId, effectiveness };
        }
        if (metadata.accuracy !== null && Math.random() * 100 >= metadata.accuracy) {
            return { success: true, missed: true, damage: 0, moveId: moveEntry.moveId };
        }
        if (stat) {
            // Capture refund may rehydrate the same participant under a new object reference.
            const key = defender.instanceId || defender;
            const stages = this._statStages.get(key) || {};
            const previousStage = stages[stat] ?? 0;
            const stage = Math.max(MIN_STAT_STAGE, previousStage - 1);
            this._statStages.set(key, { ...stages, [stat]: stage });
            return { success: true, missed: false, damage: 0, moveId: moveEntry.moveId,
                effect: { stat, stage, changed: stage !== previousStage } };
        }
        const damage = this.getBattleDamage(attacker, defender, metadata, effectiveness);
        if (damage === null || typeof defender.takeDamage !== "function") {
            return { success: false, reason: "BATTLE_STATS_UNAVAILABLE" };
        }
        defender.takeDamage(damage);
        return { success: true, missed: false, damage, moveId: moveEntry.moveId, effectiveness };
    };

    MiniBattleUI.prototype.performFallbackStrike = function (attacker, defender) {
        const damage = this.getBattleDamage(attacker, defender, null);
        if (damage === null || typeof defender.takeDamage !== "function") return { success: false, reason: "BATTLE_STATS_UNAVAILABLE" };
        defender.takeDamage(damage);
        return { success: true, missed: false, damage, fallback: true };
    };

    MiniBattleUI.prototype.scheduleTurnUnlock = function (battleId, delay) {
        if (this._turnTimer) clearTimeout(this._turnTimer);
        const timer = setTimeout(() => {
            if (this._turnTimer !== timer) return;
            this._turnTimer = null;
            if (this.wildPokemon && this._activeBattleId === battleId && (!this.game || this.game.state === "BATTLE") &&
                !this._battleResolved && !this.pendingResult) {
                this.isProcessing = false;
                this.syncActionButtons();
            }
        }, delay);
        this._turnTimer = timer;
    };

    MiniBattleUI.prototype.finishWithResult = async function (result, message) {
        if (this.pendingResult || !this.wildPokemon || this._activeBattleId === null) return;
        const battleId = this._activeBattleId;
        this.pendingResult = result;
        this.isProcessing = true;
        if (this._turnTimer) {
            clearTimeout(this._turnTimer);
            this._turnTimer = null;
        }

        if (this.game) this.game.lastBattleResult = result;
        if (result === "WIN") {
            const reward = await this.awardWinReward(battleId);
            if (battleId !== this._activeBattleId || this._battleResolved) return;
            if (reward.success) {
                const battleReward = reward.battleReward;
                if (battleReward) {
                    message += ` Bạn nhận ${battleReward.gold} ₽.`;
                    if (battleReward.itemId) {
                        const catalog = global.PokeItemCatalog;
                        const item = catalog && typeof catalog.getItem === "function" ? catalog.getItem(battleReward.itemId) : null;
                        message += ` Vật phẩm rơi: ${item ? item.name : battleReward.itemId}.`;
                    } else {
                        message += " Không có vật phẩm rơi.";
                    }
                } else {
                    message += " Server đã ghi nhận phần thưởng trận đấu.";
                }
            } else {
                message += ` Không thể xác nhận phần thưởng: ${reward.message || "lỗi máy chủ quản lý vật phẩm"}.`;
            }

            for (const expResult of this.awardWinExperience(battleId)) {
                if (expResult.expGained > 0) {
                    message += ` ${expResult.pokemon.name} nhận ${expResult.expGained} EXP.`;
                    global.PokeGrowthFX?.level(expResult.previousLevel,expResult.newLevel,expResult.pokemon);
                    if (expResult.levelsGained > 0) message += ` Lên cấp ${expResult.newLevel}!`;
                }
                if (expResult.movesToLearn.length > 0) {
                    const learnedMessages = await this.resolveMoveLearningChoices(expResult.pokemon, expResult.movesToLearn, battleId);
                    if (battleId !== this._activeBattleId || this._battleResolved) return;
                    if (learnedMessages.length > 0) message += " " + learnedMessages.join(" ");
                }
            }

            const progress = reward.battleReward?.character;
            if (progress) this.game.applyServerCharacter?.(progress);
            const characterResult = progress && !reward.alreadyProcessed
                ? {...progress, newLevel: progress.level, atLevelCap: progress.level === 100}
                : null;
            if (characterResult && characterResult.expGained > 0) {
                message += ` Bạn nhận ${characterResult.expGained} EXP.`;
                if (characterResult.levelsGained > 0) {
                    message += ` Nhân vật lên cấp ${characterResult.newLevel}!`;
                }
            } else if (characterResult && characterResult.atLevelCap) {
                message += ` Nhân vật đã đạt cấp tối đa ${characterResult.newLevel}, không nhận thêm EXP.`;
            }
        }
        this.logMessage(message);

        const actionsEl = (typeof document !== "undefined") ? document.getElementById("rpg-battle-actions") : null;
        if (!actionsEl) {
            this.endBattle(result);
            return;
        }

        actionsEl.innerHTML = `
            <button type="button" class="rpg-battle-btn btn-finish" style="width: 100%; background: #2ed573; color: #111; font-weight: bold; padding: 8px 16px;">
                Tiếp tục
            </button>
        `;
        const finishButton = actionsEl.querySelector(".btn-finish");
        if (finishButton) {
            finishButton.addEventListener("click", () => this.endBattle(result, battleId));
        } else {
            this.endBattle(result, battleId);
        }
    };

    MiniBattleUI.prototype.awardWinReward = async function (battleId) {
        if (!this.game || this.game.lastBattleResult !== "WIN" ||
            battleId !== this._activeBattleId || this._rewardAwardedBattleId === battleId ||
            !this.inventoryService || typeof this.inventoryService.awardBattleReward !== "function") {
            return { success: false, message: "Máy chủ phần thưởng chưa sẵn sàng." };
        }

        this._rewardAwardedBattleId = battleId;
        try {
            const token = this.wildPokemon.shared ? this.wildPokemon.overworldSpawnInstanceId : this._activeBattleToken;
            return await this.inventoryService.awardBattleReward(token, this.wildPokemon.level);
        } catch (err) {
            console.warn("[MiniBattleUI] Không thể cấp phần thưởng sau battle:", err && (err.message || err));
            return { success: false, message: err && err.message ? err.message : "lỗi máy chủ quản lý vật phẩm" };
        }
    };

    MiniBattleUI.prototype.resolveMoveLearningChoices = async function (pokemon, moveIds, battleId) {
        if (!pokemon || typeof pokemon.learnMove !== "function" || !Array.isArray(pokemon.moves)) return [];
        const catalog = this.game && this.game.moveCatalog;
        const moveById = new Map(catalog && Array.isArray(catalog.moves)
            ? catalog.moves.map((move) => [move.id, move])
            : []);
        const actionsEl = typeof document !== "undefined" ? document.getElementById("rpg-battle-actions") : null;
        const messages = [];
        const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
        })[character]);

        for (const moveId of moveIds) {
            if (battleId !== this._activeBattleId || this._battleResolved || pokemon.hasMove(moveId)) continue;
            const move = moveById.get(moveId);
            if (!move) continue;
            const maxMoves = pokemon.constructor && Number.isInteger(pokemon.constructor.MAX_MOVES)
                ? pokemon.constructor.MAX_MOVES : 4;
            if (pokemon.moves.length < maxMoves) {
                const learned = pokemon.learnMove(moveId);
                if (learned.success) messages.push(`${pokemon.name} học được ${move.name}!`);
                continue;
            }
            if (!actionsEl) {
                messages.push(`${pokemon.name} chưa thể học ${move.name} vì không có giao diện chọn chiêu.`);
                continue;
            }

            this.isProcessing = true;
            const replacement = await new Promise((resolve) => {
                const options = pokemon.moves.map((knownMove, index) => {
                    const knownData = moveById.get(knownMove.moveId);
                    const knownName = knownData ? knownData.name : knownMove.moveId;
                    return `<button type="button" class="rpg-battle-btn" data-learn-choice="${index}">Thay ${escapeHtml(knownName)}</button>`;
                }).join("");
                actionsEl.innerHTML = options + '<button type="button" class="rpg-battle-btn" data-learn-choice="skip">Bỏ qua</button>';
                this.logMessage(`${pokemon.name} muốn học ${move.name}, nhưng đã có đủ bốn move. Hãy chọn chiêu để thay hoặc bỏ qua.`);
                actionsEl.querySelectorAll("[data-learn-choice]").forEach((button) => {
                    button.addEventListener("click", (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const choice = button.getAttribute("data-learn-choice");
                        resolve(choice === "skip" ? null : Number(choice));
                    }, { once: true });
                });
            });
            if (battleId !== this._activeBattleId || this._battleResolved) return messages;
            if (replacement === null) {
                messages.push(`${pokemon.name} bỏ qua ${move.name}.`);
            } else {
                const oldMove = pokemon.moves[replacement];
                const oldData = oldMove && moveById.get(oldMove.moveId);
                const learned = pokemon.learnMove(moveId, replacement);
                if (learned.success) messages.push(`${pokemon.name} quên ${oldData ? oldData.name : oldMove.moveId} và học ${move.name}!`);
            }
        }
        if (this.partyService && typeof this.partyService.notifyChange === "function") this.partyService.notifyChange();
        return messages;
    };

    MiniBattleUI.prototype.awardWinExperience = function (battleId) {
        if (!this.game || this.game.lastBattleResult !== "WIN" ||
            battleId !== this._activeBattleId || this._battleResolved || this._expAwardedBattleId === battleId) return [];

        this._expAwardedBattleId = battleId;
        const party = this.partyService?.getParty?.() || [];
        const server=this.wildPokemon?.shared?.effects?.growth;
        if(server){
            this.partyService.revision=server.revision;
            return server.awards.map(award=>{
                const pokemon=party.find(p=>p.instanceId===award.id);
                if(!pokemon)return null;
                // Áp lại kết quả server vào đối tượng đang hiển thị để giữ tham chiếu trong trận.
                const before=pokemon.maxHp;
                pokemon.level=award.newLevel;
                pokemon.exp=award.exp;
                pokemon.recalculateStats();
                if(pokemon.currentHp>0)pokemon.currentHp+=pokemon.maxHp-before;
                return {...award,pokemon};
            }).filter(Boolean);
        }
        if(this.wildPokemon?.shared)return [];
        const participants = this._battleParticipants || [this._participantPokemon?.instanceId];
        const eligible = Array.from(participants, (id) => id && party.find((pokemon) => pokemon?.instanceId === id))
            .filter((pokemon) => pokemon && pokemon.currentHp > 0 && !pokemon.isFainted?.() &&
                pokemon.level < (pokemon.levelCap?.() ?? 100) && typeof pokemon.gainExp === "function");
        const wildLevel = this.wildPokemon && this.wildPokemon.level;
        if (!Number.isFinite(wildLevel) || wildLevel <= 0 || !eligible.length) return [];
        const baseTotal = Math.floor(wildLevel * 20);
        const bonus = Math.floor(baseTotal * (this._battlePokemonExpBonusPercent ?? 0) / 100);
        const total = baseTotal + bonus;
        const share = Math.floor(total / eligible.length);
        const remainder = total % eligible.length;
        const awards = eligible.map((pokemon, index) => {
            const result = pokemon.gainExp(share + (index < remainder ? 1 : 0));
            return { ...result, pokemon, movesToLearn: result.movesToLearn || [] };
        });
        if (awards.some((award) => award.expGained > 0)) this.partyService.notifyChange?.();
        return awards;
    };

    MiniBattleUI.prototype.awardCharacterExperience = function (battleId) {
        if (!this.game || this.game.lastBattleResult !== "WIN" ||
            battleId !== this._activeBattleId || this._characterExpAwardedBattleId === battleId ||
            typeof this.game.gainCharacterExperience !== "function") return null;

        this._characterExpAwardedBattleId = battleId;
        const wildLevel = this.wildPokemon && this.wildPokemon.level;
        if (!Number.isFinite(wildLevel) || wildLevel <= 0) return null;

        const result = this.game.gainCharacterExperience(Math.floor(wildLevel * 20));
        if (!result) return null;
        return {
            expGained: result.expGained,
            newLevel: result.newLevel,
            levelsGained: result.levelsGained,
            atLevelCap: result.atLevelCap
        };
    };

    MiniBattleUI.prototype.useMove = function (moveId) {
        if (!this.canTakeBattleTurn()) return;
        if(this.wildPokemon?.shared && this.game.battleSkills){
            if(moveId!=="basic" && !this.isUsableBattleMove(this._participantPokemon.moves.find(m=>m.moveId===moveId)))return;
            return global.WildBattle.turn(this,moveId==="basic"?"basic":"skill",moveId);
        }

        const playerPokemon = this._participantPokemon;
        if (!playerPokemon || typeof playerPokemon.takeDamage !== "function") {
            this.handlePlayerFaint(null, "❌ Bạn không còn Pokémon đang ra sân.");
            return;
        }
        if ((typeof playerPokemon.isFainted === "function" && playerPokemon.isFainted()) || playerPokemon.currentHp <= 0) {
            this.handlePlayerFaint(playerPokemon, `❌ ${playerPokemon.name} không thể tiếp tục chiến đấu.`);
            return;
        }
        if ((typeof this.wildPokemon.isFainted === "function" && this.wildPokemon.isFainted()) || this.wildPokemon.currentHp <= 0) {
            this.finishWithResult("WIN", `🏆 ${this.wildPokemon.name} đã bị đánh bại! Bạn thắng trận!`);
            return;
        }

        const playerMove = Array.isArray(playerPokemon.moves)
            ? playerPokemon.moves.find((entry) => entry && entry.moveId === moveId)
            : null;
        if (!this.isUsableBattleMove(playerMove)) {
            this.logMessage("❌ Chiêu này không thể dùng hoặc đã hết PP.");
            this.syncActionButtons();
            return;
        }

        const playerSpeed = playerPokemon.stats && Number.isFinite(playerPokemon.stats.speed) ? playerPokemon.stats.speed : 0;
        const wildSpeed = this.wildPokemon.stats && Number.isFinite(this.wildPokemon.stats.speed) ? this.wildPokemon.stats.speed : 0;
        const playerFirst = playerSpeed === wildSpeed ? Math.random() < 0.5 : playerSpeed > wildSpeed;

        if (this._turnTimer) {
            clearTimeout(this._turnTimer);
            this._turnTimer = null;
        }
        this.isProcessing = true;
        this.syncActionButtons();
        try {
            const wildMove = this.selectWildMove(this.wildPokemon, playerPokemon);
            const actions = playerFirst
                ? [{ attacker: playerPokemon, defender: this.wildPokemon, move: playerMove, isPlayer: true },
                    { attacker: this.wildPokemon, defender: playerPokemon, move: wildMove, isPlayer: false }]
                : [{ attacker: this.wildPokemon, defender: playerPokemon, move: wildMove, isPlayer: false },
                    { attacker: playerPokemon, defender: this.wildPokemon, move: playerMove, isPlayer: true }];
            const actionMessages = [];
            for (const action of actions) {
                if (action.attacker.currentHp <= 0 || action.defender.currentHp <= 0) break;
                const result = action.move
                    ? this.performMoveAction(action.attacker, action.defender, action.move)
                    : this.performFallbackStrike(action.attacker, action.defender);
                if (!result.success) throw new Error("Selected battle move is no longer available.");
                const moveData = action.move && this.getMoveData(action.move.moveId);
                const moveName = moveData ? moveData.name : "đòn đánh dự phòng";
                const announcement = `${action.attacker.name} dùng ${moveName}`;
                if (result.missed) {
                    actionMessages.push(`${announcement} nhưng trượt.`);
                } else if (result.effect) {
                    actionMessages.push(`${announcement}. ${describeStatEffect(action.defender, result.effect)}`);
                } else if (result.effectiveness === 0) {
                    actionMessages.push(`${announcement}. ${action.defender.name} miễn nhiễm!`);
                } else {
                    const feedback = result.effectiveness > 1 ? " Đòn đánh siêu hiệu quả!"
                        : result.effectiveness < 1 ? " Đòn đánh kém hiệu quả." : "";
                    actionMessages.push(`${announcement} gây ${result.damage} sát thương.${feedback}`);
                }
                this.render();
                if (action.defender.currentHp <= 0) {
                    this.logMessage(actionMessages.join(" "));
                    if (action.defender === this.wildPokemon) {
                        this.finishWithResult("WIN", `🏆 ${this.wildPokemon.name} đã bị đánh bại! Bạn thắng trận!`);
                    } else {
                        this.handlePlayerFaint(playerPokemon, `💫 ${playerPokemon.name} đã hết HP.`);
                    }
                    return;
                }
            }

            this.render();
            this.logMessage(actionMessages.join(" "));
            const battleId = this._activeBattleId;
            this.scheduleTurnUnlock(battleId, MiniBattleUI.TURN_LOCK_MS);
        } catch (error) {
            console.error("[MiniBattleUI] Lỗi khi xử lý lượt tấn công:", error);
            this.isProcessing = false;
            this.syncActionButtons();
            this.logMessage("❌ Đã xảy ra lỗi khi xử lý lượt tấn công.");
        }
    };

    MiniBattleUI.TURN_LOCK_MS = 325;
    MiniBattleUI.WILD_RESPONSE_DELAY_MS = 400;

    MiniBattleUI.prototype.getCaptureBalls = function () {
        return ItemCatalog.CAPTURE_BALL_IDS.map((id) => ({
            id, count: this.inventoryService?.getItemQuantity?.(id) || 0
        })).filter(({ count }) => count > 0);
    };

    MiniBattleUI.prototype.throwLabel = function (count) {
        const balls=this.getCaptureBalls();
        if(this.wildPokemon?.shared && balls.length===1){
            const rate=getCaptureChance(this.wildPokemon,balls[0].id);
            if(rate!==null)return 'Ném ('+count+') · '+(rate*100).toLocaleString('vi-VN',{maximumFractionDigits:2})+'%';
        }
        return '🔴 Ném bóng ('+count+')';
    };

    MiniBattleUI.prototype.chooseCaptureBall = function () {
        if (!this.canTakeBattleTurn() || this.partyService?.isPartyFull()) return;
        const balls = this.getCaptureBalls();
        if (balls.length === 1) return this.throwPokeBall(balls[0].id);
        if (balls.length > 1) this.toggleBattleBag(true);
    };

    MiniBattleUI.prototype.throwPokeBall = async function (selectedBallId) {
        if (!this.canTakeBattleTurn()) return;

        const ballId = selectedBallId || "poke_ball";
        const target = this.wildPokemon;
        if (!ItemCatalog.CAPTURE_BALL_IDS.includes(ballId)) {
            this.logMessage("Loại bóng này chưa ném được.");
            return;
        }
        const chance = getCaptureChance(target, ballId);
        if (chance === null || target.isFainted?.()) {
            this.logMessage("Pokémon này không thể bị bắt.");
            return;
        }
        if (!this.captureRecovery) {
            this.logMessage("Chưa thể lưu lượt bắt Pokémon.");
            return;
        }
        if (this.inventoryService.getItemQuantity(ballId) <= 0 || this.partyService.isPartyFull()) {
            this.logMessage("Cần bóng đã chọn và chỗ trống trong đội hình để bắt Pokémon.");
            return;
        }

        this.isProcessing = true;
        if (this.isBagOpen) {
            this.isBagOpen = false;
            this.render();
        } else {
            this.syncActionButtons();
        }
        const battleId = this._activeBattleId;
        const battleToken = this._activeBattleToken;
        const captureId = battleToken + "_capture_" + (++this._captureSequence);
        if(target.shared)return global.WildBattle.submit(this,ballId);
        const outcome = Math.random() < chance ? "hit" : "miss";
        const result = await this.captureRecovery.start({ captureId, battleToken, pokemon: target, outcome, ballId });
        await this.animateThrow(ballId,result,captureId);
        this.showCaptureResult(result, battleId, battleToken, captureId);
    };

    // Hoạt cảnh chỉ đọc kết quả đã xác nhận, không dùng RNG bắt hoặc gửi lại giao dịch.
    MiniBattleUI.prototype.animateThrow = async function (ballId,result,captureId) {
        if (!["missed","acquired"].includes(result.status) || this._battleResolved ||
            (result.captureId && result.captureId!==captureId) || this._animatedId===captureId ||
            global.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
        const target = this.containerEl?.querySelector(".rpg-battle-sprite");
        if (!target?.animate || !target.isConnected) return;
        const area = target.getBoundingClientRect();
        const origin = this.containerEl.querySelectorAll(".rpg-battle-sprite")[1]?.getBoundingClientRect();
        if (!origin || !area.width) return;
        this._animatedId=captureId;
        const win=result.status==="acquired";
        const ball=document.createElement("div");
        const color=ballId==="ultra_ball"?"#252a38":ballId==="great_ball"?"#248bfa":"#fa4551";
        const accent=ballId==="ultra_ball"?"#faca32":ballId==="great_ball"?"#fa4551":"#fff";
        ball.className="rpg-throw-fx";
        ball.setAttribute("aria-hidden","true");
        ball.style.cssText=`position:fixed;pointer-events:none;z-index:2147483646;
            left:${area.left+area.width/2-14}px;top:${area.top+area.height/2-14}px;
            width:28px;height:28px;border-radius:50%;border:3px solid #121726;box-sizing:border-box;
            background:radial-gradient(circle,#fff 0 14%,#161a26 15% 26%,transparent 28%),
            linear-gradient(transparent 42%,#161a26 43% 57%,#fff 58%),
            linear-gradient(70deg,${color} 34%,${accent} 35% 48%,${color} 49%);
            box-shadow:0 0 10px ${accent};`;
        const x=origin.left+origin.width/2-area.left-area.width/2;
        const y=origin.top+origin.height/2-area.top-area.height/2;
        const floor=Math.max(0,area.height/2-12);
        const animations=[];
        this._cancelThrow=()=>{for(const a of animations)a.cancel();ball.remove();};
        const clean=this._cancelThrow;
        const play=(node,frames,duration,iterations=1)=>{
            const a=node.animate(frames,{duration,iterations,fill:"forwards"});
            animations.push(a);
            return a.finished;
        };
        try {
            document.body.append(ball);
            await play(ball,[
                {transform:`translate(${x}px,${y}px) scale(.5)`},
                {offset:0.375,transform:`translate(${x}px,${y-22}px)`},
                {offset:0.69,transform:`translate(${x/2}px,${Math.max(18-area.top,-45)}px) rotate(360deg)`},
                {transform:"translate(0,0) rotate(720deg)"}
            ],800);
            await Promise.all([
                play(target,[{opacity:1},{filter:"brightness(4)"},{transform:"scale(.05)",opacity:0}],500),
                play(ball,[{scale:1},{scale:1.6,filter:"brightness(2)"},{scale:1}],500)
            ]);
            await play(ball,[0,floor,floor*0.5,floor].map(n=>({transform:`translateY(${n}px)`})),400);
            const shakes=win?3:Array.from(captureId).reduce((v,c)=>(v+c.charCodeAt(0))%4,0);
            if(shakes)await play(ball,[0,-24,18,-8,0].map(n=>({rotate:n+"deg"})),600,shakes);
            if(win){
                const stars=document.createElement("span");
                stars.style.cssText="position:absolute;left:-23px;top:-25px;width:68px;text-align:center;color:#ffdf56;font:bold 18px monospace;text-shadow:0 1px 2px #542f10";
                stars.textContent="✦ ★ ✦";
                ball.append(stars);
                await play(stars,[{opacity:0},{opacity:1,transform:"translateY(-10px)"}],500);
            }else{
                await Promise.all([play(ball,[{opacity:1},{opacity:0,scale:2}],500),
                    play(target,[{opacity:0,transform:"scale(.1)"},{opacity:1,transform:"scale(1)"}],500)]);
            }
        }catch(error){
            if(error.name!=="AbortError")console.warn("Hoạt cảnh ném bóng bị gián đoạn",error);
        }finally{
            clean();
            if(this._cancelThrow===clean)this._cancelThrow=null;
        }
    };

    MiniBattleUI.prototype.showCaptureResult = function (result, battleId, battleToken, captureId) {
        if (this._battleResolved || this._activeBattleToken !== battleToken || this._activeBattleId !== battleId) return;
        if (result.captureId && result.captureId !== captureId) {
            this.isProcessing = false;
            this.syncActionButtons();
            this.logMessage("Một lượt bắt khác đang chờ đối soát. Bạn có thể tiếp tục từ thông báo ngoài trận.");
            return;
        }
        const pending = this._pendingCaptureId === captureId ||
            result.status === "pending" || result.status === "awaiting_confirmation";
        this.containerEl?.querySelector(".rpg-capture-retry")?.remove();

        if (result.status === "acquired") {
            this._pendingCaptureId = null;
            this.logMessage("Đã nhận " + this.wildPokemon.name + ".");
            const actions = this.containerEl?.querySelector("#rpg-battle-actions");
            if (!actions) {
                this.endBattle("CAUGHT", battleId, { captureSynchronized: true });
                return;
            }
            const finish = document.createElement("button");
            finish.type = "button";
            finish.setAttribute("data-capture-recovery-action", "");
            finish.className = "rpg-battle-btn";
            finish.textContent = "Thu nhận & Tiếp tục hành trình";
            finish.addEventListener("click", () => this.endBattle("CAUGHT", battleId, { captureSynchronized: true }));
            actions.replaceChildren(finish);
            return;
        }

        const retryable = pending && !["missed", "refunded", "not_consumed"].includes(result.status);
        this._pendingCaptureId = retryable ? captureId : null;
        this.isProcessing = retryable;
        if (result.status === "refunded" && typeof this.partyService.getLeadPokemon === "function") {
            // A refund reconciliation may have replaced the Party with a newer revision.
            const previous = this._participantPokemon;
            this._participantPokemon = this.partyService.getLeadPokemon();
            if (previous && previous.instanceId !== this._participantPokemon?.instanceId) {
                this._statStages?.delete(previous.instanceId || previous);
            }
            if (!this._participantPokemon) {
                if (this.getBattleReserves().length) {
                    this._switchMode = "forced";
                    this.render();
                    this.logMessage("Bóng đã được hoàn lại. Chọn Pokémon để tiếp tục.");
                } else {
                    this.endBattle("RUN", battleId);
                }
                return;
            }
            this.recordBattleParticipant(this._participantPokemon);
            this.render();
        }
        this.syncActionButtons();

        if (retryable) {
            this.logMessage(result.phase === "acquired_pending_sync"
                ? "Đã nhận Pokémon. Đang xác nhận đội hình và túi đồ."
                : result.message || (result.status === "idle"
                    ? "Lượt ném đã được xử lý ở tab khác. Tải lại để đồng bộ kết quả."
                    : "Lượt ném đang chờ xác nhận."));
            const actions = this.containerEl?.querySelector("#rpg-battle-actions");
            if (!actions) return;
            const retry = document.createElement("button");
            retry.type = "button";
            retry.setAttribute("data-capture-recovery-action", "");
            retry.className = "rpg-battle-btn rpg-capture-retry";
            retry.textContent = result.status === "idle" ? "Tải lại game" : "Thử lại lượt ném";
            retry.addEventListener("click", async () => {
                retry.disabled = true;
                if (result.status === "idle") {
                    global.location.reload();
                    return;
                }
                const next = await this.captureRecovery.resume({ allowConsume: true, captureId });
                this.showCaptureResult(next, battleId, battleToken, captureId);
            });
            actions.appendChild(retry);
            return;
        }

        const messages = {
            missed: "Pokémon đã nhảy ra khỏi bóng.",
            refunded: "Bóng đã được hoàn lại.",
            not_consumed: "Túi đồ đã hết loại bóng đã chọn. Lượt này chưa tiêu bóng.",
            busy: "Một tab khác đang xử lý lượt bắt."
        };
        this.logMessage(messages[result.status] || result.message || "Chưa thể bắt đầu lượt ném.");
    };

    /**
     * Get list of battle-category items currently in player inventory
     */
    MiniBattleUI.prototype.getAvailableBattleItems = function () {
        if (!this.inventoryService || typeof this.inventoryService.getItems !== "function") {
            return [];
        }
        const recoveryItems = this.inventoryService.getItems("recovery") || [];
        const pokeballItems = this.inventoryService.getItems("pokeball") || [];
        const allItems = [...recoveryItems, ...pokeballItems];

        return allItems.filter(item => item && item.quantity > 0);
    };

    /**
     * Evaluate whether a battle-category item can currently be used in battle
     */
    MiniBattleUI.prototype.getBattleItemState = function (item, lead, isPartyFull) {
        if (!item) {
            return { usable: false, actionText: "Dùng", reason: "Vật phẩm không tồn tại." };
        }
        if (item.category === "pokeball") {
            if (!ItemCatalog.CAPTURE_BALL_IDS.includes(item.id)) {
                return { usable: false, actionText: "Chưa hỗ trợ", reason: "Loại bóng này chưa ném được." };
            }
            if (isPartyFull) {
                return { usable: false, actionText: "Ném", reason: "Đội hình đã đầy (6/6)." };
            }
            return { usable: true, actionText: "Ném", reason: "" };
        }
        if (item.category === "recovery") {
            if (item.isUsable !== true || !item.effect) {
                return {
                    usable: false,
                    actionText: "Chưa hỗ trợ",
                    reason: item.unusableReason || "Vật phẩm chưa được hỗ trợ."
                };
            }
            if (item.effect.type === "HEAL_HP") {
                if (!lead || (typeof lead.isFainted === "function" && lead.isFainted()) || lead.currentHp <= 0) {
                    return { usable: false, actionText: "Dùng", reason: "Pokémon đã ngất xỉu." };
                }
                if (lead.currentHp >= lead.maxHp) {
                    return { usable: false, actionText: "Dùng", reason: "HP đã đầy." };
                }
                return { usable: true, actionText: "Dùng", reason: "" };
            }
            if (item.effect.type === "CURE_STATUS") {
                if (!lead || (typeof lead.isFainted === "function" && lead.isFainted()) || lead.currentHp <= 0) {
                    return { usable: false, actionText: "Dùng", reason: "Pokémon đã ngất xỉu." };
                }
                return { usable: true, actionText: "Dùng", reason: "" };
            }
            return {
                usable: false,
                actionText: "Chưa hỗ trợ",
                reason: item.unusableReason || "Hiệu ứng chưa được hỗ trợ trong trận đấu."
            };
        }
        return { usable: false, actionText: "Chưa hỗ trợ", reason: "Không thể dùng vật phẩm này trong trận đấu." };
    };

    /**
     * Sync disabled/enabled state of battle action buttons without re-rendering (preserves battle log)
     */
    MiniBattleUI.prototype.syncActionButtons = function () {
        if(this.wildPokemon?.shared)global.WildBattle.checkpoint(this);
        if (typeof document === "undefined") return;
        const rootEl = this.containerEl || document;
        if (!rootEl || typeof rootEl.querySelector !== "function") return;
        const disabled = !this.canTakeBattleTurn();
        const switchBtn = rootEl.querySelector("#rpg-btn-switch");
        if (switchBtn) switchBtn.disabled = disabled || !this.getBattleReserves().length;
        const ballCount = this.getCaptureBalls().reduce((total, ball) => total + ball.count, 0);
        const isPartyFull = this.partyService ? this.partyService.isPartyFull() : false;

        const lead = this._participantPokemon;
        const moveButtons = rootEl.querySelectorAll(".rpg-move-action");
        moveButtons.forEach((button) => {
            const moveId = button.getAttribute("data-move-id");
            const moveEntry = Array.isArray(lead && lead.moves)
                ? lead.moves.find((entry) => entry && entry.moveId === moveId)
                : null;
            button.disabled = disabled || (moveId!=="basic" && !this.isUsableBattleMove(moveEntry));
        });

        const bagBtn = rootEl.querySelector("#rpg-btn-toggle-bag");
        if (bagBtn) bagBtn.disabled = disabled;

        const runBtn = rootEl.querySelector("#rpg-btn-run");
        if (runBtn) runBtn.disabled = disabled;

        const throwBtn = rootEl.querySelector("#rpg-btn-throw-ball");
        if (throwBtn) {
            throwBtn.textContent = this.throwLabel(ballCount);
            throwBtn.disabled = disabled || ballCount <= 0 || isPartyFull;
            throwBtn.style.opacity = throwBtn.disabled ? "0.5" : "1";
        }

        const bagUseBtns = rootEl.querySelectorAll(".rpg-battle-bag-use-btn");
        bagUseBtns.forEach((btn) => {
            const permanentlyDisabled = btn.getAttribute("data-battle-unavailable") === "true";
            btn.disabled = disabled || permanentlyDisabled;
        });
    };

    /**
     * Use a recovery item during battle
     * Consumes turn and triggers wild counter-attack upon success
     */
    MiniBattleUI.prototype.useBattleItem = async function (itemId) {
        if (!this.canTakeBattleTurn()) return;

        const playerPokemon = this._participantPokemon;
        if (!playerPokemon) {
            this.logMessage("❌ Không tìm thấy Pokémon đang xuất trận để sử dụng vật phẩm.");
            return;
        }

        if (typeof playerPokemon.isFainted === "function" && playerPokemon.isFainted()) {
            this.logMessage(`❌ ${playerPokemon.name} đã ngất xỉu, không thể sử dụng vật phẩm này.`);
            return;
        }

        const ownedQuantity = this.inventoryService ? this.inventoryService.getItemQuantity(itemId) : 0;
        if (ownedQuantity <= 0) {
            this.logMessage("❌ Bạn không còn vật phẩm này trong túi đồ.");
            return;
        }

        const battleItem = this.getAvailableBattleItems().find(i => i.id === itemId) ||
            (global.PokeItemCatalog && typeof global.PokeItemCatalog.getItem === "function" ? global.PokeItemCatalog.getItem(itemId) : null);
        const isPartyFull = this.partyService ? this.partyService.isPartyFull() : false;
        const itemState = this.getBattleItemState(battleItem, playerPokemon, isPartyFull);
        if (!itemState.usable) {
            this.logMessage(`❌ ${itemState.reason || "Không thể sử dụng vật phẩm này trong trận đấu."}`);
            return;
        }

        const battleId = this._activeBattleId;
        const isCurrentTarget = () => this._activeBattleId === battleId && !this._battleResolved &&
            this.wildPokemon && this._participantPokemon === playerPokemon;
        // Target context for healing active lead pokemon during battle
        const targetContext = {
            canHealPokemon: () => {
                return Boolean(isCurrentTarget() && playerPokemon.currentHp > 0 && playerPokemon.currentHp < playerPokemon.maxHp);
            },
            healPokemon: async (amount) => {
                if (!isCurrentTarget() || playerPokemon.currentHp <= 0) {
                    return { success: false, message: "Pokémon đang ra sân đã thay đổi." };
                }
                const prevHp = playerPokemon.currentHp;
                const newHp = Math.min(playerPokemon.maxHp, playerPokemon.currentHp + amount);
                playerPokemon.currentHp = newHp;
                const healed = newHp - prevHp;
                if (healed > 0 && this.partyService && typeof this.partyService.notifyChange === "function") {
                    this.partyService.notifyChange();
                }
                return {
                    success: healed > 0,
                    healed: healed,
                    pokemon: playerPokemon,
                    message: healed > 0 ? `Đã hồi ${healed} HP.` : "HP đã đầy."
                };
            }
        };

        this.isProcessing = true;
        this.syncActionButtons();
        this.logMessage("⏳ Đang sử dụng vật phẩm...");

        let result;
        try {
            result = await this.inventoryService.useItem(itemId, targetContext);
        } catch (error) {
            result = { success: false, message: error && error.message ? error.message : "Lỗi khi dùng vật phẩm." };
        }

        if (!isCurrentTarget()) return;

        if (!result || !result.success) {
            this.isProcessing = false;
            this.syncActionButtons();
            this.logMessage(`❌ ${(result && result.message) || "Không thể sử dụng vật phẩm."}`);
            return;
        }

        // Close bag after successful usage
        this.isBagOpen = false;
        this.render();
        this.logMessage(`✨ ${result.message || "Đã dùng vật phẩm thành công."}`);
        this.scheduleWildResponse(battleId, playerPokemon,"item",result.operationId);
    };

    MiniBattleUI.prototype.scheduleWildResponse = function (battleId, playerPokemon, kind="item",operationId) {
        if(this.wildPokemon?.shared && this.game.battleSkills)return global.WildBattle.turn(this,kind,null,operationId);
        if (this._turnTimer) {
            clearTimeout(this._turnTimer);
            this._turnTimer = null;
        }

        const timer = setTimeout(() => {
            if (this._turnTimer !== timer || !this.wildPokemon || this._activeBattleId !== battleId ||
                this._battleResolved || this.pendingResult || this._participantPokemon !== playerPokemon) return;
            this._turnTimer = null;

            try {
                const wildMove = this.selectWildMove(this.wildPokemon, playerPokemon);
                const wildResult = wildMove
                    ? this.performMoveAction(this.wildPokemon, playerPokemon, wildMove)
                    : this.performFallbackStrike(this.wildPokemon, playerPokemon);
                if (!wildResult.success) {
                    this.isProcessing = false;
                    this.syncActionButtons();
                    return;
                }
                const moveData = wildMove && this.getMoveData(wildMove.moveId);
                this.render();

                const feedback = wildResult.effectiveness > 1 ? " Đòn đánh siêu hiệu quả!"
                    : wildResult.effectiveness > 0 && wildResult.effectiveness < 1 ? " Đòn đánh kém hiệu quả." : "";
                if (playerPokemon.currentHp <= 0) {
                    const resultMessage = `💥 ${this.wildPokemon.name} tấn công gây ${wildResult.damage} sát thương!${feedback} ${playerPokemon.name} đã hết HP.`;
                    this.handlePlayerFaint(playerPokemon, resultMessage);
                } else {
                    const announcement = `${this.wildPokemon.name} dùng ${moveData ? moveData.name : "đòn đánh dự phòng"}`;
                    if (wildResult.missed) {
                        this.logMessage(`💨 ${announcement} nhưng trượt.`);
                    } else if (wildResult.effect) {
                        this.logMessage(`${announcement}. ${describeStatEffect(playerPokemon, wildResult.effect)}`);
                    } else if (wildResult.effectiveness === 0) {
                        this.logMessage(`${announcement}. ${playerPokemon.name} miễn nhiễm!`);
                    } else {
                        this.logMessage(`💥 ${announcement} gây ${wildResult.damage} sát thương!${feedback}`);
                    }
                    this.scheduleTurnUnlock(battleId, MiniBattleUI.TURN_LOCK_MS);
                }
            } catch (error) {
                console.error("[MiniBattleUI] Lỗi khi xử lý lượt phản công:", error);
                this.isProcessing = false;
                this.syncActionButtons();
            }
        }, MiniBattleUI.WILD_RESPONSE_DELAY_MS);
        this._turnTimer = timer;
    };

    /**
     * Toggle or set Battle Bag open state
     */
    MiniBattleUI.prototype.toggleBattleBag = function (forceState) {
        if (!this.canTakeBattleTurn()) return;
        this.isBagOpen = typeof forceState === "boolean" ? forceState : !this.isBagOpen;
        this.render();
    };

    /**
     * Handle Run action
     */
    MiniBattleUI.prototype.runAway = function () {
        if (!this.canTakeBattleTurn()) return;
        this.isProcessing = true;
        this.syncActionButtons();
        this.logMessage("💨 Bạn đã chạy thoát an toàn!");

        const battleId = this._activeBattleId;
        this._runTimer = setTimeout(() => {
            this._runTimer = null;
            this.endBattle("RUN", battleId);
        }, 600);
    };

    /**
     * End battle and safely restore player state and controls
     */
    MiniBattleUI.prototype.endBattle = function (reason, battleId, { captureSynchronized = false } = {}) {
        if (this._activeBattleId === null || this._battleResolved ||
            (battleId !== undefined && battleId !== this._activeBattleId) || this._pendingCaptureId) return false;
        if ((reason === "WIN" || reason === "LOSE") && this.pendingResult !== reason) {
            reason = "CANCELLED";
        }
        const concludedWildPokemon = this.wildPokemon;
        this._cancelThrow?.();
        this._battleResolved = true;
        this._switchMode = null;
        this._battleParticipants?.clear();
        this._statStages?.clear();
        this.removeKeyboard();
        if (this._throwTimer) {
            clearTimeout(this._throwTimer);
            this._throwTimer = null;
        }
        if (this._runTimer) {
            clearTimeout(this._runTimer);
            this._runTimer = null;
        }
        if (this._turnTimer) {
            clearTimeout(this._turnTimer);
            this._turnTimer = null;
        }

        if (this.containerEl) {
            this.containerEl.style.display = "none";
            this.containerEl.innerHTML = "";
        }
        this.wildPokemon = null;
        this.isProcessing = false;
        this.isBagOpen = false;
        const result = ["WIN", "LOSE", "RUN", "CAUGHT"].includes(reason) ? reason : "CANCELLED";
        this.pendingResult = null;
        this.lastResult = result;

        // Hold overworld controls until the final Party state is confirmed by the server.
        if (this.game) {
            this.game.state = "PARTY_SYNC";
            this.game.lastBattleResult = result;
            if (this.game.player) {
                this.game.player.stop = true;
                this.game.player.walkInProgress = false;
            }
            if (this.game.key && this.game.key._pressed) {
                this.game.key._pressed = {};
            }
            // Safe cooldown: grant 6 steps before next wild encounter can occur
            this.game.encounterCooldown = 6;
        }
        this._pendingBattleEnd = { result, wildPokemon: concludedWildPokemon, battleId, captureSynchronized: result === "CAUGHT" && captureSynchronized };
        this._completeBattleEndSync();
        return true;
    };

    MiniBattleUI.prototype._completeBattleEndSync = async function () {
        if (this._partyEndSyncPending || !this._pendingBattleEnd) return;
        this._partyEndSyncPending = true;
        let syncResult;
        try {
            if (this._pendingBattleEnd.captureSynchronized) {
                syncResult = { success: true };
            } else if (!this.partyService || typeof this.partyService.onBattleEnd !== "function") {
                throw new Error("Party service is unavailable.");
            } else {
                syncResult = await this.partyService.onBattleEnd();
            }
        } catch (error) {
            syncResult = { success: false, message: error && error.message ? error.message : "lỗi mạng" };
        }
        this._partyEndSyncPending = false;
        if (!syncResult || !syncResult.success) {
            const reloadRequired = syncResult && ["REVISION_CONFLICT", "PARTY_API_REJECTED"].includes(syncResult.reason);
            this._showPartySyncRetry(syncResult && syncResult.message, reloadRequired);
            return;
        }

        const pending = this._pendingBattleEnd;
        this._pendingBattleEnd = null;
        if (this.containerEl) {
            this.containerEl.style.display = "none";
            this.containerEl.innerHTML = "";
        }
        if (this.game) {
            this.game.state = "NORMAL";
            if (this.game.player) this.game.player.stop = false;
        }
        if (this.game && typeof this.game.resolveOverworldPokemonBattle === "function") {
            try {
                this.game.resolveOverworldPokemonBattle(pending.result, pending.wildPokemon);
            } catch (err) {
                console.warn("[MiniBattleUI] Không thể cập nhật Pokémon overworld sau battle:", err && (err.message || err));
            }
        }
        this._activeBattleId = null;
        this._activeBattleToken = null;
        this._pendingCaptureId = null;
        this._participantPokemon = null;
        this.game?.updateCaptureRecoveryNotice?.();
    };

    MiniBattleUI.prototype._showPartySyncRetry = function (detail, reloadRequired) {
        if (!this.containerEl) return;
        this.containerEl.style.display = "flex";
        this.containerEl.innerHTML = `
            <div style="max-width: 420px; margin: auto; padding: 20px; background: #202020; color: #fff; border: 2px solid #ffb142; border-radius: 10px; text-align: center; font-family: sans-serif;">
                <strong>Chưa thể đồng bộ đội hình</strong>
                <p class="rpg-party-sync-message"></p>
                <button type="button" class="rpg-party-sync-retry" style="padding: 8px 16px; cursor: pointer;">${reloadRequired ? "Tải lại game để dùng đội hình mới nhất" : "Thử lại"}</button>
            </div>`;
        const message = this.containerEl.querySelector(".rpg-party-sync-message");
        if (message) message.textContent = (detail || "Trạng thái Pokémon chưa được máy chủ xác nhận.") +
            (reloadRequired ? " Dữ liệu đội hình đã thay đổi ở phiên khác; hãy tải lại để tiếp tục an toàn." : " Nhân vật sẽ tiếp tục bị khóa để tránh ghi đè dữ liệu.");
        const retry = this.containerEl.querySelector(".rpg-party-sync-retry");
        if (retry) retry.addEventListener("click", () => {
            if (reloadRequired && typeof window !== "undefined" && window.location && typeof window.location.reload === "function") {
                window.location.reload();
                return;
            }
            retry.disabled = true;
            this._completeBattleEndSync();
        });
    };

    MiniBattleUI.prototype.render = function () {
        if(this.wildPokemon?.shared)global.WildBattle.checkpoint(this);
        if (!this.containerEl || !this.wildPokemon) return;

        const wild = this.wildPokemon;
        const lead = this._participantPokemon || (this.partyService ? this.partyService.getLeadPokemon() : null);
        const ballCount = this.getCaptureBalls().reduce((total, ball) => total + ball.count, 0);
        const isPartyFull = this.partyService ? this.partyService.isPartyFull() : false;
        const wildHpPercent = wild.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((wild.currentHp / wild.maxHp) * 100))) : 0;
        const leadHpPercent = lead && lead.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((lead.currentHp / lead.maxHp) * 100))) : 100;
        const battleItems = this.getAvailableBattleItems();
        const totalBattleItemCount = battleItems.reduce((acc, it) => acc + (it.quantity || 0), 0);
        const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
        })[character]);
        const reserves = this.getBattleReserves();
        const battleId = this._activeBattleId;
        const switchPanelHtml = this._switchMode ? `
                    <div>Chọn Pokémon ra sân</div>
                    ${reserves.map((pokemon) => `
                        <button type="button" class="rpg-battle-btn" data-battle-switch="${escapeHtml(pokemon.instanceId)}">
                            ${escapeHtml(pokemon.name)} · HP ${escapeHtml(pokemon.currentHp)}/${escapeHtml(pokemon.maxHp)}
                        </button>`).join("")}
                    ${this._switchMode === "voluntary" ? '<button type="button" id="rpg-btn-cancel-switch" class="rpg-battle-btn">Quay lại</button>' : ""}
                ` : "";
        const moveButtonsHtml = lead && Array.isArray(lead.moves)
            ? lead.moves.slice(0, 4).map((moveEntry) => {
                const move = moveEntry && this.getMoveData(moveEntry.moveId);
                const metadata = move && this.getOrasMoveMetadata(moveEntry.moveId);
                const category = metadata && metadata.category ? metadata.category : "unknown";
                const currentPp = moveEntry && Number.isSafeInteger(moveEntry.currentPp) ? moveEntry.currentPp : "?";
                const maxPp = metadata && Number.isSafeInteger(metadata.pp) ? metadata.pp : "?";
                let unavailableReason = "";
                const skill=wild.shared && this.game.battleSkills?.[moveEntry.moveId];
                const left=wild.shared?.clocks?.[lead.instanceId]?.[moveEntry.moveId];
                if(skill)unavailableReason=skill.reason || (left?"Còn "+left+" lượt":"");
                else if (!move || !metadata) unavailableReason = "Chưa có dữ liệu chiêu";
                else if (category === "status" && !STAT_LOWERING_MOVES.has(moveEntry.moveId)) unavailableReason = "Chiêu trạng thái chưa được hỗ trợ";
                else if (category !== "status" && (!Number.isSafeInteger(metadata.power) || metadata.power <= 0)) unavailableReason = "Chưa hỗ trợ sức mạnh biến đổi";
                else if (!Number.isSafeInteger(moveEntry.currentPp) || moveEntry.currentPp <= 0) unavailableReason = "Hết PP";
                const disabled = this.isProcessing || !this.isUsableBattleMove(moveEntry);
                const categoryLabel = { physical: "Vật lý", special: "Đặc biệt", status: "Trạng thái" }[category] || "Chưa rõ";
                return `<button type="button" class="rpg-battle-btn rpg-move-action" data-move-id="${escapeHtml(moveEntry && moveEntry.moveId || "")}" ${disabled ? "disabled" : ""}>
                    <span>${escapeHtml(move?.name || "Chiêu chưa xác định")}</span>
                    <small>${categoryLabel} · ${skill?"Hồi "+skill.turns+" lượt":"PP "+currentPp+"/"+maxPp}${unavailableReason ? ` · ${escapeHtml(unavailableReason)}` : ""}</small>
                </button>`;
            }).join("")
            : "";

        let battleBagHtml = "";
        if (this.isBagOpen) {
            if (battleItems.length === 0) {
                battleBagHtml = `
                    <div class="rpg-battle-bag-container">
                        <div class="rpg-battle-bag-header">
                            <span>🎒 TÚI ĐỒ TRẬN ĐẤU</span>
                            <button type="button" class="rpg-battle-bag-close" id="rpg-btn-close-bag">✕</button>
                        </div>
                        <div class="rpg-battle-bag-empty">
                            Không có vật phẩm hồi phục hoặc bóng bắt Pokémon trong túi.
                        </div>
                    </div>
                `;
            } else {
                const itemsListHtml = battleItems.map(item => {
                    const isBall = item.category === "pokeball";
                    const itemIcon = item.icon || (isBall ? "🔴" : "🧪");
                    const state = this.getBattleItemState(item, lead, isPartyFull);
                    const disabledAttr = (!state.usable || this.isProcessing) ? "disabled" : "";
                    const unavailableAttr = state.usable ? "false" : "true";
                    const baseDesc = (item.effect && item.effect.description) || item.description || "";
                    const statusText = state.reason ? ` — ${state.reason}` : "";
                    const chance = isBall && state.usable ? getCaptureChance(wild, item.id) : null;
                    const chanceText = chance === null ? "" : chance.toLocaleString("vi-VN", {
                        style: "percent", maximumFractionDigits: 1
                    });

                    return `
                        <div class="rpg-battle-bag-item">
                            <div class="rpg-battle-bag-item-left">
                                <span class="rpg-battle-bag-item-icon">${itemIcon}</span>
                                <div class="rpg-battle-bag-item-info">
                                    <div class="rpg-battle-bag-item-name">${item.name} <span class="rpg-battle-bag-item-qty">x${item.quantity}</span></div>
                                    ${chanceText ? `<div>Tỷ lệ bắt: ${chanceText}</div>` : ""}
                                    <div class="rpg-battle-bag-item-desc" title="${baseDesc}${statusText}">${baseDesc}${statusText}</div>
                                </div>
                            </div>
                            <button type="button" class="rpg-battle-btn rpg-battle-bag-use-btn" data-item-id="${item.id}" data-item-category="${item.category}" data-battle-unavailable="${unavailableAttr}" ${disabledAttr}>
                                ${state.actionText}
                            </button>
                        </div>
                    `;
                }).join("");

                battleBagHtml = `
                    <div class="rpg-battle-bag-container">
                        <div class="rpg-battle-bag-header">
                            <span>🎒 TÚI ĐỒ TRẬN ĐẤU (${totalBattleItemCount})</span>
                            <button type="button" class="rpg-battle-bag-close" id="rpg-btn-close-bag">✕</button>
                        </div>
                        <div class="rpg-battle-bag-list">
                            ${itemsListHtml}
                        </div>
                    </div>
                `;
            }
        }

        this.containerEl.innerHTML = `
            <style>
                #rpg-battle-container {
                    position: fixed !important;
                    top: 0 !important;
                    left: 0 !important;
                    width: 100% !important;
                    height: 100% !important;
                    background: rgba(0, 0, 0, 0.75) !important;
                    z-index: 999999 !important;
                    display: flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    font-family: monospace;
                    color: #eee;
                    pointer-events: auto !important;
                    user-select: none;
                }
                .rpg-battle-panel {
                    width: 90%;
                    max-width: 440px;
                    background: #181818;
                    border: 2px solid #f6b93b;
                    border-radius: 8px;
                    padding: 14px;
                    box-shadow: 0 10px 30px rgba(0,0,0,0.9);
                    box-sizing: border-box;
                    pointer-events: auto !important;
                    position: relative;
                    z-index: 1000000 !important;
                }
                .rpg-battle-arena {
                    background: linear-gradient(180deg, #2c3e50 0%, #1a252f 100%);
                    border-radius: 6px;
                    padding: 12px;
                    margin-bottom: 12px;
                    border: 1px solid #34495e;
                    pointer-events: auto !important;
                }
                .rpg-battle-actor-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    margin-bottom: 12px;
                }
                .rpg-battle-sprite {
                    width: 56px;
                    height: 56px;
                    object-fit: contain;
                    image-rendering: pixelated;
                }
                .rpg-battle-info {
                    flex: 1;
                    margin-left: 12px;
                    background: rgba(0, 0, 0, 0.4);
                    padding: 6px 10px;
                    border-radius: 4px;
                    border: 1px solid #444;
                }
                .rpg-battle-name {
                    font-weight: bold;
                    color: #f6b93b;
                    font-size: 13px;
                }
                .rpg-battle-hp-bar {
                    width: 100%;
                    height: 6px;
                    background: #333;
                    border-radius: 3px;
                    overflow: hidden;
                    margin-top: 4px;
                }
                .rpg-battle-hp-fill {
                    width: 100%;
                    height: 100%;
                    background: #2ed573;
                }
                .rpg-battle-msg-box {
                    background: #111;
                    border: 1px solid #333;
                    border-radius: 4px;
                    padding: 8px 12px;
                    font-size: 12px;
                    color: #fff;
                    min-height: 38px;
                    margin-bottom: 12px;
                    display: flex;
                    align-items: center;
                }
                .rpg-battle-actions {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 8px;
                    pointer-events: auto !important;
                }
                .rpg-battle-btn {
                    padding: 10px 12px;
                    border: 1px solid #555;
                    border-radius: 4px;
                    background: #2c2c2c;
                    color: #fff;
                    cursor: pointer !important;
                    font-size: 12px;
                    font-family: inherit;
                    font-weight: bold;
                    transition: background 0.15s, border-color 0.15s;
                    pointer-events: auto !important;
                    position: relative;
                    z-index: 1000001 !important;
                }
                .rpg-battle-btn:hover:not(:disabled) {
                    background: #3c3c3c;
                    border-color: #f6b93b;
                }
                .rpg-battle-btn:disabled {
                    opacity: 0.5;
                    cursor: not-allowed !important;
                }
                .rpg-move-action {
                    display: flex;
                    flex-direction: column;
                    align-items: flex-start;
                    gap: 3px;
                    min-width: 0;
                }
                .rpg-move-action small {
                    color: #aaa;
                    font-size: 9px;
                    font-weight: normal;
                    text-align: left;
                }
                .rpg-battle-bag-container {
                    background: #1e1e1e;
                    border: 1px solid #f6b93b;
                    border-radius: 6px;
                    padding: 10px;
                    margin-bottom: 12px;
                    max-height: 160px;
                    display: flex;
                    flex-direction: column;
                }
                .rpg-battle-bag-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    font-weight: bold;
                    font-size: 11px;
                    color: #f6b93b;
                    margin-bottom: 8px;
                    padding-bottom: 4px;
                    border-bottom: 1px solid #333;
                }
                .rpg-battle-bag-close {
                    background: none;
                    border: none;
                    color: #aaa;
                    font-size: 13px;
                    cursor: pointer;
                    padding: 0 4px;
                }
                .rpg-battle-bag-close:hover {
                    color: #ff4757;
                }
                .rpg-battle-bag-list {
                    overflow-y: auto;
                    display: flex;
                    flex-direction: column;
                    gap: 6px;
                    max-height: 120px;
                    padding-right: 2px;
                }
                .rpg-battle-bag-item {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    background: #282828;
                    padding: 6px 8px;
                    border-radius: 4px;
                    border: 1px solid #3a3a3a;
                }
                .rpg-battle-bag-item-left {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    flex: 1;
                    min-width: 0;
                }
                .rpg-battle-bag-item-icon {
                    font-size: 16px;
                }
                .rpg-battle-bag-item-info {
                    flex: 1;
                    min-width: 0;
                }
                .rpg-battle-bag-item-name {
                    font-size: 11px;
                    font-weight: bold;
                    color: #eee;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .rpg-battle-bag-item-qty {
                    color: #38d9a9;
                    font-size: 10px;
                }
                .rpg-battle-bag-item-desc {
                    font-size: 9px;
                    color: #888;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .rpg-battle-bag-use-btn {
                    padding: 4px 10px !important;
                    font-size: 11px !important;
                    margin-left: 8px;
                }
                .rpg-battle-bag-empty {
                    font-size: 11px;
                    color: #888;
                    text-align: center;
                    padding: 12px 0;
                }
            </style>
            <div class="rpg-battle-panel">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                    <span style="font-weight: bold; color: #ff4757; font-size: 13px;">⚔️ TRẬN ĐẤU HOANG DÃ</span>
                    <span style="font-size: 10px; color: #888;">Bóng bắt Pokémon: ${ballCount}</span>
                </div>

                <div class="rpg-battle-arena">
                    <!-- Wild Pokemon -->
                    <div class="rpg-battle-actor-row">
                        <img class="rpg-battle-sprite" src="${wild.sprite}" alt="${wild.name}">
                        <div class="rpg-battle-info">
                            <div style="display: flex; justify-content: space-between;">
                                <span class="rpg-battle-name">${wild.name}${wild.shared?.tier>=2&&!wild.shared.caught?' · '+(5-wild.shared.throws)+'/5 lượt':''}</span>
                                <span style="color: #38d9a9; font-size: 11px;">Cấp ${wild.level}</span>
                            </div>
                            <div style="font-size: 10px; color: #aaa; margin-top: 2px;">
                                HP: ${wild.currentHp}/${wild.maxHp}
                            </div>
                            <div class="rpg-battle-hp-bar">
                                <div class="rpg-battle-hp-fill" style="width: ${wildHpPercent}%;"></div>
                            </div>
                        </div>
                    </div>

                    <!-- Lead Player Pokemon -->
                    <div class="rpg-battle-actor-row" style="margin-bottom: 0;">
                        <div class="rpg-battle-info" style="margin-left: 0; margin-right: 12px;">
                            <div style="display: flex; justify-content: space-between;">
                                <span class="rpg-battle-name">${lead ? lead.name : "Huấn luyện viên"}</span>
                                <span style="color: #38d9a9; font-size: 11px;">${lead ? `Cấp ${lead.level}` : ""}</span>
                            </div>
                            <div style="font-size: 10px; color: #aaa; margin-top: 2px;">
                                ${lead ? `HP: ${lead.currentHp}/${lead.maxHp}` : "Đang xuất trận"}
                            </div>
                            <div class="rpg-battle-hp-bar">
                                <div class="rpg-battle-hp-fill" style="width: ${leadHpPercent}%;"></div>
                            </div>
                        </div>
                        <img class="rpg-battle-sprite" src="${lead ? lead.sprite : '/img/character/down_stand.png'}" alt="${lead ? lead.name : 'Player'}">
                    </div>
                </div>

                ${battleBagHtml}

                <div id="rpg-battle-msg" class="rpg-battle-msg-box">
                    Một Pokémon hoang dã ${wild.name} (Cấp ${wild.level}) xuất hiện!
                </div>

                <div id="rpg-battle-actions" class="rpg-battle-actions">
                    ${this._switchMode ? switchPanelHtml : `
                    ${wild.shared && this.game.battleSkills ? '<button type="button" class="rpg-battle-btn rpg-move-action" data-move-id="basic">Đánh thường <small>Không hồi chiêu</small></button>' : ""}
                    ${moveButtonsHtml}
                    <button type="button" id="rpg-btn-switch" class="rpg-battle-btn" ${!this.canTakeBattleTurn() || !reserves.length ? "disabled" : ""}>
                        Đổi Pokémon
                    </button>
                    <button type="button" id="rpg-btn-toggle-bag" class="rpg-battle-btn" ${this.isProcessing ? "disabled" : ""}>
                        🎒 Túi đồ ${totalBattleItemCount > 0 ? `(${totalBattleItemCount})` : ""}
                    </button>
                    <button type="button" id="rpg-btn-throw-ball" class="rpg-battle-btn" ${ballCount <= 0 || isPartyFull || this.isProcessing ? "disabled" : ""}>
                        ${this.throwLabel(ballCount)}
                    </button>
                    <button type="button" id="rpg-btn-run" class="rpg-battle-btn" ${this.isProcessing ? "disabled" : ""}>
                        🏃 Bỏ chạy
                    </button>
                    `}
                </div>
            </div>
        `;

        const rootEl = this.containerEl || document;
        rootEl.querySelectorAll("#rpg-btn-switch, #rpg-btn-cancel-switch, [data-battle-switch]").forEach((button) => {
            button.addEventListener("keydown", (event) => {
                if (event.key === "Enter" || event.key === " ") event.stopPropagation();
            });
        });
        rootEl.querySelector("#rpg-btn-switch")?.addEventListener("click", () => {
            if (battleId === this._activeBattleId) this.openBattleSwitch();
        });
        rootEl.querySelector("#rpg-btn-cancel-switch")?.addEventListener("click", () => {
            if (battleId !== this._activeBattleId || this._switchMode !== "voluntary") return;
            this._switchMode = null;
            this.render();
        });
        rootEl.querySelectorAll("[data-battle-switch]").forEach((button) => {
            button.addEventListener("click", () => this.chooseBattlePokemon(button.getAttribute("data-battle-switch"), battleId));
        });
        const moveBtns = rootEl.querySelectorAll(".rpg-move-action");
        if(wild.shared?.effects && global.BattleRules){
            const names=rootEl.querySelectorAll(".rpg-battle-name");
            [wild.shared.effects,wild.shared.effects.party?.[lead?.instanceId]].forEach((p,i)=>{
                const label=global.BattleRules.statusLabel(p);
                if(label && names[i])names[i].append(" · "+label);
            });
        }
        moveBtns.forEach((button) => {
            button.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.useMove(button.getAttribute("data-move-id"));
            });
        });

        const bagBtn = rootEl.querySelector("#rpg-btn-toggle-bag");
        if (bagBtn) {
            bagBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.toggleBattleBag();
            });
        }

        const closeBagBtn = rootEl.querySelector("#rpg-btn-close-bag");
        if (closeBagBtn) {
            closeBagBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.toggleBattleBag(false);
            });
        }

        const throwBtn = rootEl.querySelector("#rpg-btn-throw-ball");
        if (throwBtn) {
            throwBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.chooseCaptureBall();
            });
        }

        const runBtn = rootEl.querySelector("#rpg-btn-run");
        if (runBtn) {
            runBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.runAway();
            });
        }

        // Attach listeners for items inside Battle Bag
        const bagUseBtns = rootEl.querySelectorAll(".rpg-battle-bag-use-btn");
        bagUseBtns.forEach(btn => {
            btn.addEventListener("keydown", (event) => {
                if (event.key === "Enter" || event.key === " ") event.stopPropagation();
            });
            btn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                const itemId = btn.getAttribute("data-item-id");
                const itemCategory = btn.getAttribute("data-item-category");
                if (itemCategory === "pokeball") {
                    this.throwPokeBall(itemId);
                } else if (itemCategory === "recovery") {
                    this.useBattleItem(itemId);
                }
            });
        });
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = MiniBattleUI;
    } else {
        global.PokeMiniBattleUI = MiniBattleUI;
    }
})(typeof window !== "undefined" ? window : global);
