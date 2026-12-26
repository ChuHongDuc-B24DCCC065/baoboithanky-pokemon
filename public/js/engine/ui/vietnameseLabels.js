(function (global) {
    "use strict";

    const typeNames = new Map(Object.entries({
        NORMAL: "Thường", FIRE: "Lửa", WATER: "Nước", ELECTRIC: "Điện", GRASS: "Cỏ",
        ICE: "Băng", FIGHTING: "Giác đấu", POISON: "Độc", GROUND: "Đất", FLYING: "Bay",
        PSYCHIC: "Tâm linh", BUG: "Côn trùng", ROCK: "Đá", GHOST: "Ma", DRAGON: "Rồng",
        DARK: "Bóng tối", STEEL: "Thép", FAIRY: "Tiên"
    }));
    const errorMessages = new Map(Object.entries({
        UNAUTHORIZED: "Vui lòng đăng nhập lại.",
        AUTH_UNAVAILABLE: "Máy chủ xác thực đang bận. Hãy thử lại sau.",
        EXPECTED_UID_MISMATCH: "Tài khoản đã thay đổi. Hãy tải lại trò chơi.",
        INSUFFICIENT_FUNDS: "Bạn không đủ vàng.",
        ITEM_NOT_OWNED: "Bạn không có đủ vật phẩm này.",
        INSUFFICIENT_ITEM_QUANTITY: "Bạn không có đủ vật phẩm để bán.",
        ITEM_NOT_BUYABLE: "Cửa hàng không bán vật phẩm này.",
        ITEM_NOT_SELLABLE: "Cửa hàng không mua lại vật phẩm này.",
        ITEM_NOT_USABLE: "Vật phẩm này chưa dùng được trong màn hình hiện tại.",
        INVENTORY_LIMIT_EXCEEDED: "Túi đồ đã đạt giới hạn số lượng.",
        BALANCE_LIMIT_EXCEEDED: "Số dư vàng đã đạt giới hạn.",
        PARTY_FULL: "Đội hình đã đầy.",
        REVISION_CONFLICT: "Dữ liệu đội hình đã thay đổi. Hãy tải lại trò chơi.",
        CAPTURE_ALREADY_ACQUIRED: "Pokémon đã được thu phục trong lượt ném này.",
        CAPTURE_ALREADY_REFUNDED: "Bóng đã được hoàn lại cho lượt ném này."
    }));

    global.PokeVietnameseLabels = Object.freeze({
        typeName: (type) => typeNames.get(String(type).trim().toUpperCase()) || "Chưa rõ",
        itemCategory: (category) => ({
            recovery: "Hồi phục", pokeball: "Bóng bắt Pokémon", key_item: "Vật phẩm chính", other: "Khác"
        })[category] || "Chưa rõ",
        errorMessage: (code, message, fallback) => errorMessages.get(code) ||
            (typeof message === "string" && /[\u0300-\u036fđĐ]/.test(message.normalize("NFD")) ? message : fallback)
    });
})(typeof window !== "undefined" ? window : globalThis);
