/**
 * Coordinates one durable Capture intent independently of the lifetime of a battle.
 */
(function (global) {
    "use strict";

    const Catalog = typeof module !== "undefined" && module.exports
        ? require("../ui/itemCatalog")
        : global.PokeItemCatalog;

    const PHASES = new Set([
        "consume_pending", "acquisition_pending", "refund_pending",
        "missed_pending_sync", "refunded_pending_sync", "acquired_pending_sync",
        "missed", "refunded", "completed", "not_consumed"
    ]);
    const TERMINAL = new Set(["missed", "refunded", "completed", "not_consumed"]);
    const SAFE_REJECTIONS = new Set(["REVISION_CONFLICT", "INVALID_CAPTURE_PARTY"]);

    function fail(code, message) {
        return Object.assign(new Error(message), { code });
    }

    function storagePrefix(uid) {
        return "poke_proto_" + encodeURIComponent(uid) + "_capture_";
    }

    function isBlocking(record) {
        return record.phase !== "acquired_pending_sync" || !record.partySynced || !record.economySynced;
    }

    function readPending(storage, uid) {
        const prefix = storagePrefix(uid);
        const records = [];
        for (let index = 0; index < storage.length; index++) {
            const key = storage.key(index);
            if (!key || !key.startsWith(prefix)) continue;
            const raw = storage.getItem(key);
            if (raw === null) continue;
            const record = JSON.parse(raw);
            if (!record || record.version !== 1 || record.uid !== uid || typeof record.captureId !== "string" ||
                !/^[A-Za-z0-9_-]{8,100}$/.test(record.captureId) || key !== prefix + record.captureId ||
                !PHASES.has(record.phase) || !["hit", "miss"].includes(record.outcome) ||
                (record.ballId !== undefined && !Catalog.CAPTURE_BALL_IDS.includes(record.ballId)) ||
                (record.outcome === "hit" && (!record.payload || record.payload.captureId !== record.captureId ||
                    !Array.isArray(record.payload.pokemon))) ||
                (record.phase === "acquired_pending_sync" && !matchesReceipt(record, record.receipt))) {
                throw fail("CAPTURE_JOURNAL_INVALID", "Dữ liệu lượt bắt đã lưu không hợp lệ. Vui lòng giữ nguyên dữ liệu để kiểm tra.");
            }
            if (!TERMINAL.has(record.phase)) records.push(record);
        }
        return records.sort((left, right) => left.createdAt - right.createdAt);
    }

    function matchesReceipt(record, receipt) {
        const member = record.payload?.pokemon.at(-1);
        return receipt && receipt.captureId === record.captureId && member &&
            receipt.instanceId === member.instanceId && receipt.speciesId === member.speciesId &&
            Number.isSafeInteger(receipt.committedRevision) && receipt.committedRevision >= 1;
    }

    class CaptureRecoveryService {
        constructor({ userId, partyService, inventoryService, progressService, storage, locks, isCurrentSession }) {
            this.userId = userId;
            this.party = partyService;
            this.inventory = inventoryService;
            this.progress = progressService;
            this.storage = storage;
            this.locks = locks;
            this.isCurrentSession = isCurrentSession || (() => true);
            this.inFlight = false;
            this.partySnapshots = new Set();
            this.economySnapshots = new Set();
        }

        static hasBlockingPending(uid, storage = global.localStorage) {
            return Boolean(storage && readPending(storage, uid).some(isBlocking));
        }

        listPending() {
            return readPending(this.storage || global.localStorage, this.userId);
        }

        hasBlockingPending() {
            return this.listPending().some(isBlocking);
        }

        assertCurrent() {
            if (!this.isCurrentSession()) {
                throw fail("EXPECTED_UID_MISMATCH", "Hãy đăng nhập lại tài khoản đã bắt đầu lượt này.");
            }
        }

        async request(send) {
            this.assertCurrent();
            const result = await send();
            this.assertCurrent();
            if (result && result.success === false) throw result;
            return result;
        }

        persist(record, changes = {}) {
            const next = { ...record, ...changes };
            const storage = this.storage || global.localStorage;
            const key = storagePrefix(record.uid) + record.captureId;
            const serialized = JSON.stringify(next);
            storage.setItem(key, serialized);
            if (storage.getItem(key) !== serialized) throw fail("CAPTURE_STORAGE", "Không thể xác nhận bộ nhớ phục hồi lượt bắt.");
            Object.assign(record, next);
        }

        finish(record, phase) {
            this.persist(record, { phase });
            this.partySnapshots.delete(record.captureId);
            this.economySnapshots.delete(record.captureId);
            try {
                (this.storage || global.localStorage).removeItem(storagePrefix(record.uid) + record.captureId);
            } catch (_) {
                // The stored terminal phase prevents replay even if deletion fails.
            }
        }

        result(status, record, error) {
            return {
                status,
                captureId: record?.captureId,
                battleToken: record?.battleToken,
                phase: record?.phase,
                receipt: record?.receipt,
                dexPending: record?.phase === "acquired_pending_sync" && !record.dexSynced,
                code: error?.code,
                message: error?.message
            };
        }

        async withLock(work) {
            if (this.inFlight) return { status: "busy" };
            this.inFlight = true;
            try {
                this.assertCurrent();
                const locks = this.locks || global.navigator?.locks;
                if (!this.userId || typeof locks?.request !== "function") {
                    throw fail("CAPTURE_LOCK_UNAVAILABLE", "Trình duyệt chưa hỗ trợ khóa phục hồi lượt bắt.");
                }
                return await locks.request(storagePrefix(this.userId), { ifAvailable: true }, async (lock) => {
                    if (!lock) return { status: "busy" };
                    this.assertCurrent();
                    return work();
                });
            } catch (error) {
                return this.result("unavailable", null, error);
            } finally {
                this.inFlight = false;
            }
        }

        start({ captureId, battleToken, pokemon, outcome, ballId = "poke_ball" }) {
            return this.withLock(async () => {
                const existing = this.listPending().find(isBlocking);
                if (existing) return this.result("pending", existing);

                if (typeof captureId !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(captureId) ||
                    !["hit", "miss"].includes(outcome) || !Catalog.CAPTURE_BALL_IDS.includes(ballId) ||
                    this.inventory.getItemQuantity(ballId) <= 0 ||
                    this.party.isPartyFull()) {
                    return { status: "unavailable", message: "Không đủ điều kiện bắt đầu lượt ném bóng." };
                }
                this.party.setCapturePending(true);
                const record = {
                    version: 1, uid: this.userId, captureId, battleToken, outcome, ballId,
                    createdAt: Date.now(), phase: "consume_pending"
                };
                try {
                    if (outcome === "hit") {
                        record.payload = await this.request(() => this.party.prepareCapturePayload(captureId, pokemon));
                    }
                    this.persist(record);
                } catch (error) {
                    // A write can succeed even if its verification read fails.
                    try { this.party.setCapturePending(this.hasBlockingPending()); } catch (_) { /* Keep the gate. */ }
                    return this.result("unavailable", record, error);
                }
                return this.advance(record, () => this.consume(record, false));
            });
        }

        resume({ allowConsume = false, captureId } = {}) {
            return this.withLock(async () => {
                const records = this.listPending();
                const record = captureId
                    ? records.find((entry) => entry.captureId === captureId)
                    : records.find(isBlocking) || records[0];
                if (!record) {
                    this.party.setCapturePending(records.some(isBlocking));
                    return { status: "idle" };
                }
                this.party.setCapturePending(this.needsGameplaySync(record));
                return this.advance(record, () => this.reconcile(record, allowConsume));
            });
        }

        async advance(record, run) {
            try {
                return await run();
            } catch (error) {
                if (record.phase === "acquired_pending_sync" && !this.needsGameplaySync(record) &&
                    error.code !== "EXPECTED_UID_MISMATCH") {
                    return this.result("acquired", record, error);
                }
                return this.result("pending", record, error);
            } finally {
                if ((TERMINAL.has(record.phase) || !this.needsGameplaySync(record)) && this.isCurrentSession()) {
                    this.party.setCapturePending(false);
                }
            }
        }

        async reconcile(record, allowConsume) {
            if (record.phase === "acquired_pending_sync") return this.synchronizeAcquired(record);
            if (record.phase === "missed_pending_sync") return this.synchronizeTerminal(record, "missed");
            if (record.phase === "refunded_pending_sync") return this.synchronizeTerminal(record, "refunded");

            let remote;
            try {
                remote = await this.readStatus(record);
            } catch (error) {
                if (error.status !== 404 || error.code !== "CAPTURE_NOT_FOUND" || record.phase !== "consume_pending") throw error;
                if (!allowConsume) return this.result("awaiting_confirmation", record);
                return this.consume(record, true);
            }
            if (remote.status === "acquired") return this.acceptReceipt(record, remote.receipt);
            if (remote.status === "refunded") return this.confirmRefund(record);
            if (record.phase === "refund_pending") return this.refund(record);
            if (record.phase === "acquisition_pending") return this.acquire(record);
            return this.confirmConsume(record, false);
        }

        async readStatus(record) {
            const remote = await this.request(() => this.party.getCaptureStatus(record.captureId));
            if (!remote || remote.captureId !== record.captureId ||
                !["consumed", "acquired", "refunded"].includes(remote.status)) {
                throw fail("INVALID_CAPTURE_STATUS", "Không thể xác nhận trạng thái lượt bắt từ máy chủ.");
            }
            const remoteBallId = remote.ballId === undefined ? "poke_ball" : remote.ballId;
            const recordedBallId = record.ballId === undefined ? "poke_ball" : record.ballId;
            if (remoteBallId !== recordedBallId) {
                throw fail("CAPTURE_BALL_MISMATCH", "Loại bóng trên máy chủ không khớp với lượt ném đã lưu.");
            }
            return remote;
        }

        async consume(record, allowEmpty) {
            try {
                await this.request(() => this.inventory.consumeCaptureBall(record.captureId, record.uid, {
                    allowEmpty, ballId: record.ballId
                }));
            } catch (error) {
                if (!allowEmpty && error.status === 409 && error.code === "ITEM_NOT_OWNED" &&
                    error.retriedAfterAmbiguousFailure === false) {
                    this.finish(record, "not_consumed");
                    return this.result("not_consumed", record, error);
                }
                throw error;
            }
            return this.confirmConsume(record, true);
        }

        confirmConsume(record, economySynced) {
            if (economySynced) this.economySnapshots.add(record.captureId);
            this.persist(record, {
                economySynced,
                phase: record.outcome === "hit" ? "acquisition_pending" : "missed_pending_sync"
            });
            return record.outcome === "hit" ? this.acquire(record) : this.synchronizeTerminal(record, "missed");
        }

        async acquire(record) {
            let result;
            try {
                result = await this.request(() => this.party.postCapture(record.payload));
            } catch (error) {
                if (!SAFE_REJECTIONS.has(error.code) && error.code !== "CAPTURE_ALREADY_REFUNDED") throw error;
                const remote = await this.readStatus(record);
                if (remote.status === "acquired") return this.acceptReceipt(record, remote.receipt);
                if (remote.status === "refunded") return this.confirmRefund(record);
                if (!SAFE_REJECTIONS.has(error.code)) throw error;
                this.persist(record, { phase: "refund_pending", economySynced: false });
                return this.refund(record);
            }
            return this.acceptReceipt(record, result?.receipt);
        }

        async refund(record) {
            try {
                await this.request(() => this.inventory.refundCaptureBall(record.captureId, record.uid, record.ballId));
            } catch (error) {
                if (error.code !== "CAPTURE_ALREADY_ACQUIRED") throw error;
                const remote = await this.readStatus(record);
                if (remote.status !== "acquired") throw error;
                return this.acceptReceipt(record, remote.receipt);
            }
            return this.confirmRefund(record, true);
        }

        confirmRefund(record, economySynced = false) {
            if (economySynced) this.economySnapshots.add(record.captureId);
            this.persist(record, { phase: "refunded_pending_sync", economySynced });
            return this.synchronizeTerminal(record, "refunded");
        }

        async synchronizeTerminal(record, phase) {
            if (phase === "refunded") await this.request(() => this.party.refreshCaptureParty());
            await this.ensureEconomy(record);
            this.finish(record, phase);
            return this.result(phase, record);
        }

        acceptReceipt(record, receipt) {
            if (!matchesReceipt(record, receipt)) {
                throw fail("INVALID_CAPTURE_RECEIPT", "Receipt lượt bắt không khớp. Dữ liệu phục hồi vẫn được giữ.");
            }
            this.persist(record, { phase: "acquired_pending_sync", receipt });
            return this.synchronizeAcquired(record);
        }

        async ensureEconomy(record) {
            if (this.economySnapshots.has(record.captureId)) return;
            await this.request(() => this.inventory.refreshCaptureEconomy(record.uid));
            this.persist(record, { economySynced: true });
            this.economySnapshots.add(record.captureId);
        }

        needsGameplaySync(record) {
            return isBlocking(record) || !this.partySnapshots.has(record.captureId) ||
                !this.economySnapshots.has(record.captureId);
        }

        async synchronizeAcquired(record) {
            if (!this.partySnapshots.has(record.captureId)) {
                await this.request(() => this.party.refreshCaptureParty(record.receipt.committedRevision));
                this.persist(record, { partySynced: true });
                this.partySnapshots.add(record.captureId);
            }
            await this.ensureEconomy(record);
            await this.request(() => this.progress.confirmCaughtFromReceipt(record.receipt, record.uid));
            this.finish(record, "completed");
            return this.result("acquired", record);
        }
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = CaptureRecoveryService;
    } else {
        global.PokeCaptureRecoveryService = CaptureRecoveryService;
    }
})(typeof window !== "undefined" ? window : global);
