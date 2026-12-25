'use strict';
// Canned legal-action policies, not human win-rate estimates. Uses only public view.
const {createGame}=require('../game.js');
const impact={C1:15,C2:20,C4:15,B2:10,Q1:8,Q2:8,Q3:8,F1:30,F2:10};
function run(seed,policy){
 const g=createGame(seed);for(let step=0;step<300;step++){
   const v=g.getView();if(v.result)return {end:v.result.ending,turn:v.turn};
   if(v.choice){g.respond(policy==='risk'||policy==='audit'?'hold':'proof');continue;}
   if(v.canSubmit&&(policy!=='risk'&&policy!=='audit'|| v.days<=2)){
     if(policy!=='blue'||v.blue||v.days===1){g.submit();continue;}
   }
   let best=null, high=-Infinity; for(const c of v.hand.filter(c=>c.playable)){
     let n=1;const id=c.id;
     if(policy==='blue'&&c.category==='Q'&&!v.blueConditions.find(q=>q.id===id).collected)n+=100;
     if(policy==='audit'&&c.category==='A')n+=100;
     if(policy==='risk'&&c.category==='A')n+=v.days>4?18:7;
     if((policy==='audit'||policy==='risk')&&(c.category==='D'||id==='F1'))n-=500;
     if(policy==='risk'&&id==='A6')n+=6;
     if(policy==='audit'&&id==='A6')n+=12;
     if(id==='C2'&&policy==='blue')n+=15;
     if(v.progress<100)n+=(impact[id]||0)*(policy==='audit'?0.06:1);
     if(id==='F1'&&policy==='blue')n-=60;
     if(c.category==='A'&&policy!=='audit'&&policy!=='risk')n-=6;
     if(c.category==='D'&&policy==='blue'&&v.days>3)n-=2;
     if(id==='E1'||id==='E2')n+=22;
     n-=c.cost*.5;
     n+=c.category==='B'&&id!=='B4'?1:0;
     if(n>high){high=n;best=c}
   }
   if(best&&high> -100){const a=best.accident?g.clear(best.iid):g.play(best.iid);if(!a.ok)throw Error('sim illegal '+a.reason);}
   else g.endTurn();
 }
 throw Error('sim bound');
}
module.exports={run};
if (require.main === module) for (const policy of ['safe','blue','risk','audit']){const counts={},example={};for(let seed=1;seed<=150;seed++){const v=run(seed,policy);counts[v.end]=(counts[v.end]||0)+1;example[v.end]??=[seed,v.turn];}console.log(policy,counts,example);}
