/**
 * Item Catalog & Metadata Dictionary for Poké-Engine
 * Defines static item specifications, categories, equipment slot tags, and usability rules.
 */
(function (global) {
    "use strict";

    const CATEGORIES = {
        RECOVERY: "recovery",
        POKEBALL: "pokeball",
        KEY_ITEM: "key_item",
        OTHER: "other"
    };

    const CATEGORY_NAMES = {
        [CATEGORIES.RECOVERY]: "Hồi phục",
        [CATEGORIES.POKEBALL]: "Poké Ball",
        [CATEGORIES.KEY_ITEM]: "Vật phẩm chính",
        [CATEGORIES.OTHER]: "Khác"
    };

    const EQUIPMENT_SLOTS = {
        ARMOR: "armor",
        SHOES: "shoes",
        ACCESSORY: "accessory",
        HELD_ITEM: "held_item"
    };

    const EQUIPMENT_SLOT_NAMES = {
        [EQUIPMENT_SLOTS.ARMOR]: "Áo giáp / Trang phục",
        [EQUIPMENT_SLOTS.SHOES]: "Giày thám hiểm",
        [EQUIPMENT_SLOTS.ACCESSORY]: "Phụ kiện",
        [EQUIPMENT_SLOTS.HELD_ITEM]: "Vật phẩm giữ"
    };

    /**
     * Item Definitions Catalog
     */
    const ITEMS = {
        // --- 1. RECOVERY ITEMS ---
        "potion_standard": {
            id: "potion_standard",
            name: "Potion",
            category: CATEGORIES.RECOVERY,
            icon: "🧪",
            sprite: "/res/items/medicine/potion.png",
            description: "Dược phẩm dạng xịt phục hồi 20 HP cho nhân vật hoặc Pokémon.",
            shop: { buyable: true, buyPrice: 300, sellable: true, sellPrice: 150 },
            isUsable: true,
            isEquipment: false,
            effect: {
                type: "HEAL_HP",
                amount: 20,
                description: "Hồi 20 HP"
            }
        },
        "super_potion": {
            id: "super_potion",
            name: "Super Potion",
            category: CATEGORIES.RECOVERY,
            icon: "💊",
            sprite: "/res/items/medicine/super-potion.png",
            description: "Thuốc hồi phục nồng độ cao phục hồi 50 HP.",
            shop: { buyable: true, buyPrice: 300, sellable: true, sellPrice: 150 },
            isUsable: true,
            isEquipment: false,
            effect: {
                type: "HEAL_HP",
                amount: 50,
                description: "Hồi 50 HP"
            }
        },
        "antidote": {
            id: "antidote",
            name: "Antidote",
            category: CATEGORIES.RECOVERY,
            icon: "💉",
            sprite: "/res/items/medicine/antidote.png",
            description: "Thuốc giải độc đặc hiệu. Có thể giải trừ trạng thái nhiễm độc.",
            shop: { buyable: true, buyPrice: 300, sellable: true, sellPrice: 150 },
            isUsable: true,
            isEquipment: false,
            effect: {
                type: "CURE_STATUS",
                status: "POISON",
                description: "Giải độc"
            }
        },

        // --- 2. POKÉ BALLS ---
        "poke_ball": {
            id: "poke_ball",
            name: "Poké Ball",
            category: CATEGORIES.POKEBALL,
            icon: "🔴",
            sprite: "/res/items/ball/poke.png",
            description: "Thiết bị hình cầu cơ bản để thu phục Pokémon hoang dã.",
            shop: { buyable: true, buyPrice: 300, sellable: true, sellPrice: 150 },
            isUsable: false, // Battle system not implemented yet, so unusable in field
            unusableReason: "Chỉ có thể sử dụng khi tham gia trận đấu (Battle Scene).",
            isEquipment: false
        },
        "great_ball": {
            id: "great_ball",
            name: "Great Ball",
            category: CATEGORIES.POKEBALL,
            icon: "🔵",
            sprite: "/res/items/ball/great.png",
            description: "Bóng bắt bóng chất lượng cao với tỷ lệ bắt tốt hơn Poké Ball.",
            shop: { buyable: true, buyPrice: 300, sellable: true, sellPrice: 150 },
            isUsable: false,
            unusableReason: "Chỉ có thể sử dụng khi tham gia trận đấu (Battle Scene).",
            isEquipment: false
        },
        "ultra_ball": {
            id: "ultra_ball",
            name: "Ultra Ball",
            category: CATEGORIES.POKEBALL,
            icon: "🟡",
            sprite: "/res/items/ball/ultra.png",
            description: "Bóng bắt siêu cấp với tỷ lệ bắt cực kỳ ổn định.",
            shop: { buyable: true, buyPrice: 300, sellable: true, sellPrice: 150 },
            isUsable: false,
            unusableReason: "Chỉ có thể sử dụng khi tham gia trận đấu (Battle Scene).",
            isEquipment: false
        },

        // --- 3. KEY ITEMS ---
        "town_map": {
            id: "town_map",
            name: "Bản đồ vùng",
            category: CATEGORIES.KEY_ITEM,
            icon: "🗺️",
            sprite: "/res/items/key-item/town-map.png",
            description: "Bản đồ du hành vùng đất, ghi nhận tất cả làng mạc và tuyến đường.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: true,
            isEquipment: false,
            effect: {
                type: "OPEN_MAP",
                description: "Xem bản đồ"
            }
        },
        "pokedex_prototype": {
            id: "pokedex_prototype",
            name: "Pokédex (Bản thử nghiệm)",
            category: CATEGORIES.KEY_ITEM,
            icon: "📟",
            description: "Bách khoa toàn thư bỏ túi ghi chép thông tin các loài Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Hệ thống cơ sở dữ liệu Pokémon chưa sẵn sàng.",
            isEquipment: false
        },
        "running_shoes": {
            id: "running_shoes",
            name: "Giày chạy bộ (Running Shoes)",
            category: CATEGORIES.KEY_ITEM,
            icon: "👟",
            description: "Đôi giày thể thao đặc biệt giúp người chơi di chuyển linh hoạt trên mọi nẻo đường.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            isEquipment: true,
            equipmentSlot: EQUIPMENT_SLOTS.SHOES,
            stats: {
                speed: 10,
                defense: 2
            }
        },

        // --- 4. OTHER ITEMS & EQUIPMENT ---
        "leather_jacket": {
            id: "leather_jacket",
            name: "Áo khoác thám hiểm",
            category: CATEGORIES.OTHER,
            icon: "🧥",
            description: "Áo khoác da bền chắc giúp chống đỡ sương gió và va quẹt trong rừng thẳm.",
            shop: { buyable: true, buyPrice: 300, sellable: true, sellPrice: 150 },
            isUsable: false,
            isEquipment: true,
            equipmentSlot: EQUIPMENT_SLOTS.ARMOR,
            stats: {
                defense: 15,
                maxHp: 20
            }
        },
        "lucky_egg": {
            id: "lucky_egg",
            name: "Lucky Egg",
            category: CATEGORIES.OTHER,
            icon: "🥚",
            sprite: "/res/items/hold-item/lucky-egg.png",
            description: "Trứng may mắn mang lại cảm giác bình an cho người nắm giữ.",
            shop: { buyable: true, buyPrice: 300, sellable: true, sellPrice: 150 },
            isUsable: false,
            isEquipment: true,
            equipmentSlot: EQUIPMENT_SLOTS.HELD_ITEM,
            stats: {
                luck: 10,
                expBonus: 5
            }
        },
        "silver_pendant": {
            id: "silver_pendant",
            name: "Mặt dây chuyền bạc",
            category: CATEGORIES.OTHER,
            icon: "📿",
            description: "Mặt dây chuyền tinh xảo bằng bạc sáng, tỏa ra từ trường nhẹ.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            isEquipment: true,
            equipmentSlot: EQUIPMENT_SLOTS.ACCESSORY,
            stats: {
                defense: 5,
                luck: 5
            }
        },
        "repel": {
            id: "repel",
            name: "Repel",
            category: CATEGORIES.OTHER,
            icon: "🧴",
            sprite: "/res/items/other-item/repel.png",
            description: "Bình xịt tạo mùi xua đuổi quái vật hoang dã trong 100 bước chân.",
            shop: { buyable: true, buyPrice: 300, sellable: true, sellPrice: 150 },
            isUsable: true,
            isEquipment: false,
            effect: {
                type: "REPEL",
                steps: 100,
                description: "Xua đuổi quái trong 100 bước"
            }
        },

        // --- 5. RECOVERY ITEMS (BỔ SUNG) ---
        "max_potion": {
            id: "max_potion",
            name: "Max Potion",
            category: CATEGORIES.RECOVERY,
            icon: "🧪",
            sprite: "/res/items/medicine/max-potion.png",
            description: "Dược phẩm hồi phục cao cấp nhất, hồi phục toàn bộ HP cho Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: true,
            isEquipment: false,
            effect: {
                type: "HEAL_HP",
                amount: 9999,
                description: "Hồi toàn bộ HP"
            }
        },
        "paralyze_heal": {
            id: "paralyze_heal",
            name: "Paralyze Heal",
            category: CATEGORIES.RECOVERY,
            icon: "⚡",
            sprite: "/res/items/medicine/paralyze-heal.png",
            description: "Thuốc đặc trị giải trừ trạng thái tê liệt cho Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Chức năng giải trừ tê liệt đang chờ hệ thống trạng thái Pokémon hoàn thiện.",
            isEquipment: false,
            effect: {
                type: "CURE_STATUS",
                status: "PARALYSIS",
                description: "Giải trừ tê liệt"
            }
        },
        "awakening": {
            id: "awakening",
            name: "Awakening",
            category: CATEGORIES.RECOVERY,
            icon: "🔔",
            sprite: "/res/items/medicine/awakening.png",
            description: "Thuốc đánh thức Pokémon đang chìm trong giấc ngủ.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Chức năng đánh thức đang chờ hệ thống trạng thái Pokémon hoàn thiện.",
            isEquipment: false,
            effect: {
                type: "CURE_STATUS",
                status: "SLEEP",
                description: "Đánh thức Pokémon"
            }
        },
        "burn_heal": {
            id: "burn_heal",
            name: "Burn Heal",
            category: CATEGORIES.RECOVERY,
            icon: "🔥",
            sprite: "/res/items/medicine/burn-heal.png",
            description: "Thuốc mỡ làm dịu và chữa lành vết bỏng cho Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Chức năng chữa bỏng đang chờ hệ thống trạng thái Pokémon hoàn thiện.",
            isEquipment: false,
            effect: {
                type: "CURE_STATUS",
                status: "BURN",
                description: "Chữa bỏng"
            }
        },
        "ice_heal": {
            id: "ice_heal",
            name: "Ice Heal",
            category: CATEGORIES.RECOVERY,
            icon: "❄️",
            sprite: "/res/items/medicine/ice-heal.png",
            description: "Dung dịch làm ấm giúp rã đông Pokémon bị đóng băng.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Chức năng rã đông đang chờ hệ thống trạng thái Pokémon hoàn thiện.",
            isEquipment: false,
            effect: {
                type: "CURE_STATUS",
                status: "FREEZE",
                description: "Rã đông"
            }
        },
        "full_heal": {
            id: "full_heal",
            name: "Full Heal",
            category: CATEGORIES.RECOVERY,
            icon: "✨",
            sprite: "/res/items/medicine/full-heal.png",
            description: "Dược phẩm tổng hợp giải trừ mọi trạng thái bất thường cho Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Chức năng chữa toàn bộ trạng thái đang chờ hệ thống trạng thái hoàn thiện.",
            isEquipment: false,
            effect: {
                type: "CURE_STATUS",
                status: "ALL",
                description: "Chữa mọi trạng thái"
            }
        },
        "revive": {
            id: "revive",
            name: "Revive",
            category: CATEGORIES.RECOVERY,
            icon: "💎",
            sprite: "/res/items/medicine/revive.png",
            description: "Thuốc hồi sinh Pokémon bị ngất và phục hồi một nửa lượng HP tối đa.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Chức năng hồi sinh Pokémon ngất đang được phát triển.",
            isEquipment: false
        },
        "max_revive": {
            id: "max_revive",
            name: "Max Revive",
            category: CATEGORIES.RECOVERY,
            icon: "🌟",
            sprite: "/res/items/medicine/max-revive.png",
            description: "Dược liệu thần kỳ hồi sinh Pokémon bị ngất và phục hồi toàn bộ HP.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Chức năng hồi sinh Pokémon ngất đang được phát triển.",
            isEquipment: false
        },
        "ether": {
            id: "ether",
            name: "Ether",
            category: CATEGORIES.RECOVERY,
            icon: "🧪",
            sprite: "/res/items/medicine/ether.png",
            description: "Thuốc hồi phục 10 PP cho một kỹ năng của Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Hệ thống kỹ năng và điểm PP (Power Points) chưa ra mắt.",
            isEquipment: false
        },
        "elixir": {
            id: "elixir",
            name: "Elixir",
            category: CATEGORIES.RECOVERY,
            icon: "⚗️",
            sprite: "/res/items/medicine/elixir.png",
            description: "Thuốc hồi phục 10 PP cho toàn bộ kỹ năng của Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Hệ thống kỹ năng và điểm PP (Power Points) chưa ra mắt.",
            isEquipment: false
        },

        // --- 6. OTHER ITEMS & EVOLUTION STONES (BỔ SUNG) ---
        "escape_rope": {
            id: "escape_rope",
            name: "Escape Rope",
            category: CATEGORIES.OTHER,
            icon: "🪢",
            sprite: "/res/items/other-item/escape-rope.png",
            description: "Dây thừng dài và bền chắc, giúp lập tức thoát khỏi hang động hoặc hầm ngục.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Chỉ có thể sử dụng khi đang thám hiểm trong hang động hoặc hầm ngục.",
            isEquipment: false
        },
        "rare_candy": {
            id: "rare_candy",
            name: "Rare Candy",
            category: CATEGORIES.OTHER,
            icon: "🍬",
            sprite: "/res/items/other-item/rare-candy.png",
            description: "Viên kẹo kỳ diệu tràn đầy năng lượng giúp Pokémon tăng ngay 1 cấp độ.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Kẹo tăng cấp đang chờ cơ chế thăng cấp trực tiếp.",
            isEquipment: false
        },
        "fire_stone": {
            id: "fire_stone",
            name: "Fire Stone",
            category: CATEGORIES.OTHER,
            icon: "🔥",
            sprite: "/res/items/other-item/fire-stone.png",
            description: "Viên đá phát ra hơi ấm kỳ lạ, có thể kích hoạt sự tiến hóa của một số loài Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Hệ thống tiến hóa Pokémon bằng đá nguyên tố chưa sẵn sàng.",
            isEquipment: false
        },
        "water_stone": {
            id: "water_stone",
            name: "Water Stone",
            category: CATEGORIES.OTHER,
            icon: "💧",
            sprite: "/res/items/other-item/water-stone.png",
            description: "Viên đá trong vắt như làn nước xanh, có thể kích hoạt sự tiến hóa của một số loài Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Hệ thống tiến hóa Pokémon bằng đá nguyên tố chưa sẵn sàng.",
            isEquipment: false
        },
        "thunder_stone": {
            id: "thunder_stone",
            name: "Thunder Stone",
            category: CATEGORIES.OTHER,
            icon: "⚡",
            sprite: "/res/items/other-item/thunder-stone.png",
            description: "Viên đá mang hình tia sét đặc trưng, có thể kích hoạt sự tiến hóa của một số loài Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Hệ thống tiến hóa Pokémon bằng đá nguyên tố chưa sẵn sàng.",
            isEquipment: false
        },
        "leaf_stone": {
            id: "leaf_stone",
            name: "Leaf Stone",
            category: CATEGORIES.OTHER,
            icon: "🍃",
            sprite: "/res/items/other-item/leaf-stone.png",
            description: "Viên đá in hình chiếc lá cây cổ xưa, có thể kích hoạt sự tiến hóa của một số loài Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Hệ thống tiến hóa Pokémon bằng đá nguyên tố chưa sẵn sàng.",
            isEquipment: false
        },
        "moon_stone": {
            id: "moon_stone",
            name: "Moon Stone",
            category: CATEGORIES.OTHER,
            icon: "🌙",
            sprite: "/res/items/other-item/moon-stone.png",
            description: "Viên đá đen bóng như màn đêm huyền ảo, có thể kích hoạt sự tiến hóa của một số loài Pokémon.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Hệ thống tiến hóa Pokémon bằng đá nguyên tố chưa sẵn sàng.",
            isEquipment: false
        }
    };

    Object.entries(ITEMS).forEach(([itemId, item]) => {
        if (item.id === undefined) item.id = itemId;
        if (item.icon === undefined) item.icon = "📦";
        if (item.sprite === undefined) item.sprite = null;
        if (item.description === undefined) item.description = "";
        if (item.isUsable === undefined) item.isUsable = false;
        if (item.unusableReason === undefined) item.unusableReason = null;
        if (item.isEquipment === undefined) item.isEquipment = false;
        if (item.equipmentSlot === undefined) item.equipmentSlot = null;
        if (item.stats === undefined) item.stats = null;
        if (item.effect === undefined) item.effect = null;
        if (item.shop === undefined) item.shop = { buyable: false, buyPrice: null, sellable: false, sellPrice: null };
    });

    const ItemCatalog = {
        CATEGORIES,
        CATEGORY_NAMES,
        EQUIPMENT_SLOTS,
        EQUIPMENT_SLOT_NAMES,
        ITEMS,

        getItem: function (id) {
            return ITEMS[id] || null;
        },

        getItemsByCategory: function (category) {
            return Object.values(ITEMS).filter(item => item.category === category);
        },

        getEquipmentBySlot: function (slot) {
            return Object.values(ITEMS).filter(item => item.isEquipment && item.equipmentSlot === slot);
        },

        applyServerMetadata: function (remoteItems) {
            if (!Array.isArray(remoteItems) || remoteItems.length !== Object.keys(ITEMS).length) return false;
            const normalized = Object.create(null);
            for (const remote of remoteItems) {
                if (!remote || typeof remote.id !== "string" || !ITEMS[remote.id] || normalized[remote.id] ||
                    typeof remote.name !== "string" || !remote.name.trim() || remote.name.trim().length > 80 ||
                    typeof remote.description !== "string" || remote.description.length > 500 ||
                    !remote.shop || typeof remote.shop !== "object" || Array.isArray(remote.shop)) return false;

                const shop = remote.shop;
                if (typeof shop.buyable !== "boolean" || typeof shop.sellable !== "boolean" ||
                    (shop.buyable ? !Number.isSafeInteger(shop.buyPrice) || shop.buyPrice <= 0 : shop.buyPrice !== null) ||
                    (shop.sellable ? !Number.isSafeInteger(shop.sellPrice) || shop.sellPrice <= 0 : shop.sellPrice !== null)) return false;

                normalized[remote.id] = {
                    name: remote.name.trim(),
                    description: remote.description,
                    shop: {
                        buyable: shop.buyable,
                        buyPrice: shop.buyPrice,
                        sellable: shop.sellable,
                        sellPrice: shop.sellPrice
                    }
                };
            }
            if (Object.keys(normalized).length !== Object.keys(ITEMS).length) return false;
            Object.keys(normalized).forEach(function (itemId) {
                ITEMS[itemId].name = normalized[itemId].name;
                ITEMS[itemId].description = normalized[itemId].description;
                ITEMS[itemId].shop = normalized[itemId].shop;
            });
            return true;
        }
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = ItemCatalog;
    } else {
        global.PokeItemCatalog = ItemCatalog;
    }
})(typeof window !== "undefined" ? window : global);
