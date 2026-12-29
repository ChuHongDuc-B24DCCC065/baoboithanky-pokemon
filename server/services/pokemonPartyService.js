const crypto = require("crypto");
const { FieldValue, getFirestore } = require("../config/firebase");
const pokemonCatalogService = require("./pokemonCatalogService");
const pokemonMoveCatalogService = require("./pokemonMoveCatalogService");
const PokemonInstance = require("../../public/js/engine/pokemon/pokemonInstance");
const EvolutionRules = require("../../public/js/engine/pokemon/evolutionRules");

const PARTY_SCHEMA_VERSION = 1;
const MAX_PARTY_SIZE = 6;
const BOX_CAPACITY = 30;
const MAX_LEVEL = 100;
const PARTY_FIELDS = ["operationId", "expectedRevision", "pokemon", "activePokemonId", "starterChosen"];
const CAPTURE_FIELDS = ["captureId", "expectedRevision", "pokemon", "activePokemonId", "starterChosen"];
const MIGRATION_FIELDS = ["pokemon", "activePokemonId", "starterChosen"];
const POKEMON_FIELDS_WITHOUT_MOVES = [
    "instanceId", "speciesId", "nationalDex", "name", "level", "exp", "types", "baseStats",
    "maxHp", "currentHp", "faintedAt", "stats", "sprite", "caughtAt"
];
const POKEMON_FIELDS = [...POKEMON_FIELDS_WITHOUT_MOVES, "moves"];
const BASE_STAT_FIELDS = ["attack", "defense", "hp", "specialAttack", "specialDefense", "speed"];
const STAT_FIELDS = ["attack", "defense", "specialAttack", "specialDefense", "speed"];

function createPartyError(message, code, statusCode, extra) {
    const error = new Error(message);
    error.code = code;
    error.statusCode = statusCode;
    if (extra) Object.assign(error, extra);
    return error;
}

function getPartyDocumentRef(db, uid) {
    if (typeof uid !== "string" || !uid.trim()) {
        throw createPartyError("Authenticated user UID is required.", "INVALID_UID", 400);
    }
    return db.collection("users").doc(uid).collection("gameState").doc("pokemonParty");
}

function getCaptureOperationRef(db, uid, captureId) {
    if (typeof captureId !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(captureId)) {
        throw createPartyError("Capture ID is invalid.", "INVALID_CAPTURE_ID", 400);
    }
    return getPartyDocumentRef(db, uid).collection("operations").doc(`capture:${captureId}`);
}

function getCaptureAttemptRef(partyRef, captureId) {
    return partyRef.parent.doc("economy").collection("captureAttempts").doc(captureId);
}

function getBoxRef(partyRef) {
    return partyRef.parent.doc("pokemonBox");
}

function readBox(snapshot) {
    const box = snapshot.exists ? snapshot.data() : { revision: 0, pokemon: [] };
    if (!Number.isSafeInteger(box.revision) || box.revision < 0 || !Array.isArray(box.pokemon) ||
        box.pokemon.length > BOX_CAPACITY ||
        box.pokemon.some((entry) => !entry || typeof entry.instanceId !== "string" || !entry.instanceId) ||
        new Set(box.pokemon.map((entry) => entry.instanceId)).size !== box.pokemon.length) {
        throw createPartyError("Dữ liệu hộp Pokémon không hợp lệ.", "BOX_DATA_INVALID", 500);
    }
    return { revision: box.revision, pokemon: box.pokemon, capacity: BOX_CAPACITY };
}

async function assertNoBoxDuplicates(transaction, partyRef, pokemon, conflictCode = "BOX_MEMBER_CONFLICT") {
    const box = readBox(await transaction.get(getBoxRef(partyRef)));
    const boxedIds = new Set(box.pokemon.map((entry) => entry.instanceId));
    if (pokemon.some((entry) => boxedIds.has(entry.instanceId))) {
        throw createPartyError("Pokémon này đang ở trong hộp.", conflictCode, 409);
    }
}

function createInitialPartyData() {
    return {
        schemaVersion: PARTY_SCHEMA_VERSION,
        pokemon: [],
        activePokemonId: null,
        starterChosen: false,
        migration: { status: "pending", result: null },
        revision: 0,
        updatedAt: FieldValue.serverTimestamp()
    };
}

function toPublicSnapshot(data) {
    if (!data || data.schemaVersion !== PARTY_SCHEMA_VERSION || !Array.isArray(data.pokemon) ||
        !["pending", "completed"].includes(data.migration && data.migration.status) ||
        !Number.isSafeInteger(data.revision) || data.revision < 0 || typeof data.starterChosen !== "boolean" ||
        !(data.activePokemonId === null || typeof data.activePokemonId === "string")) {
        throw createPartyError("Party data is invalid.", "PARTY_DATA_INVALID", 500);
    }
    const snapshot = {
        schemaVersion: data.schemaVersion,
        pokemon: data.pokemon,
        activePokemonId: data.activePokemonId,
        starterChosen: data.starterChosen,
        migration: {
            status: data.migration.status,
            result: data.migration.result || null
        },
        revision: data.revision,
        updatedAt: data.updatedAt && typeof data.updatedAt.toMillis === "function" ? data.updatedAt.toMillis() : null
    };
    if(data.pendingMoves?.length)snapshot.pendingMoves=data.pendingMoves;
    if (snapshot.pokemon.length > MAX_PARTY_SIZE) {
        throw createPartyError("Party exceeds the maximum size.", "PARTY_DATA_INVALID", 500);
    }
    return snapshot;
}

function isPlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value, keys) {
    return isPlainObject(value) && Object.keys(value).sort().join(",") === keys.slice().sort().join(",");
}

function getLevelMoves(learnsetById, speciesId, level, includePreviousForms = false) {
    const ids = [speciesId];
    if (includePreviousForms) ids.push(...EvolutionRules.ancestorSpecies(speciesId));
    return new Set(ids.flatMap((id) => {
        const record = learnsetById.get(id);
        const source = record?.inheritsFrom ? learnsetById.get(record.inheritsFrom) : record;
        return (source?.versionGroups?.[PokemonInstance.MOVE_VERSION_GROUP] || [])
            .filter((entry) => entry.level <= level).map((entry) => entry.moveId);
    }));
}

function normalizePokemon(raw, speciesById, moveById, learnsetById, storedGrowth=false) {
    if (!hasExactKeys(raw, POKEMON_FIELDS) && !hasExactKeys(raw, POKEMON_FIELDS_WITHOUT_MOVES)) {
        throw createPartyError("Pokémon instance contains missing or unsupported fields.", "INVALID_POKEMON_INSTANCE", 400);
    }
    const speciesId = typeof raw.speciesId === "string" ? raw.speciesId : "";
    const species = speciesById.get(speciesId);
    if (!species) throw createPartyError("Species ID does not exist.", "UNKNOWN_SPECIES_ID", 400);

    if (typeof raw.instanceId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(raw.instanceId) ||
        !Number.isSafeInteger(raw.level) || raw.level < 1 || raw.level > MAX_LEVEL ||
        !Number.isSafeInteger(raw.exp) || raw.exp < 0 ||
        !Number.isSafeInteger(raw.nationalDex) || raw.nationalDex < 1 ||
        !Number.isSafeInteger(raw.currentHp) || !Number.isSafeInteger(raw.maxHp) ||
        !Number.isSafeInteger(raw.caughtAt) || raw.caughtAt <= 0 ||
        !(raw.faintedAt === null || (Number.isSafeInteger(raw.faintedAt) && raw.faintedAt > 0)) ||
        typeof raw.name !== "string" || raw.name.length > 80 || !Array.isArray(raw.types) ||
        raw.types.length < 1 || raw.types.length > 2 || raw.types.some((type) => typeof type !== "string") ||
        !hasExactKeys(raw.baseStats, BASE_STAT_FIELDS) ||
        BASE_STAT_FIELDS.some((field) => !Number.isSafeInteger(raw.baseStats[field]) || raw.baseStats[field] < 1) ||
        !hasExactKeys(raw.stats, STAT_FIELDS) || typeof raw.sprite !== "string" || raw.sprite.length > 500) {
        throw createPartyError("Pokémon instance fields are invalid.", "INVALID_POKEMON_INSTANCE", 400);
    }
    // At the cap, keep any EXP carried over from level 99 by a Rare Candy.
    if (!storedGrowth && raw.exp >= PokemonInstance.threshold(Math.min(raw.level, MAX_LEVEL - 1))) {
        throw createPartyError("Pokémon EXP is outside the current level range.", "INVALID_POKEMON_INSTANCE", 400);
    }

    const baseStats = species.baseStats;
    if (raw.nationalDex !== species.nationalDex ||
        BASE_STAT_FIELDS.some((field) => raw.baseStats[field] !== baseStats[field])) {
        throw createPartyError("Pokémon species metadata does not match the catalog.", "INVALID_POKEMON_SPECIES_DATA", 400);
    }
    const computed = PokemonInstance.calculateStats(baseStats, raw.level, species.legendary === true);
    const calculated = {
        hp: computed.maxHp,
        stats: computed.stats
    };
    if (raw.maxHp !== calculated.hp || raw.currentHp < 0 || raw.currentHp > calculated.hp ||
        STAT_FIELDS.some((field) => raw.stats[field] !== calculated.stats[field]) ||
        Object.keys(raw.stats).some((field) => !STAT_FIELDS.includes(field))) {
        throw createPartyError("Pokémon stats or HP do not match species and level.", "INVALID_POKEMON_STATS", 400);
    }
    if (raw.faintedAt !== null && raw.currentHp > 0) {
        throw createPartyError("A living Pokémon cannot have a faint timestamp.", "INVALID_POKEMON_INSTANCE", 400);
    }

    const eligibleMoves = getLevelMoves(learnsetById, speciesId, raw.level, true);
    const inputMoves = Object.prototype.hasOwnProperty.call(raw, "moves")
        ? raw.moves
        : PokemonInstance.getInitialMoves(speciesId, raw.level);
    if (!Array.isArray(inputMoves) || inputMoves.length > PokemonInstance.MAX_MOVES) {
        throw createPartyError("Pokémon moves must be an array of at most four moves.", "INVALID_POKEMON_MOVES", 400);
    }
    const moveIds = new Set();
    const moves = inputMoves.map((entry) => {
        if (!hasExactKeys(entry, ["moveId", "currentPp"]) || typeof entry.moveId !== "string" ||
            !eligibleMoves.has(entry.moveId) || moveIds.has(entry.moveId)) {
            throw createPartyError("Pokémon contains an unknown, duplicate, or not-yet-learned move.", "INVALID_POKEMON_MOVES", 400);
        }
        const move = moveById.get(entry.moveId);
        const metadata = move && move.versionGroups && move.versionGroups[PokemonInstance.MOVE_VERSION_GROUP];
        if (!metadata || !Number.isSafeInteger(entry.currentPp) || entry.currentPp < 0 || entry.currentPp > metadata.pp) {
            throw createPartyError("Pokémon move PP is outside the ORAS catalog range.", "INVALID_POKEMON_MOVES", 400);
        }
        moveIds.add(entry.moveId);
        return { moveId: entry.moveId, currentPp: entry.currentPp };
    });

    return {
        instanceId: raw.instanceId,
        speciesId,
        nationalDex: species.nationalDex,
        name: species.name,
        level: raw.level,
        moves,
        exp: raw.exp,
        types: Array.isArray(species.types) ? [...species.types] : [],
        baseStats: { ...baseStats },
        maxHp: calculated.hp,
        currentHp: raw.currentHp,
        faintedAt: raw.faintedAt,
        stats: calculated.stats,
        sprite: species.assets && species.assets.front ? species.assets.front : `/res/pokemon/sprites/animated/${speciesId}.gif`,
        caughtAt: raw.caughtAt
    };
}

function validateStoredMoveState(raw, moveById, learnsetById) {
    if (!isPlainObject(raw) || !Object.prototype.hasOwnProperty.call(raw, "moves")) return;
    const speciesId = typeof raw.speciesId === "string" ? raw.speciesId : "";
    const level = raw.level;
    const learnsetRecord = learnsetById.get(speciesId);
    const baseLearnset = learnsetRecord && learnsetRecord.inheritsFrom
        ? learnsetById.get(learnsetRecord.inheritsFrom)
        : learnsetRecord;
    if (!Number.isSafeInteger(level) || level < 1 || level > MAX_LEVEL || !baseLearnset) {
        throw createPartyError("Stored Pokémon move data has an invalid species, level, or learnset.", "PARTY_DATA_INVALID", 500);
    }
    const eligibleMoves = getLevelMoves(learnsetById, speciesId, level, true);
    if (!Array.isArray(raw.moves) || raw.moves.length > PokemonInstance.MAX_MOVES) {
        throw createPartyError("Stored Pokémon moves must be an array of at most four entries.", "PARTY_DATA_INVALID", 500);
    }
    const seen = new Set();
    raw.moves.forEach((entry) => {
        if (!hasExactKeys(entry, ["moveId", "currentPp"]) || typeof entry.moveId !== "string" ||
            !eligibleMoves.has(entry.moveId) || seen.has(entry.moveId)) {
            throw createPartyError("Stored Pokémon move data contains an invalid, duplicate, or ineligible move ID.", "PARTY_DATA_INVALID", 500);
        }
        const move = moveById.get(entry.moveId);
        const metadata = move && move.versionGroups && move.versionGroups[PokemonInstance.MOVE_VERSION_GROUP];
        if (!metadata || !Number.isSafeInteger(metadata.pp) || !Number.isSafeInteger(entry.currentPp) ||
            entry.currentPp < 0 || entry.currentPp > metadata.pp) {
            throw createPartyError("Stored Pokémon move PP is outside the ORAS catalog range.", "PARTY_DATA_INVALID", 500);
        }
        seen.add(entry.moveId);
    });
}

function normalizeMutationPayload(payload, species, verifyAgainstRoster=false) {
    if (!hasExactKeys(payload, PARTY_FIELDS)) {
        throw createPartyError("Party mutation contains missing or unsupported fields.", "INVALID_PARTY_PAYLOAD", 400);
    }
    if (typeof payload.operationId !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(payload.operationId)) {
        throw createPartyError("Operation ID is invalid.", "INVALID_OPERATION_ID", 400);
    }
    if (!Number.isSafeInteger(payload.expectedRevision) || payload.expectedRevision < 0 ||
        !Array.isArray(payload.pokemon) || payload.pokemon.length > MAX_PARTY_SIZE ||
        typeof payload.starterChosen !== "boolean" ||
        !(payload.activePokemonId === null || typeof payload.activePokemonId === "string")) {
        throw createPartyError("Party mutation data is invalid.", "INVALID_PARTY_PAYLOAD", 400);
    }

    const catalogData = pokemonMoveCatalogService.getCatalogData(species);
    PokemonInstance.configureMoveCatalog(catalogData.moves, catalogData.learnsets, PokemonInstance.MOVE_VERSION_GROUP);
    const speciesById = new Map(species.map((entry) => [String(entry.id).padStart(3, "0"), entry]));
    const moveById = new Map(catalogData.moves.moves.map((entry) => [entry.id, entry]));
    const learnsetById = new Map(catalogData.learnsets.species.map((entry) => [entry.speciesId, entry]));
    const pokemon = payload.pokemon.map((entry) => normalizePokemon(entry, speciesById, moveById, learnsetById,verifyAgainstRoster));
    const instanceIds = pokemon.map((entry) => entry.instanceId);
    if (new Set(instanceIds).size !== instanceIds.length) {
        throw createPartyError("Pokémon instance IDs must be unique.", "DUPLICATE_INSTANCE_ID", 400);
    }
    if (pokemon.length === 0 && payload.activePokemonId !== null) {
        throw createPartyError("An empty Party must have no active Pokémon.", "INVALID_ACTIVE_POKEMON", 400);
    }
    if (payload.activePokemonId !== null) {
        const active = pokemon.find((entry) => entry.instanceId === payload.activePokemonId);
        if (!active || active.currentHp <= 0) {
            throw createPartyError("Active Pokémon must be alive and belong to the Party.", "INVALID_ACTIVE_POKEMON", 400);
        }
    }

    const normalized = {
        expectedRevision: payload.expectedRevision,
        pokemon,
        activePokemonId: payload.activePokemonId,
        starterChosen: payload.starterChosen
    };
    return {
        operationId: payload.operationId,
        normalized,
        learnsetById,
        payloadHash: crypto.createHash("sha256").update(JSON.stringify(normalized)).digest("hex")
    };
}

function normalizeMigrationPayload(payload, species) {
    if (!hasExactKeys(payload, MIGRATION_FIELDS)) {
        throw createPartyError("Party migration contains missing or unsupported fields.", "INVALID_PARTY_MIGRATION_PAYLOAD", 400);
    }
    const speciesById = new Map(species.map((entry) => [String(entry.id).padStart(3, "0"), entry]));
    const migrationPokemon = Array.isArray(payload.pokemon) ? payload.pokemon.map((raw) => {
        if (!isPlainObject(raw) || (!hasExactKeys(raw, POKEMON_FIELDS) && !hasExactKeys(raw, POKEMON_FIELDS_WITHOUT_MOVES)) ||
            !hasExactKeys(raw.baseStats, ["attack", "defense", "hp", "special", "speed"]) ||
            !hasExactKeys(raw.stats, ["attack", "defense", "speed", "special"])) {
            return raw;
        }

        const speciesEntry = speciesById.get(typeof raw.speciesId === "string" ? raw.speciesId : "");
        if (!speciesEntry || !Number.isSafeInteger(raw.level) || raw.level < 1 || raw.level > MAX_LEVEL ||
            !Number.isSafeInteger(raw.currentHp) || raw.currentHp < 0 || !Number.isSafeInteger(raw.maxHp) || raw.maxHp < 1 ||
            Object.values(raw.baseStats).some((stat) => !Number.isSafeInteger(stat) || stat < 1) ||
            Object.values(raw.stats).some((stat) => !Number.isSafeInteger(stat) || stat < 0)) {
            return raw;
        }

        // Legacy instances stored one Special value. Expand it for the six-stat model,
        // then recalculate derived stats from the species catalog and current level.
        const baseStats = { ...speciesEntry.baseStats };
        const computed = PokemonInstance.calculateStats(speciesEntry.baseStats, raw.level, speciesEntry.legendary === true);
        return {
            ...raw,
            baseStats,
            maxHp: computed.maxHp,
            currentHp: Math.min(raw.currentHp, computed.maxHp),
            stats: computed.stats
        };
    }) : payload.pokemon;

    // Reuse the complete G3A Party and Pokémon validator without trusting client-managed revisions.
    return normalizeMutationPayload({
        operationId: "party_migration",
        expectedRevision: 0,
        pokemon: migrationPokemon,
        activePokemonId: payload.activePokemonId,
        starterChosen: payload.starterChosen
    }, species).normalized;
}

async function getPartySnapshot(uid, db = getFirestore()) {
    const partyRef = getPartyDocumentRef(db, uid);
    const species = await pokemonCatalogService.getEffectiveSpecies(db);
    const catalogData = pokemonMoveCatalogService.getCatalogData(species);
    PokemonInstance.configureMoveCatalog(catalogData.moves, catalogData.learnsets, PokemonInstance.MOVE_VERSION_GROUP);
    const moveById = new Map(catalogData.moves.moves.map((entry) => [entry.id, entry]));
    const learnsetById = new Map(catalogData.learnsets.species.map((entry) => [entry.speciesId, entry]));
    return db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(partyRef);
        if (!snapshot.exists) {
            const initial = createInitialPartyData();
            transaction.create(partyRef, initial);
            return toPublicSnapshot({ ...initial, updatedAt: null });
        }
        const publicSnapshot = toPublicSnapshot(snapshot.data());
        publicSnapshot.pokemon.forEach((pokemon) => validateStoredMoveState(pokemon, moveById, learnsetById));
        return publicSnapshot;
    });
}

function getCaptureReceipt(captureId, operation) {
    const snapshot = operation.resultSnapshot;
    // Capture commits append exactly one instance while preserving the existing roster order.
    const pokemon = Array.isArray(snapshot && snapshot.pokemon) && snapshot.pokemon.at(-1);
    if (!pokemon || typeof pokemon.instanceId !== "string" || !pokemon.instanceId ||
        typeof pokemon.speciesId !== "string" || !pokemon.speciesId ||
        !Number.isSafeInteger(operation.revision) || operation.revision < 1 ||
        operation.revision !== snapshot.revision) {
        throw createPartyError("Stored capture result is invalid.", "PARTY_OPERATION_INVALID", 500);
    }
    return {
        captureId,
        instanceId: pokemon.instanceId,
        speciesId: pokemon.speciesId,
        committedRevision: operation.revision
    };
}

async function getCaptureStatus(uid, captureId, db = getFirestore()) {
    const operationRef = getCaptureOperationRef(db, uid, captureId);
    const attemptRef = getCaptureAttemptRef(getPartyDocumentRef(db, uid), captureId);
    return db.runTransaction(async (transaction) => {
        const [operation, attempt] = await Promise.all([transaction.get(operationRef), transaction.get(attemptRef)]);
        const attemptData = attempt.exists ? attempt.data() : null;
        const ball = attemptData && Object.hasOwn(attemptData, "ballId") ? { ballId: attemptData.ballId } : {};
        if (operation.exists) {
            return { captureId, status: "acquired", receipt: getCaptureReceipt(captureId, operation.data()), ...ball };
        }
        if (!attempt.exists) {
            throw createPartyError("Capture attempt was not found.", "CAPTURE_NOT_FOUND", 404);
        }
        const { status } = attemptData;
        if (status !== "consumed" && status !== "refunded" && status !== "missed") {
            throw createPartyError("Stored capture attempt is invalid.", "CAPTURE_ATTEMPT_INVALID", 500);
        }
        return { captureId, status, receipt: null, ...ball };
    });
}

async function mutateParty(uid, payload, db = getFirestore()) {
    const isCapture = isPlainObject(payload) && Object.prototype.hasOwnProperty.call(payload, "captureId");
    if (isCapture && (Object.keys(payload).length !== CAPTURE_FIELDS.length ||
        !CAPTURE_FIELDS.every((key) => Object.prototype.hasOwnProperty.call(payload, key)))) {
        throw createPartyError("Capture mutation contains missing or unsupported fields.", "INVALID_PARTY_PAYLOAD", 400);
    }

    const normalMutation = isCapture
        ? null
        : normalizeMutationPayload(payload, await pokemonCatalogService.getEffectiveSpecies(db),process.env.WILD_SHARED==='1');
    const partyRef = getPartyDocumentRef(db, uid);
    const captureId = isCapture ? payload.captureId : null;
    const operationRef = isCapture
        ? getCaptureOperationRef(db, uid, captureId)
        : partyRef.collection("operations").doc(normalMutation.operationId);
    const attemptRef = isCapture ? getCaptureAttemptRef(partyRef, captureId) : null;
    // Fingerprint the Capture request before applying mutable catalog metadata. Array order matters.
    const payloadHash = isCapture
        ? crypto.createHash("sha256").update(JSON.stringify(payload, (_, value) => {
            if (!isPlainObject(value)) return value;
            return Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]));
        })).digest("hex")
        : normalMutation.payloadHash;

    return db.runTransaction(async (transaction) => {
        const [operationSnapshot, normalPartySnapshot] = isCapture
            ? [await transaction.get(operationRef), null]
            : await Promise.all([transaction.get(operationRef), transaction.get(partyRef)]);
        if (isCapture && operationSnapshot.exists) {
            const operation = operationSnapshot.data();
            if (operation.payloadHash !== payloadHash) {
                throw createPartyError("Capture ID was already used with a different payload.", "OPERATION_ID_REUSED", 409);
            }
            return { receipt: getCaptureReceipt(captureId, operation), alreadyProcessed: true };
        }

        const partySnapshot = isCapture ? await transaction.get(partyRef) : normalPartySnapshot;
        const currentData = partySnapshot.exists ? partySnapshot.data() : createInitialPartyData();
        const current = toPublicSnapshot(currentData);

        if (operationSnapshot.exists) {
            const operation = operationSnapshot.data();
            if (operation.payloadHash !== payloadHash) {
                throw createPartyError("Operation ID was already used with a different payload.", "OPERATION_ID_REUSED", 409, { snapshot: current });
            }
            if (!operation.resultSnapshot) {
                throw createPartyError("Stored Party operation result is invalid.", "PARTY_OPERATION_INVALID", 500);
            }
            return { ...operation.resultSnapshot, alreadyProcessed: true };
        }
        if (current.migration.status !== "completed") {
            throw createPartyError("Party migration must finish before Party can be changed.", "PARTY_MIGRATION_PENDING", 409, { snapshot: current });
        }

        if (isCapture) {
            // Refund reads the operation record in its own transaction before changing this attempt.
            const attempt = await transaction.get(attemptRef);
            const status = attempt.exists ? attempt.data().status : null;
            if (status === "refunded") {
                throw createPartyError("This capture attempt was already refunded.", "CAPTURE_ALREADY_REFUNDED", 409);
            }
            if (status !== "consumed") {
                throw createPartyError("This capture attempt has no consumed Poké Ball.", "CAPTURE_NOT_CONSUMED", 409);
            }
        }

        const { normalized, learnsetById } = isCapture
            ? normalizeMutationPayload({
                operationId: captureId,
                expectedRevision: payload.expectedRevision,
                pokemon: payload.pokemon,
                activePokemonId: payload.activePokemonId,
                starterChosen: payload.starterChosen
            }, await pokemonCatalogService.getEffectiveSpecies(db))
            : normalMutation;
        if (normalized.expectedRevision !== current.revision) {
            throw createPartyError("Party changed on another session. Reload the latest Party snapshot.", "REVISION_CONFLICT", 409, { snapshot: current });
        }
        if (isCapture && (normalized.pokemon.length !== current.pokemon.length + 1 ||
            current.pokemon.some((member, index) => !member ||
                member.instanceId !== normalized.pokemon[index].instanceId ||
                member.speciesId !== normalized.pokemon[index].speciesId))) {
            throw createPartyError("Capture must append exactly one Pokémon to the current Party.", "INVALID_CAPTURE_PARTY", 409);
        }
        const existingById = new Map(current.pokemon.map((member) => [member.instanceId, member]));
        if(process.env.WILD_SHARED==='1' && !isCapture){
            const added=normalized.pokemon.filter(m=>!existingById.has(m.instanceId));
            if(added.length && (current.starterChosen || current.pokemon.length || added.length!==1 ||
                !normalized.starterChosen || added[0].level!==5 || added[0].exp!==0 || !['001','004','007'].includes(added[0].speciesId))){
                throw createPartyError("Cần biên nhận bắt Pokémon.", "WILD_REQUIRED", 409);
            }
        }
        for (const member of normalized.pokemon) {
            const existing = existingById.get(member.instanceId);
            if (existing && process.env.WILD_SHARED==='1' && (existing.level!==member.level || existing.exp!==member.exp))
                throw createPartyError("Cấp và EXP do máy chủ quản lý.","GROWTH_CONFLICT",409);
            if (existing && existing.speciesId !== member.speciesId) {
                throw createPartyError("Hãy dùng thao tác tiến hóa để thay đổi loài.", "EVOLUTION_REQUIRED", 409);
            }
            if (!EvolutionRules.previousSpecies(member.speciesId)) continue;
            const nativeMoves = getLevelMoves(learnsetById, member.speciesId, member.level);
            const knownMoves = new Set((existing?.moves || []).map((move) => move.moveId));
            if (member.moves.some((move) => !nativeMoves.has(move.moveId) && !knownMoves.has(move.moveId))) {
                throw createPartyError("Chiêu của dạng trước chỉ được giữ lại khi đã học.", isCapture
                    ? "INVALID_CAPTURE_PARTY" : "INVALID_POKEMON_MOVES", 409);
            }
        }
        await assertNoBoxDuplicates(transaction, partyRef, normalized.pokemon, isCapture ? "INVALID_CAPTURE_PARTY" : undefined);

        const nextRevision = current.revision + 1;
        const remaining=(current.pendingMoves||[]).filter(q=>!normalized.pokemon.find(p=>p.instanceId===q.instanceId)?.moves.some(m=>m.moveId===q.moveId));
        const nextData = {
            ...(current.pendingMoves?{pendingMoves:remaining}:{}),
            schemaVersion: PARTY_SCHEMA_VERSION,
            pokemon: normalized.pokemon,
            activePokemonId: normalized.activePokemonId,
            starterChosen: normalized.starterChosen,
            migration: currentData.migration,
            revision: nextRevision,
            updatedAt: FieldValue.serverTimestamp()
        };
        if (!partySnapshot.exists) transaction.create(partyRef, nextData);
        else transaction.update(partyRef, nextData);
        const resultSnapshot = toPublicSnapshot({ ...nextData, updatedAt: null });
        const operation = {
            operationId: isCapture ? operationRef.id : normalMutation.operationId,
            payloadHash,
            revision: nextRevision,
            resultSnapshot,
            createdAt: FieldValue.serverTimestamp()
        };
        transaction.create(operationRef, operation);
        // Chỉ tính khi ghi nhận bắt thành công. Ném bóng hoặc sắp xếp lại đội chưa đủ điều kiện.
        if(isCapture){
            const added=normalized.pokemon.find(member=>!existingById.has(member.instanceId));
            require("./questService").record(transaction,db,uid,"capture",1,{speciesId:added?.speciesId});
        }
        if (isCapture) {
            return { receipt: getCaptureReceipt(captureId, operation), alreadyProcessed: false };
        }
        return {
            ...resultSnapshot,
            alreadyProcessed: false
        };
    });
}

async function migrateParty(uid, payload, db = getFirestore()) {
    const species = await pokemonCatalogService.getEffectiveSpecies(db);
    const normalized = normalizeMigrationPayload(payload, species);
    const partyRef = getPartyDocumentRef(db, uid);

    return db.runTransaction(async (transaction) => {
        const partySnapshot = await transaction.get(partyRef);
        const currentData = partySnapshot.exists ? partySnapshot.data() : createInitialPartyData();
        const current = toPublicSnapshot(currentData);

        if (current.migration.status === "completed") {
            return { snapshot: current, migrationOutcome: "already_completed" };
        }

        const hasAuthoritativeData = current.pokemon.length > 0 || current.activePokemonId !== null ||
            current.starterChosen || current.revision > 0;
        if (hasAuthoritativeData) {
            const nextData = {
                ...currentData,
                migration: { status: "completed", result: "skipped_existing_data" },
                updatedAt: FieldValue.serverTimestamp()
            };
            transaction.update(partyRef, nextData);
            return {
                snapshot: toPublicSnapshot({ ...nextData, updatedAt: null }),
                migrationOutcome: "skipped_existing_data"
            };
        }

        await assertNoBoxDuplicates(transaction, partyRef, normalized.pokemon);
        const nextData = {
            schemaVersion: PARTY_SCHEMA_VERSION,
            pokemon: normalized.pokemon,
            activePokemonId: normalized.activePokemonId,
            starterChosen: normalized.starterChosen,
            migration: { status: "completed", result: "imported" },
            revision: current.revision + 1,
            updatedAt: FieldValue.serverTimestamp()
        };
        if (partySnapshot.exists) transaction.update(partyRef, nextData);
        else transaction.create(partyRef, nextData);
        return {
            snapshot: toPublicSnapshot({ ...nextData, updatedAt: null }),
            migrationOutcome: "imported"
        };
    });
}

async function getPokemonBox(uid, db = getFirestore()) {
    const partyRef = getPartyDocumentRef(db, uid);
    return db.runTransaction(async (transaction) => {
        const [party, box] = await Promise.all([transaction.get(partyRef), transaction.get(getBoxRef(partyRef))]);
        if (!party.exists) throw createPartyError("Đội hình chưa được đồng bộ.", "BOX_PARTY_NOT_READY", 409);
        const snapshot = toPublicSnapshot(party.data());
        if (snapshot.migration.status !== "completed") {
            throw createPartyError("Đội hình chưa được đồng bộ.", "BOX_PARTY_NOT_READY", 409);
        }
        return { party: snapshot, box: readBox(box) };
    });
}

async function transferPokemonBox(uid, payload, db = getFirestore()) {
    const fields = ["operationId", "expectedPartyRevision", "expectedBoxRevision", "direction", "instanceId"];
    if (!isPlainObject(payload) || Object.keys(payload).length !== fields.length ||
        !fields.every((key) => Object.hasOwn(payload, key))) {
        throw createPartyError("Yêu cầu chuyển Pokémon không hợp lệ.", "INVALID_BOX_TRANSFER", 400);
    }
    const { operationId, expectedPartyRevision, expectedBoxRevision, direction, instanceId } = payload;
    if (typeof operationId !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(operationId) ||
        ![expectedPartyRevision, expectedBoxRevision].every((value) => Number.isSafeInteger(value) && value >= 0) ||
        !["deposit", "withdraw"].includes(direction) ||
        typeof instanceId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(instanceId)) {
        throw createPartyError("Yêu cầu chuyển Pokémon không hợp lệ.", "INVALID_BOX_TRANSFER", 400);
    }

    const partyRef = getPartyDocumentRef(db, uid);
    const boxRef = getBoxRef(partyRef);
    const operationRef = partyRef.collection("operations").doc("box:" + operationId);
    const fingerprint = JSON.stringify({ expectedPartyRevision, expectedBoxRevision, direction, instanceId });
    return db.runTransaction(async (transaction) => {
        const [partyDoc, boxDoc, operation] = await Promise.all([
            transaction.get(partyRef), transaction.get(boxRef), transaction.get(operationRef)
        ]);
        if (!partyDoc.exists) throw createPartyError("Đội hình chưa được đồng bộ.", "BOX_PARTY_NOT_READY", 409);
        const party = toPublicSnapshot(partyDoc.data());
        const box = readBox(boxDoc);
        if (operation.exists) {
            const prior = operation.data();
            if (prior.fingerprint !== fingerprint) {
                throw createPartyError("Yêu cầu gửi lại khác với lần chuyển trước.", "BOX_OPERATION_CONFLICT", 409);
            }
            return { party, box, receipt: prior.receipt, alreadyProcessed: true };
        }
        if (party.migration.status !== "completed") {
            throw createPartyError("Đội hình chưa được đồng bộ.", "BOX_PARTY_NOT_READY", 409);
        }
        if (party.revision !== expectedPartyRevision || box.revision !== expectedBoxRevision) {
            throw createPartyError("Đội hình hoặc hộp đã thay đổi. Hãy chọn lại Pokémon.", "BOX_REVISION_CONFLICT", 409,
                { snapshot: { party, box } });
        }
        const deposit = direction === "deposit";
        const source = deposit ? party.pokemon : box.pokemon;
        const destination = deposit ? box.pokemon : party.pokemon;
        const candidate = source.find((entry) => entry.instanceId === instanceId);
        if (!candidate) throw createPartyError("Không tìm thấy Pokémon ở danh sách nguồn.", "BOX_MEMBER_NOT_FOUND", 404);
        if (destination.some((entry) => entry.instanceId === instanceId)) {
            throw createPartyError("Pokémon đã có ở danh sách đích.", "BOX_MEMBER_CONFLICT", 409);
        }
        if (destination.length >= (deposit ? BOX_CAPACITY : MAX_PARTY_SIZE)) {
            throw createPartyError(deposit ? "Hộp Pokémon đã đầy." : "Đội hình đã đầy.",
                deposit ? "BOX_FULL" : "PARTY_FULL", 409);
        }
        const remaining = source.filter((entry) => entry.instanceId !== instanceId);
        const nextParty = deposit ? remaining : [...destination, candidate];
        const nextBox = deposit ? [...destination, candidate] : remaining;
        const firstHealthy = nextParty.find((entry) => entry.currentHp > 0);
        if (deposit && !firstHealthy) {
            throw createPartyError("Đội hình cần giữ lại ít nhất một Pokémon còn HP.", "BOX_LAST_HEALTHY", 409);
        }
        const activePokemonId = nextParty.some((entry) => entry.instanceId === party.activePokemonId && entry.currentHp > 0)
            ? party.activePokemonId : firstHealthy?.instanceId ?? null;
        const partyRevision = party.revision + 1;
        const boxRevision = box.revision + 1;
        const receipt = { operationId, instanceId, direction, partyRevision, boxRevision };
        transaction.update(partyRef, { pokemon: nextParty, activePokemonId, revision: partyRevision, updatedAt: FieldValue.serverTimestamp() });
        transaction.set(boxRef, { pokemon: nextBox, revision: boxRevision, updatedAt: FieldValue.serverTimestamp() });
        transaction.create(operationRef, { fingerprint, receipt, createdAt: FieldValue.serverTimestamp() });
        return {
            party: { ...party, pokemon: nextParty, activePokemonId, revision: partyRevision, updatedAt: null },
            box: { ...box, pokemon: nextBox, revision: boxRevision },
            receipt,
            alreadyProcessed: false
        };
    });
}

async function evolvePartyPokemon(uid, payload, db = getFirestore()) {
    if (!hasExactKeys(payload, ["operationId", "expectedRevision", "instanceId"]) ||
        typeof payload.operationId !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(payload.operationId) ||
        !Number.isSafeInteger(payload.expectedRevision) || payload.expectedRevision < 0 ||
        typeof payload.instanceId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(payload.instanceId)) {
        throw createPartyError("Yêu cầu tiến hóa không hợp lệ.", "INVALID_EVOLUTION", 400);
    }
    const { operationId, expectedRevision, instanceId } = payload;
    const partyRef = getPartyDocumentRef(db, uid);
    const operationRef = partyRef.collection("operations").doc("evolve:" + operationId);
    const fingerprint = JSON.stringify({ expectedRevision, instanceId });
    return db.runTransaction(async (transaction) => {
        const [partyDoc, operation] = await Promise.all([transaction.get(partyRef), transaction.get(operationRef)]);
        if (!partyDoc.exists) throw createPartyError("Đội hình chưa đồng bộ.", "EVOLUTION_NOT_READY", 409);
        const party = toPublicSnapshot(partyDoc.data());
        if (operation.exists) {
            const prior = operation.data();
            if (prior.fingerprint !== fingerprint) {
                throw createPartyError("Yêu cầu gửi lại khác với lượt tiến hóa đã lưu.", "EVOLUTION_OPERATION_CONFLICT", 409);
            }
            return { party, receipt: prior.receipt, alreadyProcessed: true };
        }
        if (party.migration.status !== "completed") {
            throw createPartyError("Đội hình chưa đồng bộ.", "EVOLUTION_NOT_READY", 409);
        }
        if (party.revision !== expectedRevision) {
            throw createPartyError("Đội hình đã thay đổi. Hãy chọn lại Pokémon.", "EVOLUTION_REVISION_CONFLICT", 409, { snapshot: party });
        }
        const { pokemon, fromSpeciesId, speciesId, consumed } = await calculateEvolution(party, instanceId, db);
        const wallet=require('./economyService').getEconomyDocumentRef(db,uid);
        const [money,active]=await Promise.all([transaction.get(wallet),transaction.get(partyRef.parent.doc('activeBattle'))]);
        if(active.exists)throw createPartyError("Hãy rời sân luyện hoặc bí cảnh.","BATTLE_ACTIVE",409);
        const items={...money.get('items')};
        if(!(items.evolution_stone>=consumed))throw createPartyError("Thiếu Đá Tiến Hóa.","ITEM_NOT_OWNED",409);
        if(!(items.evolution_stone-=consumed))delete items.evolution_stone;
        transaction.update(wallet,{items,updatedAt:FieldValue.serverTimestamp()});
        transaction.set(require('./pokedexService').getPokedexDocumentRef(db,uid),{
            schemaVersion:1,entries:{[speciesId]:{seen:true,caught:true}},updatedAt:FieldValue.serverTimestamp()
        },{merge:true});
        const revision = party.revision + 1;
        const receipt = { operationId, instanceId, fromSpeciesId, speciesId, revision };
        // Tiến hóa bằng đá được tính riêng trong economyService vì thao tác đó còn phải trừ vật phẩm.
        require("./questService").record(transaction,db,uid,"evolve");
        transaction.update(partyRef, { pokemon, revision, pendingMoves:party.pendingMoves||[], updatedAt: FieldValue.serverTimestamp() });
        transaction.create(operationRef, { fingerprint, receipt, createdAt: FieldValue.serverTimestamp() });
        return { party: { ...party, pokemon, revision, updatedAt: null }, receipt, alreadyProcessed: false };
    });
}

// Hàng chờ nằm ngoài từng Pokémon để không thay đổi hợp đồng Party/Box cũ.
function queueMoves(roster,member,ids){
    for(const moveId of ids){
        if(member.moves.some(m=>m.moveId===moveId))continue;
        roster.pendingMoves??=[];
        if(!roster.pendingMoves.some(q=>q.instanceId===member.instanceId&&q.moveId===moveId))
            roster.pendingMoves.push({instanceId:member.instanceId,moveId});
    }
}
async function resolveMove(uid,input,db=getFirestore()){
    const ref=getPartyDocumentRef(db,uid);
    const species=await pokemonCatalogService.getEffectiveSpecies(db);
    const catalog=pokemonMoveCatalogService.getCatalogData(species);
    return db.runTransaction(async tx=>{
        const [doc,active]=await tx.getAll(ref,ref.parent.doc('activeBattle'));
        const roster=toPublicSnapshot(doc.data());
        const {instanceId,moveId,slot,expectedRevision}=input;
        const member=roster.pokemon.find(m=>m.instanceId===instanceId);
        const index=roster.pendingMoves?.findIndex(q=>q.instanceId===instanceId&&q.moveId===moveId)??-1;
        if(!member||active.exists||index<0||expectedRevision!==roster.revision)
            throw createPartyError("Hãy tải lại đội hình sau trận.","REVISION_CONFLICT",409);
        if(slot!==null){
            PokemonInstance.configureMoveCatalog(catalog.moves,catalog.learnsets,PokemonInstance.MOVE_VERSION_GROUP);
            const mon=PokemonInstance.fromJSON(member);
            if(!Number.isInteger(slot)||slot<0||slot>3||!mon.learnMove(moveId,slot).success)
                throw createPartyError("Không thể học chiêu.","INVALID_MOVE",400);
            member.moves=mon.moves;
        }
        roster.pendingMoves.splice(index,1);
        roster.revision++;
        tx.update(ref,{pokemon:roster.pokemon,pendingMoves:roster.pendingMoves,revision:roster.revision,updatedAt:FieldValue.serverTimestamp()});
        return roster;
    });
}
async function calculateEvolution(party, instanceId, db, itemId = null) {
    const member = party.pokemon.find((entry) => entry.instanceId === instanceId);
    if (!member) throw createPartyError("Không tìm thấy Pokémon trong đội hình.", "EVOLUTION_MEMBER_NOT_FOUND", 404);
    const rule = itemId === null
        ? EvolutionRules.forSpecies(member.speciesId)
        : EvolutionRules.forStone(member.speciesId, itemId);
    if (!rule || member.level < rule.minimumLevel || (itemId===null && rule.requiredItemId!=="evolution_stone")) {
        throw createPartyError("Pokémon này chưa đủ điều kiện tiến hóa.", "EVOLUTION_INELIGIBLE", 409);
    }
    const species = await pokemonCatalogService.getEffectiveSpecies(db);
    const catalog = pokemonMoveCatalogService.getCatalogData(species);
    const speciesById = new Map(species.map((entry) => [entry.id, entry]));
    const moveById = new Map(catalog.moves.moves.map((entry) => [entry.id, entry]));
    const learnsetById = new Map(catalog.learnsets.species.map((entry) => [entry.speciesId, entry]));
    const target = speciesById.get(rule.toSpeciesId);
    if (!target) throw createPartyError("Chưa có dữ liệu loài tiến hóa.", "EVOLUTION_SPECIES_MISSING", 500);
    validateStoredMoveState(member, moveById, learnsetById);
    let moves = member.moves;
    if (!Object.hasOwn(member, "moves")) {
        PokemonInstance.configureMoveCatalog(catalog.moves, catalog.learnsets, PokemonInstance.MOVE_VERSION_GROUP);
        moves = PokemonInstance.getInitialMoves(member.speciesId, member.level);
    }
    const stats = PokemonInstance.calculateStats(target.baseStats, member.level, target.legendary === true);
    const missingHp = member.maxHp - member.currentHp;
    const evolved = normalizePokemon({
        ...member,
        speciesId: target.id,
        nationalDex: target.nationalDex,
        name: target.name,
        types: target.types,
        sprite: target.assets?.front || `/res/pokemon/sprites/animated/${target.id}.gif`,
        baseStats: target.baseStats,
        stats: stats.stats,
        maxHp: stats.maxHp,
        currentHp: member.currentHp <= 0 ? 0 : Math.max(1, stats.maxHp - missingHp),
        moves
    }, speciesById, moveById, learnsetById,true);
    const native=getLevelMoves(learnsetById,member.speciesId,member.level);
    queueMoves(party,evolved,[...getLevelMoves(learnsetById,target.id,member.level)].filter(id=>!native.has(id)));
    return {
        pokemon: party.pokemon.map((entry) => entry === member ? evolved : entry),
        fromSpeciesId: member.speciesId,
        speciesId: evolved.speciesId, consumed:rule.quantity
    };
}

async function calculatePpRestoration(party, instanceId, moveId, amount, db) {
    const member = party.pokemon.find((entry) => entry.instanceId === instanceId);
    if (!member) throw createPartyError("Pokémon was not found in the Party.", "PP_TARGET_NOT_FOUND", 404);
    const species = await pokemonCatalogService.getEffectiveSpecies(db);
    const catalog = pokemonMoveCatalogService.getCatalogData(species);
    const moveById = new Map(catalog.moves.moves.map((move) => [move.id, move]));
    const learnsetById = new Map(catalog.learnsets.species.map((entry) => [entry.speciesId, entry]));
    validateStoredMoveState(member, moveById, learnsetById);
    if (!Array.isArray(member.moves) || (moveId !== null && !member.moves.some((move) => move.moveId === moveId))) {
        throw createPartyError("The selected move is unknown.", "PP_MOVE_NOT_FOUND", 404);
    }

    let restoredPp = 0;
    const moves = member.moves.map((move) => {
        if (moveId !== null && move.moveId !== moveId) return move;
        const maxPp = moveById.get(move.moveId).versionGroups[PokemonInstance.MOVE_VERSION_GROUP].pp;
        const currentPp = Math.min(maxPp, move.currentPp + amount);
        restoredPp += currentPp - move.currentPp;
        return { ...move, currentPp };
    });
    if (restoredPp === 0) throw createPartyError("The selected moves already have full PP.", "PP_ALREADY_FULL", 409);
    return { restoredPp, pokemon: party.pokemon.map((entry) => entry === member ? { ...entry, moves } : entry) };
}

async function calculateCandyGrowth(party, instanceId, moveChoices, effect, db) {
    const isExpCandy = effect.type === "EXP_CANDY";
    const errorPrefix = isExpCandy ? "EXP_CANDY" : "RARE_CANDY";
    const member = party.pokemon.find((entry) => entry.instanceId === instanceId);
    if (!member) throw createPartyError("Pokémon không còn trong đội hình.", errorPrefix + "_TARGET_NOT_FOUND", 404);
    if (member.level >= EvolutionRules.cap(member.speciesId) || (!isExpCandy && member.level>=EvolutionRules.settings().rare)) {
        throw createPartyError("Pokémon đã đạt cấp tối đa.", errorPrefix + "_MAX_LEVEL", 409);
    }

    const species = await pokemonCatalogService.getEffectiveSpecies(db);
    const catalog = pokemonMoveCatalogService.getCatalogData(species);
    const speciesById = new Map(species.map((entry) => [entry.id, entry]));
    const moveById = new Map(catalog.moves.moves.map((entry) => [entry.id, entry]));
    const learnsetById = new Map(catalog.learnsets.species.map((entry) => [entry.speciesId, entry]));
    PokemonInstance.configureMoveCatalog(catalog.moves, catalog.learnsets, PokemonInstance.MOVE_VERSION_GROUP);
    validateStoredMoveState(member, moveById, learnsetById);
    const target = PokemonInstance.fromJSON({ ...member, legendary: speciesById.get(member.speciesId)?.legendary === true });
    if (!target || target.level !== member.level || target.exp !== member.exp) {
        throw createPartyError("Dữ liệu Pokémon đã lưu không hợp lệ.", "PARTY_DATA_INVALID", 500);
    }

    const growth = isExpCandy ? target.gainExp(EvolutionRules.settings().candy * (effect.quantity??1)) : target.gainRareCandyLevel();
    if (!isExpCandy && growth.levelsGained !== 1) {
        throw createPartyError("Không thể tăng đúng một cấp.", "PARTY_DATA_INVALID", 500);
    }
    const invalidChoices = () => createPartyError("Lựa chọn học chiêu không hợp lệ.", "INVALID_" + errorPrefix + "_MOVES", 400);
    if (Object.keys(moveChoices).some((moveId) => !growth.movesToLearn.includes(moveId))) throw invalidChoices();
    const learnedMoves = [];
    for (const moveId of growth.movesToLearn) {
        const replace = Object.hasOwn(moveChoices, moveId);
        const hasSlot = target.moves.length < PokemonInstance.MAX_MOVES;
        if (replace && hasSlot) throw invalidChoices();
        if (!hasSlot && !replace) continue;
        if (!target.learnMove(moveId, moveChoices[moveId]).success) throw invalidChoices();
        learnedMoves.push(moveId);
    }
    if(isExpCandy && growth.expGained<=0)throw createPartyError("EXP cũ đã đủ mốc. Hãy chiến đấu để cập nhật cấp.","EXP_CANDY_MAX_LEVEL",409);
    const updated = normalizePokemon(target.toJSON(), speciesById, moveById, learnsetById,true);
    return {
        pokemon: party.pokemon.map((entry) => entry === member ? updated : entry),
        previousLevel: member.level,
        level: updated.level,
        learnedMoves,
        ...(isExpCandy ? { previousExp: member.exp, exp: updated.exp, expAmount: growth.expGained, consumed: Math.ceil(growth.expGained/EvolutionRules.settings().candy) } : {})
    };
}

module.exports = {
    evolvePartyPokemon,
    calculateEvolution,queueMoves,resolveMove,
    getPokemonBox,
    transferPokemonBox,
    toPublicSnapshot,
    calculatePpRestoration,
    calculateCandyGrowth,
    PARTY_SCHEMA_VERSION,
    MAX_PARTY_SIZE,
    getPartyDocumentRef,
    getCaptureOperationRef,
    createInitialPartyData,
    normalizeMutationPayload,
    getPartySnapshot,
    getCaptureStatus,
    mutateParty,
    normalizeMigrationPayload,
    migrateParty
};
