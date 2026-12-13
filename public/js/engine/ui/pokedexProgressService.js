/**
 * Pokédex Progress Service for Poké-Engine
 * Local cache and server sync for Pokémon discovery progress (UNKNOWN, SEEN, CAUGHT).
 * 
 * STRICT ARCHITECTURE RULES:
 * - localStorage is the client cache; the server owns Firestore access.
 * - Zero mock data: fresh players start with all entries UNKNOWN.
 * - CAUGHT state strictly and automatically implies SEEN (caught === true => seen === true).
 */
(function (global) {
    "use strict";

    const STATUS = {
        UNKNOWN: "UNKNOWN",
        SEEN: "SEEN",
        CAUGHT: "CAUGHT"
    };

    const PokedexProgressService = function (userIdOrOptions) {
        let uid = "guest";
        if (typeof userIdOrOptions === "string") {
            uid = userIdOrOptions;
        } else if (userIdOrOptions && typeof userIdOrOptions.userId === "string") {
            uid = userIdOrOptions.userId;
        }
        this.userId = uid || "guest";
        this.storageKey = "poke_proto_" + this.userId + "_pokedex";
        this.pendingStorageKey = "poke_proto_" + this.userId + "_pokedex_pending";
        this._progressMap = {}; // key: "001" -> { seen: boolean, caught: boolean }
        this._pendingMap = {};

        this.loadFromStorage();
        this.loadPendingFromStorage();
    };

    PokedexProgressService.prototype.loadFromStorage = function () {
        if (typeof localStorage === "undefined") return;
        try {
            const raw = localStorage.getItem(this.storageKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === "object") {
                    this._progressMap = parsed;
                }
            }
        } catch (err) {
            console.warn("[PokedexProgressService] Failed to load progress from storage:", err);
        }
    };

    PokedexProgressService.prototype.saveToStorage = function () {
        if (typeof localStorage === "undefined") return;
        try {
            localStorage.setItem(this.storageKey, JSON.stringify(this._progressMap));
        } catch (err) {
            console.warn("[PokedexProgressService] Failed to save progress to storage:", err);
        }
    };

    PokedexProgressService.prototype.loadPendingFromStorage = function () {
        if (typeof localStorage === "undefined") return;
        try {
            const raw = localStorage.getItem(this.pendingStorageKey);
            const parsed = raw ? JSON.parse(raw) : null;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) this._pendingMap = parsed;
        } catch (err) {
            console.warn("[PokedexProgressService] Failed to load pending sync state:", err);
        }
    };

    PokedexProgressService.prototype.savePendingToStorage = function () {
        if (typeof localStorage === "undefined") return;
        try {
            if (Object.keys(this._pendingMap).length) {
                localStorage.setItem(this.pendingStorageKey, JSON.stringify(this._pendingMap));
            } else {
                localStorage.removeItem(this.pendingStorageKey);
            }
        } catch (err) {
            console.warn("[PokedexProgressService] Failed to save pending sync state:", err);
        }
    };

    /**
     * Normalizes dex ID to 3-digit string (e.g. 1 -> "001", "4" -> "004")
     */
    PokedexProgressService.prototype._normalizeId = function (dexId) {
        if (dexId == null) return "000";
        return String(dexId).padStart(3, "0");
    };

    PokedexProgressService.prototype._isValidId = function (id) {
        return typeof id === "string" && /^\d{3}$/.test(id) && Number(id) >= 1 && Number(id) <= 151;
    };

    PokedexProgressService.prototype._normalizeRecord = function (record) {
        if (!record || typeof record !== "object" || Array.isArray(record)) return null;
        if ((record.seen !== undefined && typeof record.seen !== "boolean") ||
            (record.caught !== undefined && typeof record.caught !== "boolean")) return null;
        const caught = record.caught === true;
        return { seen: record.seen === true || caught, caught };
    };

    PokedexProgressService.prototype._getValidEntries = function (source) {
        const entries = {};
        if (!source || typeof source !== "object" || Array.isArray(source)) return entries;
        Object.keys(source).forEach((id) => {
            if (!this._isValidId(id)) return;
            const record = this._normalizeRecord(source[id]);
            if (record) entries[id] = record;
        });
        return entries;
    };

    PokedexProgressService.prototype._mergeEntries = function (left, right) {
        const merged = this._getValidEntries(left);
        const incoming = this._getValidEntries(right);
        Object.keys(incoming).forEach((id) => {
            const current = merged[id] || { seen: false, caught: false };
            const next = incoming[id];
            const caught = current.caught || next.caught;
            merged[id] = { seen: current.seen || next.seen || caught, caught };
        });
        return merged;
    };

    PokedexProgressService.prototype._fetchJson = async function (url, options) {
        if (typeof fetch !== "function") throw new Error("Fetch is unavailable.");
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(function () { controller.abort(); }, 10000) : null;
        try {
            const response = await fetch(url, Object.assign({}, options || {}, {
                credentials: "same-origin",
                signal: controller ? controller.signal : undefined
            }));
            const body = await response.json().catch(function () { return null; });
            if (response.status === 401 && typeof window !== "undefined") window.location.href = "/login";
            if (!response.ok || !body || body.success !== true) {
                const error = new Error(body && body.message || "Pokédex request failed.");
                error.status = response.status;
                error.code = body && body.code;
                throw error;
            }
            return body;
        } finally {
            if (timeoutId) clearTimeout(timeoutId);
        }
    };

    PokedexProgressService.prototype._postEntries = async function (entries) {
        const response = await this._fetchJson("/api/auth/csrf-token");
        const token = response.data && response.data.csrfToken || response.csrfToken;
        if (typeof token !== "string" || !token) throw new Error("CSRF token is unavailable.");
        return this._fetchJson("/api/pokedex/merge", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
            body: JSON.stringify({ entries })
        });
    };

    PokedexProgressService.prototype._markPending = function (entries) {
        const normalized = this._getValidEntries(entries);
        Object.keys(normalized).forEach((id) => { this._pendingMap[id] = normalized[id]; });
        this.savePendingToStorage();
    };

    PokedexProgressService.prototype._clearSyncedPending = function (serverEntries) {
        const server = this._getValidEntries(serverEntries);
        Object.keys(this._pendingMap).forEach((id) => {
            const pending = this._normalizeRecord(this._pendingMap[id]);
            const stored = server[id];
            if (pending && stored && (!pending.seen || stored.seen) && (!pending.caught || stored.caught)) delete this._pendingMap[id];
        });
        this.savePendingToStorage();
    };

    PokedexProgressService.prototype._sendEntriesInBackground = function (entries) {
        const pending = this._getValidEntries(entries);
        if (!Object.keys(pending).length) return;
        this._postEntries(pending)
            .then((response) => {
                const serverEntries = response.data && response.data.entries;
                this._progressMap = Object.assign({}, this._progressMap, this._mergeEntries(this._progressMap, serverEntries));
                this._clearSyncedPending(serverEntries);
                this.saveToStorage();
            })
            .catch((error) => {
                this._markPending(pending);
                console.warn("[PokedexProgressService] Background sync failed:", error);
            });
    };

    PokedexProgressService.prototype.syncWithServer = async function () {
        try {
            const response = await this._fetchJson("/api/pokedex");
            const serverEntries = this._getValidEntries(response.data && response.data.entries);
            this._progressMap = Object.assign({}, this._progressMap, this._mergeEntries(this._progressMap, serverEntries));
            this.saveToStorage();

            const localEntries = this._getValidEntries(this._progressMap);
            const pendingEntries = this._getValidEntries(this._pendingMap);
            const toSend = this._mergeEntries(localEntries, pendingEntries);
            Object.keys(toSend).forEach((id) => {
                const server = serverEntries[id] || { seen: false, caught: false };
                if ((!toSend[id].seen || server.seen) && (!toSend[id].caught || server.caught)) delete toSend[id];
            });
            if (Object.keys(toSend).length) {
                try {
                    const mergedResponse = await this._postEntries(toSend);
                    const mergedServerEntries = mergedResponse.data && mergedResponse.data.entries;
                    this._progressMap = Object.assign({}, this._progressMap, this._mergeEntries(this._progressMap, mergedServerEntries));
                    this._clearSyncedPending(mergedServerEntries);
                    this.saveToStorage();
                } catch (error) {
                    this._markPending(toSend);
                    throw error;
                }
            } else {
                this._clearSyncedPending(serverEntries);
            }
        } catch (error) {
            console.warn("[PokedexProgressService] Server sync failed:", error);
        }
    };

    /**
     * Get discovery status: "UNKNOWN" | "SEEN" | "CAUGHT"
     */
    PokedexProgressService.prototype.getStatus = function (dexId) {
        const id = this._normalizeId(dexId);
        if (!this._isValidId(id)) return STATUS.UNKNOWN;
        const record = this._progressMap[id];
        if (!record || (!record.seen && !record.caught)) {
            return STATUS.UNKNOWN;
        }
        if (record.caught) {
            return STATUS.CAUGHT;
        }
        if (record.seen) {
            return STATUS.SEEN;
        }
        return STATUS.UNKNOWN;
    };

    PokedexProgressService.prototype.isSeen = function (dexId) {
        const status = this.getStatus(dexId);
        return status === STATUS.SEEN || status === STATUS.CAUGHT;
    };

    PokedexProgressService.prototype.isCaught = function (dexId) {
        return this.getStatus(dexId) === STATUS.CAUGHT;
    };

    /**
     * Mark a Pokémon as SEEN
     * If already CAUGHT, keeps CAUGHT status.
     */
    PokedexProgressService.prototype.markSeen = function (dexId) {
        const id = this._normalizeId(dexId);
        if (!this._isValidId(id)) return;
        const existing = this._progressMap[id];
        if (existing && (existing.seen || existing.caught)) return;
        this._progressMap[id] = { seen: true, caught: false };
        this.saveToStorage();
        this._sendEntriesInBackground({ [id]: this._progressMap[id] });
    };

    /**
     * Mark a Pokémon as CAUGHT
     * CAUGHT strictly implies SEEN.
     */
    PokedexProgressService.prototype.markCaught = function (dexId) {
        const id = this._normalizeId(dexId);
        if (!this._isValidId(id)) return;
        const existing = this._progressMap[id];
        if (existing && existing.caught) return;
        this._progressMap[id] = { seen: true, caught: true };
        this.saveToStorage();
        this._sendEntriesInBackground({ [id]: this._progressMap[id] });
    };

    /**
     * Reset in-memory state to all UNKNOWN
     */
    PokedexProgressService.prototype.reset = function () {
        this._progressMap = {};
        this.saveToStorage();
    };

    /**
     * Returns total counts { seen, caught, total: 151 }
     */
    PokedexProgressService.prototype.getCounts = function (totalCatalogueCount) {
        let seenCount = 0;
        let caughtCount = 0;
        const keys = Object.keys(this._progressMap);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            if (!this._isValidId(key)) continue;
            const item = this._normalizeRecord(this._progressMap[key]);
            if (item && item.caught) {
                caughtCount++;
                seenCount++;
            } else if (item && item.seen) {
                seenCount++;
            }
        }
        return {
            seen: seenCount,
            caught: caughtCount,
            total: totalCatalogueCount || 151
        };
    };

    PokedexProgressService.STATUS = STATUS;

    if (typeof module !== "undefined" && module.exports) {
        module.exports = PokedexProgressService;
    } else {
        global.PokePokedexProgressService = PokedexProgressService;
    }
})(typeof window !== "undefined" ? window : global);
