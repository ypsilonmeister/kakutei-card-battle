'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createGame}=require('../game');
test('legal public forecasts match settled values across 450 seeded games (including morning and accident modifiers)',()=>{
  const keys={'精神力':'energy','進捗 (%)':'progress','還付見込み (点)':'refund'};
  const ids=new Set(),endings=new Set();let checked=0;
  for(let seed=1;seed<=450;seed++){
    const g=createGame(seed);let r=seed;const random=()=>((r=(1664525*r+1013904223)>>>0)/0x100000000);
    for(let step=0;step<300;step++){
      const v=g.getView();
      if(v.result){endings.add(v.result.ending);break;}
      if(v.choice){g.respond(random()<.5?'hold':'proof');continue;}
      if(v.canSubmit&&(v.days===1||random()<.07)){g.submit();continue;}
      const legal=v.hand.filter(c=>c.playable);
      if(legal.length&&random()<.88){
        const c=legal[Math.floor(random()*legal.length)];
        const out=g[c.accident?'clear':'play'](c.iid);assert(out.ok,out.reason);
        const after=g.getView();
        for(const [label,k] of Object.entries(keys)){
          const expected=c.forecast.find(d=>d.label===label)?.after??v[k];
          assert.equal(expected,after[k],`seed ${seed}, day ${v.turn}, ${c.id}, ${label}`);
        }
        ids.add(c.id);checked++;
      }else if(v.hand.some(c=>c.discardable)&&random()<.4){g.discard(v.hand.find(c=>c.discardable).iid);}
      else g.endTurn();
    }
    assert(g.getView().result,'unfinished game: '+seed);
  }
  assert.equal(ids.size,28); // G2 resolves automatically and has no play forecast.
  assert.equal(endings.size,5);assert(checked>=10000);
});
