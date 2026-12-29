(function (global) {
    "use strict";

    // Mỗi dãy bắt đầu bằng dạng bắt được. Eevee có ba đích cùng cấp.
    const chains = [
        [1,2,3],[4,5,6],[7,8,9],[10,11,12],[13,14,15],[16,17,18],
        [29,30,31],[32,33,34],[43,44,45],[60,61,62],[63,64,65],[66,67,68],
        [69,70,71],[74,75,76],[92,93,94],[147,148,149],
        ...[19,21,23,25,27,35,37,39,41,46,48,50,52,54,56,58,72,77,79,81,
            84,86,88,90,96,98,100,102,104,109,111,116,118,120,129,138,140].map(n=>[n,n+1]),
        [133,134],[133,135],[133,136]
    ];
    const stone = {26:'thunder',31:'moon',34:'moon',36:'moon',38:'fire',40:'moon',45:'leaf',
        59:'fire',62:'water',71:'leaf',91:'water',103:'leaf',121:'water',134:'water',135:'thunder',136:'fire'};
    const id=n=>String(n).padStart(3,'0');
    const defaults=chains.flatMap(chain=>chain.slice(1).map((to,i)=>Object.freeze({
        fromSpeciesId:id(chain[i]),toSpeciesId:id(to),minimumLevel:30*(i+1),
        requiredItemId:(stone[to]||'evolution')+'_stone',quantity:i+1
    })));
    let active=defaults,limits={};
    const base=Object.freeze({linear:50,curve:2,start:20,candy:200,rare:20,wild:20,training:10,dungeon:12,solo:50});
    let config=base;
    const previousSpecies=s=>defaults.find(r=>r.toSpeciesId===s)?.fromSpeciesId || null;
    // Lập chỉ mục khi nạp cấu hình để mỗi lần cộng EXP không phải duyệt hết 72 nhánh.
    const index=new Map();
    function rebuild(){
        index.clear();
        for(const rule of active){
            if(!index.has(rule.fromSpeciesId))index.set(rule.fromSpeciesId,[]);
            index.get(rule.fromSpeciesId).push(rule);
        }
    }
    rebuild();
    const branches=s=>index.get(s)||[];
    const EvolutionRules=Object.freeze({
        base,settings:()=>config,
        threshold:level=>config.linear*level+config.curve*Math.max(0,level-config.start)**2,
        list:()=>defaults.slice(), branches, previousSpecies,
        applyOverrides(values={},caps={},growth={}){
            config=Object.freeze({...base,...growth});
            limits=caps;
            active=defaults.map(r=>{
                const value=values[r.toSpeciesId];
                // Dữ liệu cũ chỉ lưu tên đá hoặc cấp. Mốc cấp cũ không được bỏ qua luật 30/60.
                const patch=typeof value==='string'?{requiredItemId:value}:typeof value==='object'?value:{};
                return Object.freeze({...r,...patch});
            });
            rebuild();
        },
        forSpecies:s=>branches(s)[0]||null,
        forStone:(s,item)=>branches(s).find(r=>r.requiredItemId===item)||null,
        cap(s){
            const next=branches(s);
            if(next.length)return next[0].minimumLevel;
            return limits[s]??(previousSpecies(s)||['144','145','146','150','151'].includes(s)?100:config.solo);
        },
        ancestorSpecies(s){
            const result=[];
            for(let a=previousSpecies(s);a;a=previousSpecies(a))result.push(a);
            return result;
        }
    });

    if (typeof module !== "undefined" && module.exports) {
        module.exports = EvolutionRules;
    } else {
        global.PokeEvolutionRules = EvolutionRules;
    }
})(typeof window !== "undefined" ? window : global);
