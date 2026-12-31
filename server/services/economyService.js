const { FieldValue, getFirestore } = require("../config/firebase");
const crypto = require("crypto");
const ItemCatalog = require("../../public/js/engine/ui/itemCatalog");
const itemCatalogService = require("./itemCatalogService");
const {
    getCaptureOperationRef,
    getPartyDocumentRef,
    calculatePpRestoration,
    calculateCandyGrowth,
    calculateEvolution,
    toPublicSnapshot: toPartySnapshot
} = require("./pokemonPartyService");

const ECONOMY_SCHEMA_VERSION = 1;
const EQUIPMENT_SLOTS = ["armor", "shoes", "accessory", "held_item"];
const MAX_MIGRATION_ITEM_TYPES = 13;
// Tách giới hạn dữ liệu hợp lệ khỏi sức chứa do Admin đặt. Hạ trần không xóa đồ cũ.
const MAX_ECONOMY_ITEM_QUANTITY = 99999;
const itemLimit=()=>require('./settingsService').get('itemStack');
function overflow(items,gift,limit=itemLimit()){
    const blocked=[];
    for(const [id,amount] of Object.entries(gift)){
        const owned=items[id]||0;
        if(owned+amount>limit)blocked.push({id,owned,amount,limit,excess:owned+amount-limit});
    }
    return blocked;
}
const BATTLE_REWARD_ITEM_POOLS = {
    common: ["potion_standard", "antidote", "repel", "poke_ball"],
    uncommon: ["super_potion", "great_ball"],
    rare: ["ultra_ball", "lucky_egg"]
};

function calculateBattleReward(wildLevel, randomInt = crypto.randomInt) {
    if (!Number.isSafeInteger(wildLevel) || wildLevel < 1 || wildLevel > 100) {
        throw createEconomyError("Wild Pokémon level must be an integer from 1 to 100.", "INVALID_WILD_LEVEL", 400);
    }

    const earlyLevelGold = Math.max(0, 11 - wildLevel);
    // Giữ nguyên cấp 1–11. Sau mốc hết trợ cấp đầu game, chỉ phần ngẫu nhiên tăng theo cấp.
    // Giữ nguyên miền quay để không tác động đến xác suất rơi đồ hay các lần thử lại.
    const baseGold = Math.min(wildLevel, 11) * 10;
    const gold = baseGold + randomInt(wildLevel * 5 + 1) + earlyLevelGold;
    const dropChancePercent = Math.min(65, 25 + Math.floor((wildLevel - 1) / 2));
    const rareChancePercent = Math.min(18, 3 + Math.floor((wildLevel - 1) * 0.16));
    const uncommonChancePercent = 20;
    let itemId = null;
    let rarity = null;

    if (randomInt(100) < dropChancePercent) {
        const rarityRoll = randomInt(100);
        if (rarityRoll < rareChancePercent) rarity = "rare";
        else if (rarityRoll < rareChancePercent + uncommonChancePercent) rarity = "uncommon";
        else rarity = "common";
        const pool = BATTLE_REWARD_ITEM_POOLS[rarity];
        itemId = pool[randomInt(pool.length)];
    }

    return { wildLevel, gold, itemId, rarity, dropChancePercent, rareChancePercent, uncommonChancePercent };
}

function createInitialEconomyData() {
    return {
        schemaVersion: ECONOMY_SCHEMA_VERSION,
        balance: 0,
        items: {},
        equipment: {
            armor: null,
            shoes: null,
            accessory: null,
            held_item: null
        },
        migration: { status: "pending" },
        updatedAt: FieldValue.serverTimestamp()
    };
}

function getEconomyDocumentRef(db, uid) {
    if (typeof uid !== "string" || !uid.trim()) {
        const error = new Error("Authenticated user UID is required.");
        error.code = "INVALID_UID";
        error.statusCode = 400;
        throw error;
    }
    return db.collection("users").doc(uid).collection("gameState").doc("economy");
}

function createEconomyError(message, code, statusCode) {
    const error = new Error(message);
    error.code = code;
    error.statusCode = statusCode;
    return error;
}

function toPublicSnapshot(data) {
    if (!data || data.schemaVersion !== ECONOMY_SCHEMA_VERSION ||
        !Number.isSafeInteger(data.balance) || data.balance < 0 ||
        !data.items || typeof data.items !== "object" || Array.isArray(data.items) ||
        !data.equipment || typeof data.equipment !== "object" || Array.isArray(data.equipment) ||
        !data.migration || !["pending", "completed"].includes(data.migration.status)) {
        throw createEconomyError("Economy data is invalid.", "ECONOMY_DATA_INVALID", 500);
    }

    const items = {};
    for (const [itemId, quantity] of Object.entries(data.items)) {
        if (!itemId || !Number.isSafeInteger(quantity) || quantity < 0) {
            throw createEconomyError("Economy item data is invalid.", "ECONOMY_DATA_INVALID", 500);
        }
        if (quantity > 0) items[itemId] = quantity;
    }

    const equipment = {};
    for (const slot of EQUIPMENT_SLOTS) {
        const itemId = data.equipment[slot];
        if (itemId !== null && typeof itemId !== "string") {
            throw createEconomyError("Economy equipment data is invalid.", "ECONOMY_DATA_INVALID", 500);
        }
        equipment[slot] = itemId;
    }

    return {
        balance: data.balance,
        items,
        equipment,
        migration: {
            status: data.migration.status,
            result: data.migration.result || null
        }
    };
}

function createMigrationError(message, code = "INVALID_MIGRATION_PAYLOAD", statusCode = 400) {
    const error = new Error(message);
    error.code = code;
    error.statusCode = statusCode;
    return error;
}

function isPlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function validateLegacyInventoryPayload(payload) {
    if (!isPlainObject(payload) || Object.keys(payload).length !== 2 ||
        !Object.prototype.hasOwnProperty.call(payload, "items") ||
        !Object.prototype.hasOwnProperty.call(payload, "equipment")) {
        throw createMigrationError("Payload migration must contain only items and equipment.");
    }

    const { items, equipment } = payload;
    if (!isPlainObject(items) || !isPlainObject(equipment)) {
        throw createMigrationError("Items and equipment must be plain objects.");
    }

    const itemIds = Object.keys(items);
    if (itemIds.length > MAX_MIGRATION_ITEM_TYPES || itemIds.length > Object.keys(ItemCatalog.ITEMS).length) {
        throw createMigrationError("Too many distinct item types in migration payload.");
    }

    const normalizedItems = {};
    for (const itemId of itemIds) {
        if (!Object.prototype.hasOwnProperty.call(ItemCatalog.ITEMS, itemId)) {
            throw createMigrationError(`Unknown item ID: ${itemId}.`, "UNKNOWN_ITEM_ID");
        }
        const quantity = items[itemId];
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > itemLimit()) {
            throw createMigrationError(`Invalid quantity for item: ${itemId}.`, "INVALID_ITEM_QUANTITY");
        }
        normalizedItems[itemId] = quantity;
    }

    const expectedSlots = [...EQUIPMENT_SLOTS].sort();
    const suppliedSlots = Object.keys(equipment).sort();
    if (suppliedSlots.length !== expectedSlots.length ||
        suppliedSlots.some((slot, index) => slot !== expectedSlots[index])) {
        throw createMigrationError("Equipment must contain exactly the supported slots.");
    }

    const normalizedEquipment = {};
    for (const slot of EQUIPMENT_SLOTS) {
        const itemId = equipment[slot];
        if (itemId === null) {
            normalizedEquipment[slot] = null;
            continue;
        }
        if (typeof itemId !== "string" ||
            !Object.prototype.hasOwnProperty.call(ItemCatalog.ITEMS, itemId)) {
            throw createMigrationError(`Invalid equipment item for slot: ${slot}.`, "INVALID_EQUIPMENT");
        }
        const item = ItemCatalog.ITEMS[itemId];
        if (!item.isEquipment || item.equipmentSlot !== slot || !normalizedItems[itemId]) {
            throw createMigrationError(`Equipment does not match slot or owned inventory: ${slot}.`, "INVALID_EQUIPMENT");
        }
        normalizedEquipment[slot] = itemId;
    }

    return { items: normalizedItems, equipment: normalizedEquipment };
}

function hasAuthoritativeEconomyData(data) {
    return data.balance > 0 || Object.keys(data.items || {}).length > 0 ||
        EQUIPMENT_SLOTS.some((slot) => data.equipment && data.equipment[slot] !== null);
}

function migrationResult(data, alreadyProcessed) {
    return {
        ...toPublicSnapshot(data),
        migration: {
            status: data.migration.status,
            result: data.migration.result || null
        },
        alreadyProcessed
    };
}

async function migrateLegacyInventory(uid, payload, db = getFirestore()) {
    const economyRef = getEconomyDocumentRef(db, uid);
    return db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(economyRef);
        const current = snapshot.exists ? snapshot.data() : createInitialEconomyData();
        if (!current.migration || typeof current.migration.status !== "string") {
            throw createMigrationError("Economy migration state is invalid.", "MIGRATION_STATE_INVALID", 409);
        }

        if (current.migration.status !== "pending") {
            if (current.migration.status !== "completed") {
                throw createMigrationError("Economy migration is not in a migratable state.", "MIGRATION_STATE_INVALID", 409);
            }
            return migrationResult(current, true);
        }

        const normalizedPayload = validateLegacyInventoryPayload(payload);
        // Validate the existing server record before making any decision or write.
        toPublicSnapshot(current);

        if (hasAuthoritativeEconomyData(current)) {
            const migration = {
                status: "completed",
                result: "skipped_existing_data",
                completedAt: FieldValue.serverTimestamp()
            };
            if (snapshot.exists) {
                transaction.update(economyRef, { migration, updatedAt: FieldValue.serverTimestamp() });
            } else {
                transaction.create(economyRef, {
                    ...current,
                    migration,
                    updatedAt: FieldValue.serverTimestamp()
                });
            }
            return migrationResult({ ...current, migration }, false);
        }

        const migration = {
            status: "completed",
            result: "imported",
            completedAt: FieldValue.serverTimestamp()
        };
        const updatedAt = FieldValue.serverTimestamp();
        if (snapshot.exists) {
            transaction.update(economyRef, {
                items: normalizedPayload.items,
                equipment: normalizedPayload.equipment,
                migration,
                updatedAt
            });
        } else {
            transaction.create(economyRef, {
                ...current,
                items: normalizedPayload.items,
                equipment: normalizedPayload.equipment,
                migration,
                updatedAt
            });
        }

        return migrationResult({
            ...current,
            ...normalizedPayload,
            migration
        }, false);
    });
}

async function getEconomySnapshot(uid, db = getFirestore()) {
    const economyRef = getEconomyDocumentRef(db, uid);
    return db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(economyRef);
        if (!snapshot.exists) {
            const initialData = createInitialEconomyData();
            transaction.create(economyRef, initialData);
            return toPublicSnapshot({
                ...initialData,
                updatedAt: null
            });
        }
        return toPublicSnapshot(snapshot.data());
    });
}

function validateOperationPayload(payload, allowedKeys) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
        Object.keys(payload).sort().join(",") !== [...allowedKeys].sort().join(",")) {
        throw createEconomyError("Economy operation payload is invalid.", "INVALID_ECONOMY_OPERATION", 400);
    }
    if (typeof payload.operationId !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(payload.operationId)) {
        throw createEconomyError("Operation ID is invalid.", "INVALID_OPERATION_ID", 400);
    }
}

function validateMutationState(data) {
    const snapshot = toPublicSnapshot(data);
    if (snapshot.migration.status !== "completed") {
        throw createEconomyError("Inventory migration must complete before changes are allowed.", "ECONOMY_MIGRATION_PENDING", 409);
    }
    const quantities = Object.entries(snapshot.items);
    if (quantities.some(([itemId, quantity]) => !ItemCatalog.getItem(itemId) || quantity > MAX_ECONOMY_ITEM_QUANTITY) ||
        quantities.length > Object.keys(ItemCatalog.ITEMS).length) {
        throw createEconomyError("Authoritative inventory data exceeds supported limits.", "ECONOMY_DATA_INVALID", 409);
    }
    for (const slot of EQUIPMENT_SLOTS) {
        const itemId = snapshot.equipment[slot];
        if (itemId === null) continue;
        const item = ItemCatalog.getItem(itemId);
        if (!item || !item.isEquipment || item.equipmentSlot !== slot || (snapshot.items[itemId] || 0) < 1) {
            throw createEconomyError("Authoritative equipment data is invalid.", "ECONOMY_DATA_INVALID", 409);
        }
    }
    return snapshot;
}

async function runInventoryMutation(uid, operationId, operationType, operationData, mutate, db) {
    const economyRef = getEconomyDocumentRef(db, uid);
    const operationRef = economyRef.collection("operations").doc(operationId);
    return db.runTransaction(async (transaction) => {
        const [operationSnapshot, economySnapshot] = await Promise.all([
            transaction.get(operationRef),
            transaction.get(economyRef)
        ]);
        if (!economySnapshot.exists) {
            throw createEconomyError("Economy data is not initialized.", "ECONOMY_NOT_INITIALIZED", 409);
        }
        const current = economySnapshot.data();
        const currentSnapshot = validateMutationState(current);
        const operationFingerprint = JSON.stringify({ type: operationType, ...operationData });
        if (operationSnapshot.exists) {
            const priorOperation = operationSnapshot.data();
            if (priorOperation.fingerprint !== operationFingerprint) {
                throw createEconomyError("Operation ID was already used for another request.", "OPERATION_ID_CONFLICT", 409);
            }
            return { ...currentSnapshot, alreadyProcessed: true };
        }

        const next = mutate(currentSnapshot);
        const normalized = toPublicSnapshot({ ...current, ...next, updatedAt: null });
        const itemTypes = Object.keys(normalized.items);
        if (itemTypes.length > Object.keys(ItemCatalog.ITEMS).length ||
            Object.entries(normalized.items).some(([id,n])=>n>itemLimit() && n>(currentSnapshot.items[id]||0))) {
            throw createEconomyError("Inventory quantity limit exceeded.", "INVENTORY_LIMIT_EXCEEDED", 409);
        }

        transaction.update(economyRef, {
            items: normalized.items,
            equipment: normalized.equipment,
            updatedAt: FieldValue.serverTimestamp()
        });
        // Trang bị và tháo đồ cũng đi qua hàm này. Chỉ tăng tiến độ khi người chơi dùng vật phẩm.
        if(operationType==="use-item")require("./questService").record(transaction,db,uid,"use");
        transaction.create(operationRef, {
            type: operationType,
            fingerprint: operationFingerprint,
            createdAt: FieldValue.serverTimestamp()
        });
        return { ...normalized, migration: currentSnapshot.migration, alreadyProcessed: false };
    });
}

async function useInventoryItem(uid, payload, db = getFirestore()) {
    validateOperationPayload(payload, ["operationId", "itemId"]);
    const item = ItemCatalog.getItem(payload.itemId);
    if (!item || !item.isUsable || !item.effect ||
        ["OPEN_MAP", "RESTORE_PP", "RARE_CANDY", "EXP_CANDY", "EVOLUTION_STONE"].includes(item.effect.type)) {
        throw createEconomyError("Item cannot be consumed through this operation.", "ITEM_NOT_USABLE", 400);
    }
    return runInventoryMutation(uid, payload.operationId, "use-item", { itemId: item.id }, (current) => {
        const quantity = current.items[item.id] || 0;
        if (quantity < 1) throw createEconomyError("Item quantity is insufficient.", "ITEM_NOT_OWNED", 409);
        const items = { ...current.items };
        if (quantity === 1) delete items[item.id];
        else items[item.id] = quantity - 1;
        return { items };
    }, db);
}

async function equipInventoryItem(uid, payload, db = getFirestore()) {
    validateOperationPayload(payload, ["operationId", "slot", "itemId"]);
    if (!EQUIPMENT_SLOTS.includes(payload.slot)) {
        throw createEconomyError("Equipment slot is invalid.", "INVALID_EQUIPMENT_SLOT", 400);
    }
    const item = ItemCatalog.getItem(payload.itemId);
    if (!item || !item.isEquipment || item.equipmentSlot !== payload.slot) {
        throw createEconomyError("Item does not match the equipment slot.", "INVALID_EQUIPMENT", 400);
    }
    return runInventoryMutation(uid, payload.operationId, "equip", { slot: payload.slot, itemId: item.id }, (current) => {
        if ((current.items[item.id] || 0) < 1) {
            throw createEconomyError("Equipment item is not owned.", "ITEM_NOT_OWNED", 409);
        }
        return { equipment: { ...current.equipment, [payload.slot]: item.id } };
    }, db);
}

async function unequipInventoryItem(uid, payload, db = getFirestore()) {
    validateOperationPayload(payload, ["operationId", "slot"]);
    if (!EQUIPMENT_SLOTS.includes(payload.slot)) {
        throw createEconomyError("Equipment slot is invalid.", "INVALID_EQUIPMENT_SLOT", 400);
    }
    return runInventoryMutation(uid, payload.operationId, "unequip", { slot: payload.slot }, (current) => {
        if (!current.equipment[payload.slot]) {
            throw createEconomyError("Equipment slot is already empty.", "EQUIPMENT_SLOT_EMPTY", 409);
        }
        return { equipment: { ...current.equipment, [payload.slot]: null } };
    }, db);
}

async function buyShopItem(uid, payload, db = getFirestore()) {
    validateOperationPayload(payload, ["operationId", "itemId", "quantity"]);
    const baseItem = ItemCatalog.getItem(payload.itemId);
    if (!baseItem) {
        throw createEconomyError("This item cannot be purchased.", "ITEM_NOT_BUYABLE", 400);
    }
    if (!Number.isSafeInteger(payload.quantity) || payload.quantity < 1 || payload.quantity > 999) {
        throw createEconomyError("Purchase quantity is invalid.", "INVALID_QUANTITY", 400);
    }

    const economyRef = getEconomyDocumentRef(db, uid);
    const operationRef = economyRef.collection("operations").doc(payload.operationId);
    const catalogRef = itemCatalogService.getCatalogDocumentRef(db);
    return db.runTransaction(async (transaction) => {
        const [operationSnapshot, economySnapshot, catalogSnapshot] = await Promise.all([
            transaction.get(operationRef),
            transaction.get(economyRef),
            transaction.get(catalogRef)
        ]);
        if (!economySnapshot.exists) {
            throw createEconomyError("Economy data is not initialized.", "ECONOMY_NOT_INITIALIZED", 409);
        }
        const current = economySnapshot.data();
        const currentSnapshot = validateMutationState(current);
        const operationFingerprint = JSON.stringify({ type: "shop-buy", itemId: baseItem.id, quantity: payload.quantity });
        if (operationSnapshot.exists) {
            const prior = operationSnapshot.data();
            if (prior.fingerprint !== operationFingerprint) {
                throw createEconomyError("Operation ID was already used for another purchase.", "OPERATION_ID_CONFLICT", 409);
            }
            return { ...currentSnapshot, alreadyProcessed: true };
        }
        let item;
        try {
            item = itemCatalogService.getEffectiveItemFromDocument(baseItem.id, catalogSnapshot);
        } catch (catalogError) {
            throw createEconomyError("Item Catalog metadata is unavailable.", "ITEM_CATALOG_UNAVAILABLE", 503);
        }
        if (!item || !item.shop || item.shop.buyable !== true ||
            !Number.isSafeInteger(item.shop.buyPrice) || item.shop.buyPrice <= 0) {
            throw createEconomyError("This item cannot be purchased.", "ITEM_NOT_BUYABLE", 400);
        }
        const limits=require('./settingsService');
        if(payload.quantity>limits.get('purchaseLimit'))
            throw createEconomyError("Vượt giới hạn mua hoặc sức chứa.", "INVENTORY_LIMIT_EXCEEDED",409);
        const totalPrice = item.shop.buyPrice * payload.quantity;
        if (!Number.isSafeInteger(totalPrice)) {
            throw createEconomyError("Purchase total is invalid.", "INVALID_QUANTITY", 400);
        }
        if (currentSnapshot.balance < totalPrice) {
            throw createEconomyError("Bạn không đủ vàng để mua vật phẩm này.", "INSUFFICIENT_FUNDS", 409);
        }

        const quantity = (currentSnapshot.items[item.id] || 0) + payload.quantity;
        if (quantity > itemLimit()) {
            throw createEconomyError("Số lượng vật phẩm đã đạt giới hạn.", "INVENTORY_LIMIT_EXCEEDED", 409);
        }
        const items = { ...currentSnapshot.items, [item.id]: quantity };
        const balance = currentSnapshot.balance - totalPrice;
        const normalized = toPublicSnapshot({ ...current, balance, items, updatedAt: null });
        if (item.id==="dungeon_ticket") {
            const sessions=require("./battleSessionService");
            const progress=sessions.refs(db,uid).progress;
            const daily=sessions.today((await transaction.get(progress)).data(),Date.now());
            daily.ticketsBought+=payload.quantity;
            if(daily.ticketsBought>limits.get("ticketBuy"))
                throw createEconomyError("Đã đạt giới hạn mua vé hôm nay.","TICKET_LIMIT",409);
            transaction.set(progress,daily);
        }

        transaction.update(economyRef, {
            balance: normalized.balance,
            items: normalized.items,
            updatedAt: FieldValue.serverTimestamp()
        });
        // Mua 3 món một lần tính 3 đơn vị tiến độ. Yêu cầu trùng đã được trả về trước đoạn này.
        require("./questService").record(transaction,db,uid,"buy",payload.quantity);
        transaction.create(operationRef, {
            type: "shop-buy",
            fingerprint: operationFingerprint,
            itemId: item.id,
            quantity: payload.quantity,
            unitPrice: item.shop.buyPrice,
            totalPrice,
            createdAt: FieldValue.serverTimestamp()
        });
        return { ...normalized, migration: currentSnapshot.migration, alreadyProcessed: false };
    });
}

async function sellShopItem(uid, payload, db = getFirestore()) {
    validateOperationPayload(payload, ["operationId", "itemId", "quantity"]);
    const baseItem = ItemCatalog.getItem(payload.itemId);
    if (!baseItem) {
        throw createEconomyError("This item cannot be sold.", "ITEM_NOT_SELLABLE", 400);
    }
    if (!Number.isSafeInteger(payload.quantity) || payload.quantity < 1 || payload.quantity > 999) {
        throw createEconomyError("Sale quantity is invalid.", "INVALID_QUANTITY", 400);
    }

    const economyRef = getEconomyDocumentRef(db, uid);
    const operationRef = economyRef.collection("operations").doc(payload.operationId);
    const catalogRef = itemCatalogService.getCatalogDocumentRef(db);
    return db.runTransaction(async (transaction) => {
        const [operationSnapshot, economySnapshot, catalogSnapshot] = await Promise.all([
            transaction.get(operationRef),
            transaction.get(economyRef),
            transaction.get(catalogRef)
        ]);
        if (!economySnapshot.exists) {
            throw createEconomyError("Economy data is not initialized.", "ECONOMY_NOT_INITIALIZED", 409);
        }
        const current = economySnapshot.data();
        const currentSnapshot = validateMutationState(current);
        const operationFingerprint = JSON.stringify({ type: "shop-sell", itemId: baseItem.id, quantity: payload.quantity });
        if (operationSnapshot.exists) {
            const prior = operationSnapshot.data();
            if (prior.fingerprint !== operationFingerprint) {
                throw createEconomyError("Operation ID was already used for another transaction.", "OPERATION_ID_CONFLICT", 409);
            }
            return { ...currentSnapshot, alreadyProcessed: true };
        }
        let item;
        try {
            item = itemCatalogService.getEffectiveItemFromDocument(baseItem.id, catalogSnapshot);
        } catch (catalogError) {
            throw createEconomyError("Item Catalog metadata is unavailable.", "ITEM_CATALOG_UNAVAILABLE", 503);
        }
        if (!item || !item.shop || item.shop.sellable !== true ||
            !Number.isSafeInteger(item.shop.sellPrice) || item.shop.sellPrice <= 0) {
            throw createEconomyError("This item cannot be sold.", "ITEM_NOT_SELLABLE", 400);
        }

        const currentQuantity = currentSnapshot.items[item.id] || 0;
        if (currentQuantity < payload.quantity) {
            throw createEconomyError("Bạn không có đủ số lượng vật phẩm này để bán.", "INSUFFICIENT_ITEM_QUANTITY", 409);
        }

        const isEquipped = Object.values(currentSnapshot.equipment || {}).includes(item.id);
        if (isEquipped && (currentQuantity - payload.quantity < 1)) {
            throw createEconomyError("Không thể bán trang bị đang được sử dụng. Vui lòng tháo trang bị trước.", "ITEM_EQUIPPED", 409);
        }

        const totalEarned = item.shop.sellPrice * payload.quantity;
        if (!Number.isSafeInteger(totalEarned) || totalEarned <= 0) {
            throw createEconomyError("Sale total is invalid.", "INVALID_QUANTITY", 400);
        }

        const remainingQuantity = currentQuantity - payload.quantity;
        const items = { ...currentSnapshot.items };
        if (remainingQuantity <= 0) {
            delete items[item.id];
        } else {
            items[item.id] = remainingQuantity;
        }

        const balance = currentSnapshot.balance + totalEarned;
        if (!Number.isSafeInteger(balance) || balance < 0) {
            throw createEconomyError("Balance overflow.", "BALANCE_OVERFLOW", 400);
        }

        const normalized = toPublicSnapshot({ ...current, balance, items, updatedAt: null });

        transaction.update(economyRef, {
            balance: normalized.balance,
            items: normalized.items,
            updatedAt: FieldValue.serverTimestamp()
        });
        transaction.create(operationRef, {
            type: "shop-sell",
            fingerprint: operationFingerprint,
            itemId: item.id,
            quantity: payload.quantity,
            unitPrice: item.shop.sellPrice,
            totalPrice: totalEarned,
            createdAt: FieldValue.serverTimestamp()
        });
        return { ...normalized, migration: currentSnapshot.migration, alreadyProcessed: false };
    });
}

function validateBattleToken(value, codeName) {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(value)) {
        throw createEconomyError("Battle operation token is invalid.", codeName, 400);
    }
}

async function awardBattleReward(uid, payload, db = getFirestore()) {
    validateOperationPayload(payload, ["operationId", "battleToken", "wildLevel"]);
    validateBattleToken(payload.battleToken, "INVALID_BATTLE_TOKEN");
    if (!Number.isSafeInteger(payload.wildLevel) || payload.wildLevel < 1 || payload.wildLevel > 100) {
        throw createEconomyError("Wild Pokémon level must be an integer from 1 to 100.", "INVALID_WILD_LEVEL", 400);
    }

    const economyRef = getEconomyDocumentRef(db, uid);
    const operationId = "battle_reward_" + payload.battleToken;
    const operationRef = economyRef.collection("operations").doc(operationId);
    return db.runTransaction(async (transaction) => {
        const [operationSnapshot, economySnapshot] = await Promise.all([
            transaction.get(operationRef),
            transaction.get(economyRef)
        ]);
        if (!economySnapshot.exists) {
            throw createEconomyError("Economy data is not initialized.", "ECONOMY_NOT_INITIALIZED", 409);
        }
        const current = economySnapshot.data();
        const currentSnapshot = validateMutationState(current);
        const operationFingerprint = JSON.stringify({ type: "battle-reward", battleToken: payload.battleToken, wildLevel: payload.wildLevel });
        if (operationSnapshot.exists) {
            const prior = operationSnapshot.data();
            if (prior.fingerprint !== operationFingerprint) {
                throw createEconomyError("Battle token was already used for a different reward request.", "BATTLE_REWARD_CONFLICT", 409);
            }
            return { ...currentSnapshot, battleReward: prior.battleReward, alreadyProcessed: true };
        }

        // Token chỉ định trận. Bằng chứng thắng và cấp đối thủ phải đến từ wildTurnService.
        const winRef = getPartyDocumentRef(db, uid).collection("operations").doc("wildGrowth:" + payload.battleToken);
        const wildLevel = (await transaction.get(winRef)).get("wildLevel");
        if (!Number.isSafeInteger(wildLevel) || wildLevel !== payload.wildLevel) {
            throw createEconomyError("Không thể xác nhận chiến thắng này.", "BATTLE_WIN_NOT_VERIFIED", 409);
        }
        await require("./battleSessionService").guardWorld(transaction,db,uid);
        const battleReward = calculateBattleReward(wildLevel);
        // Đã kiểm tra biên nhận battleToken phía trên, mọi thay đổi sẽ cùng rollback nếu túi đầy.
        battleReward.character = await require('./characterProgressService').award(transaction,db,uid,wildLevel);
        const balance = currentSnapshot.balance + battleReward.gold;
        if (!Number.isSafeInteger(balance)) {
            throw createEconomyError("Economy balance limit exceeded.", "BALANCE_LIMIT_EXCEEDED", 409);
        }
        const items = { ...currentSnapshot.items };
        if (battleReward.itemId) {
            const quantity = (items[battleReward.itemId] || 0) + 1;
            if (quantity > itemLimit()) {
                throw createEconomyError("Inventory quantity limit exceeded.", "INVENTORY_LIMIT_EXCEEDED", 409);
            }
            items[battleReward.itemId] = quantity;
        }
        const normalized = toPublicSnapshot({ ...current, balance, items, updatedAt: null });

        transaction.update(economyRef, {
            balance: normalized.balance,
            items: normalized.items,
            updatedAt: FieldValue.serverTimestamp()
        });
        // Tính chiến thắng theo giao dịch thưởng mới. Bộ đếm và biên nhận cùng được ghi để gửi lại battleToken không tăng lần hai.
        require("./questService").record(transaction,db,uid,"win");
        transaction.create(operationRef, {
            type: "battle-reward",
            fingerprint: operationFingerprint,
            battleReward,
            createdAt: FieldValue.serverTimestamp()
        });
        return { ...normalized, migration: currentSnapshot.migration, battleReward, alreadyProcessed: false };
    });
}

async function resolveCaptureBall(uid, payload, db = getFirestore()) {
    if(process.env.WILD_SHARED==='1' && payload?.action==='consume'){
        throw createEconomyError("Hãy cập nhật phiên chơi.", "WILD_REQUIRED", 409);
    }
    const hasBallId = Boolean(payload && Object.hasOwn(payload, "ballId"));
    const fields = ["operationId", "captureId", "action"];
    validateOperationPayload(payload, hasBallId ? [...fields, "ballId"] : fields);
    validateBattleToken(payload.captureId, "INVALID_CAPTURE_ID");
    if (payload.action !== "consume" && payload.action !== "refund") {
        throw createEconomyError("Capture ball action is invalid.", "INVALID_CAPTURE_ACTION", 400);
    }
    if (hasBallId && !ItemCatalog.CAPTURE_BALL_IDS.includes(payload.ballId)) {
        throw createEconomyError("Loại bóng bắt Pokémon không hợp lệ.", "INVALID_CAPTURE_BALL", 400);
    }

    const economyRef = getEconomyDocumentRef(db, uid);
    const captureRef = economyRef.collection("captureAttempts").doc(payload.captureId);
    const operationRef = payload.action === "refund" ? getCaptureOperationRef(db, uid, payload.captureId) : null;
    return db.runTransaction(async (transaction) => {
        if (operationRef && (await transaction.get(operationRef)).exists) {
            throw createEconomyError("A Pokémon was already acquired for this attempt.", "CAPTURE_ALREADY_ACQUIRED", 409);
        }
        const [captureSnapshot, economySnapshot] = await Promise.all([
            transaction.get(captureRef),
            transaction.get(economyRef)
        ]);
        if (!economySnapshot.exists) {
            throw createEconomyError("Economy data is not initialized.", "ECONOMY_NOT_INITIALIZED", 409);
        }
        const current = validateMutationState(economySnapshot.data());
        const attempt = captureSnapshot.exists ? captureSnapshot.data() : null;
        const storedBallId = attempt && Object.hasOwn(attempt, "ballId") ? attempt.ballId : "poke_ball";
        if (!ItemCatalog.CAPTURE_BALL_IDS.includes(storedBallId)) {
            throw createEconomyError("Loại bóng của lượt ném đã lưu không hợp lệ.", "CAPTURE_ATTEMPT_INVALID", 500);
        }
        const requestedBallId = hasBallId ? payload.ballId : "poke_ball";
        const expectedBallId = payload.action === "consume" ? requestedBallId : payload.ballId;
        if (attempt && expectedBallId !== undefined && expectedBallId !== storedBallId) {
            throw createEconomyError("Loại bóng đã gửi không khớp với lượt ném.", "CAPTURE_BALL_MISMATCH", 409);
        }

        if (payload.action === "consume") {
            if (attempt) {
                if (attempt.status === "consumed") return { ...current, alreadyProcessed: true };
                throw createEconomyError("This capture attempt was already refunded.", "CAPTURE_ALREADY_REFUNDED", 409);
            }
            await require("./battleSessionService").guardWorld(transaction,db,uid);
            const quantity = current.items[requestedBallId] || 0;
            if (quantity < 1) throw createEconomyError("Túi đồ không còn loại bóng đã chọn.", "ITEM_NOT_OWNED", 409);
            const items = { ...current.items };
            if (quantity === 1) delete items[requestedBallId];
            else items[requestedBallId] = quantity - 1;
            transaction.update(economyRef, { items, updatedAt: FieldValue.serverTimestamp() });
            transaction.create(captureRef, {
                status: "consumed",
                ...(hasBallId ? { ballId: requestedBallId } : {}),
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });
            return { ...current, items, alreadyProcessed: false };
        }

        if (!attempt) {
            throw createEconomyError("Capture attempt has no consumed Poké Ball to refund.", "CAPTURE_NOT_REFUNDABLE", 409);
        }
        if (attempt.status === "refunded") return { ...current, alreadyProcessed: true };
        if (attempt.status !== "consumed") {
            throw createEconomyError("Capture attempt is not refundable.", "CAPTURE_NOT_REFUNDABLE", 409);
        }
        const items = { ...current.items, [storedBallId]: (current.items[storedBallId] || 0) + 1 };
        if (items[storedBallId] > itemLimit()) {
            throw createEconomyError("Inventory quantity limit exceeded.", "INVENTORY_LIMIT_EXCEEDED", 409);
        }
        transaction.update(economyRef, { items, updatedAt: FieldValue.serverTimestamp() });
        transaction.update(captureRef, { status: "refunded", updatedAt: FieldValue.serverTimestamp() });
        return { ...current, items, alreadyProcessed: false };
    });
}

function normalizeRewardCode(value) {
    const code = typeof value === "string" ? value.trim() : "";
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{2,39}$/.test(code)) {
        throw createEconomyError("Reward code format is invalid.", "INVALID_REWARD_CODE", 400);
    }
    return code.toUpperCase();
}

function validateCodeReward(gold, items) {
    const invalid = () => createEconomyError("Gold or reward items are invalid.", "INVALID_CODE_REWARD", 400);
    if (!Number.isSafeInteger(gold) || gold < 0 || !items || typeof items !== "object" || Array.isArray(items)) {
        throw invalid();
    }
    let total = 0;
    for (const [itemId, quantity] of Object.entries(items)) {
        if (!Object.hasOwn(ItemCatalog.ITEMS, itemId) || !Number.isSafeInteger(quantity) ||
            quantity < 1 || quantity > MAX_ECONOMY_ITEM_QUANTITY) throw invalid();
        total += quantity;
    }
    if (gold === 0 && total === 0) throw invalid();
}

async function redeemRewardCode(uid, payload, db = getFirestore()) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
        Object.keys(payload).length !== 1 || !Object.hasOwn(payload, "code")) {
        throw createEconomyError("Only the reward code is accepted.", "INVALID_REWARD_CODE", 400);
    }
    const code = normalizeRewardCode(payload.code);
    const economyRef = getEconomyDocumentRef(db, uid);
    const codeRef = db.collection("rewardCodes").doc(code);
    // Ordinary operation IDs cannot contain a colon.
    const operationRef = economyRef.collection("operations").doc("reward-code:" + code);

    return db.runTransaction(async (transaction) => {
        const [economy, operation, campaign] = await Promise.all([
            transaction.get(economyRef), transaction.get(operationRef), transaction.get(codeRef)
        ]);
        if (!economy.exists) {
            throw createEconomyError("Economy data is not initialized.", "ECONOMY_NOT_INITIALIZED", 409);
        }
        const current = validateMutationState(economy.data());
        if (operation.exists) {
            return { ...current, reward: operation.data().reward, alreadyProcessed: true };
        }
        if (!campaign.exists) {
            throw createEconomyError("Reward code was not found.", "REWARD_CODE_NOT_FOUND", 404);
        }
        const { active, expiresAt, maxRedemptions, redeemedCount, gold, items: rewardItems } = campaign.data();
        if (active !== true) {
            throw createEconomyError("Reward code is disabled.", "REWARD_CODE_DISABLED", 409);
        }
        if (expiresAt !== null && Date.parse(expiresAt) <= Date.now()) {
            throw createEconomyError("Reward code has expired.", "REWARD_CODE_EXPIRED", 409);
        }
        if (!Number.isSafeInteger(redeemedCount) || redeemedCount < 0 || redeemedCount === Number.MAX_SAFE_INTEGER ||
            (maxRedemptions !== null && redeemedCount >= maxRedemptions)) {
            throw createEconomyError("Reward code has no uses left.", "REWARD_CODE_EXHAUSTED", 409);
        }
        validateCodeReward(gold, rewardItems);
        const reward = { code, gold, items: rewardItems };
        // Đổi mã chỉ tạo thư và ghi nhận lượt dùng. Đến lúc nhận thư mới cộng vàng và vật phẩm, nên túi đầy vẫn đổi mã được.
        require("./mailboxService").deliver(transaction, uid, "code:" + code, "code",
            "Quà từ mã " + code, "Cảm ơn bạn đã tham gia!", { gold, items: rewardItems });
        transaction.update(codeRef, { redeemedCount: redeemedCount + 1 });
        transaction.create(operationRef, { type: "reward-code", reward, createdAt: FieldValue.serverTimestamp() });
        return { ...current, reward, alreadyProcessed: false };
    });
}

async function restorePartyPp(uid, payload, db = getFirestore()) {
    validateOperationPayload(payload, ["operationId", "expectedRevision", "itemId", "instanceId", "moveId"]);
    const { operationId, expectedRevision, itemId, instanceId, moveId } = payload;
    const item = typeof itemId === "string" ? ItemCatalog.getItem(itemId) : null;
    if (item?.effect?.type !== "RESTORE_PP" || !item.isUsable ||
        !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
        typeof instanceId !== "string" || !instanceId || instanceId.length > 128 ||
        (item.effect.target === "move"
            ? typeof moveId !== "string" || !/^[A-Z0-9]+(?:_[A-Z0-9]+)*$/.test(moveId)
            : moveId !== null)) {
        throw createEconomyError("PP restoration target is invalid.", "INVALID_PP_RESTORE", 400);
    }
    return runPartyItemOperation(uid, payload, db, {
        type: "restore-pp",
        notReadyCode: "PP_RESTORE_NOT_READY",
        conflictCode: "PP_OPERATION_CONFLICT",
        conflictMessage: "PP restoration payload changed on retry.",
        fingerprint: JSON.stringify({ expectedRevision, itemId, instanceId, moveId }),
        async apply(party) {
            const { pokemon, restoredPp } = await calculatePpRestoration(party, instanceId, moveId, item.effect.amount, db);
            return { pokemon, details: { moveId, restoredPp } };
        }
    });
}

async function useRareCandy(uid, payload, db = getFirestore()) {
    return useGrowthCandy(uid, payload, "rare_candy", db);
}

async function useExpCandy(uid, payload, db = getFirestore()) {
    return useGrowthCandy(uid, payload, "exp_candy", db);
}

function useGrowthCandy(uid, payload, candyId, db) {
    validateOperationPayload(payload, ["operationId", "expectedRevision", "itemId", "instanceId", "moveChoices", ...(payload&&Object.hasOwn(payload,"growthRevision")?["growthRevision"]:[]), ...(payload && Object.hasOwn(payload,"quantity")?["quantity"]:[])]);
    const count=payload.quantity===undefined?1:payload.quantity;
    if(!Number.isSafeInteger(count)||count<1||count>(candyId==="rare_candy"?1:999))throw createEconomyError("Số lượng kẹo không hợp lệ.","INVALID_QUANTITY",400);
    const { expectedRevision, itemId, instanceId, moveChoices } = payload;
    const item = ItemCatalog.getItem(candyId);
    const errorPrefix = item.effect.type;
    if (itemId !== candyId || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
        typeof instanceId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(instanceId) || !isPlainObject(moveChoices)) {
        throw createEconomyError(`Yêu cầu dùng ${item.name} không hợp lệ.`, "INVALID_" + errorPrefix, 400);
    }
    const choices = Object.keys(moveChoices).sort();
    if ((candyId === "rare_candy" && choices.length > 4) || choices.some((moveId) => !/^[A-Z0-9]+(?:_[A-Z0-9]+)*$/.test(moveId) ||
        !Number.isInteger(moveChoices[moveId]) || moveChoices[moveId] < 0 || moveChoices[moveId] >= 4)) {
        throw createEconomyError("Lựa chọn học chiêu không hợp lệ.", "INVALID_" + errorPrefix + "_MOVES", 400);
    }
    return runPartyItemOperation(uid, payload, db, {
        type: candyId.replace("_", "-"),
        notReadyCode: errorPrefix + "_NOT_READY",
        conflictCode: errorPrefix + "_OPERATION_CONFLICT",
        conflictMessage: `Lượt dùng ${item.name} đã được ghi nhận với lựa chọn khác.`,
        fingerprint: JSON.stringify({ expectedRevision, itemId, instanceId, ...(count>1?{count}:{}), moveChoices: choices.map((id) => [id, moveChoices[id]]) }),
        async apply(party) {
            const { pokemon, ...details } = await calculateCandyGrowth(party, instanceId, moveChoices, {...item.effect,quantity:count}, db);
            return { pokemon, details };
        }
    });
}

async function evolveWithStone(uid, payload, db = getFirestore()) {
    validateOperationPayload(payload, ["operationId", "expectedRevision", "itemId", "instanceId",...(payload&&Object.hasOwn(payload,"growthRevision")?["growthRevision"]:[])]);
    const { operationId, expectedRevision, itemId, instanceId } = payload;
    const item = typeof itemId === "string" ? ItemCatalog.getItem(itemId) : null;
    if (!item?.isUsable || item.effect?.type !== "EVOLUTION_STONE" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
        typeof instanceId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(instanceId)) {
        throw createEconomyError("Yêu cầu dùng đá tiến hóa không hợp lệ.", "INVALID_STONE_EVOLUTION", 400);
    }
    return runPartyItemOperation(uid, payload, db, {
        type: "evolve-with-stone",
        notReadyCode: "EVOLUTION_NOT_READY",
        conflictCode: "EVOLUTION_OPERATION_CONFLICT",
        conflictMessage: "Yêu cầu gửi lại khác với lượt dùng đá đã lưu.",
        fingerprint: JSON.stringify({ expectedRevision, itemId, instanceId }),
        async apply(party) {
            const { pokemon, fromSpeciesId, speciesId, consumed } = await calculateEvolution(party, instanceId, db, itemId);
            return { pokemon, details: { operationId, fromSpeciesId, speciesId, consumed } };
        }
    });
}

async function runPartyItemOperation(uid, payload, db, operationConfig) {
    const { operationId, expectedRevision, itemId, instanceId } = payload;
    const { type, notReadyCode, conflictCode, conflictMessage, fingerprint, apply } = operationConfig;
    const economyRef = getEconomyDocumentRef(db, uid);
    const partyRef = getPartyDocumentRef(db, uid);
    const operationRef = economyRef.collection("operations").doc(type + ":" + operationId);
    return db.runTransaction(async (transaction) => {
        const [economyDoc, partyDoc, operation] = await Promise.all([
            transaction.get(economyRef), transaction.get(partyRef), transaction.get(operationRef)
        ]);
        if (!economyDoc.exists || !partyDoc.exists) {
            throw createEconomyError("Party and Economy must be initialized.", notReadyCode, 409);
        }
        const economy = validateMutationState(economyDoc.data());
        const party = toPartySnapshot(partyDoc.data());
        if (operation.exists) {
            const prior = operation.data();
            if (prior.fingerprint !== fingerprint) {
                throw createEconomyError(conflictMessage, conflictCode, 409);
            }
            return { economy, party, receipt: prior.receipt, alreadyProcessed: true };
        }
        if (party.migration.status !== "completed") {
            throw createEconomyError("Party migration must complete first.", notReadyCode, 409);
        }
        if (party.revision !== expectedRevision) {
            throw Object.assign(createEconomyError("Party revision changed.", "REVISION_CONFLICT", 409), { snapshot: party });
        }
        const quantity = economy.items[itemId] || 0;
        if (quantity < 1) throw createEconomyError("Item quantity is insufficient.", "ITEM_NOT_OWNED", 409);
        // Kiểm tra sau biên nhận để retry thành công kể cả khi Admin vừa đổi cấu hình.
        if(payload.growthRevision!==undefined){
            const version=(await transaction.get(db.doc("settingsSystem/battleCatalog"))).get("revision")??0;
            if(version!==payload.growthRevision||version!==require("./battleCatalogService").current().revision)
                throw createEconomyError("Luật tăng trưởng đã đổi. Hãy tải lại game.","CATALOG_CHANGED",409);
        }
        if((await transaction.get(partyRef.parent.doc('activeBattle'))).exists)
            throw createEconomyError("Hãy rời sân luyện hoặc bí cảnh.","BATTLE_ACTIVE",409);
        const { pokemon, details } = await apply(party);
        if(type==="evolve-with-stone")transaction.set(require('./pokedexService').getPokedexDocumentRef(db,uid),{
            schemaVersion:1,entries:{[details.speciesId]:{seen:true,caught:true}},updatedAt:FieldValue.serverTimestamp()
        },{merge:true});
        const revision = party.revision + 1;
        const receipt = { itemId, instanceId, ...details, revision };
        const items = { ...economy.items };
        const consumed=details.consumed??1;
        if(quantity<consumed)throw createEconomyError("Không đủ vật phẩm.","ITEM_NOT_OWNED",409);
        if(quantity===consumed)delete items[itemId];
        else items[itemId]=quantity-consumed;
        transaction.update(economyRef, { items, updatedAt: FieldValue.serverTimestamp() });
        transaction.update(partyRef, { pokemon, revision, pendingMoves:party.pendingMoves||[], updatedAt: FieldValue.serverTimestamp() });
        // Tiến hóa bằng đá đi qua luồng dùng vật phẩm nhưng chỉ tính vào mục tiêu tiến hóa.
        require("./questService").record(transaction,db,uid,type==="evolve-with-stone"?"evolve":"use");
        transaction.create(operationRef, {
            type, fingerprint, receipt, createdAt: FieldValue.serverTimestamp()
        });
        return { economy: { ...economy, items, updatedAt: null },
            party: { ...party, pokemon, revision, updatedAt: null }, receipt, alreadyProcessed: false };
    });
}

module.exports = {
    validateMutationState,
    MAX_ECONOMY_ITEM_QUANTITY,
    restorePartyPp,
    useRareCandy,
    useExpCandy,
    evolveWithStone,
    normalizeRewardCode,
    validateCodeReward,
    redeemRewardCode,
    ECONOMY_SCHEMA_VERSION,
    EQUIPMENT_SLOTS,
    createInitialEconomyData,
    getEconomyDocumentRef,
    getEconomySnapshot,
    toPublicSnapshot,
    MAX_MIGRATION_ITEM_TYPES,
    itemLimit, overflow,
    validateLegacyInventoryPayload,
    migrateLegacyInventory,
    useInventoryItem,
    equipInventoryItem,
    unequipInventoryItem,
    buyShopItem,
    sellShopItem,
    calculateBattleReward,
    awardBattleReward,
    resolveCaptureBall
};
