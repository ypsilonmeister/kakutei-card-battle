'use strict';
/* Public projection + commands. The shared engine owns every live rule state.
 * The browser view intentionally contains neither raw effects nor raw log.
 */
(function(global){
  const node=typeof module!=='undefined'&&module.exports;
  const engine=node?require('./engine/engine.js'):global.CardBattleEngine;
  const {defs}=node?require('./cards.js'):global.KakuteiCards;
  const R=node?require('./rules.js'):global.KakuteiRules;
  const names={progress:'申告進捗',refund:'還付見込み',energy:'精神力'};
  const signed=n=>(n>0?'＋':'−')+Math.abs(n);
  function readLog(g){
    const log=[],signals=[],history=[{turn:0,from:0,to:0,value:0,label:'開業時',stopped:false}];
    let suspicion=0,stop=false,cause='準備',eventId=null,notice='申告の準備ができました。';
    const line=(turn,text,kind)=>log.push({turn,text,kind});
    function signal(t,text){signals.push(text);line(t,text,'signal');notice=text;}
    for(const e of g.state.log){
      const t=e.turn;
      if(e.type==='phase'&&e.phase==='prepare'){
        cause='朝の支度';line(t,t+'日目、机につく。','day');
      } else if(e.type==='environment.play'){
        eventId=e.card;cause=defs[e.card].name;notice='朝の出来事：《'+cause+'》';line(t,notice,'event');
      } else if(e.type==='play'){
        const d=defs[e.card];cause=d.name;notice=d.category==='G'?'《'+cause+'》を解決':'《'+cause+'》を使用';
        line(t,notice,'play');
        if(d.id==='D3')signal(t,t+'日目の相談：'+R.LABELS[R.band(suspicion)]);
      } else if(e.type==='resource'){
        if(e.resource==='stopUsed'&&e.to===1){stop=true;continue;}
        if(e.resource==='suspicion'){
          history.push({turn:t,from:e.from,to:e.to,value:e.to,label:cause,stopped:stop});stop=false;suspicion=e.to;
          if(e.to<100&&R.band(e.to)>R.band(e.from))signal(t,t+'日目の兆候：'+R.LABELS[R.band(e.to)]);
        }else if(names[e.resource]){
          line(t,names[e.resource]+' '+signed(e.to-e.from)+'（'+e.from+'→'+e.to+'）','delta');
        }else if(e.resource==='blue'&&e.to===1){notice='条件がそろい、青色申告へ切り替わった。';line(t,notice,'blue');}
        else if(e.resource==='expenseLock'&&e.to===1)line(t,'税理士に委任。今後の経費札は使えない。','note');
        else if(e.resource==='searched'&&e.to===1)line(t,'会計ソフトで未取得の青色条件札を1枚探した。','note');
        else if(e.resource==='discardUsed'&&e.to===1)line(t,'手札を1枚片づけた。','note');
        else if(e.resource==='eGuard'&&e.to===1)line(t,'代行の送信経路を確保。提出時の送信障害を回避。','note');
        else if(e.resource==='inquiry'&&e.from===1&&e.to===0){cause='お尋ねへの回答';line(t,cause,'note');}
      }
    }
    return {log,signals,history,eventId,notice};
  }
  function gameFromEngine(g){
    const p=()=>g.currentPlayer(), s=k=>R.stat(g,k);
    const fail=reason=>({ok:false,reason});
    function workPhase(){while(!g.state.over&&g.currentPhase().id!=='work')g.advancePhase();}
    function canAct(){
      if(g.state.over)return 'この申告は終了しました';
      if(s('inquiry'))return '先に朝のお尋ねに回答してください';
      if(g.currentPhase().id!=='work')return '作業時間ではありません';
      return '';
    }
    // A result-only receipt. Sample after the entire card/morning has settled,
    // at a real decision boundary, never when painting/reading the board.
    function rememberFiling(){
      if(s('firstFilingDay')||R.submitReason(g))return;
      R.set(g,'firstFilingRefund',s('refund'));
      R.set(g,'firstFilingDay',g.state.turn);
    }
    function after(command){
      return (...args)=>{const out=command(...args);if(out.ok)rememberFiling();return out;};
    }
    function act(iid,clear){
      const no=canAct();if(no)return fail(no);
      const c=p().zones.hand.find(k=>k.uid===iid);if(!c)return fail('その札は手札にありません');
      const d=defs[c.defId];if((d.category==='G')!==clear)return fail(d.category==='G'?'事故札は解決してください':'事故札ではありません');
      const why=R.liveReason(g,c);if(why)return fail(why);
      return g.playCard(p().id,c.uid);
    }
    function submit(){
      const why=R.submitReason(g);if(why)return fail(why);
      rememberFiling();
      // No random draw: the ending is a pure function of the final resources.
      R.set(g,'submitted',1);return {ok:true};
    }
    function endTurn(){
      const why=canAct();if(why)return fail(why);
      if(R.remaining(g)===1){
        if(!R.submitReason(g))return submit();
        R.set(g,'deadline',1);return {ok:true};
      }
      g.advancePhase();workPhase();return {ok:true};
    }
    function result(history){
      if(!g.state.over)return null;
      const n=s('suspicion'),blue=!!s('blue'),refund=s('refund');
      let ending,title,reason,won;
      if(n>=100){ending='audit';title='税務調査';reason='疑惑度が100に達した。申告は調査対象となった。';won=false;}
      else if(s('deadline')){ending='deadline';title='期限切れ';reason=s('progress')<100?'申告書を完成できないまま期限を迎えた。':'申告書は完成したが、送信障害を解消できず期限を迎えた。';won=false;}
      else if(blue){ending='blue';title='青色完走';reason='三つの条件を満たし、青色で申告を終えた。';won=true;}
      else if(n>=60&&refund>=15){ending='risky';title='ギリギリ踏み倒し';reason='高い疑惑と還付見込みを抱えたまま、調査の前に提出した。';won=true;}
      else{ending='proper';title='適正申告';reason='申告書を提出した。';won=true;}
      const earned=won?refund:0,day=s('firstFilingDay'),first=s('firstFilingRefund');
      const filingComparison=day?{day,refund:first,difference:earned-first}:null;
      return {ending,title,won,reason,progress:s('progress'),refund:earned,refundEstimate:refund,score:earned,blue,suspicion:n,history,filingComparison};
    }
    function getView(){
      const t=readLog(g), end=result(t.history), e=defs[t.eventId],sub=R.submitReason(g);
      const hand=p().zones.hand.map(c=>{
        const d=defs[c.defId],reason=R.liveReason(g,c),accident=d.category==='G';
        return {iid:c.uid,id:d.id,name:d.name,category:d.category,rarity:d.rarity,cost:R.nextCost(g,d),
          description:d.description,flavor:d.flavor,art:d.art,playable:!reason,reason,accident,discardable:!R.discardReason(g,c),
          cleanupCost:accident&&d.id!=='G2'?d.cost.amount:null};
      });
      let choice=null;const evidence=R.evidence(g);
      if(!end&&s('inquiry')&&evidence)choice={title:'税務署からのお尋ね',options:[
        {id:'proof',label:'《'+defs[evidence.defId].name+'》を送る'},{id:'hold',label:'手元に残す（少し疑われる）'}]};
      return {turn:g.state.turn,days:R.remaining(g),progress:s('progress'),refund:s('refund'),energy:s('energy'),energyMax:s('energyMax'),blue:!!s('blue'),
        blueConditions:['Q1','Q2','Q3'].map(id=>({id,label:defs[id].name,collected:!!s(id)})),
        signals:t.signals,notice:t.notice,deckCount:p().zones.deck.length,discardCount:p().zones.discard.length,hand,
        canSubmit:!sub,submitReason:sub,log:t.log,result:end,choice,event:e?{id:e.id,name:e.name,description:e.description,art:e.art}:null,
        effects:[s('memo')?'根拠メモ：次の経費の疑惑を半減':'',s('expenseLock')?'税理士委任：経費札は利用不可':'',
          s('taxNews')?'制度改正：次の控除で還付＋1':'',s('queue')?'行列：今日の整理コスト＋1':'',
          s('outage')?'本日は送信障害':'',s('eGuard')?'代行送信経路あり':'',s('walk')?'散歩：明日の精神力上限＋1':''].filter(Boolean)};
    }
    rememberFiling();
    return Object.freeze({getView,play:after(iid=>act(iid,false)),clear:after(iid=>act(iid,true)),endTurn:after(endTurn),submit,
      discard:after(iid=>{const why=R.discard(g,iid);return why?fail(why):{ok:true};}),
      respond:after(id=>{const why=R.respond(g,id);return why?fail(why):{ok:true};})});
  }
  function createGame(seed){
    const g=engine.createGame({seed:seed==null?Math.floor(Math.random()*0xffffffff):seed,rules:R.makeRules(),cardDefs:defs,players:[{id:'taxpayer',name:'申告者'}]});
    g.start();
    while(!g.state.over&&g.currentPhase().id!=='work')g.advancePhase();
    return gameFromEngine(g);
  }
  const api={createGame};
  // Test adapter only in Node. The browser receives no engine instance or debug API.
  if(node)module.exports={...api,gameFromEngine};
  global.Kakutei=api;
})(typeof window!=='undefined'?window:globalThis);
