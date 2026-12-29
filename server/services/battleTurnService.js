"use strict";

const rules = require("../../public/js/engine/pokemon/battleRules");
const effectiveness = require("../../public/js/engine/pokemon/typeEffectiveness");

// Các mốc mặc định dùng cho cả hai phía. Không nhận hệ số từ lệnh đánh của client.
const resistance = {
    normal: { sleep:3, confusion:4, residual:1, debuff:1, grace:0 },
    elite: { sleep:2, confusion:4, residual:0.75, debuff:1, grace:1 },
    boss: { sleep:1, confusion:2, residual:0.5, debuff:0.5, grace:2 }
};
const priority = {
    PROTECT:4, DETECT:4, ENDURE:4, FAKE_OUT:3, EXTREME_SPEED:2,
    QUICK_ATTACK:1, MACH_PUNCH:1, BULLET_PUNCH:1, ICE_SHARD:1,
    AQUA_JET:1, SUCKER_PUNCH:1, BABY_DOLL_EYES:1, SHADOW_SNEAK:1,
    VITAL_THROW:-1, FOCUS_PUNCH:-3, REVENGE:-4, COUNTER:-5, MIRROR_COAT:-5,
    CIRCLE_THROW:-6, DRAGON_TAIL:-6, ROAR:-6, WHIRLWIND:-6
};
const constraints = new Map();
function lock(ids, reason) {
    for (const id of ids.split(" ")) constraints.set(id, reason);
}
lock("TRUMP_CARD SPITE GRUDGE", "Chiêu cần PP, trận này dùng hồi chiêu.");
lock("FLING NATURAL_GIFT TRICK SWITCHEROO BESTOW RECYCLE", "Thiếu vật phẩm cầm phù hợp.");
lock("HELPING_HAND AFTER_YOU ALLY_SWITCH FOLLOW_ME RAGE_POWDER", "Cần đồng minh cùng ra sân.");
lock("ROLE_PLAY WORRY_SEED GASTRO_ACID", "Cần đặc tính của Pokémon.");
lock("MAGNETIC_FLUX", "Cần đặc tính Plus hoặc Minus.");
lock("CAPTIVATE", "Cần dữ liệu giới tính của hai Pokémon.");
lock("WIDE_GUARD", "Cần đòn tấn công nhiều mục tiêu.");
lock("SPIKES TOXIC_SPIKES STEALTH_ROCK WHIRLWIND ROAR", "Cần đối thủ có đội dự bị có thể đổi vào sân.");
lock("BATON_PASS HEALING_WISH", "Cần chọn Pokémon dự bị để chuyển lượt.");
lock("TELEPORT", "Không thể dịch chuyển trong trận này. Dùng nút rời trận.");

function profile(p) {
    return p.resistance || resistance[p.rank || "normal"];
}
function resistanceSettings(rank) {
    if(rank==="normal")return;
    const settings=require("./settingsService");
    const values={};
    for(const key of Object.keys(resistance[rank])) {
        values[key]=settings.get(rank+key)/(["debuff","residual"].includes(key)?100:1);
    }
    return values;
}
function multiplier(stage, base = 2) {
    const s = Math.max(-6, Math.min(6, stage));
    return (base + Math.max(0,s)) / (base + Math.max(0,-s));
}
function stat(p, key) {
    const tailwind = key === "speed" && p.timers?.TAILWIND ? 2 : 1;
    return p.stats[key] * multiplier(p.stages?.[key] || 0)*tailwind;
}
function accuracy(a, b, move) {
    if (move.accuracy === null) return 1;
    const s = (a.stages?.accuracy || 0) - (b.stages?.evasion || 0);
    return Math.min(1, move.accuracy * multiplier(s,3) / 100);
}
function first(a, b, idA, idB, random) {
    const diff = (priority[idA] || 0) - (priority[idB] || 0);
    const speed = stat(a,"speed") - stat(b,"speed");
    return diff ? diff > 0 : speed ? speed > 0 : random() < 0.5;
}
function basic(p) {
    return rules.basic(p.types, stat(p,"attack"), stat(p,"specialAttack"));
}
function damage(a, b, move, variance, critical) {
    const type = typeFactor(move,b);
    if (!type) return 0;
    if (!Number.isFinite(move.power) || move.power <= 0) throw Error("NO_FIXED_POWER");
    const physical = move.category === "physical";
    const attack = stat(a,physical ? "attack" : "specialAttack");
    const useDefense = b.timers?.WONDER_ROOM ? !physical : physical;
    const defense = Math.max(1,stat(b,useDefense ? "defense" : "specialDefense"));
    const base = (2*a.level/5+2)*move.power*attack/(50*defense)+2;
    const stab = a.types.includes(move.type) ? 1.5 : 1;
    const bonus = a.rank === "boss" ? 1.5 : a.rank === "elite" ? 1.2 : 1;
    const screen = !critical && b.timers?.[physical ? "REFLECT" : "LIGHT_SCREEN"] ? 0.5 : 1;
    const weather = a.timers?.RAIN_DANCE ? "WATER" : a.timers?.SUNNY_DAY ? "FIRE" : null;
    const factor = !weather ? 1 : move.type===weather ? 1.5 : ["FIRE","WATER"].includes(move.type) ? 0.5 : 1;
    const sport = (a.timers?.MUD_SPORT && move.type==="ELECTRIC") || (a.timers?.WATER_SPORT && move.type==="FIRE") ? 1/3 : 1;
    return Math.max(1, Math.floor(base*stab*type*variance*(critical ? 1.5 : 1)*bonus*screen*factor*sport));
}
function typeFactor(move,b) {
    if (move.type==="GROUND" && !b.timers?.GRAVITY && (b.timers?.MAGNET_RISE || b.timers?.TELEKINESIS)) return 0;
    const types=b.types.filter(type=>{
        if (type==="GHOST" && b.identified && ["NORMAL","FIGHTING"].includes(move.type)) return false;
        if (type==="DARK" && b.miracle && move.type==="PSYCHIC") return false;
        return !(type==="FLYING" && b.timers?.GRAVITY && move.type==="GROUND");
    });
    return effectiveness(move.type,types);
}
function changeStage(p, key, amount) {
    if (amount<0 && p.timers?.MIST) return;
    p.stages ??= {};
    // Giữ nửa bậc trên Boss, không làm tròn mất hiệu ứng của Growl.
    const delta = amount < 0 ? amount * profile(p).debuff : amount;
    p.stages[key] = Math.max(-6,Math.min(6,(p.stages[key] || 0)+delta));
}
function inflict(p, kind, duration) {
    if (p.timers?.SAFEGUARD || p.timers?.MISTY_TERRAIN) return false;
    if (kind==="sleep" && p.timers?.ELECTRIC_TERRAIN) return false;
    if (kind==="poison" && p.types.some(type=>["POISON","STEEL"].includes(type))) return false;
    if (kind==="burn" && p.types.includes("FIRE")) return false;
    if (kind==="paralysis" && p.types.includes("ELECTRIC")) return false;
    if (kind === "confusion") {
        if (p.confusion || p.grace) return false;
        p.confusion = Math.min(duration,profile(p).confusion);
        return true;
    }
    if (p.status) return false;
    if (kind === "sleep" || kind === "freeze") {
        if (p.grace) return false;
        p.blocked = Math.min(duration,profile(p).sleep);
    }
    p.status = kind;
    return true;
}
function canAct(p, random) {
    if (p.grace) p.grace--;
    if (p.blocked) {
        if (!--p.blocked) {
            p.status = null;
            p.grace = profile(p).grace;
        }
        return false;
    }
    if (p.confusion) {
        if (!--p.confusion) p.grace = profile(p).grace;
        if (random() < 1/3) {
            p.currentHp = Math.max(0,p.currentHp-Math.max(1,Math.floor(p.maxHp/8)));
            return false;
        }
    }
    return p.status !== "paralysis" || random() >= 0.25;
}
function endTurn(p) {
    const divisor = p.status === "poison" ? 8 : p.status === "burn" ? 16 : 0;
    if (divisor && p.currentHp > 0 && profile(p).residual>0) {
        p.currentHp = Math.max(0,p.currentHp-Math.max(1,Math.floor(p.maxHp*profile(p).residual/divisor)));
    }
    if (p.currentHp && p.nightmare && p.status==="sleep") p.currentHp=Math.max(0,p.currentHp-Math.floor(p.maxHp/4));
    if (p.status!=="sleep") delete p.nightmare;
    if (p.drowsy && !--p.drowsy) inflict(p,"sleep",2);
    if (p.perish && !--p.perish) p.currentHp=0;
    if (p.timers?.HAIL && !p.types.includes("ICE") ||
        p.timers?.SANDSTORM && !p.types.some(type=>["GROUND","ROCK","STEEL"].includes(type))) {
        p.currentHp=Math.max(0,p.currentHp-Math.max(1,Math.floor(p.maxHp/16)));
    }
    if (p.ingrain || p.ring || p.timers?.GRASSY_TERRAIN) heal(p,1/16);
    for (const key of Object.keys(p.timers||{})) if (!--p.timers[key]) delete p.timers[key];
}
function heal(p,ratio) {
    if (p.currentHp) p.currentHp=Math.min(p.maxHp,p.currentHp+Math.ceil(p.maxHp*ratio));
}
const effects = new Map();
function define(ids, effect) {
    for (const id of ids.split(" ")) effects.set(id,effect);
}
define("GROWL PLAY_NICE BABY_DOLL_EYES",{attack:-1});
define("TAIL_WHIP LEER",{defense:-1});
define("SAND_ATTACK SMOKESCREEN KINESIS",{accuracy:-1});
define("SWORDS_DANCE",{attack:2});
define("MEDITATE SHARPEN",{attack:1});
define("HARDEN WITHDRAW DEFENSE_CURL",{defense:1});
define("BARRIER IRON_DEFENSE ACID_ARMOR",{defense:2});
define("DOUBLE_TEAM",{evasion:1});
define("MINIMIZE",{evasion:2});
define("SWEET_SCENT",{evasion:-2});
define("AGILITY ROCK_POLISH",{speed:2});
define("AMNESIA",{specialDefense:2});
define("NASTY_PLOT",{specialAttack:2});
define("CHARM FEATHER_DANCE",{attack:-2});
define("STRING_SHOT SCARY_FACE",{speed:-2});
define("SCREECH",{defense:-2});
define("EERIE_IMPULSE",{specialAttack:-2});
define("FAKE_TEARS METAL_SOUND",{specialDefense:-2});
define("TICKLE",{attack:-1,defense:-1});
define("COSMIC_POWER",{defense:1,specialDefense:1});
define("DRAGON_DANCE",{attack:1,speed:1});
define("BULK_UP",{defense:1,attack:1});
define("CALM_MIND",{specialAttack:1,specialDefense:1});
define("COIL",{attack:1,accuracy:1,defense:1});
define("GROWTH WORK_UP",{attack:1,specialAttack:1});
define("QUIVER_DANCE",{specialAttack:1,specialDefense:1,speed:1});
define("SING HYPNOSIS LOVELY_KISS SPORE SLEEP_POWDER","sleep");
define("SUPERSONIC CONFUSE_RAY","confusion");
define("GLARE THUNDER_WAVE STUN_SPORE","paralysis");
define("POISON_GAS POISON_POWDER TOXIC","poison");
define("WILL_O_WISP","burn");
define("RECOVER SOFT_BOILED ROOST MILK_DRINK SYNTHESIS MOONLIGHT SLACK_OFF","heal");
define("PROTECT DETECT","protect");
define("REFRESH AROMATHERAPY","cleanse");
define("MIST LIGHT_SCREEN REFLECT TAILWIND SAFEGUARD LUCKY_CHANT MAGNET_RISE","shield");
define("RAIN_DANCE SUNNY_DAY SANDSTORM HAIL","weather");
define("ELECTRIC_TERRAIN GRASSY_TERRAIN MISTY_TERRAIN","terrain");
define("MUD_SPORT WATER_SPORT GRAVITY WONDER_ROOM","field");
define("SPLASH REST STOCKPILE SWALLOW INGRAIN AQUA_RING BELLY_DRUM ACUPRESSURE SHELL_SMASH FOCUS_ENERGY SUBSTITUTE ENDURE CHARGE","self");
define("HAZE PSYCH_UP SOAK REFLECT_TYPE POWER_SWAP GUARD_SWAP MIND_READER LOCK_ON FORESIGHT ODOR_SLEUTH MIRACLE_EYE TRANSFORM","target");
define("YAWN FLATTER SWAGGER LEECH_SEED NIGHTMARE VENOM_DRENCH HEAL_PULSE MEMENTO PERISH_SONG TELEKINESIS TAUNT","target");
define("CURSE DESTINY_BOND MAGIC_COAT IMPRISON CAMOUFLAGE QUICK_GUARD ROTOTILLER","self");
define("DISABLE ENCORE MEAN_LOOK BLOCK","target");
define("MIMIC METRONOME MIRROR_MOVE CONVERSION CONVERSION_2 SLEEP_TALK ME_FIRST COPYCAT","copy");

function timer(p,key,turns) {
    p.timers??={};
    p.timers[key]=turns;
}
function support(a,b,id,effect,random) {
    if (effect==="shield") timer(a,id,id==="TAILWIND"?4:5);
    if (["field","weather","terrain"].includes(effect)) {
        for (const p of [a,b]) {
            // Mưa thay nắng, nhưng thời tiết và địa hình tồn tại song song.
            if (effect!=="field") for (const key of Object.keys(p.timers||{})) {
                if (effects.get(key)===effect) delete p.timers[key];
            }
            timer(p,id,5);
        }
    }
    switch (id) {
        case "DESTINY_BOND": a.bond=true; break;
        case "MAGIC_COAT": a.reflectStatus=true; break;
        case "QUICK_GUARD": a.quickGuard=true; break;
        case "IMPRISON": b.sealed=a.moves.map(m=>m.moveId); break;
        case "MEAN_LOOK": case "BLOCK": b.trapped=true; break;
        case "DISABLE": case "ENCORE":
            if (b.last && b.last!=="basic") {
                timer(b,id,id==="DISABLE"?4:3);
                b[id]=b.last;
            }
            break;
        case "CURSE":
            if (a.types.includes("GHOST")) {
                a.currentHp=Math.max(0,a.currentHp-Math.ceil(a.maxHp/2));
                b.cursed=true;
            } else {
                changeStage(a,"speed",-1); changeStage(a,"attack",1); changeStage(a,"defense",1);
            }
            break;
        case "CAMOUFLAGE": a.types=[a.timers?.GRASSY_TERRAIN?"GRASS":a.timers?.ELECTRIC_TERRAIN?"ELECTRIC":a.timers?.MISTY_TERRAIN?"FAIRY":"NORMAL"]; break;
        case "ROTOTILLER":
            for (const p of [a,b]) if (p.types.includes("GRASS")) {
                changeStage(p,"attack",1); changeStage(p,"specialAttack",1);
            }
            break;
        case "REST": a.currentHp=a.maxHp; a.status="sleep"; a.blocked=2; break;
        case "STOCKPILE": a.stockpile=Math.min(3,(a.stockpile||0)+1); break;
        case "SWALLOW": heal(a,[0,0.25,0.5,1][a.stockpile||0]); a.stockpile=0; break;
        case "INGRAIN": a.ingrain=true; break;
        case "AQUA_RING": a.ring=true; break;
        case "YAWN": b.drowsy=2; break;
        case "FLATTER": case "SWAGGER":
            changeStage(b,id==="FLATTER"?"specialAttack":"attack",id==="FLATTER"?1:2);
            inflict(b,"confusion",3); break;
        case "HEAL_PULSE": heal(b,0.5); break;
        case "HAZE": a.stages={}; b.stages={}; break;
        case "PSYCH_UP": a.stages={...b.stages}; break;
        case "SOAK": b.types=["WATER"]; break;
        case "REFLECT_TYPE": a.types=[...b.types]; break;
        case "TRANSFORM": Object.assign(a,structuredClone({types:b.types,stats:b.stats,stages:b.stages||{},moves:b.moves})); break;
        case "POWER_SWAP": case "GUARD_SWAP":
            a.stages??={}; b.stages??={};
            for (const k of id==="POWER_SWAP"?["attack","specialAttack"]:["defense","specialDefense"]) {
                [a.stages[k],b.stages[k]]=[b.stages[k]||0,a.stages[k]||0];
            }
            break;
        case "BELLY_DRUM":
            if (a.currentHp>a.maxHp/2) { a.currentHp-=Math.floor(a.maxHp/2); changeStage(a,"attack",12); }
            break;
        case "SHELL_SMASH":
            for (const key of ["speed","attack","specialAttack"]) changeStage(a,key,2);
            for (const key of ["defense","specialDefense"]) changeStage(a,key,-1);
            break;
        case "ACUPRESSURE": {
            const keys=["speed","attack","defense","specialAttack","specialDefense","accuracy","evasion"];
            changeStage(a,keys[Math.floor(random()*keys.length)],2); break;
        }
        case "MEMENTO": a.currentHp=0; changeStage(b,"attack",-2); changeStage(b,"specialAttack",-2); break;
        case "PERISH_SONG": for (const p of [a,b]) if (!p.rank||p.rank==="normal") p.perish??=4; break;
        case "VENOM_DRENCH": if (b.status==="poison") for (const k of ["attack","specialAttack","speed"]) changeStage(b,k,-1); break;
        case "FOCUS_ENERGY": a.focus=true; break;
        case "MIND_READER": case "LOCK_ON": a.locked=true; break;
        case "FORESIGHT": case "ODOR_SLEUTH": b.identified=true; break;
        case "MIRACLE_EYE": b.miracle=true; break;
        case "CHARGE": a.charged=true; changeStage(a,"specialDefense",1); break;
        case "TELEKINESIS": timer(b,id,3); break;
        case "TAUNT": timer(b,id,3); break;
        case "NIGHTMARE": if (b.status==="sleep") b.nightmare=true; break;
        case "LEECH_SEED": if (!b.types.includes("GRASS")) b.seeded=true; break;
        case "SUBSTITUTE":
            if (!a.substitute && a.currentHp>a.maxHp/4) {
                a.substitute=Math.max(1,Math.floor(a.maxHp/4));
                a.currentHp-=a.substitute;
            }
            break;
        case "ENDURE": a.endure=true; break;
    }
}

function variablePower(id,a,b,random) {
    const speed = stat(a,"speed")/Math.max(1,stat(b,"speed"));
    switch (id) {
        case "LOW_KICK": return 20+20*[10,25,50,100,200].filter(n=>b.weightKg>=n).length;
        case "HEAVY_SLAM": return 40+20*[2,3,4,5].filter(n=>a.weightKg>=b.weightKg*n).length;
        case "REVERSAL":
        case "FLAIL": {
            const hp=Math.floor(48*a.currentHp/a.maxHp);
            return [200,150,100,80,40,20][[2,5,10,17,33].filter(n=>hp>=n).length];
        }
        case "GYRO_BALL": return Math.min(150,Math.floor(25/Math.max(0.001,speed))+1);
        case "ELECTRO_BALL": return [40,60,80,120,150][[1,2,3,4].filter(n=>speed>=n).length];
        case "WRING_OUT": return 1+Math.floor(120*b.currentHp/b.maxHp);
        case "PUNISHMENT": return Math.min(200,60+20*Object.values(b.stages||{}).reduce((sum,n)=>sum+Math.max(0,n),0));
        case "MAGNITUDE": {
            const roll=random();
            return [10,30,50,70,90,110,150][[0.05,0.15,0.35,0.65,0.85,0.95].filter(n=>roll>=n).length];
        }
        case "SPIT_UP": return 100*(a.stockpile||0);
        default: return null;
    }
}
function specialDamage(id, a, b, move, random) {
    if (!typeFactor(move,b)) return 0;
    switch (move.effect) {
        case "ohko": return profile(b) === resistance.normal ? b.currentHp : 0;
        case "fixed": return id === "DRAGON_RAGE" ? 40 : 20;
        case "level": return id === "PSYWAVE" ? Math.max(1,Math.floor(a.level*(0.5+random()))) : a.level;
        case "counter": return a.hit?.category === (id === "COUNTER" ? "physical" : "special") ? 2*a.hit.amount : 0;
    }
    if (id === "SUPER_FANG") return Math.max(1,Math.floor(b.currentHp/2));
    if (id === "ENDEAVOR") return Math.max(0,b.currentHp-a.currentHp);
    if (id === "FINAL_GAMBIT") {
        const hp = a.currentHp;
        a.currentHp = 0;
        return hp;
    }
    throw Error("MOVE_NOT_IMPLEMENTED");
}
function unavailable(id, move) {
    if (constraints.has(id)) return constraints.get(id);
    if (!move) return "Thiếu dữ liệu chiêu.";
    if (move.category === "status" && !effects.has(id)) return "Hiệu ứng chưa được hỗ trợ.";
    return null;
}
function action(p, id, catalog, clocks) {
    if (id==="pass") return {turns:0};
    if (id === "basic") return basic(p);
    if (!p.moves.some(entry => entry.moveId === id)) throw Error("MOVE_NOT_LEARNED");
    if (restricted(p,id,catalog[id])) throw Error("MOVE_RESTRICTED");
    if (id === "SPIT_UP" && !p.stockpile) throw Error("Cần tích trữ trước.");
    if (clocks.get(p.instanceId)?.get(id)) throw Error("MOVE_COOLING");
    const reason = unavailable(id,catalog[id]);
    if (reason) throw Error(reason);
    return catalog[id];
}
function restricted(p,id,move) {
    return p.sealed?.includes(id) || (p.timers?.DISABLE && p.DISABLE===id) ||
        (p.timers?.ENCORE && p.ENCORE!==id) || (p.timers?.TAUNT && move?.category==="status");
}
// Không cho sao chép đệ quy hoặc gọi lại chiêu đã bị khóa trong chế độ solo.
function copy(a,b,id,random,catalog,otherId) {
    const allowed=k=>catalog[k] && effects.get(k)!=="copy" && !unavailable(k,catalog[k]) &&
        !restricted(a,k,catalog[k]) && k!=="SPIT_UP";
    const pick=ids=>ids[Math.floor(random()*ids.length)];
    let source=b.last;
    if (id==="CONVERSION") {
        const type=catalog[a.moves[0]?.moveId]?.type;
        if (type) a.types=[type];
        return type?{type}:{failed:true};
    }
    if (id==="CONVERSION_2") {
        const incoming=catalog[source]?.type;
        if (!incoming) return {failed:true};
        const types=[...new Set(Object.values(catalog).map(m=>m.type))];
        const type=pick(types.filter(k=>effectiveness(incoming,[k])<1));
        if (type) a.types=[type];
        return type?{type}:{failed:true};
    }
    if (id==="METRONOME") source=pick(Object.keys(catalog).filter(allowed));
    if (id==="SLEEP_TALK") source=a.status==="sleep" ? pick(a.moves.map(m=>m.moveId).filter(allowed)) : null;
    if (id==="ME_FIRST") source=catalog[otherId]?.power ? otherId : null;
    if (!allowed(source)) return {failed:true};
    if (id==="MIMIC") {
        if (a.moves.some(m=>m.moveId===source)) return {failed:true};
        a.moves=a.moves.map(m=>m.moveId===id?{moveId:source}:m);
        return {copied:source};
    }
    return {copied:source,...apply(a,b,source,catalog[source],random,catalog,otherId)};
}
function apply(a,b,id,move,random,catalog,otherId) {
    const effect = effects.get(id);
    if (effect==="copy") return copy(a,b,id,random,catalog,otherId);
    const self = ["heal","protect","cleanse","shield","weather","terrain","field","self"].includes(effect) ||
        (typeof effect === "object" && Object.values(effect).every(n => n > 0));
    if (!self && (b.guard || (b.quickGuard && priority[id]>0))) return { guarded:true };
    if (!self && b.reflectStatus && move.category==="status") {
        delete b.reflectStatus;
        return apply(b,a,id,move,random,catalog,otherId);
    }
    if (!self && !a.locked && random() >= accuracy(a,b,move)) return { missed:true };
    if (!self) delete a.locked;
    if (move.category === "status") {
        if (a.timers?.TAUNT || (!self && b.substitute)) return {blocked:true};
        if (effect === "heal") heal(a,0.5);
        else if (["self","target","field","shield","weather","terrain"].includes(effect)) support(a,b,id,effect,random);
        else if (effect === "protect") a.guard = true;
        else if (effect === "cleanse") a.status = null;
        else if (typeof effect === "object") {
            for (const [key,value] of Object.entries(effect)) changeStage(self ? a : b,key,value);
        } else {
            const duration = effect === "confusion" ? 2+Math.floor(random()*3) : 1+Math.floor(random()*3);
            return { effect, applied:inflict(b,effect,duration) };
        }
        return { effect };
    }
    if (move.effect === "variable") {
        const power=variablePower(id,a,b,random);
        if (power) move={...move,power};
        if (id==="SPIT_UP") a.stockpile=0;
    }
    if (move.power && a.charged && move.type==="ELECTRIC") {
        move={...move,power:move.power*2};
        delete a.charged;
    }
    const critical = !!move.power && !b.timers?.LUCKY_CHANT && random() < (a.focus?0.5:1/16);
    const amount = move.power ? damage(a,b,move,0.85+random()*0.15,critical) : specialDamage(id,a,b,move,random);
    if (b.substitute) {
        b.substitute=Math.max(0,b.substitute-amount);
        return {substitute:true};
    }
    const dealt = Math.min(amount,b.currentHp-(b.endure?1:0));
    b.currentHp -= dealt;
    if (!b.currentHp && b.bond && profile(a)===resistance.normal) a.currentHp=0;
    b.hit = { amount:dealt, category:move.category };
    return { damage:dealt, critical:critical && dealt > 0 };
}
// Chỉ thay đổi bản sao. Lệnh sai không làm mất HP hoặc giảm thời gian hồi.
function resolve(state, ids, catalog, random = Math.random) {
    const {fighters,clocks} = structuredClone(state);
    const moves = fighters.map((p,i)=>action(p,ids[i],catalog,clocks));
    const order = first(...fighters,...ids,random) ? [0,1] : [1,0];
    const events = [], used = [];
    for (const i of order) {
        const a=fighters[i], b=fighters[1-i], id=ids[i], move=moves[i];
        if (id==="pass") continue;
        if (!a.currentHp || !b.currentHp) break;
        const talking=id==="SLEEP_TALK" && a.status==="sleep";
        if (talking && a.blocked>0) a.blocked--;
        if ((!talking && !canAct(a,random)) || (id!=="basic" && restricted(a,id,move))) {
            events.push({i,skipped:true});
            continue;
        }
        used.push({uid:a.instanceId,id,turns:move.turns});
        const event=apply(a,b,id,move,random,catalog,ids[1-i]);
        // Chỉ áp hiệu ứng phụ sau khi đánh trúng và có sát thương thật.
        if(event.damage>0 && b.currentHp>0) {
            const secondary=secondaryEffects.get(id);
            if(secondary && random()<secondary.chance && inflict(b,secondary.kind,1+Math.floor(random()*3)))
                event.status=secondary.kind;
        }
        events.push({i,id,...event});
        if (talking && !a.blocked) { a.status=null; a.grace=profile(a).grace; }
        a.last=id;
    }
    for (const [i,p] of fighters.entries()) {
        if (p.seeded && p.currentHp) {
            const drained=Math.min(p.currentHp,Math.ceil(p.maxHp/8));
            p.currentHp-=drained;
            const other=fighters[1-i];
            if (other.currentHp) other.currentHp=Math.min(other.maxHp,other.currentHp+drained);
        }
        if (p.cursed) p.currentHp=Math.max(0,p.currentHp-Math.ceil(p.maxHp/4));
        endTurn(p);
        delete p.bond;
        delete p.reflectStatus;
        delete p.quickGuard;
        delete p.endure;
        delete p.guard;
        delete p.hit;
    }
    return {fighters, clocks:rules.advance(clocks,1,used), events};
}
const secondaryEffects=new Map();
for(const [kind,chance,ids] of [
    ["freeze",0.1,"ICE_BEAM ICE_PUNCH BLIZZARD POWDER_SNOW"],
    ["burn",0.1,"EMBER FLAMETHROWER FIRE_PUNCH FIRE_BLAST"],
    ["paralysis",0.1,"THUNDER_SHOCK THUNDERBOLT THUNDER_PUNCH"],
    ["paralysis",0.3,"BODY_SLAM THUNDER"],
    ["poison",0.3,"POISON_STING SLUDGE SLUDGE_BOMB"],
    ["confusion",0.1,"CONFUSION PSYBEAM"],
    ["confusion",1,"DYNAMIC_PUNCH"]
])for(const id of ids.split(" "))secondaryEffects.set(id,{kind,chance});
function choose(a,b,catalog,clocks) {
    // Không đọc lệnh của đối thủ. Đánh thường vẫn hợp lệ khi mọi chiêu đang hồi.
    let best="basic", score=Math.min(b.currentHp,damage(a,b,basic(a),0.925,false))*accuracy(a,b,basic(a));
    for (const {moveId:id} of a.moves) {
        const move=catalog[id];
        if (unavailable(id,move) || restricted(a,id,move) || clocks.get(a.instanceId)?.get(id)) continue;
        let value=0;
        if (move.power) value=Math.min(b.currentHp,damage(a,b,move,0.925,false))*accuracy(a,b,move);
        else if (effects.get(id)==="heal" && a.currentHp<a.maxHp/3) value=a.maxHp/2;
        else if (effects.get(id)==="sleep" && !b.status && !b.grace) value=b.currentHp*accuracy(a,b,move)/2;
        if (value>score) { score=value; best=id; }
    }
    return best;
}
module.exports = {basic, accuracy, first, damage, changeStage, inflict, canAct, endTurn, unavailable, resolve, choose,resistanceSettings};
