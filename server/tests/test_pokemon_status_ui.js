const assert = require("assert");
const fs = require("fs");
const path = require("path");
const PokemonInstance = require("../../public/js/engine/pokemon/pokemonInstance");
const PokemonUI = require("../../public/js/engine/ui/pokemonUI");

class FakeElement {
    constructor(tagName) {
        this.tagName = tagName;
        this.children = [];
        this.attributes = {};
        this.listeners = {};
        this.style = { cssText: "" };
        this.textContent = "";
    }
    appendChild(child) { this.children.push(child); return child; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    addEventListener(name, callback) { this.listeners[name] = callback; }
}

function walk(element, callback) {
    callback(element);
    element.children.forEach((child) => walk(child, callback));
}

async function run() {
    const sourceSpecies = JSON.parse(fs.readFileSync(path.join(__dirname, "../../public/res/pokemon/species.json"), "utf8"));
    const pokemon = new PokemonInstance(sourceSpecies[0], 7);
    pokemon.exp = 42;
    pokemon.takeDamage(13);
    const before = JSON.stringify(pokemon.toJSON());
    const party = [pokemon];
    const modalCalls = [];
    const ui = Object.create(PokemonUI.prototype);
    ui.game = { pokemonPartyService: { getParty: () => party } };
    ui.modalManager = { openModal: (id) => modalCalls.push(id) };
    ui.selectedPokemonInstanceId = pokemon.instanceId;

    const previousDocument = global.document;
    const previousConfirm = global.gameDialog;
    global.document = { createElement: (tagName) => new FakeElement(tagName) };
    try {
        let closeCalls = 0;
        const rendered = ui.renderStatus(() => { closeCalls++; });
        const fields = {};
        const stats = {};
        const baseStats = {};
        let expTrack = null;
        let expFill = null;
        let backButton = null;
        let closeButton = null;
        walk(rendered, (element) => {
            if (element.attributes["data-status-field"]) fields[element.attributes["data-status-field"]] = element.textContent;
            if (element.attributes["data-status-stat"]) stats[element.attributes["data-status-stat"]] = element.textContent;
            if (element.attributes["data-status-base-stat"]) baseStats[element.attributes["data-status-base-stat"]] = element.textContent;
            if (element.className === "pokemon-status-exp-track") expTrack = element;
            if (element.className === "pokemon-status-exp-fill") expFill = element;
            if (element.className === "pokemon-status-back") backButton = element;
            if (element.className === "rpg-modal-close-btn") closeButton = element;
        });

        assert.strictEqual(fields.name, pokemon.name);
        assert.strictEqual(fields.level, "Cấp: " + pokemon.level);
        assert.strictEqual(fields.exp, "EXP: 42 / 350");
        assert.strictEqual(expTrack.attributes["aria-valuemax"], "350");
        assert.strictEqual(expTrack.attributes["aria-valuenow"], "42");
        assert.strictEqual(expFill.style.cssText.includes("width: 12%"), true);
        assert.strictEqual(fields.hp, "HP: " + pokemon.currentHp + " / " + pokemon.maxHp);
        assert.strictEqual(stats.attack, String(pokemon.stats.attack));
        assert.strictEqual(stats.defense, String(pokemon.stats.defense));
        assert.strictEqual(stats.specialAttack, String(pokemon.stats.specialAttack));
        assert.strictEqual(stats.specialDefense, String(pokemon.stats.specialDefense));
        assert.strictEqual(stats.speed, String(pokemon.stats.speed));
        assert.strictEqual(stats.hp, String(pokemon.maxHp));
        assert.strictEqual(baseStats.hp, String(pokemon.baseStats.hp));
        assert.strictEqual(baseStats.attack, String(pokemon.baseStats.attack));
        assert.strictEqual(baseStats.defense, String(pokemon.baseStats.defense));
        assert.strictEqual(baseStats.specialAttack, String(pokemon.baseStats.specialAttack));
        assert.strictEqual(baseStats.specialDefense, String(pokemon.baseStats.specialDefense));
        assert.strictEqual(baseStats.speed, String(pokemon.baseStats.speed));
        assert.strictEqual(JSON.stringify(pokemon.toJSON()), before, "Opening status must not mutate Pokémon data");
        assert.strictEqual(party[0], pokemon, "Party instance identity must remain unchanged");
        assert(backButton && closeButton);
        backButton.listeners.click();
        closeButton.listeners.click();
        assert.deepStrictEqual(modalCalls, ["pokemon"]);
        assert.strictEqual(closeCalls, 1);
        assert.strictEqual(JSON.stringify(pokemon.toJSON()), before, "Status navigation must remain read-only");

        pokemon.speciesId="003";
        pokemon.level = 100;
        pokemon.exp = 0;
        const maxLevelSnapshot = JSON.stringify(pokemon.toJSON());
        const maxLevelRendered = ui.renderStatus(() => {});
        let maxExpLabel = "";
        let maxExpTrack = null;
        let maxExpFill = null;
        walk(maxLevelRendered, (element) => {
            if (element.attributes["data-status-field"] === "exp") maxExpLabel = element.textContent;
            if (element.className === "pokemon-status-exp-track") maxExpTrack = element;
            if (element.className === "pokemon-status-exp-fill") maxExpFill = element;
        });
        assert.strictEqual(maxExpLabel, "EXP: MAX");
        assert.strictEqual(maxExpTrack.attributes["aria-valuemax"], "100");
        assert.strictEqual(maxExpTrack.attributes["aria-valuenow"], "100");
        assert.strictEqual(maxExpFill.style.cssText.includes("width: 100%"), true);
        assert.strictEqual(JSON.stringify(pokemon.toJSON()), maxLevelSnapshot, "MAX rendering must remain read-only");

        global.PokeItemCatalog=require("../../public/js/engine/ui/itemCatalog");
        ui.game.inventoryService={getItemQuantity:()=>2};
        const evolutionLabels = [];
        const evolutionSelections = [];
        global.gameDialog = (message) => {
            evolutionLabels.push(message);
            return true;
        };
        ui.submitEvolution = (selection) => evolutionSelections.push(selection);
        ui.game.speciesCatalog = sourceSpecies;
        ui.game.pokemonPartyService.revision = 12;
        for (const [from, targetLabel] of [["004", "Charmeleon"], ["005", "Charizard"], ["008", "Blastoise"]]) {
            party[0] = new PokemonInstance(sourceSpecies.find((entry) => entry.id === from), 60);
            ui.selectedPokemonInstanceId = party[0].instanceId;
            let evolveButton = null;
            walk(ui.renderStatus(() => {}), (element) => {
                if (element.textContent === `Tiến hóa thành ${targetLabel}`) evolveButton = element;
            });
            assert(evolveButton);
            await evolveButton.listeners.click();
            assert.strictEqual(evolutionLabels.at(-1), `Tiến hóa ${party[0].name} thành ${targetLabel} với ${from==="004"?1:2} Đá Tiến Hóa?`);
            assert.deepStrictEqual(evolutionSelections.at(-1), {
                instanceId: party[0].instanceId, fromSpeciesId: from, itemId:"evolution_stone", expectedRevision: 12
            });
        }

        const source = fs.readFileSync(path.join(__dirname, "../../public/js/engine/ui/pokemonUI.js"), "utf8");
        assert.match(source, /data-pokemon-status-index/);
        assert.match(source, /openModal\("pokemon_status"\)/);

        // Verify CSV & species.json 6-stat sync (151 base + 13 Mega = 164, empty Type 2 handled, Total matches sum)
        assert.strictEqual(sourceSpecies.length, 164, "species.json should contain 151 base + 13 Mega Gen 1 Pokémon");
        const mew = sourceSpecies.find((s) => s.id === "151");
        assert(mew && mew.baseStats.specialAttack === 100 && mew.baseStats.specialDefense === 100 && mew.total === 600);
        assert.deepStrictEqual(mew.types, ["PSYCHIC"]);
        const megaCharizardX = sourceSpecies.find((s) => s.id === "006-mega-x");
        assert(megaCharizardX && megaCharizardX.isMega === true && megaCharizardX.baseStats.specialAttack === 130 && megaCharizardX.baseStats.specialDefense === 85 && megaCharizardX.total === 634);
        sourceSpecies.forEach((s) => {
            const sum = s.baseStats.hp + s.baseStats.attack + s.baseStats.defense +
                s.baseStats.specialAttack + s.baseStats.specialDefense + s.baseStats.speed;
            assert.strictEqual(s.total, sum, `Total mismatch for ${s.name}`);
        });

        // Verify legacy Pokémon data with single `special` stat still loads cleanly
        const legacyPokemon = PokemonInstance.fromJSON({
            speciesId: "001",
            level: 1,
            baseStats: { hp: 45, attack: 49, defense: 49, speed: 45, special: 65 }
        });
        assert.strictEqual(legacyPokemon.baseStats.specialAttack, 65);
        assert.strictEqual(legacyPokemon.baseStats.specialDefense, 65);
        assert.strictEqual(legacyPokemon.stats.specialAttack, 65);
        assert.strictEqual(legacyPokemon.stats.specialDefense, 65);

        // Verify Battle Engine getBattleDamage uses specialAttack vs specialDefense for special moves
        const MiniBattleUI = require("../../public/js/engine/ui/miniBattleUI");
        const attacker = { level: 20, stats: { attack: 50, defense: 40, specialAttack: 120, specialDefense: 60 } };
        const defender = { stats: { attack: 40, defense: 100, specialAttack: 60, specialDefense: 50 } };
        const physDmg = MiniBattleUI.prototype.getBattleDamage(attacker, defender, { category: "physical", power: 25 }, 1, 1);
        const specDmg = MiniBattleUI.prototype.getBattleDamage(attacker, defender, { category: "special", power: 25 }, 1, 1);
        assert.strictEqual(physDmg, Math.max(1, Math.floor((50 * 5) / 100) + 2));
        assert.strictEqual(specDmg, Math.max(1, Math.floor((120 * 5) / 50) + 2));

        const Party = require("../../public/js/engine/pokemon/pokemonPartyService");
        const member = { instanceId: "test", currentHp: 50, maxHp: 100 };
        const service = Object.assign(Object.create(Party.prototype), {
            party: [member], _listeners: [], _lastPassiveRecoveryAt: 1000
        });
        const hp = new FakeElement("div");
        global.document.querySelector = () => hp;
        let redraws = 0;
        const status = new PokemonUI({ pokemonPartyService: service }, {
            activeModal: "pokemon_status", registerModal() {}, showModalContent() { redraws++; }
        });
        status.selectedPokemonInstanceId = member.instanceId;
        service.processPassiveRecovery(2000);
        assert.strictEqual(hp.textContent, "HP: 51 / 100");
        assert.strictEqual(redraws, 0, "Recovery must preserve the move selector");
        service.notifyChange();
        assert.strictEqual(redraws, 1);
        console.log("Pokémon Status UI tests: 2 PASS, 0 FAIL");
    } finally {
        if (previousDocument === undefined) delete global.document;
        else global.document = previousDocument;
        if (previousConfirm === undefined) delete global.gameDialog;
        else global.gameDialog = previousConfirm;
    }
}

run().catch(error => {
    console.error("Pokémon Status UI tests failed:", error);
    process.exitCode = 1;
});
