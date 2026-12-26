'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {describe,changes}=require('../filing-moments');
const base={turn:4,days:9,canSubmit:false,blue:false,progress:92,energy:4,refund:11,
  hand:[{iid:'a',id:'A1',name:'文房具',category:'A'},{iid:'q',id:'Q2',name:'帳簿を揃える',category:'Q'}],signals:[],result:null,choice:null};
test('only a settled legal submission triggers the wager; simultaneous blue change is one beat',()=>{
  assert.equal(describe(base,{...base,progress:100},'play','q'),null);
  const m=describe(base,{...base,progress:100,blue:true,canSubmit:true,refund:16,energy:2},'play','q');
  assert.equal(m.title,'青色申告で提出できる');assert.match(m.detail,/還付16点を確定/);
  assert.deepEqual(m.changes.map(x=>x.label),['進捗 (%)','還付見込み (点)','精神力']);
  assert.equal(describe(base,{...base,choice:{},progress:100},'endTurn'),null);
});
test('a public signal never upgrades a consultation into an audit; unseen resources have no output channel',()=>{
  const inPlay={...base,hand:[{iid:'d',id:'D3',category:'D',name:'相談'}]};
  const after={...inPlay,signals:['4日目の相談：静かな机'],energy:3};
  const m=describe(inPlay,after,'play','d');assert.equal(m.title,'相談窓口からの返事');assert.match(m.detail,/静かな机/);
  for(const k of ['suspicion','history','stopUsed','risk']){Object.defineProperty(inPlay,k,{get(){throw Error(k);}});Object.defineProperty(after,k,{get(){throw Error(k);}});}
  assert.deepEqual(describe(inPlay,after,'play','d'),m);assert.equal(changes(inPlay,after).length,1);
});
test('passing a real payout option for another expense uses actual estimates, never a predicted audit',()=>{
  const a={...base,progress:100,canSubmit:true};const b={...a,refund:14};
  assert.match(describe(a,b,'play','a').detail,/まだ見込み額/);assert.equal(describe(a,b,'discard','a'),null);
  assert.match(describe(a,{...b,canSubmit:false,submitReason:'今日は送信障害'},'endTurn').detail,/送信障害/);
  const closed={...b,result:{ending:'audit',refundEstimate:14,refund:0}};
  assert.match(describe(a,closed,'play','a').detail,/《文房具》.*還付見込み14点/);
  assert.equal(describe(closed,closed,'play','a'),null);
});
test('new moment needs actual public receipt and never supersedes failure',()=>{
 const {achievement}=require('../filing-moments'),a={...base,log:[],hand:[{id:'B5',iid:'b'},{id:'F1',iid:'f'}]};
 const b={...a,log:[{kind:'combo',text:'入金を照合：整理札からの加算。'}]};
 assert.equal(achievement(a,a,'play','b'),null);
 assert.equal(achievement(a,b,'discard','b'),null);
 assert.equal(achievement(a,{...b,result:{ending:'audit'}},'play','b'),null);
 assert.deepEqual(achievement(a,b,'play','b'),{kind:'combo',title:'入金を照合',detail:'整理札からの加算。'});
 assert.equal(achievement(a,{...a,days:2,progress:100,canSubmit:true},'play','f').kind,'comeback');
 assert.equal(achievement(a,{...a,days:2,progress:100,canSubmit:false},'play','f'),null);
});
