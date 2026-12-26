'use strict';
// Win/audit/score by machine policy, public view only. Not human win rates.
// usage: node scripts/balance.cjs [games]
const {createGame}=require('../game.js');
const impact=c=>{const p=c.forecast.find(x=>x.label==='進捗 (%)');return p?p.after-p.before:0;};
const BAND={'静かな机':0,'税務署からのお尋ね':1,'書類の提出依頼':2,'調査目前の空気':3};
function mulberry(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const lastBand=v=>{const s=v.signals.at(-1);if(!s)return 0;return BAND[s.split('：')[1]]??0;};
function run(seed,o){
  const g=createGame(seed),rnd=mulberry(seed^0x9e3779b9);let a=0,discards=0;
  for(let step=0;step<600;step++){
    const v=g.getView();
    if(v.result)return {r:v.result,turn:v.turn,a,discards};
    if(v.choice){g.respond(o.random?(rnd()<.5?'hold':'proof'):o.reckless?'hold':'proof');continue;}
    const canDiscard=typeof g.discard==='function';
    if(o.random){
      const acts=v.hand.filter(c=>c.playable).map(c=>()=>{if(c.category==='A')a++;return g[c.accident?'clear':'play'](c.iid);});
      if(canDiscard)for(const c of v.hand.filter(c=>c.discardable))acts.push(()=>{discards++;return g.discard(c.iid);});
      let x;
      if(v.canSubmit&&rnd()<.5)x=g.submit();
      else if(!acts.length||rnd()<.1)x=g.endTurn();
      else x=acts[Math.floor(rnd()*acts.length)]();if(!x.ok)throw Error('illegal '+x.reason);continue;
    }
    if(v.canSubmit&&v.days<=(o.submitDays??2)){g.submit();continue;}
    const stop=o.stopAt!==undefined&&lastBand(v)>=o.stopAt;
    let best=null,high=0;
    for(const c of v.hand.filter(c=>c.playable)){
      const id=c.id,cat=c.category;
      if(cat==='A'&&(o.noExpense||stop))continue;
      if(cat==='D'&&o.reckless)continue;
      if(id==='F1'&&(o.reckless||o.noF1))continue;
      let n=10;
      if(cat==='A')n=o.reckless?100:20+(id==='A6'?3:0);
      if(cat==='B')n=30;
      if(v.progress<100)n+=impact(c)*3; else if(id==='C1'||id==='C2')n=5;
      if(id==='E1'||id==='E2'||id==='E4')n=200;
      if(id==='D1')n=v.hand.some(x=>x.category==='A')&&!stop?150:12;
      if(id==='D4')n=160;
      if(id==='F1'){ if(!(o.stopAt!==undefined&&lastBand(v)>=2))continue; n=170; }
      if(id==='D3')n=o.consult?90:11;
      n-=c.cost;
      if(n>high){high=n;best=c;}
    }
    if(best){if(best.category==='A')a++;const x=g[best.accident?'clear':'play'](best.iid);if(!x.ok)throw Error('illegal '+x.reason);continue;}
    if(canDiscard&&!o.noDiscard){
      // clear one card that this policy will not use
      const junk=v.hand.filter(c=>c.discardable&&((c.category==='A'&&(o.noExpense||stop))||c.id==='B4'&&!v.blue||c.id==='G2'||(c.id==='D4'&&(o.noExpense||stop))||(c.category==='D'&&o.reckless)));
      if(junk.length){discards++;const x=g.discard(junk[0].iid);if(!x.ok)throw Error('illegal '+x.reason);continue;}
    }
    g.endTurn();
  }
  throw Error('bound');
}
const P={
  random:{random:true}, all:{}, reckless:{reckless:true}, read2:{stopAt:2}, read3:{stopAt:3}, read1:{stopAt:1}, noExpense:{noExpense:true},
};
const N=+process.argv[2]||5000;
console.log('policy     win%  audit%  dead%  score  winScore  A/game  disc');
for(const [name,o] of Object.entries(P)){
  let win=0,aud=0,dead=0,score=0,a=0,d=0;
  for(let s=1;s<=N;s++){const x=run(s,o);if(x.r.won){win++;score+=x.r.score;}if(x.r.ending==='audit')aud++;if(x.r.ending==='deadline')dead++;a+=x.a;d+=x.discards;}
  const p=n=>(n/N*100).toFixed(1).padStart(5);
  console.log(name.padEnd(10),p(win),p(aud),p(dead),(score/N).toFixed(1).padStart(6),(win?score/win:0).toFixed(1).padStart(8),(a/N).toFixed(1).padStart(8),(d/N).toFixed(1).padStart(5));
}
