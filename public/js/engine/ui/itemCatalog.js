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
        [CATEGORIES.POKEBALL]: "Bóng bắt Pokémon",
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
            name: "Thuốc hồi máu",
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
            name: "Thuốc hồi máu tăng cường",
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
            name: "Thuốc giải độc",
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
            name: "Bóng Poké",
            category: CATEGORIES.POKEBALL,
            icon: "🔴",
            sprite: "/res/items/ball/poke.png",
            description: "Thiết bị hình cầu cơ bản để thu phục Pokémon hoang dã.",
            shop: { buyable: true, buyPrice: 150, sellable: true, sellPrice: 75 },
            isUsable: false, // Battle system not implemented yet, so unusable in field
            unusableReason: "Chỉ có thể sử dụng khi tham gia trận đấu.",
            isEquipment: false
        },
        "great_ball": {
            id: "great_ball",
            name: "Bóng cao cấp",
            category: CATEGORIES.POKEBALL,
            icon: "🔵",
            sprite: "/res/items/ball/great.png",
            description: "Bóng bắt Pokémon dùng trong trận đấu.",
            shop: { buyable: true, buyPrice: 200, sellable: true, sellPrice: 100 },
            isUsable: false,
            unusableReason: "Chỉ có thể sử dụng khi tham gia trận đấu.",
            isEquipment: false
        },
        "ultra_ball": {
            id: "ultra_ball",
            name: "Bóng siêu cấp",
            category: CATEGORIES.POKEBALL,
            icon: "🟡",
            sprite: "/res/items/ball/ultra.png",
            description: "Bóng bắt Pokémon dùng trong trận đấu.",
            shop: { buyable: true, buyPrice: 300, sellable: true, sellPrice: 150 },
            isUsable: false,
            unusableReason: "Chỉ có thể sử dụng khi tham gia trận đấu.",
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
            name: "Giày chạy bộ",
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
            name: "Trứng may mắn",
            category: CATEGORIES.OTHER,
            icon: "🥚",
            sprite: "/res/items/hold-item/lucky-egg.png",
            description: "Trang bị trước khi vào trận để tăng 5% tổng EXP Pokémon nhận khi thắng, trước khi chia cho các Pokémon đủ điều kiện.",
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
            name: "Bình xua Pokémon",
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
            name: "Thuốc hồi đầy máu",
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
            name: "Thuốc chữa tê liệt",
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
            name: "Thuốc đánh thức",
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
            name: "Thuốc chữa bỏng",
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
            name: "Thuốc rã đông",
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
            name: "Thuốc giải trạng thái",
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
            name: "Thuốc hồi sinh",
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
            name: "Thuốc hồi sinh toàn phần",
            category: CATEGORIES.RECOVERY,
            icon: "🌟",
            sprite: "/res/items/medicine/max-revive.png",
            description: "Dược liệu thần kỳ hồi sinh Pokémon bị ngất và phục hồi toàn bộ HP.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason: "Chức năng hồi sinh Pokémon ngất đang được phát triển.",
            isEquipment: false
        },
        "dungeon_ticket": {
            id:"dungeon_ticket", name:"Vé Bí Cảnh", category:CATEGORIES.OTHER, icon:"🎟",
            description:"Dùng khi đã hết lượt bí cảnh miễn phí trong ngày. Vé không hết hạn.",
            shop:{buyable:true,buyPrice:3000,sellable:false,sellPrice:null},
            isUsable:false, isEquipment:false, unusableReason:"Vé được dùng khi xác nhận vào bí cảnh."
        },
        // Nâng cấp ngay tại mã cũ để kho, thư và mã quà giữ nguyên số lượng 1:1.
        "ether": {
            id: "ether",
            name: "Max Ether",
            category: CATEGORIES.RECOVERY,
            icon: "🧪",
            sprite: "/res/items/medicine/ether.png",
            description: "Làm mới một chiêu đang hồi trong bí cảnh.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason:"Chỉ dùng trong bí cảnh.",
            effect: { type: "RESET_COOLDOWN", target: "move" },
            isEquipment: false
        },
        "elixir": {
            id: "elixir",
            name: "Max Elixir",
            category: CATEGORIES.RECOVERY,
            icon: "⚗️",
            sprite: "/res/items/medicine/elixir.png",
            description: "Làm mới toàn bộ chiêu của một Pokémon trong bí cảnh.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: false,
            unusableReason:"Chỉ dùng trong bí cảnh.",
            effect: { type: "RESET_COOLDOWN", target: "pokemon" },
            isEquipment: false
        },

        // --- 6. OTHER ITEMS & EVOLUTION STONES (BỔ SUNG) ---
        "escape_rope": {
            id: "escape_rope",
            name: "Dây thoát hiểm",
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
            name: "Kẹo hiếm",
            category: CATEGORIES.OTHER,
            icon: "🍬",
            sprite: "/res/items/other-item/rare-candy.png",
            description: "Tăng 1 cấp, chỉ dùng đến Lv.20. Sau đó hãy dùng Kẹo EXP.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: true,
            effect: { type: "RARE_CANDY" },
            isEquipment: false
        },
        "exp_candy": {
            id: "exp_candy",
            name: "Kẹo EXP",
            category: CATEGORIES.OTHER,
            icon: "🍭",
            description: "Cộng 200 EXP cho một Pokémon trong đội hình khi dùng ngoài trận.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: true,
            effect: { type: "EXP_CANDY", amount: 200 },
            isEquipment: false
        },
        "evolution_stone": {
            id:"evolution_stone",name:"Đá Tiến Hóa",category:CATEGORIES.OTHER,icon:"💎",
            sprite:"/res/items/other-item/moon-stone.png",
            description:"Dùng 1 viên ở cấp 30, 2 viên ở cấp 60 cho các nhánh tiến hóa thường.",
            shop:{buyable:true,buyPrice:600,sellable:false,sellPrice:null},
            isUsable:true,effect:{type:"EVOLUTION_STONE"},isEquipment:false
        },
        "fire_stone": {
            id: "fire_stone",
            name: "Đá Lửa",
            category: CATEGORIES.OTHER,
            icon: "🔥",
            sprite: "/res/items/other-item/fire-stone.png",
            description: "Dùng ngoài trận để tiến hóa Vulpix, Growlithe hoặc Eevee.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: true,
            effect: { type: "EVOLUTION_STONE" },
            isEquipment: false
        },
        "water_stone": {
            id: "water_stone",
            name: "Đá Nước",
            category: CATEGORIES.OTHER,
            icon: "💧",
            sprite: "/res/items/other-item/water-stone.png",
            description: "Dùng ngoài trận để tiến hóa Poliwhirl, Shellder, Staryu hoặc Eevee.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: true,
            effect: { type: "EVOLUTION_STONE" },
            isEquipment: false
        },
        "thunder_stone": {
            id: "thunder_stone",
            name: "Đá Sấm",
            category: CATEGORIES.OTHER,
            icon: "⚡",
            sprite: "/res/items/other-item/thunder-stone.png",
            description: "Dùng ngoài trận để tiến hóa Pikachu hoặc Eevee.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: true,
            effect: { type: "EVOLUTION_STONE" },
            isEquipment: false
        },
        "leaf_stone": {
            id: "leaf_stone",
            name: "Đá Lá",
            category: CATEGORIES.OTHER,
            icon: "🍃",
            sprite: "/res/items/other-item/leaf-stone.png",
            description: "Dùng ngoài trận để tiến hóa Gloom, Weepinbell hoặc Exeggcute.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: true,
            effect: { type: "EVOLUTION_STONE" },
            isEquipment: false
        },
        "moon_stone": {
            id: "moon_stone",
            name: "Đá Mặt Trăng",
            category: CATEGORIES.OTHER,
            icon: "🌙",
            sprite: "/res/items/other-item/moon-stone.png",
            description: "Dùng ngoài trận để tiến hóa Nidorina, Nidorino, Clefairy hoặc Jigglypuff.",
            shop: { buyable: false, buyPrice: null, sellable: false, sellPrice: null },
            isUsable: true,
            effect: { type: "EVOLUTION_STONE" },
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
        CAPTURE_BALL_IDS: Object.freeze(["poke_ball", "great_ball", "ultra_ball"]),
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
