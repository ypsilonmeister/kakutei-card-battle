'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const Engine=require('../engine/engine.js'), R=require('../rules'), K=require('../game'), {defs}=require('../cards');
function fixture(opts={}){
  const rules=R.makeRules(); Object.assign(rules,opts);
  // Intentional fixture: no implicit lucky top draw or weather, opening pair retained.
  rules.initialHand=opts.initialHand??0;rules.deck=opts.deck??[];rules.environmentDeck=opts.environmentDeck??[];
  const api=Engine.createGame({rules,cardDefs:defs,players:[{id:'taxpayer'}],seed:123});
  api.start();while(api.currentPhase().id!=='work'&&!api.state.over)api.advancePhase();
  const game=K.gameFromEngine(api), p=api.currentPlayer();
  const give=id=>api.giveCard(p.id,id,'hand').uid;
  const use=id=>{const uid=give(id);const action=id[0]==='G'?'clear':'play';const res=game[action](uid);assert.equal(res.ok,true,res.reason);return uid;};
  const set=(k,n)=>R.set(api,k,n);const get=k=>R.stat(api,k);
  return {game,api,p,give,use,set,get,v:()=>game.getView()};
}
function walkTo(g,n){for(let i=1;i<n;i++){if(g.getView().choice)g.respond('hold');assert(g.endTurn().ok);}}
test('cards A–H and Q: all distinct, deck contains every intended definition and every asset key is relative',()=>{
  assert.equal(Object.keys(defs).length,42);
  const r=R.makeRules(),ids=new Set([...r.deck,...r.environmentDeck,'C1','A1']);
  assert.deepEqual(ids,new Set(Object.keys(defs)));
  for(const [id,c] of Object.entries(defs)){assert.equal(c.art,'assets/cards/'+id+'.svg');assert(c.cost.amount>=0&&c.description&&c.flavor);}
});
test('seed determinism, 5-card opening, initial choice, and only public info in live projection',()=>{
  const a=K.createGame(6),b=K.createGame(6);assert.deepEqual(a.getView(),b.getView());
  const v=a.getView();assert.equal(v.hand.length,5);assert.equal(v.turn,1);assert.equal(v.days,12);
  assert(v.hand.some(c=>c.id==='A1'));assert(v.hand.some(c=>c.id==='C1'));
  assert.equal(v.result,null);assert(!/suspicion|stopUsed|"history"|"risk"/.test(JSON.stringify(v)));assert(!('state' in a));
  const c=v.hand.find(c=>c.id==='A1');assert(a.play(c.iid).ok);assert(b.play(c.iid).ok);assert.deepEqual(a.getView(),b.getView());
  // The public copy must not mutate the next read.
  v.hand.length=0;assert(a.getView().hand.length>0);
});
test('one band stop clips an upward overshoot exactly once; negative moves/capping precise',()=>{
  const f=fixture();f.set('suspicion',28);assert.equal(R.risk(f.api,11),2);assert.equal(f.get('suspicion'),30);assert.equal(f.get('stopUsed'),1);
  f.set('suspicion',59);assert.equal(R.risk(f.api,9),9);assert.equal(f.get('suspicion'),68);
  R.risk(f.api,-200);assert.equal(f.get('suspicion'),0);assert.equal(f.get('stopUsed'),1);
  const exact=fixture();exact.set('suspicion',27);R.risk(exact.api,3);assert.equal(exact.get('suspicion'),30);assert.equal(exact.get('stopUsed'),0);
  for(const d of Object.values(defs))if(d.risk)assert(d.risk[1]<=15); // 84 never jumps straight to 100.
});
test('prior warning before the final band; audit stops all controller actions',()=>{
  const f=fixture();f.set('refund',23);f.set('stopUsed',1);f.set('suspicion',84);R.risk(f.api,15);
  assert.equal(f.v().result,null);assert(f.v().signals.at(-1).includes('調査目前'));
  R.risk(f.api,1);assert.equal(f.v().result.ending,'audit');assert.equal(f.v().result.suspicion,100);assert.deepEqual([f.v().result.refund,f.v().result.refundEstimate],[0,23]);
  const before=structuredClone(f.v());assert(!f.game.endTurn().ok);assert(!f.game.submit().ok);assert(!f.game.play(f.v().hand[0].iid).ok);assert.deepEqual(f.v(),before);
});
test('voluntary deterministic submission / all grades including overlaps / final reveal records actual deltas',()=>{
  for(const [n,blue,refund,ending] of [[0,0,0,'proper'],[60,0,15,'risky'],[99,0,15,'risky'],[99,0,14,'proper'],[99,1,20,'blue']]){
    const f=fixture();assert(!f.game.submit().ok);f.set('suspicion',n);f.set('blue',blue);f.set('refund',refund);f.set('progress',100);
    assert.equal(f.v().result,null);assert(f.v().canSubmit);assert(f.game.submit().ok);const r=f.v().result;
    assert.equal(r.ending,ending);assert(r.won);assert.equal(r.history.at(-1).value,n);assert.equal(r.suspicion,n);
  }
  const f=fixture();f.set('suspicion',29);R.risk(f.api,7);f.set('progress',100);f.game.submit();
  const h=f.v().result.history.at(-1);assert.deepEqual([h.from,h.to,h.stopped],[29,30,true]);
});
test('12-day deadline: incomplete loses, complete sends, last-day outage needs a backup',()=>{
  for(const [ready,out,guard,ending] of [[0,0,0,'deadline'],[100,0,0,'proper'],[100,1,0,'deadline'],[100,1,1,'proper']]){
    const f=fixture();walkTo(f.game,12);assert.equal(f.v().days,1);f.set('progress',ready);f.set('outage',out);f.set('eGuard',guard);
    assert(f.game.endTurn().ok);assert.equal(f.v().result.ending,ending);assert.equal(f.v().turn,12);
  }
});
test('UR keeps band offset rather than resetting, charges 30%, advances and locks all expense cards',()=>{
  for(const [n,to] of [[0,0],[24,24],[30,1],[54,24],[60,31],[80,50],[85,31],[98,43]]){
    const f=fixture();f.set('suspicion',n);f.set('refund',90);f.set('energy',10);f.use('F1');
    assert.equal(f.get('suspicion'),to);assert.equal(f.get('refund'),63);assert.equal(f.get('progress'),30);
    const a=f.v().hand.find(c=>c.id==='A1');assert(!a.playable);assert.equal(f.game.play(a.iid).ok,false);
  }
});
test('blue requires all 3 kinds, duplicates do not double-count bonus, condition search exactly once',()=>{
  const f=fixture({deck:['Q1','Q2','Q3','B1']});f.set('energy',20);f.use('C2');
  assert.equal(f.get('searched'),1);assert.equal(f.v().hand.filter(c=>c.category==='Q').length,1);f.use('C2');assert.equal(f.v().hand.filter(c=>c.category==='Q').length,1);f.use('Q1');f.use('Q1');f.use('Q2');
  assert(!f.v().blue);assert(!f.game.play(f.give('B4')).ok);f.use('Q3');assert(f.v().blue);assert.equal(f.get('refund'),5);f.use('B4');assert.equal(f.get('refund'),13);f.use('Q3');assert.equal(f.get('refund'),13);
});
test('memo, evidence and altered cost take effect only when legal; documents reverse actual expense bump',()=>{
 const f=fixture();f.set('energy',10);f.set('suspicion',29);f.use('D1');assert.equal(f.get('suspicion'),25);
 f.use('A6');assert.equal(f.get('suspicion'),30);assert.equal(f.get('lastExpense'),5);f.use('D4');assert.equal(f.get('suspicion'),25);assert(!f.game.play(f.give('D4')).ok);
 f.set('queue',1);f.set('energy',2);const c=f.v().hand.find(c=>c.id==='C1');assert.equal(c.cost,3);assert(!f.game.play(c.iid).ok);assert.equal(f.get('energy'),2);
 f.set('energy',3);assert(f.game.play(c.iid).ok);assert.equal(f.get('energy'),0);assert.equal(f.get('progress'),15);
});
test('accidents can block or be cleared; B1 resolves G1; G3 halves one eligible organizer; G2 lasts only the draw day',()=>{
 const f=fixture();f.set('energy',20);const g1=f.give('G1');assert(!f.game.play(g1).ok);assert(f.game.clear(g1).ok);
 const again=f.give('G1');f.use('B1');assert(!f.v().hand.some(c=>c.iid===again));
 f.give('G3');f.use('C1');assert.equal(f.get('progress'),7);f.use('C1');assert.equal(f.get('progress'),22);
 const pwd=f.give('G2');assert(!f.game.clear(pwd).ok);const et=f.give('Q3');assert(!f.game.play(et).ok);
 f.game.endTurn();assert(!f.v().hand.some(c=>c.iid===pwd));assert(f.game.play(et).ok);
});
test('morning event choices block unrelated action and resolve once; end view contains complete risk history',()=>{
 for(const choice of ['hold','proof']){
  const f=fixture({initialHand:1,deck:['D1'],environmentDeck:['H2']});assert(f.v().choice);assert.equal(f.v().event.id,'H2');
  assert(!f.game.endTurn().ok);assert(!f.game.submit().ok);assert(!f.game.play(f.v().hand.find(c=>c.id==='A1').iid).ok);
  assert(!f.game.respond('other').ok);assert(f.game.respond(choice).ok);assert(!f.game.respond(choice).ok);
  assert.equal(f.get('suspicion'),choice==='hold'?4:0);assert.equal(f.v().hand.some(c=>c.id==='D1'),choice==='hold');
 }
 const f=fixture({environmentDeck:['H3']});assert.equal(f.get('suspicion'),6);
});
test('daily refill, capped base energy, ephemeral walk, agency fallback, one-time deduction news and visible-but-not-exact consult',()=>{
 const f=fixture();f.set('energy',10);f.use('E2');f.game.endTurn();assert.equal(f.get('energyMax'),4);f.game.endTurn();assert.equal(f.get('energyMax'),4);
 walkTo(f.game,9);assert.equal(f.get('energyMax'),10);assert(f.v().days<=3);f.use('E3');
 f.set('progress',90);f.set('outage',1);f.use('F2');assert(f.v().canSubmit);
 f.set('taxNews',1);f.set('energy',15);f.use('B3');f.use('B3');assert.equal(f.get('refund'),9);
 f.set('suspicion',64);f.use('D3');const t=f.v().signals.at(-1);assert(t.includes('提出依頼'));assert(!t.includes('64'));assert(!f.v().result);
});
test('all five outcomes are reachable through public actions alone on the shipped seeded deck',()=>{
 const {run}=require('../scripts/simulate.cjs');
 const cases=[[1,'safe','proper'],[4,'blue','blue'],[1,'risk','risky'],[1,'blue','audit'],[2,'safe','deadline']];
 for(const [seed,strategy,ending] of cases)assert.equal(run(seed,strategy).end,ending);
});
test('seven environment cards produce distinct effects, including last-two-days outage',()=>{
 let f=fixture({environmentDeck:['H1']});assert.equal(f.get('outage'),0);
 f=fixture({environmentDeck:Array(12).fill('H1')});walkTo(f.game,11);assert.equal(f.v().days,2);assert.equal(f.get('outage'),1);
 f=fixture({environmentDeck:['H2']});assert.equal(f.v().choice,null);assert.equal(f.get('suspicion'),4);
 f=fixture({environmentDeck:['H3'],initialHand:1,deck:['D1']});assert.equal(f.get('suspicion'),0);assert(f.v().hand.some(c=>c.id==='D1'));
 f=fixture({environmentDeck:['H4']});assert.equal(f.get('energy'),4);
 f=fixture({environmentDeck:['H5']});assert.equal(f.get('taxNews'),1);
 f=fixture({environmentDeck:['H6']});assert.equal(f.get('energyMax'),1);
 f=fixture({environmentDeck:['H7']});assert.equal(f.get('queue'),1);
});
test('one card a day can be put away; accidents, pending inquiry and finished games cannot',()=>{
 const f=fixture();const a=f.give('A1'),b=f.give('A2'),acc=f.give('G1');
 assert(!f.game.discard(acc).ok);assert(!f.game.discard(-1).ok);assert(f.game.discard(a).ok);
 assert(!f.v().hand.some(c=>c.iid===a));assert(!f.game.discard(b).ok);assert(f.v().hand.every(c=>!c.discardable));
 assert.equal(f.get('suspicion'),0);assert.equal(f.get('energy'),2);assert(f.v().log.some(x=>x.text.includes('片づけた')));
 f.game.endTurn();assert(f.game.discard(b).ok);
 const q=fixture({environmentDeck:['H2'],initialHand:1,deck:['D1']});assert(q.v().choice);assert(!q.game.discard(q.v().hand[0].iid).ok);
});
test('evidence matters: one band stop still precedes an audit even at the largest expense rise',()=>{
 for(const d of Object.values(defs))if(d.category==='A')assert(d.risk[0]>=7&&d.risk[1]<=15);
 const f=fixture();f.set('suspicion',84);R.risk(f.api,15);assert.equal(f.get('suspicion'),85);assert.equal(f.v().result,null);
});
test('first filing records a settled, legal decision without a render and survives another controller',()=>{
  const f=fixture();f.set('progress',92);f.set('refund',12);f.set('energy',10);f.set('Q1',1);f.set('Q2',1);
  f.use('Q3'); // both completion and the blue refund bonus must settle first
  f.use('B4'); // no getView between the two cards
  const resumed=K.gameFromEngine(f.api);assert(resumed.submit().ok);
  assert.deepEqual(resumed.getView().result.filingComparison,{day:1,refund:17,difference:8});
});
test('complete paperwork alone is not a filing opportunity: phase, outage, inquiry and immediate audit',()=>{
  const f=fixture({environmentDeck:Array(12).fill('H1')});walkTo(f.game,11);
  f.set('progress',90);f.set('refund',12);f.use('B2');assert(!f.v().canSubmit);
  f.game.endTurn();assert(!f.v().canSubmit);f.use('F2');assert(f.v().canSubmit);f.game.endTurn();
  assert.deepEqual(f.v().result.filingComparison,{day:12,refund:15,difference:0});
  const phase=fixture();phase.set('progress',100);phase.api.advancePhase();
  assert(!phase.v().canSubmit);assert(!phase.game.submit().ok);assert.equal(phase.get('firstFilingDay'),0);
  for(const [response,expected] of [['proof',{day:1,refund:0,difference:0}],['hold',null]]){
    const q=fixture({initialHand:1,deck:['D1'],environmentDeck:['H2']});
    q.set('progress',100);q.set('suspicion',99);assert(!q.v().canSubmit);
    assert(!q.game.submit().ok);assert(q.game.respond(response).ok);
    if(response==='proof')q.game.submit();else assert.equal(q.v().result.ending,'audit');
    assert.deepEqual(q.v().result.filingComparison,expected);
  }
});
test('deadline compares to an earlier available filing only; future games do not inherit it',()=>{
  const f=fixture({environmentDeck:Array(12).fill('H1')});walkTo(f.game,10);
  f.set('refund',20);f.set('progress',85);f.use('C1');
  f.game.endTurn();f.game.endTurn();f.game.endTurn();
  const r=f.v().result;assert.deepEqual([r.ending,r.refundEstimate,r.refund,r.filingComparison],
    ['deadline',20,0,{day:10,refund:20,difference:-20}]);
  const other=fixture();walkTo(other.game,12);other.game.endTurn();assert.equal(other.v().result.filingComparison,null);
});
test('seed 7: the same opening can bank 10 on day 7 or collect 32 on day 11',()=>{
  const days=['C1','Q2','C4','C1 A2 D4','C2 Q1','A1 A6 D3','C2 A4 D2 A5 A1','E1 E2 B2 F2 D1','proof A3 A5','A1 B3 E3 G3 -F1'];
  for(const early of [true,false]){
    const game=K.createGame(7,'classic');
    for(const day of days){
      for(const id of day.split(' ')){
        const v=game.getView();
        if(id==='proof'){assert(game.respond(id).ok);continue;}
        const c=v.hand.find(c=>c.id===id.replace(/^-/,''));
        assert(c,id);assert(game[id[0]==='-'?'discard':c.accident?'clear':'play'](c.iid).ok);
        if(early&&game.getView().canSubmit)break;
      }
      if(early&&game.getView().canSubmit)break;
      assert(game.endTurn().ok);
    }
    assert(game.submit().ok);
    const v=game.getView(),r=v.result;
    assert.deepEqual([v.turn,r.ending,r.refund,r.filingComparison],
      early?[7,'proper',10,{day:7,refund:10,difference:0}]:[11,'risky',32,{day:7,refund:10,difference:22}]);
  }
});
test('行列の見積りと請求は同日だけ一致。翌朝に明示的に解除',()=>{
 const f=fixture();f.set('energy',10);f.set('queue',1);const uid=f.give('C2');
 const find=(v,id)=>v.hand.find(c=>c.iid===id);
 const c=find(f.v(),uid);assert.deepEqual([c.baseCost,c.cost],[3,4]);
 assert(f.v().activeEffects.some(e=>e.label==='行列＋1'));
 assert.deepEqual(c.forecast.find(d=>d.label==='精神力'),{label:'精神力',before:10,after:6});
 assert(f.game.play(uid).ok);assert.equal(f.v().energy,6);
 assert(f.v().log.some(e=>/会計ソフト.*基本コスト：精神力 10 → 7/.test(e.text)));
 assert(f.v().log.some(e=>e.text==='行列による整理札の追加コスト：精神力 7 → 6'));
 assert(f.game.endTurn().ok);f.set('energy',10);const id=f.give('C2');
 assert.equal(find(f.v(),id).cost,3);assert(!f.v().activeEffects.some(e=>e.label==='行列＋1'));
 assert(f.v().log.some(e=>e.text.includes('行列の追加コストを解除')));
 assert(f.game.play(id).ok);assert.equal(f.v().energy,7);
});
test('公開予測に色あせ半減・次の控除と青色ボーナス・実際の上限を反映',()=>{
 for(const [id,setup] of [['C2',f=>f.give('G3')],['B2',f=>f.set('taxNews',1)],['Q2',f=>{f.set('Q1',1);f.set('Q3',1)}],['E1',()=>{}],['E3',f=>walkTo(f.game,10)],['F1',()=>{}],['F2',()=>{}]]){
   const f=fixture();setup(f);f.set('energy',19);f.set('progress',94);f.set('refund',90);
   const iid=f.give(id),c=f.v().hand.find(c=>c.iid===iid);assert(c.playable);assert(f.game.play(iid).ok);
   const v=f.v();for(const x of c.forecast)assert.equal(x.after,v[{'精神力':'energy','進捗 (%)':'progress','還付見込み (点)':'refund'}[x.label]],id);
 }
});
test('根拠の手応えは新たな観測ではなく、経費の目安は疑惑の現在値に依存しない',()=>{
 const values=[];
 for(const n of [1,16,24]){
  const f=fixture();f.set('energy',18);f.set('suspicion',n);f.use('D1');
  let v=f.v(),card=v.hand.find(c=>c.id==='A1');
  assert.deepEqual(v.signals,[]);assert.match(v.lastEvidence,/根拠を整理.*未確認/);assert(card.protectedExpense);assert.equal(card.pressure,'強行');
  values.push([card.forecast,card.pressure,v.activeEffects,v.lastEvidence]);
  assert(f.game.play(card.iid).ok);v=f.v();
  assert(!v.activeEffects.some(e=>e.label==='根拠メモ'));assert(v.log.some(e=>e.text.includes('根拠メモを消費')));
  f.use('D3');assert.equal(f.v().lastEvidence,'');assert.match(f.v().signals.at(-1),/相談/);
 }
 assert.deepEqual(values[0],values[1]);assert.deepEqual(values[1],values[2]);
});
test('six variants occupy existing duplicate slots; color keys, morning events, seeded opening and tutor unchanged',()=>{
 const classic=R.makeRules('classic'),now=R.makeRules();assert.deepEqual(now.environmentDeck,classic.environmentDeck);assert.equal(classic.deck.length,now.deck.length);
 let different=0;classic.deck.forEach((id,i)=>{const next=now.deck[i];if(id!==next){different++;assert.equal(defs[next].slot,id);}});
 assert.equal(different,6);
 for(const d of Object.values(defs)){const pile=[...now.deck,...now.environmentDeck,'C1','A1'];assert.equal(pile.filter(x=>x===d.id).length,d.copies,d.id);}assert.deepEqual(now.deck.filter(x=>x[0]==='Q'),classic.deck.filter(x=>x[0]==='Q'));
 for(let s=0;s<20;s++)assert.deepEqual(K.createGame(s).getView().hand.map(x=>defs[x.id].slot||x.id),K.createGame(s,'classic').getView().hand.map(x=>x.id));
});
test('hold index across days and duplicates; deduction receipt chains with matched income, then real capped ledger gain',()=>{
 const f=fixture();f.set('energy',20);f.use('Q1');f.use('C5');f.game.endTurn();f.set('energy',20);f.use('Q1');assert.equal(f.get('indexTab'),1);
 f.use('Q2');assert.equal(f.get('indexTab'),0);assert.equal(f.get('receipt_index'),1);
 f.use('D5');f.use('C1');f.use('B5');assert.equal(f.get('refund'),6);assert.equal(f.get('receipt_match'),1);assert.equal(f.get('receipt_red'),1);
 const a=f.get('progress');f.give('G3');f.use('C6');assert.equal(f.get('progress')-a,10);assert.equal(f.get('receipt_proofread'),1);
 f.set('progress',100);f.set('energy',20);f.use('B2');f.use('C6');assert.equal(f.get('receipt_proofread'),1); // no false applause at cap
 f.use('B2');f.game.endTurn();f.set('energy',10);f.use('C6');assert.equal(f.get('receipt_proofread'),1);
});
test('sandglass needs an actual card drawn; urgency starts on day 10, not 9',()=>{
 const f=fixture({deck:['D1']});f.set('energy',10);f.use('E4');assert.equal(f.get('receipt_sand'),0);
 const spare=f.give('C6');assert(f.game.discard(spare).ok);f.use('E4');assert.equal(f.get('receipt_sand'),1);f.use('E4');assert.equal(f.get('receipt_sand'),1);
 walkTo(f.game,9);f.use('A7');assert.equal(f.get('refund'),2);f.game.endTurn();f.use('A7');assert.equal(f.get('refund'),6);assert.equal(f.get('receipt_late'),1);
});
test('receipt conditions and public forecasts do not change with the unobserved suspicion number',()=>{
 let ref;
 for(const hidden of [0,10,23,50,98]){
  const f=fixture();f.set('energy',20);f.set('suspicion',hidden);f.use('D5');f.use('C5');f.give('B5');const c=f.v().hand.find(c=>c.id==='B5');
  if(ref)assert.deepEqual([c.comboNotes,c.forecast],ref);else ref=[c.comboNotes,c.forecast];
  f.use('B5');assert.equal(f.v().log.filter(x=>x.kind==='combo').length,2);
  assert(!/suspicion|stopUsed|"history"|"risk"/.test(JSON.stringify(f.v())));
 }
});
