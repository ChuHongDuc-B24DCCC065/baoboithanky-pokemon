"use strict";

const fs = require("fs");
const path = require("path");

const DATA_DIRECTORY = path.join(__dirname, "../../public/res/pokemon");
const MOVE_CATALOG_PATH = path.join(DATA_DIRECTORY, "moves.json");
const LEARNSET_PATH = path.join(DATA_DIRECTORY, "learnsets.gen1.json");
const VERSION_GROUPS = ["x-y", "omega-ruby-alpha-sapphire"];
const TYPE_NAMES = new Set([
    "BUG", "DARK", "DRAGON", "ELECTRIC", "FAIRY", "FIGHTING", "FIRE", "FLYING", "GHOST",
    "GRASS", "GROUND", "ICE", "NORMAL", "POISON", "PSYCHIC", "ROCK", "STEEL", "WATER"
]);
const MOVE_CATEGORIES = new Set(["physical", "special", "status"]);

function createCatalogError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
}

function readJsonFile(filePath, label) {
    let source;
    try {
        source = fs.readFileSync(filePath, "utf8");
    } catch (readError) {
        if (readError && readError.code === "ENOENT") {
            throw createCatalogError("POKEMON_MOVE_CATALOG_MISSING", `${label} file is missing: ${path.basename(filePath)}.`);
        }
        throw createCatalogError("POKEMON_MOVE_CATALOG_INVALID", `Could not read ${label} file ${path.basename(filePath)}: ${readError.message}`);
    }

    try {
        return JSON.parse(source);
    } catch (parseError) {
        throw createCatalogError("POKEMON_MOVE_CATALOG_INVALID", `${label} file ${path.basename(filePath)} contains invalid JSON: ${parseError.message}`);
    }
}

function isPlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value, fields) {
    return isPlainObject(value) && Object.keys(value).sort().join(",") === fields.slice().sort().join(",");
}

function invalidData(message) {
    throw createCatalogError("POKEMON_MOVE_CATALOG_INVALID", message);
}

function validateVersionGroups(value, context) {
    if (!Array.isArray(value) || value.length !== VERSION_GROUPS.length ||
        VERSION_GROUPS.some((group, index) => value[index] !== group)) {
        invalidData(`${context} must define X/Y and ORAS version groups in the supported order.`);
    }
}

function validateMoves(movesData) {
    if (!hasExactKeys(movesData, ["schemaVersion", "generation", "versionGroups", "moves"]) ||
        movesData.schemaVersion !== 1 || movesData.generation !== 6 || !Array.isArray(movesData.moves)) {
        invalidData("Move Catalog must use schemaVersion 1, Generation 6, and a moves array.");
    }
    validateVersionGroups(movesData.versionGroups, "Move Catalog");

    const moveById = new Map();
    for (const move of movesData.moves) {
        if (!hasExactKeys(move, ["id", "name", "versionGroups"]) ||
            typeof move.id !== "string" || !/^[A-Z0-9]+(?:_[A-Z0-9]+)*$/.test(move.id) ||
            typeof move.name !== "string" || !move.name.trim()) {
            invalidData("Move Catalog contains a move with an invalid ID or name.");
        }
        if (moveById.has(move.id)) invalidData(`Move Catalog contains duplicate move ID: ${move.id}.`);
        if (!isPlainObject(move.versionGroups) || Object.keys(move.versionGroups).sort().join(",") !== VERSION_GROUPS.slice().sort().join(",")) {
            invalidData(`Move ${move.id} must contain separate X/Y and ORAS metadata.`);
        }

        for (const group of VERSION_GROUPS) {
            const metadata = move.versionGroups[group];
            if (!hasExactKeys(metadata, ["type", "category", "power", "accuracy", "pp"]) ||
                !TYPE_NAMES.has(metadata.type) || !MOVE_CATEGORIES.has(metadata.category) ||
                !(metadata.power === null || Number.isSafeInteger(metadata.power) && metadata.power >= 0) ||
                !(metadata.accuracy === null || Number.isSafeInteger(metadata.accuracy) && metadata.accuracy >= 0 && metadata.accuracy <= 100) ||
                !Number.isSafeInteger(metadata.pp) || metadata.pp < 1) {
                invalidData(`Move ${move.id} has invalid or missing metadata for ${group}.`);
            }
        }
        moveById.set(move.id, move);
    }
    if (moveById.size === 0) invalidData("Move Catalog contains no moves.");
    return moveById;
}

function getBaseSpecies(pokemon) {
    const base = pokemon.filter((entry) => entry && entry.isMega !== true &&
        Number.isSafeInteger(entry.nationalDex) && entry.nationalDex >= 1 && entry.nationalDex <= 151);
    if (base.length !== 151) invalidData(`Species catalog must contain all 151 base Gen 1 species; found ${base.length}.`);
    const byId = new Map();
    const byDex = new Map();
    for (const entry of base) {
        const speciesId = String(entry.id);
        const expectedSpeciesId = String(entry.nationalDex).padStart(3, "0");
        if (!/^\d{3}$/.test(speciesId) || speciesId !== expectedSpeciesId || byId.has(speciesId) || byDex.has(entry.nationalDex)) {
            invalidData(`Species catalog contains a duplicate or invalid Gen 1 species ID: ${speciesId}.`);
        }
        byId.set(speciesId, entry);
        byDex.set(entry.nationalDex, entry);
    }
    for (let nationalDex = 1; nationalDex <= 151; nationalDex++) {
        if (!byDex.has(nationalDex)) invalidData(`Species catalog is missing Gen 1 National Dex #${nationalDex}.`);
    }
    return { byId, byDex };
}

function validateLearnsets(learnsetsData, pokemon, moveById) {
    if (!hasExactKeys(learnsetsData, ["schemaVersion", "generation", "versionGroups", "species"]) ||
        learnsetsData.schemaVersion !== 1 || learnsetsData.generation !== 6 || !Array.isArray(learnsetsData.species)) {
        invalidData("Learnset must use schemaVersion 1, Generation 6, and a species array.");
    }
    validateVersionGroups(learnsetsData.versionGroups, "Learnset");

    const { byId: baseById, byDex } = getBaseSpecies(pokemon);
    const megaForms = pokemon.filter((entry) => entry && entry.isMega === true);
    if (megaForms.length !== 13) invalidData(`Species catalog must contain all 13 existing Mega forms; found ${megaForms.length}.`);

    const learnsetById = new Map();
    for (const entry of learnsetsData.species) {
        if (!isPlainObject(entry) || typeof entry.speciesId !== "string") invalidData("Learnset contains a record with no speciesId.");
        if (learnsetById.has(entry.speciesId)) invalidData(`Learnset contains duplicate speciesId: ${entry.speciesId}.`);
        learnsetById.set(entry.speciesId, entry);
    }

    if (learnsetById.size !== baseById.size + megaForms.length) {
        invalidData(`Learnset must contain 151 base species and ${megaForms.length} Mega inheritance records.`);
    }

    for (const [speciesId] of baseById) {
        const record = learnsetById.get(speciesId);
        if (!hasExactKeys(record, ["speciesId", "versionGroups"]) || !isPlainObject(record.versionGroups) ||
            Object.keys(record.versionGroups).sort().join(",") !== VERSION_GROUPS.slice().sort().join(",")) {
            invalidData(`Base species ${speciesId} must have separate X/Y and ORAS level-up lists.`);
        }
        for (const group of VERSION_GROUPS) {
            const entries = record.versionGroups[group];
            if (!Array.isArray(entries)) invalidData(`Learnset ${speciesId} is missing the ${group} level-up list.`);
            let previousLevel = 0;
            for (const learn of entries) {
                if (!hasExactKeys(learn, ["level", "moveId"]) ||
                    !Number.isSafeInteger(learn.level) || learn.level < 1 || learn.level > 100 ||
                    learn.level < previousLevel || typeof learn.moveId !== "string") {
                    invalidData(`Learnset ${speciesId} has invalid or out-of-order levels in ${group}.`);
                }
                if (!moveById.has(learn.moveId)) invalidData(`Learnset ${speciesId} references unknown move ${learn.moveId} in ${group}.`);
                previousLevel = learn.level;
            }
        }
    }

    const knownSpeciesIds = new Set([...baseById.keys(), ...megaForms.map((entry) => String(entry.id))]);
    for (const form of megaForms) {
        const speciesId = String(form.id);
        const record = learnsetById.get(speciesId);
        const base = byDex.get(form.nationalDex);
        if (!knownSpeciesIds.has(speciesId) || !base ||
            !hasExactKeys(record, ["speciesId", "inheritsFrom"]) ||
            record.inheritsFrom !== String(base.id)) {
            invalidData(`Mega form ${speciesId} must inherit from its National Dex base species.`);
        }
    }
    for (const speciesId of learnsetById.keys()) {
        if (!knownSpeciesIds.has(speciesId)) invalidData(`Learnset contains unknown speciesId: ${speciesId}.`);
    }
}

let overrides = {};
function getCatalogData(pokemon, edits = overrides) {
    if (!Array.isArray(pokemon)) invalidData("Effective species catalog must be an array before validating moves.");
    const moves = readJsonFile(MOVE_CATALOG_PATH, "PokéAPI Move Catalog");
    const learnsets = readJsonFile(LEARNSET_PATH, "PokéAPI Gen 6 Learnset");
    // Kiểm tra tệp gốc trước khi truy cập từng nhóm, kể cả khi Admin đã ghi đè chiêu.
    const moveById = validateMoves(moves);
    for (const move of moves.moves) {
        const edit = edits[move.id];
        if (!edit) continue;
        move.name = edit.name;
        // Giữ PP và mã chiêu để đội hình cũ vẫn hợp lệ khi đổi thông số chiến đấu.
        Object.assign(move.versionGroups["omega-ruby-alpha-sapphire"], edit.stats);
    }
    if (Object.keys(edits).length) validateMoves(moves);
    validateLearnsets(learnsets, pokemon, moveById);
    return { moves, learnsets };
}

module.exports = {
    VERSION_GROUPS,
    setOverrides(values) { overrides = values; },
    getCatalogData
};
