"use strict";

// Dùng cùng bảng khi kiểm kê catalog, hiển thị Admin và xử lý lượt.
(function (root) {
    const groups = new Map();
    function register(turns, effect, ids) {
        for (const id of ids.split(" ")) {
            if (groups.has(id)) throw Error("Trùng luật chiêu " + id);
            groups.set(id, { turns, effect });
        }
    }
    register(5, "ohko", "GUILLOTINE HORN_DRILL FISSURE SHEER_COLD");
    register(2, "fixed", "SONIC_BOOM DRAGON_RAGE");
    register(3, "level", "SEISMIC_TOSS NIGHT_SHADE PSYWAVE");
    register(3, "counter", "COUNTER MIRROR_COAT");
    register(3, "variable", "LOW_KICK SUPER_FANG FLAIL REVERSAL MAGNITUDE SPIT_UP ENDEAVOR GYRO_BALL NATURAL_GIFT FLING TRUMP_CARD WRING_OUT PUNISHMENT HEAVY_SLAM ELECTRO_BALL FINAL_GAMBIT");
    register(2, "stage", "SAND_ATTACK TAIL_WHIP LEER GROWL GROWTH STRING_SHOT MEDITATE DOUBLE_TEAM HARDEN SMOKESCREEN WITHDRAW DEFENSE_CURL KINESIS SHARPEN SWEET_SCENT PLAY_NICE BABY_DOLL_EYES");
    register(4, "control", "SING SUPERSONIC SLEEP_POWDER HYPNOSIS CONFUSE_RAY LOVELY_KISS SPORE SWAGGER FLATTER YAWN");
    register(4, "heal", "RECOVER SOFT_BOILED REST SYNTHESIS MOONLIGHT SWALLOW INGRAIN SLACK_OFF ROOST HEALING_WISH AQUA_RING HEAL_PULSE");
    register(4, "protect", "PROTECT DETECT ENDURE WIDE_GUARD QUICK_GUARD");
    function classify(id, metadata) {
        const { power, category } = metadata;
        if (category !== "status" && power > 0) {
            return { effect: "damage", turns: power <= 50 ? 1 : power <= 80 ? 2 : power <= 110 ? 3 : power <= 150 ? 4 : 5 };
        }
        const rule = groups.get(id);
        if (rule) return { ...rule };
        if (category === "status") return { effect: "support", turns: 3 };
        throw Error("Thiếu luật cho " + id);
    }
    function basic(types, attack, specialAttack) {
        return { type: types[0], category: attack >= specialAttack ? "physical" : "special",
            power: 40, accuracy: 100, turns: 0 };
    }
    // Tách khỏi moves của bản lưu cũ. Mỗi cá thể giữ bộ đếm riêng dù đổi vị trí.
    function advance(clocks, ticks, used = []) {
        if (!Number.isSafeInteger(ticks) || ticks < 0) throw RangeError("Số lượt không hợp lệ");
        const next = new Map();
        for (const [uid, moves] of clocks) {
            const remaining = new Map();
            for (const [id, turns] of moves) if (turns > ticks) remaining.set(id, turns - ticks);
            if (remaining.size) next.set(uid, remaining);
        }
        // Đặt sau khi giảm để lượt vừa ra chiêu không tự trừ một lượt hồi.
        for (const { uid, id, turns } of used) {
            if (!Number.isInteger(turns) || turns < 0 || turns > 5) throw RangeError("Hồi chiêu không hợp lệ");
            if (!turns) continue;
            if (!next.has(uid)) next.set(uid, new Map());
            next.get(uid).set(id, turns);
        }
        return next;
    }
    function rest(clocks, elapsedMs) {
        const ticks = Math.floor(elapsedMs / 10000);
        return { clocks: advance(clocks, ticks), remainder: elapsedMs % 10000 };
    }
    // Chỉ ghim dữ liệu cần thiết của bản cấu hình, tránh thay đổi giữa hai lượt.
    function snapshot(catalog, overrides = {}) {
        const result = {};
        for (const move of catalog.moves) {
            const meta = move.versionGroups["omega-ruby-alpha-sapphire"];
            const rule = classify(move.id, meta);
            result[move.id] = { ...meta, ...rule, turns: overrides[move.id]?.cooldown ?? rule.turns };
        }
        return result;
    }
    function statusLabel(p) {
        const labels={burn:"Bỏng",poison:"Độc",confusion:"Hỗn loạn",sleep:"Ngủ",freeze:"Đóng băng",paralysis:"Tê liệt"};
        return [labels[p?.status],p?.confusion?labels.confusion:null].filter(Boolean).join(" · ");
    }
    const rules = { classify, basic, advance, rest, snapshot, statusLabel };
    if (typeof module !== "undefined" && module.exports) module.exports = rules;
    else root.BattleRules = rules;
})(globalThis);
