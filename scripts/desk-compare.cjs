'use strict';
// Same seeds, same public-only decisions, same deck length. Counts are not human win rates.
const {createGame}=require('../game');
function run(seed,pack,style,trace=false,newGame=createGame){
 const g=newGame(seed,pack),trail=[],hits=new Set();let used=new Set(),count=0;
 for(let i=0;i<260;i++){
   const v=g.getView();if(v.result)return {ending:v.result.ending,score:v.result.score,turn:v.turn,used:[...used],hits:[...hits],count,trail};
   let method,arg;
   if(v.choice){method='respond';arg=style==='risk'?'hold':'proof';}
   else if(v.canSubmit&&(v.days<=2||style==='file'))method='submit';
   else {
     let best=null,rank=-Infinity;
     for(const c of v.hand.filter(x=>x.playable)){
       const delta=k=>{const a=c.forecast.find(s=>s.label===k);return a?a.after-a.before:0;};
       let n=delta('進捗 (%)')*(style==='file'?1:.55)+delta('還付見込み (点)')*(style==='file'?.6:1.6)-c.cost*.5;
       if(c.id==='E1'||c.id==='E2'||c.id==='E4')n+=10;
       if(c.category==='A')n+=style==='risk'?15:-5;
       if(c.category==='Q'&&!v.blueConditions.find(q=>q.id===c.id).collected)n+=style==='file'?1:6;
       if(c.category==='D')n+=style==='risk'?-30:2;
       if(c.id==='F1')n-=style==='risk'?32:7;
       if(style==='desk'&&c.comboNotes?.length)n+=5;
       if(style==='desk'&&['D5','C5'].includes(c.id))n+=3;
       if(n>rank){best=c;rank=n;}
     }
     const tidy=style==='desk'&&best?.id==='E4'&&v.deckCount&&!v.discardUsed&&v.hand.find(x=>x.discardable&&(x.category==='A'||(x.id==='B4'&&!v.blue)));
     if(tidy){method='discard';arg=tidy.iid;}
     else if(best&&rank>0){method=best.accident?'clear':'play';arg=best.iid;}
     else {const c=v.hand.find(x=>x.discardable&&(x.category==='A'&&style!=='risk'||x.id==='B4'&&!v.blue||x.id==='D4'));if(c){method='discard';arg=c.iid;}else method='endTurn';}
   }
   const played=v.hand.find(c=>c.iid===arg),x=arg===undefined?g[method]():g[method](arg);
   if(!x.ok)throw Error(x.reason);if(method==='play'||method==='clear')used.add(played.id);
   const b=g.getView(),newHits=b.log.slice(v.log.length).filter(x=>x.kind==='combo');newHits.forEach(x=>hits.add(x.text.split('：')[0]));count+=newHits.length;
   if(trace)trail.push([method,played?.id||arg||'',...newHits.map(x=>x.text)]);
 }
 throw Error('unfinished');
}
module.exports={run};
if(require.main===module){
 const n=Number(process.argv[2]||300);
 for(const style of ['file','desk','risk'])for(const pack of ['classic','desk']){
   const ends={},hits={},uses={};let score=0,total=0;
   for(let seed=1;seed<=n;seed++){
     const s=run(seed,pack,style);ends[s.ending]=(ends[s.ending]||0)+1;for(const k of s.hits)hits[k]=(hits[k]||0)+1;
     for(const k of s.used)uses[k]=(uses[k]||0)+1;score+=s.score;total+=s.count;
   }
   console.log(JSON.stringify({style,pack,n,ends,avgScore:+(score/n).toFixed(2),total,hits,uses:Object.fromEntries(['A7','B5','C5','C6','D5','E4'].map(k=>[k,uses[k]||0]))}));
 }
}
