/**
 * Shop UI for catalog-backed item purchases.
 * All prices and transaction results come from the Economy API contract.
 */
(function (global) {
    "use strict";

    const Catalog = (typeof require !== "undefined")
        ? require("./itemCatalog")
        : (global.PokeItemCatalog || {});

    const ShopUI = function (modalManager, inventoryService) {
        this.modalManager = modalManager;
        this.inventoryService = inventoryService;
        this.currentTab = "buy";
        this.init();
    };

    ShopUI.prototype.init = function () {
        this.modalManager.registerModal("shop", {
            render: (onClose) => this.render(onClose)
        });

        if (this.inventoryService && typeof this.inventoryService.onChange === "function") {
            this.inventoryService.onChange(() => {
                if (this.modalManager && this.modalManager.activeModal === "shop") {
                    this.modalManager.showModalContent("shop");
                }
            });
        }
    };

    ShopUI.prototype.getBuyableItems = function () {
        return Object.values(Catalog.ITEMS || {}).filter((item) => item && item.shop && item.shop.buyable === true);
    };

    ShopUI.prototype.getSellableItems = function () {
        if (!this.inventoryService || typeof this.inventoryService.getItems !== "function") return [];
        const ownedItems = this.inventoryService.getItems();
        return ownedItems.filter((item) => {
            return item && item.shop && item.shop.sellable === true &&
                Number.isSafeInteger(item.shop.sellPrice) && item.shop.sellPrice > 0 &&
                Number.isSafeInteger(item.quantity) && item.quantity > 0;
        });
    };

    ShopUI.prototype.createText = function (tag, className, text) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        element.textContent = text == null ? "" : String(text);
        return element;
    };

    ShopUI.prototype.getPurchaseFailureMessage = function (result) {
        if (result && result.code === "INSUFFICIENT_FUNDS") return "Không đủ vàng để mua vật phẩm này.";
        return result && result.message ? result.message : "Không thể mua vật phẩm.";
    };

    ShopUI.prototype.getSaleFailureMessage = function (result) {
        if (result && result.code === "ITEM_EQUIPPED") return "Không thể bán trang bị đang sử dụng. Vui lòng tháo trước.";
        if (result && result.code === "INSUFFICIENT_ITEM_QUANTITY") return "Không đủ số lượng vật phẩm để bán.";
        return result && result.message ? result.message : "Không thể bán vật phẩm.";
    };

    ShopUI.prototype.render = function (onClose) {
        const container = document.createElement("div");
        container.className = "rpg-modal-container rpg-shop-modal";
        container.id = "rpg-shop-modal";

        const style = document.createElement("style");
        style.textContent = `
            #rpg-shop-modal { color: #eee; background: #111; width: 90%; max-width: 560px; max-height: 85vh; font: 12px monospace; box-sizing: border-box; }
            #rpg-shop-modal .rpg-shop-header { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 9px 12px; color: #f6b93b; background: #222; border-bottom: 1px solid #333; }
            #rpg-shop-modal .rpg-shop-tabs { display: flex; border-bottom: 1px solid #333; background: #1a1a1a; }
            #rpg-shop-modal .rpg-shop-tab { flex: 1; padding: 8px 12px; background: transparent; border: 0; border-bottom: 2px solid transparent; color: #888; font: inherit; font-weight: bold; cursor: pointer; text-align: center; }
            #rpg-shop-modal .rpg-shop-tab:hover { color: #ccc; }
            #rpg-shop-modal .rpg-shop-tab.active { color: #f6b93b; border-bottom-color: #f6b93b; background: rgba(246, 185, 59, 0.08); }
            #rpg-shop-modal .rpg-shop-balance { padding: 8px 12px; color: #38d9a9; border-bottom: 1px solid #333; }
            #rpg-shop-modal .rpg-shop-list { display: grid; gap: 7px; padding: 10px; max-height: calc(85vh - 130px); overflow-y: auto; }
            #rpg-shop-modal .rpg-shop-entry { display: flex; align-items: center; gap: 9px; padding: 8px; background: #242424; border: 1px solid #3a3a3a; border-radius: 4px; }
            #rpg-shop-modal .rpg-shop-icon { width: 32px; height: 32px; object-fit: contain; image-rendering: pixelated; }
            #rpg-shop-modal .rpg-shop-icon-fallback { width: 32px; text-align: center; font-size: 22px; }
            #rpg-shop-modal .rpg-shop-info { flex: 1; min-width: 0; }
            #rpg-shop-modal .rpg-shop-name { color: #fff; font-weight: bold; }
            #rpg-shop-modal .rpg-shop-detail { margin-top: 3px; color: #94a3b8; }
            #rpg-shop-modal .rpg-shop-buy { padding: 6px 9px; color: #111; background: #f6b93b; border: 0; border-radius: 3px; cursor: pointer; font: inherit; font-weight: bold; }
            #rpg-shop-modal .rpg-shop-buy:disabled { opacity: .55; cursor: wait; }
            #rpg-shop-modal .rpg-shop-sell { padding: 6px 9px; color: #111; background: #2ed573; border: 0; border-radius: 3px; cursor: pointer; font: inherit; font-weight: bold; }
            #rpg-shop-modal .rpg-shop-sell:disabled { opacity: .55; cursor: not-allowed; }
            #rpg-shop-modal .rpg-shop-close { padding: 4px 8px; color: #fff; background: #3a3a3a; border: 1px solid #666; border-radius: 3px; cursor: pointer; font: inherit; }
            #rpg-shop-modal .rpg-empty-state { padding: 24px 12px; text-align: center; color: #888; font-style: italic; }
        `;
        container.appendChild(style);

        const header = document.createElement("div");
        header.className = "rpg-shop-header";
        header.appendChild(this.createText("strong", "", "🛒 Cửa hàng Pokémon (Poké Mart)"));
        const closeButton = this.createText("button", "rpg-shop-close", "✕");
        closeButton.type = "button";
        closeButton.title = "Đóng";
        closeButton.addEventListener("click", onClose);
        header.appendChild(closeButton);
        container.appendChild(header);

        // Tab selection bar
        const tabsBar = document.createElement("div");
        tabsBar.className = "rpg-shop-tabs";

        const buyTabBtn = this.createText("button", `rpg-shop-tab ${this.currentTab === "buy" ? "active" : ""}`, "🛒 Mua Vật Phẩm");
        buyTabBtn.type = "button";
        buyTabBtn.addEventListener("click", () => {
            if (this.currentTab !== "buy") {
                this.currentTab = "buy";
                this.modalManager.showModalContent("shop");
            }
        });
        tabsBar.appendChild(buyTabBtn);

        const sellTabBtn = this.createText("button", `rpg-shop-tab ${this.currentTab === "sell" ? "active" : ""}`, "💰 Bán Vật Phẩm");
        sellTabBtn.type = "button";
        sellTabBtn.addEventListener("click", () => {
            if (this.currentTab !== "sell") {
                this.currentTab = "sell";
                this.modalManager.showModalContent("shop");
            }
        });
        tabsBar.appendChild(sellTabBtn);
        container.appendChild(tabsBar);

        const balance = this.inventoryService && Number.isSafeInteger(this.inventoryService.balance)
            ? this.inventoryService.balance : 0;
        container.appendChild(this.createText("div", "rpg-shop-balance", "Số vàng hiện có: ₽ " + balance.toLocaleString("vi-VN")));

        const list = document.createElement("div");
        list.className = "rpg-shop-list";

        if (this.currentTab === "buy") {
            const buyableItems = this.getBuyableItems();
            buyableItems.forEach((item) => {
                const entry = document.createElement("div");
                entry.className = "rpg-shop-entry";
                if (item.sprite) {
                    const icon = document.createElement("img");
                    icon.className = "rpg-shop-icon";
                    icon.src = item.sprite;
                    icon.alt = item.name || item.id;
                    icon.addEventListener("error", () => {
                        icon.replaceWith(this.createText("span", "rpg-shop-icon-fallback", item.icon || "📦"));
                    }, { once: true });
                    entry.appendChild(icon);
                } else {
                    entry.appendChild(this.createText("span", "rpg-shop-icon-fallback", item.icon || "📦"));
                }

                const info = document.createElement("div");
                info.className = "rpg-shop-info";
                info.appendChild(this.createText("div", "rpg-shop-name", item.name || item.id));
                const quantity = this.inventoryService && typeof this.inventoryService.getItemQuantity === "function"
                    ? this.inventoryService.getItemQuantity(item.id) : 0;
                info.appendChild(this.createText("div", "rpg-shop-detail", `Giá: ₽ ${item.shop.buyPrice} · Đang có: ${quantity}`));
                entry.appendChild(info);

                const buyButton = this.createText("button", "rpg-shop-buy", "Mua");
                buyButton.type = "button";
                buyButton.addEventListener("click", async () => {
                    buyButton.disabled = true;
                    buyButton.textContent = "Đang mua…";
                    const result = this.inventoryService && typeof this.inventoryService.buyItem === "function"
                        ? await this.inventoryService.buyItem(item.id)
                        : { success: false, message: "Economy service chưa sẵn sàng." };
                    if (result.success) {
                        this.modalManager.showToast(result.alreadyProcessed ? "Giao dịch mua đã được xác nhận." : `Đã mua ${item.name}.`, 2400);
                        this.modalManager.showModalContent("shop");
                    } else {
                        this.modalManager.showToast(this.getPurchaseFailureMessage(result), 3000);
                        buyButton.disabled = false;
                        buyButton.textContent = "Mua";
                    }
                });
                entry.appendChild(buyButton);
                list.appendChild(entry);
            });

            if (!buyableItems.length) {
                list.appendChild(this.createText("div", "rpg-empty-state", "Hiện không có vật phẩm nào để mua."));
            }
        } else {
            // Sell tab
            const sellableItems = this.getSellableItems();
            sellableItems.forEach((item) => {
                const entry = document.createElement("div");
                entry.className = "rpg-shop-entry";
                if (item.sprite) {
                    const icon = document.createElement("img");
                    icon.className = "rpg-shop-icon";
                    icon.src = item.sprite;
                    icon.alt = item.name || item.id;
                    icon.addEventListener("error", () => {
                        icon.replaceWith(this.createText("span", "rpg-shop-icon-fallback", item.icon || "📦"));
                    }, { once: true });
                    entry.appendChild(icon);
                } else {
                    entry.appendChild(this.createText("span", "rpg-shop-icon-fallback", item.icon || "📦"));
                }

                const isEquipped = item.isEquipped === true ||
                    (this.inventoryService && typeof this.inventoryService.isEquipped === "function" && this.inventoryService.isEquipped(item.id));
                const cannotSellEquipped = isEquipped && item.quantity <= 1;

                const info = document.createElement("div");
                info.className = "rpg-shop-info";
                const nameText = item.name + (isEquipped ? " (Đang trang bị)" : "");
                info.appendChild(this.createText("div", "rpg-shop-name", nameText));
                info.appendChild(this.createText("div", "rpg-shop-detail", `Giá thu mua: ₽ ${item.shop.sellPrice} · Đang có: ${item.quantity}`));
                entry.appendChild(info);

                const sellButton = this.createText("button", "rpg-shop-sell", "Bán");
                sellButton.type = "button";
                if (cannotSellEquipped) {
                    sellButton.disabled = true;
                    sellButton.title = "Vật phẩm đang trang bị, cần tháo trước khi bán.";
                } else {
                    sellButton.addEventListener("click", async () => {
                        sellButton.disabled = true;
                        sellButton.textContent = "Đang bán…";
                        const result = this.inventoryService && typeof this.inventoryService.sellItem === "function"
                            ? await this.inventoryService.sellItem(item.id)
                            : { success: false, message: "Economy service chưa sẵn sàng." };
                        if (result.success) {
                            this.modalManager.showToast(result.alreadyProcessed ? "Giao dịch bán đã được xác nhận." : `Đã bán ${item.name} nhận được ₽ ${item.shop.sellPrice}.`, 2400);
                            this.modalManager.showModalContent("shop");
                        } else {
                            this.modalManager.showToast(this.getSaleFailureMessage(result), 3000);
                            sellButton.disabled = false;
                            sellButton.textContent = "Bán";
                        }
                    });
                }
                entry.appendChild(sellButton);
                list.appendChild(entry);
            });

            if (!sellableItems.length) {
                list.appendChild(this.createText("div", "rpg-empty-state", "Không có vật phẩm nào trong túi đồ có thể bán."));
            }
        }

        container.appendChild(list);
        return container;
    };

    if (typeof module !== "undefined" && module.exports) module.exports = ShopUI;
    else global.PokeShopUI = ShopUI;
})(typeof window !== "undefined" ? window : global);
