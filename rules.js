'use strict';
/* Solo rules pack for card-battle-engine. No mutable state outside the engine. */
(function(global){
  const {defs}=typeof module!=='undefined'&&module.exports?require('./cards.js'):global.KakuteiCards;
  const DAYS=12, BANDS=[0,30,60,85], LABELS=['静かな机','税務署からのお尋ね','書類の提出依頼','調査目前の空気'];
  const band=n=>n>=85?3:n>=60?2:n>=30?1:0;
  const stat=(g,k)=>g.getResource(g.currentPlayer(),k);
  const set=(g,k,n)=>g.setResource(g.currentPlayer(),k,n);
  const add=(g,k,n)=>g.addResource(g.currentPlayer(),k,n);
  const randint=(g,lo,hi)=>lo+Math.floor(g.rng()*(hi-lo+1));
  const hand=g=>g.currentPlayer().zones.hand;
  const covered=(g,id)=>stat(g,id)>0;
  const has=(g,id)=>hand(g).some(c=>c.defId===id);
  const evidence=g=>hand(g).find(c=>c.defId.startsWith('D'));
  const nextCost=(g,def)=>def.cost.amount+(def.category==='C'?stat(g,'queue'):0);
  function move(g,from,to,n=1){if(n>0)g.applyEffect({op:'card.move',from,to,which:'last',amount:n},g.currentPlayer());}
  // The engine moves zone ends only. Temporarily lift intervening cards,
  // move one match, then restore order; never splice its internal arrays.
  function take(g,from,to,pred){
    const z=g.currentPlayer().zones[from];const index=z.findLastIndex(pred);
    if(index<0)return false;
    const top=z.length-1-index;move(g,from,'buffer',top);move(g,from,to);move(g,'buffer',from,top);return true;
  }
  function boundedDraw(g,n){
    const count=Math.min(n,5-hand(g).length,g.currentPlayer().zones.deck.length);
    if(count>0)g.drawCards(g.currentPlayer(),count);
  }
  function risk(g,amount){
    const old=stat(g,'suspicion'), raw=Math.max(0,Math.min(100,old+amount));
    const next=BANDS[band(old)+1];let target=raw;
    if(!stat(g,'stopUsed')&&next!==undefined&&raw>next){
      target=next;set(g,'stopUsed',1);
    }
    set(g,'suspicion',target);
    return target-old;
  }
  function liveReason(g,card){
    if(g.state.over)return 'この申告は終了しました';
    if(stat(g,'inquiry'))return '先に朝のお尋ねに回答してください';
    if(g.currentPhase().id!=='work')return '作業時間ではありません';
    const d=defs[card.defId],id=d.id,r=stat.bind(null,g);
    if(id==='G2')return '翌朝に自動で解決します';
    if(d.category==='A'&&r('expenseLock'))return '税理士に委任した後は経費札を使えません';
    if(id==='B4'&&!r('blue'))return '青色条件を3種類そろえてください';
    if(id==='E3'&&remaining(g)>3)return '残り3日以下で使えます';
    if(id==='D4'&&!r('lastExpense'))return '同じ日に経費札を使った直後だけ有効です';
    if((id==='F2'||id==='Q3')&&has(g,'G2'))return 'パスワードを思い出すのは翌朝です';
    if(nextCost(g,d)>r('energy'))return '精神力があと'+(nextCost(g,d)-r('energy'))+'必要です';
    return '';
  }
  // Public-only conditions. The preview and resolver share this calculation;
  // true trigger records are written only when a bonus actually lands.
  const receipts={
    index:['見出しから青色へ','見出しを使い、新しい青色条件の進捗に加算。'],
    match:['入金を照合','整理の直後に入金通知の数字が揃った。'],
    proofread:['左右一致','控除の直後に見開きを検算。進捗に上乗せ。'],
    red:['朱筆の拾い上げ','付箋のついた控除に還付を加算。'],
    sand:['空いた机にもう一枚','片づけのあと、砂時計で実際に1枚引いた。'],
    late:['終電精算','残り3日以内の撤収費を上積み。']
  };
  function combo(g,d){
    const s=k=>stat(g,k);
    return {index:d.category==='Q'&&!s(d.id)&&!!s('indexTab'),
      red:d.category==='B'&&!!s('redTab'),match:d.id==='B5'&&!!s('wasC'),
      proofread:d.id==='C6'&&!!s('wasB'),late:d.id==='A7'&&remaining(g)<=3,
      sand:d.id==='E4'&&!!s('discardUsed')&&g.currentPlayer().zones.deck.length>0};
  }
  function delta(g,d,mods){
    const fade=d.category==='C'&&has(g,'G3');
    const total=(d.progress||0)+(mods.index?6:0)+(mods.match?6:0)+(mods.proofread?10:0);
    return {prog:fade?Math.floor(total/2):total,
      refund:(d.refund||0)+(mods.red?2:0)+(mods.match?2:0)+(mods.late?2:0)+(d.category==='B'&&stat(g,'taxNews')?1:0)};
  }
  function workCard(g,ctx,eff){
    const d=defs[eff.id],id=d.id,p=ctx.actor;
    const prev=stat(g,'lastExpense');set(g,'lastExpense',0);
    if(d.category==='C'&&stat(g,'queue'))add(g,'energy',-1);
    const mods=combo(g,d),{prog,refund}=delta(g,d,mods),p0=stat(g,'progress'),r0=stat(g,'refund');
    const landed={}; // A capped bonus that changes nothing is not celebrated.
    for(const k of Object.keys(mods))if(mods[k]&&k!=='sand'){
      const plain=delta(g,d,{...mods,[k]:false});
      landed[k]=Math.min(100,p0+prog)>Math.min(100,p0+plain.prog)||Math.min(9999,r0+refund)>Math.min(9999,r0+plain.refund);
    }
    if(mods.index)set(g,'indexTab',0);if(mods.red)set(g,'redTab',0);
    set(g,'wasC',Number(d.category==='C'));set(g,'wasB',Number(d.category==='B'));
    if(d.category==='C'&&prog){
      take(g,'hand','discard',c=>c.defId==='C3');
      take(g,'hand','discard',c=>c.defId==='G3');
    }
    if(d.category==='B'&&stat(g,'taxNews'))set(g,'taxNews',0);
    if(prog)add(g,'progress',prog);if(refund)add(g,'refund',refund);
    if(d.risk){
      let n=randint(g,...d.risk);
      if(d.category==='A'&&stat(g,'memo')){n=Math.ceil(n/2);set(g,'memo',0);}
      const applied=risk(g,n);if(d.category==='A')set(g,'lastExpense',applied);
    }
    if(d.draw)boundedDraw(g,d.draw);
    if(d.category==='Q'){
      set(g,id,1);
      if(!stat(g,'blue')&&['Q1','Q2','Q3'].every(q=>covered(g,q))){set(g,'blue',1);add(g,'refund',5);}
    }
    switch(id){
      case 'B1': take(g,'hand','discard',c=>c.defId==='G1');break;
      case 'C2':{
        if(!stat(g,'searched')&&hand(g).length<5){
          const found=take(g,'deck','hand',c=>c.defId[0]==='Q'&&!covered(g,c.defId)&&!has(g,c.defId));
          if(found)set(g,'searched',1);
        }
        break;
      }
      case 'D1':risk(g,-4);set(g,'memo',1);break;
      case 'D2':risk(g,-9);break;
      case 'D4':risk(g,-prev);break;
      case 'C5':set(g,'indexTab',1);break;
      case 'D5':risk(g,-4);set(g,'redTab',1);break;
      case 'E4':add(g,'energy',1);
        if(mods.sand){const n=hand(g).length;boundedDraw(g,1);landed.sand=hand(g).length>n;}
        break;
      case 'E1':add(g,'energy',1);break;
      case 'E2':set(g,'walk',1);boundedDraw(g,1);break;
      case 'E3':add(g,'energy',3);break;
      case 'F1':{
        const n=stat(g,'suspicion'),b=band(n);
        // Keep the offset within the lower band where possible. No zero reset.
        if(b>0){const to=b===3?1:b-1;const newVal=Math.min(BANDS[to+1]-1,BANDS[to]+Math.max(1,n-BANDS[b]));risk(g,newVal-n);}
        set(g,'expenseLock',1);add(g,'progress',30);set(g,'refund',Math.floor(stat(g,'refund')*7/10));break;
      }
      case 'F2':set(g,'eGuard',1);break;
    }
    for(const k of Object.keys(landed))if(landed[k])add(g,'receipt_'+k,1);
  }
  // One non-accident card a day may be put away unused, so a hand full of
  // expense slips no longer forces the player to gamble or stall.
  function discardReason(g,card){
    if(g.state.over)return 'この申告は終了しました';
    if(stat(g,'inquiry'))return '先に朝のお尋ねに回答してください';
    if(g.currentPhase().id!=='work')return '作業時間ではありません';
    if(defs[card.defId].category==='G')return '事故札は片づけられません';
    if(stat(g,'discardUsed'))return '片づけは1日1枚までです';
    return '';
  }
  function discard(g,uid){
    const card=hand(g).find(c=>c.uid===uid);
    if(!card)return 'その札は手札にありません';
    const why=discardReason(g,card);if(why)return why;
    take(g,'hand','discard',c=>c.uid===uid);set(g,'discardUsed',1);
    return '';
  }
  function remaining(g){return Math.max(0,DAYS-g.state.turn+1);}
  function submitReason(g){
    if(g.state.over)return 'この申告は終了しました';
    if(stat(g,'inquiry'))return '先に朝のお尋ねに回答してください';
    if(g.currentPhase().id!=='work')return '作業時間ではありません';
    if(stat(g,'progress')<100)return '進捗100％で提出できます';
    if(stat(g,'outage')&&!stat(g,'eGuard'))return '今日は送信障害。e-Tax代行送信で回避できます';
    return '';
  }
  function morningCard(g,ctx,eff){
    switch(eff.id){
      case 'H1':if(remaining(g)<=2)set(g,'outage',1);break;
      case 'H2':if(evidence(g))set(g,'inquiry',1);else risk(g,4);break;
      case 'H3':risk(g,evidence(g)?-3:6);break;
      case 'H4':add(g,'energy',2);break;
      case 'H5':set(g,'taxNews',1);break;
      case 'H6':set(g,'energyMax',Math.max(1,stat(g,'energyMax')-2));set(g,'energy',stat(g,'energyMax'));break;
      case 'H7':set(g,'queue',1);break;
    }
  }
  function respond(g,id){
    if(g.state.over||!stat(g,'inquiry'))return '回答待ちのお尋ねはありません';
    const e=evidence(g);
    if(id!=='hold'&&(id!=='proof'||!e))return '回答を選んでください';
    set(g,'inquiry',0);
    if(id==='proof')take(g,'hand','discard',c=>c.uid===e.uid);
    else risk(g,4);
    return '';
  }
  function makeRules(pack='desk'){
    const deck=[],environmentDeck=[];
    for (const d of Object.values(defs)) {
      if(d.slot)continue;
      const variant=Object.values(defs).find(x=>x.slot===d.id);
      const n=d.copies+(variant?variant.copies:0)-(d.id==='C1'||d.id==='A1'?1:0);
      for(let i=0;i<n;i++)(d.category==='H'?environmentDeck:deck).push(i===0&&pack!=='classic'&&variant?variant.id:d.id);
    }
    const defsR={energy:[0,20],energyMax:[0,10],progress:[0,100],refund:[0,9999],firstFilingDay:[0,DAYS],firstFilingRefund:[0,9999],suspicion:[0,100],lastExpense:[0,100]};
    for(const k of ['submitted','deadline','blue','Q1','Q2','Q3','stopUsed','memo','expenseLock','eGuard','walk','queue','taxNews','outage','inquiry','searched','discardUsed','indexTab','redTab','wasC','wasB'])defsR[k]=[0,1];
    for(const k of Object.keys(receipts))defsR['receipt_'+k]=[0,64];
    return {
      resources:Object.entries(defsR).map(([id,[min,max]])=>({id,min,max,initial:0,scope:'player'})),
      playerZones:['deck','hand','field','discard','buffer'],environmentZones:['deck','discard'],
      initialHand:3,handLimit:5,deck,environmentDeck,
      phases:[{id:'prepare',actor:'current'},{id:'morning',actor:'environment'},{id:'work',actor:'current'}],
      handlers:{workCard,morningCard},
      hooks:{onPhaseEnter(g,phase){
        if(phase.id!=='prepare'||g.state.over)return;
        const p=g.currentPlayer();
        if(g.state.turn===1){g.giveCard(p.id,'C1','hand');g.giveCard(p.id,'A1','hand');}
        else {while(take(g,'hand','discard',c=>c.defId==='G2')){/* one-day accident */}boundedDraw(g,5-hand(g).length);}
        const cap=Math.min(10,g.state.turn+1+stat(g,'walk'));
        for(const k of ['walk','queue','outage','inquiry','lastExpense','discardUsed','wasB','wasC'])set(g,k,0);
        set(g,'energyMax',cap);set(g,'energy',cap);
      }},
      winConditions:[
        {id:'audit',check:s=>s.players[0].resources.suspicion>=100?{winner:'all-lose'}:null},
        {id:'filed',check:s=>s.players[0].resources.submitted?{winner:'taxpayer'}:null},
        {id:'deadline',check:s=>s.players[0].resources.deadline?{winner:'all-lose'}:null}
      ]
    };
  }
  const lib={combo,delta,receipts,makeRules,stat,set,add,band,LABELS,BANDS,DAYS,remaining,risk,nextCost,liveReason,submitReason,evidence,respond,discard,discardReason};
  if(typeof module!=='undefined'&&module.exports)module.exports=lib;
  global.KakuteiRules=lib;
})(typeof window!=='undefined'?window:globalThis);
