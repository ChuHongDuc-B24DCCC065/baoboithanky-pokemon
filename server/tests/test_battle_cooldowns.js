"use strict";
const assert = require("node:assert/strict");
const { classify, basic, advance, rest, snapshot } = require("../../public/js/engine/pokemon/battleRules");
const catalog = require("../../public/res/pokemon/moves.json");
const overrides = { POUND: {cooldown:5} };
const pinned = snapshot(catalog,overrides);
overrides.POUND.cooldown = 1;
assert.equal(pinned.POUND.turns,5);
assert.equal(snapshot(catalog,overrides).POUND.turns,1);
for (const [power, count] of [[1,1],[50,1],[51,2],[80,2],[81,3],[110,3],[111,4],[150,4],[151,5]]) {
    assert.equal(classify("TEST",{category:"physical",power}).turns,count);
}
for (const turns of [0,1,3,5]) {
    let clocks = advance(new Map(), 1, [{uid:"A",id:"X",turns}]);
    for (let remaining = turns; remaining > 0; remaining--) {
        assert.equal(clocks.get("A").get("X"),remaining);
        clocks = advance(clocks,1,[{uid:"B",id:"X",turns}]);
    }
    assert.ok(!clocks.has("A"));
}
const initial = advance(new Map(),1,[{uid:"A",id:"X",turns:3}]);
for (const [ms,left] of [[9000,3],[10000,2],[20000,1]]) {
    const result=rest(initial,ms);
    assert.equal(result.clocks.get("A").get("X"),left);
    assert.equal(result.remainder,ms%10000);
}
assert.deepEqual(basic(["FIRE","FLYING"],10,12),{type:"FIRE",category:"special",power:40,accuracy:100,turns:0});
assert.equal(basic(["FIRE"],12,12).category,"physical");
console.log("PASS cooldown boundaries, party, reserve, rest and basic");
