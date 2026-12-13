const { FieldValue, getFirestore } = require("../config/firebase");

const POKEDEX_SCHEMA_VERSION = 1;
const MAX_ENTRIES = 151;

function createPokedexError(message, code, statusCode) {
    const error = new Error(message);
    error.code = code;
    error.statusCode = statusCode;
    return error;
}

function getPokedexDocumentRef(db, uid) {
    if (typeof uid !== "string" || !uid.trim()) {
        throw createPokedexError("Authenticated user UID is required.", "INVALID_UID", 400);
    }
    return db.collection("users").doc(uid).collection("gameState").doc("pokedex");
}

function isValidKey(key) {
    return typeof key === "string" && /^\d{3}$/.test(key) && Number(key) >= 1 && Number(key) <= MAX_ENTRIES;
}

function normalizeEntry(value, code, statusCode) {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        (value.seen !== undefined && typeof value.seen !== "boolean") ||
        (value.caught !== undefined && typeof value.caught !== "boolean")) {
        throw createPokedexError("Pokédex entry must contain boolean seen/caught fields.", code, statusCode);
    }
    const caught = value.caught === true;
    return { seen: value.seen === true || caught, caught };
}

function validateEntries(entries, code, statusCode) {
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
        throw createPokedexError("Pokédex entries must be an object.", code, statusCode);
    }
    const keys = Object.keys(entries);
    if (keys.length > MAX_ENTRIES) {
        throw createPokedexError("Pokédex request exceeds 151 entries.", code, statusCode);
    }
    const normalized = {};
    keys.forEach((key) => {
        if (!isValidKey(key)) {
            throw createPokedexError("Pokédex entry key is outside the valid National Dex range.", code, statusCode);
        }
        normalized[key] = normalizeEntry(entries[key], code, statusCode);
    });
    return normalized;
}

function validateStoredDocument(data) {
    if (!data || data.schemaVersion !== POKEDEX_SCHEMA_VERSION) {
        throw createPokedexError("Stored Pokédex data is invalid.", "PEDEX_DATA_INVALID", 500);
    }
    try {
        return validateEntries(data.entries, "PEDEX_DATA_INVALID", 500);
    } catch (error) {
        if (error.code === "PEDEX_DATA_INVALID") throw error;
        throw createPokedexError("Stored Pokédex data is invalid.", "PEDEX_DATA_INVALID", 500);
    }
}

function mergeEntries(current, incoming) {
    const merged = { ...current };
    Object.keys(incoming).forEach((key) => {
        const oldEntry = merged[key] || { seen: false, caught: false };
        const nextEntry = incoming[key];
        const caught = oldEntry.caught || nextEntry.caught;
        merged[key] = { seen: oldEntry.seen || nextEntry.seen || caught, caught };
    });
    return merged;
}

function entriesEqual(left, right) {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    return leftKeys.length === rightKeys.length && leftKeys.every((key, index) => {
        return key === rightKeys[index] && left[key].seen === right[key].seen && left[key].caught === right[key].caught;
    });
}

async function getPokedex(uid, db) {
    try {
        const firestore = db || getFirestore();
        const snapshot = await getPokedexDocumentRef(firestore, uid).get();
        if (!snapshot.exists) return { schemaVersion: POKEDEX_SCHEMA_VERSION, entries: {} };
        return { schemaVersion: POKEDEX_SCHEMA_VERSION, entries: validateStoredDocument(snapshot.data()) };
    } catch (error) {
        if (error && error.code && Number.isInteger(error.statusCode)) throw error;
        throw createPokedexError("Unable to read Pokédex data.", "POKEDEX_INTERNAL_ERROR", 500);
    }
}

async function mergePokedex(uid, incomingEntries, db) {
    let normalizedIncoming;
    try {
        normalizedIncoming = validateEntries(incomingEntries, "INVALID_POKEDEX_PAYLOAD", 400);
    } catch (error) {
        throw error;
    }

    try {
        const firestore = db || getFirestore();
        const documentRef = getPokedexDocumentRef(firestore, uid);
        return await firestore.runTransaction(async (transaction) => {
            const snapshot = await transaction.get(documentRef);
            const currentEntries = snapshot.exists ? validateStoredDocument(snapshot.data()) : {};
            const mergedEntries = mergeEntries(currentEntries, normalizedIncoming);
            if (!entriesEqual(currentEntries, mergedEntries)) {
                transaction.set(documentRef, {
                    schemaVersion: POKEDEX_SCHEMA_VERSION,
                    entries: mergedEntries,
                    updatedAt: FieldValue.serverTimestamp()
                });
            }
            return mergedEntries;
        });
    } catch (error) {
        if (error && error.code && Number.isInteger(error.statusCode)) throw error;
        throw createPokedexError("Unable to update Pokédex data.", "POKEDEX_INTERNAL_ERROR", 500);
    }
}

module.exports = {
    POKEDEX_SCHEMA_VERSION,
    MAX_ENTRIES,
    getPokedexDocumentRef,
    getPokedex,
    mergePokedex
};
