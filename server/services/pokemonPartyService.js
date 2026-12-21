const crypto = require("crypto");
const { FieldValue, getFirestore } = require("../config/firebase");
const pokemonCatalogService = require("./pokemonCatalogService");
const pokemonMoveCatalogService = require("./pokemonMoveCatalogService");
const PokemonInstance = require("../../public/js/engine/pokemon/pokemonInstance");

const PARTY_SCHEMA_VERSION = 1;
const MAX_PARTY_SIZE = 6;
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

function normalizePokemon(raw, speciesById, moveById, learnsetById) {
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
    if (raw.exp >= raw.level * 50 && raw.level < MAX_LEVEL || (raw.level === MAX_LEVEL && raw.exp !== 0)) {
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

    const learnsetRecord = learnsetById.get(speciesId);
    const baseLearnset = learnsetRecord && learnsetRecord.inheritsFrom
        ? learnsetById.get(learnsetRecord.inheritsFrom)
        : learnsetRecord;
    const eligibleMoves = new Set((baseLearnset && baseLearnset.versionGroups &&
        baseLearnset.versionGroups[PokemonInstance.MOVE_VERSION_GROUP] || [])
        .filter((entry) => entry.level <= raw.level)
        .map((entry) => entry.moveId));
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
    const eligibleMoves = new Set((baseLearnset.versionGroups &&
        baseLearnset.versionGroups[PokemonInstance.MOVE_VERSION_GROUP] || [])
        .filter((entry) => entry && Number.isSafeInteger(entry.level) && entry.level <= level)
        .map((entry) => entry.moveId));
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

function normalizeMutationPayload(payload, species) {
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
    const pokemon = payload.pokemon.map((entry) => normalizePokemon(entry, speciesById, moveById, learnsetById));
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
        const operation = await transaction.get(operationRef);
        if (operation.exists) {
            return { captureId, status: "acquired", receipt: getCaptureReceipt(captureId, operation.data()) };
        }
        const attempt = await transaction.get(attemptRef);
        if (!attempt.exists) {
            throw createPartyError("Capture attempt was not found.", "CAPTURE_NOT_FOUND", 404);
        }
        const { status } = attempt.data();
        if (status !== "consumed" && status !== "refunded") {
            throw createPartyError("Stored capture attempt is invalid.", "CAPTURE_ATTEMPT_INVALID", 500);
        }
        return { captureId, status, receipt: null };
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
        : normalizeMutationPayload(payload, await pokemonCatalogService.getEffectiveSpecies(db));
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

        const { normalized } = isCapture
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

        const nextRevision = current.revision + 1;
        const nextData = {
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

module.exports = {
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
