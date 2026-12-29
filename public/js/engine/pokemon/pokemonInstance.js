/**
 * Pokémon Instance Model for Poké-Engine
 * Represents a concrete Pokémon creature instance (runtime entity).
 * Supports level, dynamic stats scaling, current HP, and battle status.
 */
(function (global) {
    "use strict";

    const MAX_LEVEL = 100;
    const localRules=typeof module!=="undefined" && module.exports?require("./evolutionRules"):null;
    const rules=()=>localRules||global.PokeEvolutionRules;
    const threshold=level=>rules().threshold(level);

    const MAX_MOVES = 4;
    const MOVE_VERSION_GROUP = "omega-ruby-alpha-sapphire";
    let moveCatalog = null;
    let pokemonLearnsets = null;

    // Growth rates per level expressed in per-mille (e.g. 28 = 2.8% = 0.028)
    // to avoid IEEE-754 floating-point drift in floor(BaseStat * (1 + r * (L - 1))).
    const GROWTH_RATES_PER_MILLE = {
        UNDER_400:     { hp: 28, attack: 26, defense: 25, specialAttack: 26, specialDefense: 25, speed: 26 },
        TIER_400_499:  { hp: 24, attack: 23, defense: 22, specialAttack: 23, specialDefense: 22, speed: 23 },
        TIER_500_599:  { hp: 20, attack: 19, defense: 18, specialAttack: 19, specialDefense: 18, speed: 19 },
        TIER_600_PLUS: { hp: 17, attack: 16, defense: 15, specialAttack: 16, specialDefense: 15, speed: 16 },
        LEGENDARY:     { hp: 20, attack: 20, defense: 19, specialAttack: 20, specialDefense: 19, speed: 20 }
    };

    function normalizeBaseStats(rawBase) {
        const source = rawBase && typeof rawBase === "object" ? rawBase : {};
        const fallbackSpecial = source.special != null ? source.special : 45;
        return {
            hp: source.hp != null ? source.hp : 45,
            attack: source.attack != null ? source.attack : 45,
            defense: source.defense != null ? source.defense : 45,
            specialAttack: source.specialAttack != null ? source.specialAttack : fallbackSpecial,
            specialDefense: source.specialDefense != null ? source.specialDefense : fallbackSpecial,
            speed: source.speed != null ? source.speed : 45
        };
    }

    function calculateBaseStatTotal(baseStats) {
        const normalized = normalizeBaseStats(baseStats);
        return (Number(normalized.hp) || 0) +
            (Number(normalized.attack) || 0) +
            (Number(normalized.defense) || 0) +
            (Number(normalized.specialAttack) || 0) +
            (Number(normalized.specialDefense) || 0) +
            (Number(normalized.speed) || 0);
    }

    function resolveGrowthTier(baseStats, isLegendary) {
        if (isLegendary === true) return "LEGENDARY";
        const bst = calculateBaseStatTotal(baseStats);
        if (bst < 400) return "UNDER_400";
        if (bst < 500) return "TIER_400_499";
        if (bst < 600) return "TIER_500_599";
        return "TIER_600_PLUS";
    }

    function calculateStats(baseStats, level, isLegendary) {
        // Growth is always recalculated from immutable species base stats.
        // Formula: Stat(L) = floor(BaseStat * (1 + r * (L - 1)))
        const normalizedLevel = Math.max(1, Math.floor(Number(level) || 1));
        const levelOffset = normalizedLevel - 1;
        const normalized = normalizeBaseStats(baseStats);
        const tier = resolveGrowthTier(normalized, isLegendary);
        const rates = GROWTH_RATES_PER_MILLE[tier];
        const scaled = function (stat) {
            const base = Number(normalized[stat]) || 0;
            const ratePerMille = rates[stat];
            return Math.floor((base * (1000 + ratePerMille * levelOffset)) / 1000);
        };
        return {
            maxHp: scaled("hp"),
            stats: {
                attack: scaled("attack"),
                defense: scaled("defense"),
                specialAttack: scaled("specialAttack"),
                specialDefense: scaled("specialDefense"),
                speed: scaled("speed")
            }
        };
    }

    function getMoveById(moveId) {
        if (!moveCatalog || !Array.isArray(moveCatalog.moves)) return null;
        return moveCatalog.moves.find((move) => move && move.id === moveId) || null;
    }

    function getLearnset(speciesId) {
        if (!pokemonLearnsets || !Array.isArray(pokemonLearnsets.species)) return null;
        const record = pokemonLearnsets.species.find((entry) => entry && entry.speciesId === String(speciesId));
        if (!record) return null;
        if (record.inheritsFrom) {
            return pokemonLearnsets.species.find((entry) => entry && entry.speciesId === record.inheritsFrom) || null;
        }
        return record;
    }

    function getInitialMoves(speciesId, level) {
        const learnset = getLearnset(speciesId);
        const learned = learnset && learnset.versionGroups && learnset.versionGroups[MOVE_VERSION_GROUP];
        if (!Array.isArray(learned)) return [];
        const eligible = [];
        learned.forEach((entry) => {
            if (!entry || entry.level > level) return;
            const move = getMoveById(entry.moveId);
            const metadata = move && move.versionGroups && move.versionGroups[MOVE_VERSION_GROUP];
            if (!metadata || !Number.isSafeInteger(metadata.pp)) return;
            const previousIndex = eligible.findIndex((known) => known.moveId === entry.moveId);
            if (previousIndex !== -1) eligible.splice(previousIndex, 1);
            eligible.push({ moveId: entry.moveId, currentPp: metadata.pp });
        });
        return eligible.slice(-MAX_MOVES);
    }

    function getMovesUnlockedBetween(speciesId, previousLevel, newLevel, currentMoves, alreadyQueued) {
        const learnset = getLearnset(speciesId);
        const learned = learnset && learnset.versionGroups && learnset.versionGroups[MOVE_VERSION_GROUP];
        if (!Array.isArray(learned)) return [];
        const known = new Set(Array.isArray(currentMoves) ? currentMoves.map((move) => move && move.moveId) : []);
        if (Array.isArray(alreadyQueued)) alreadyQueued.forEach((moveId) => known.add(moveId));
        const pending = new Set();
        return learned.filter((entry) => {
            if (!entry || entry.level <= previousLevel || entry.level > newLevel || known.has(entry.moveId) || pending.has(entry.moveId)) return false;
            pending.add(entry.moveId);
            return true;
        }).map((entry) => entry.moveId);
    }

    function cloneMoves(moves) {
        return Array.isArray(moves) ? moves.map((move) => move && typeof move === "object" ? { ...move } : move) : moves;
    }

    function validateMoveState(moves) {
        if (!Array.isArray(moves) || moves.length > MAX_MOVES) return false;
        const seen = new Set();
        return moves.every((entry) => {
            if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
                Object.keys(entry).sort().join(",") !== "currentPp,moveId" ||
                typeof entry.moveId !== "string" || seen.has(entry.moveId)) return false;
            const move = getMoveById(entry.moveId);
            const metadata = move && move.versionGroups && move.versionGroups[MOVE_VERSION_GROUP];
            if (!metadata || !Number.isSafeInteger(metadata.pp) || metadata.pp < 1 ||
                !Number.isSafeInteger(entry.currentPp) || entry.currentPp < 0 || entry.currentPp > metadata.pp) return false;
            seen.add(entry.moveId);
            return true;
        });
    }

    /**
     * @param {Object} speciesData - Entry from species.json
     * @param {number} [level=5] - Level of Pokémon instance
     */
    const PokemonInstance = function (speciesData, level) {
        if (!speciesData) {
            throw new Error("[PokemonInstance] speciesData is required");
        }

        this.instanceId = "pkmn_" + Date.now() + "_" + Math.floor(Math.random() * 100000);
        this.speciesId = String(speciesData.id || "001").padStart(3, "0");
        this.nationalDex = speciesData.nationalDex || parseInt(this.speciesId, 10) || 1;
        this.name = speciesData.name || "Unknown";
        this.level = Math.min(MAX_LEVEL, Math.max(1, Math.floor(level || 5)));
        this.moves = getInitialMoves(this.speciesId, this.level);
        this.exp = 0;
        this.types = Array.isArray(speciesData.types) ? [...speciesData.types] : ["NORMAL"];
        this.legendary = speciesData.legendary === true;

        this.baseStats = normalizeBaseStats(speciesData.baseStats);

        const calculated = calculateStats(this.baseStats, this.level, this.legendary);
        this.maxHp = calculated.maxHp;
        this.currentHp = this.maxHp;
        this.stats = calculated.stats;
        this.faintedAt = null;

        this.sprite = (speciesData.assets && speciesData.assets.front)
            ? speciesData.assets.front
            : `/res/pokemon/sprites/animated/${this.speciesId}.gif`;

        this.caughtAt = Date.now();
    };

    PokemonInstance.prototype.isFainted = function () {
        return this.currentHp <= 0;
    };

    PokemonInstance.prototype.takeDamage = function (amount) {
        const dmg = Math.max(0, Math.floor(amount || 0));
        this.currentHp = Math.max(0, this.currentHp - dmg);
        return dmg;
    };

    PokemonInstance.prototype.heal = function (amount) {
        const healAmt = Math.max(0, Math.floor(amount || 0));
        const prevHp = this.currentHp;
        this.currentHp = Math.min(this.maxHp, this.currentHp + healAmt);
        return this.currentHp - prevHp;
    };

    PokemonInstance.prototype.recalculateStats = function () {
        const calculated = calculateStats(this.baseStats, this.level, this.legendary === true);
        this.maxHp = calculated.maxHp;
        this.stats = calculated.stats;
        this.currentHp = Math.max(0, Math.min(this.currentHp, this.maxHp));
    };

    PokemonInstance.threshold=threshold;
    PokemonInstance.prototype.levelCap=function(){return rules().cap(this.speciesId);};
    // Chỉ cộng phần HP tối đa tăng thêm, không hồi sinh Pokémon đã gục.
    PokemonInstance.prototype.gainExp = function (amount) {
        const gained = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
        const previousLevel = this.level;
        const cap=this.levelCap();
        if (gained <= 0 || this.level >= cap) {
            return {
                expGained: 0,
                previousLevel: previousLevel,
                newLevel: this.level,
                levelsGained: 0,
                exp: this.exp,
                movesToLearn: []
            };
        }

        this.exp += gained;
        const movesToLearn = [];
        while (this.level < cap && this.exp >= threshold(this.level)) {
            const previousLevel = this.level;
            this.exp -= threshold(this.level);
            const hp=this.maxHp;
            this.level++;
            this.recalculateStats();
            if(this.currentHp>0)this.currentHp+=this.maxHp-hp;
            movesToLearn.push(...getMovesUnlockedBetween(this.speciesId, previousLevel, this.level, this.moves, movesToLearn));
        }

        // Admin có thể hạ ngưỡng khi bản lưu còn EXP cũ. Chỉ bỏ phần dư của lần nhận này.
        const overflow=this.level>=cap?Math.min(gained,this.exp):0;
        this.exp-=overflow;
        return {
            expGained: gained-overflow,
            previousLevel: previousLevel,
            newLevel: this.level,
            levelsGained: this.level - previousLevel,
            exp: this.exp,
            movesToLearn: movesToLearn
        };
    };

    PokemonInstance.prototype.gainRareCandyLevel = function () {
        const previousExp = this.exp;
        if(this.level>=rules().settings().rare || this.level>=this.levelCap())return this.gainExp(0);
        // Kẹo hiếm luôn tăng đúng một cấp, kể cả sau khi Admin giảm ngưỡng.
        this.exp=0;
        const growth = this.gainExp(threshold(this.level));
        this.exp = previousExp;
        return { ...growth, expGained: 0, exp: previousExp };
    };

    PokemonInstance.prototype.hasMove = function (moveId) {
        return Array.isArray(this.moves) && this.moves.some((move) => move && move.moveId === moveId);
    };

    PokemonInstance.prototype.consumeMovePp = function (moveId) {
        if (!validateMoveState(this.moves) || typeof moveId !== "string") return false;
        const move = this.moves.find((entry) => entry && entry.moveId === moveId);
        if (!move || !Number.isSafeInteger(move.currentPp) || move.currentPp <= 0) return false;
        move.currentPp -= 1;
        return true;
    };

    PokemonInstance.prototype.learnMove = function (moveId, replaceIndex) {
        const move = getMoveById(moveId);
        const metadata = move && move.versionGroups && move.versionGroups[MOVE_VERSION_GROUP];
        if (!metadata || !Number.isSafeInteger(metadata.pp) || this.hasMove(moveId)) return { success: false, reason: "INVALID_OR_KNOWN_MOVE" };
        if (!Array.isArray(this.moves)) this.moves = [];
        const learnedMove = { moveId, currentPp: metadata.pp };
        if (this.moves.length < MAX_MOVES) {
            this.moves.push(learnedMove);
            return { success: true, replaced: null, move: learnedMove };
        }
        if (!Number.isInteger(replaceIndex) || replaceIndex < 0 || replaceIndex >= this.moves.length) {
            return { success: false, reason: "REPLACEMENT_REQUIRED" };
        }
        const replaced = this.moves[replaceIndex];
        this.moves[replaceIndex] = learnedMove;
        return { success: true, replaced, move: learnedMove };
    };

    PokemonInstance.configureMoveCatalog = function (catalog, learnsets, versionGroup) {
        if (versionGroup && versionGroup !== MOVE_VERSION_GROUP) throw new Error("Only the ORAS move learnset is supported.");
        moveCatalog = catalog || null;
        pokemonLearnsets = learnsets || null;
    };
    PokemonInstance.getInitialMoves = getInitialMoves;
    PokemonInstance.validateMoveState = validateMoveState;
    PokemonInstance.MOVE_VERSION_GROUP = MOVE_VERSION_GROUP;
    PokemonInstance.MAX_MOVES = MAX_MOVES;

    PokemonInstance.prototype.toJSON = function () {
        return {
            instanceId: this.instanceId,
            speciesId: this.speciesId,
            nationalDex: this.nationalDex,
            name: this.name,
            level: this.level,
            moves: cloneMoves(this.moves),
            exp: this.exp,
            types: this.types,
            baseStats: this.baseStats,
            maxHp: this.maxHp,
            currentHp: this.currentHp,
            faintedAt: this.faintedAt,
            stats: this.stats,
            sprite: this.sprite,
            caughtAt: this.caughtAt
        };
    };

    /**
     * Recreates a PokemonInstance from serialized JSON data
     * @param {Object} data 
     * @returns {PokemonInstance|null}
     */
    PokemonInstance.fromJSON = function (data) {
        if (!data || !data.speciesId) return null;
        const inst = Object.create(PokemonInstance.prototype);
        inst.instanceId = data.instanceId || ("pkmn_" + Date.now() + "_" + Math.floor(Math.random() * 100000));
        inst.speciesId = String(data.speciesId || "001").padStart(3, "0");
        inst.nationalDex = data.nationalDex || parseInt(inst.speciesId, 10) || 1;
        inst.name = data.name || "Unknown";
        inst.level = Math.min(MAX_LEVEL, Math.max(1, Math.floor(data.level || 5)));
        inst.moves = Object.prototype.hasOwnProperty.call(data, "moves")
            ? cloneMoves(data.moves)
            : getInitialMoves(inst.speciesId, inst.level);
        if (!validateMoveState(inst.moves)) return null;
        inst.exp = Number.isFinite(data.exp) && data.exp >= 0 ? Math.floor(data.exp) : 0;
        inst.types = Array.isArray(data.types) ? [...data.types] : ["NORMAL"];
        inst.legendary = data.legendary === true;
        inst.baseStats = normalizeBaseStats(data.baseStats);
        const calculated = calculateStats(inst.baseStats, inst.level, inst.legendary);
        inst.maxHp = calculated.maxHp;
        inst.currentHp = typeof data.currentHp === "number" ? Math.max(0, Math.min(inst.maxHp, data.currentHp)) : inst.maxHp;
        inst.faintedAt = Number.isFinite(data.faintedAt) && data.faintedAt > 0 ? data.faintedAt : null;
        inst.stats = calculated.stats;
        inst.sprite = data.sprite || `/res/pokemon/sprites/animated/${inst.speciesId}.gif`;
        inst.caughtAt = data.caughtAt || Date.now();
        return inst;
    };

    PokemonInstance.MAX_LEVEL = MAX_LEVEL;
    PokemonInstance.GROWTH_RATES_PER_MILLE = GROWTH_RATES_PER_MILLE;
    PokemonInstance.calculateBaseStatTotal = calculateBaseStatTotal;
    PokemonInstance.resolveGrowthTier = resolveGrowthTier;
    PokemonInstance.calculateStats = calculateStats;

    if (typeof module !== "undefined" && module.exports) {
        module.exports = PokemonInstance;
    } else {
        global.PokePokemonInstance = PokemonInstance;
    }
})(typeof window !== "undefined" ? window : global);
