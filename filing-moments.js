/* Filing-desk language only. Work from two settled PUBLIC views, never the engine. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.KakuteiMoments=factory();
})(typeof globalThis!=='undefined'?globalThis:this,()=>{
  'use strict';
  function changes(a,b){
    return [['progress','進捗 (%)'],['refund','還付見込み (点)'],['energy','精神力']]
      .filter(([k])=>Number.isFinite(a[k])&&Number.isFinite(b[k])&&a[k]!==b[k])
      .map(([k,label])=>({label,before:a[k],after:b[k]}));
  }
  function describe(a,b,method,iid){
    const card=(method==='play'||method==='clear')?a.hand.find(c=>c.iid===iid):null;
    const cause=card?'《'+card.name+'》':null, delta=changes(a,b);
    const submitted=b.result;
    if(submitted){
      if(a.result)return null;
      const detail=submitted.ending==='audit'
        ?(cause?cause+'の処理後、':method==='respond'?'窓口に回答した後、':'窓口の処理後、')+'税務調査に。還付見込み'+submitted.refundEstimate+'点は獲得できなかった。'
        :submitted.ending==='deadline'?'第'+b.turn+'日を終えて受付終了。進捗'+b.progress+'％、還付見込み'+submitted.refundEstimate+'点は獲得できなかった。'
        :'第'+b.turn+'日、'+(b.blue?'青色':'白色')+'で提出。還付'+submitted.refund+'点が確定した。';
      return {title:'決着の一手',detail};
    }
    // The decision dialog takes precedence over a transient message.
    if(b.choice)return null;
    const blue=!a.blue&&b.blue,ready=!a.canSubmit&&b.canSubmit;
    const signal=b.signals.length>a.signals.length?b.signals[b.signals.length-1]:null;
    const extra=signal?' '+signal+'。':'';
    if(blue||ready) return {major:true,tone:'good',changes:delta,
      title:blue?(ready?'青色申告で提出できる':'青色申告に切り替わった'):'いまなら提出できる',
      detail:(blue?'三つの条件がそろった。':'')+(b.canSubmit?'ここで還付'+b.refund+'点を確定するか、もう一枚切るか。':'青色申告特別控除が使えるようになった。')+extra};
    if(a.canSubmit&&!b.canSubmit&&b.progress>=100) return {major:true,tone:'warning',title:'提出窓口が止まった',detail:b.submitReason,changes:delta};
    if(signal)return {major:true,tone:card?.id==='D3'?'neutral':'warning',title:card?.id==='D3'?'相談窓口からの返事':'窓口の気配が変わった',
      detail:(cause?cause+'の後に受け取った知らせ。':'')+signal+'。',changes:delta};
    if(a.canSubmit&&b.canSubmit&&b.refund>a.refund&&card?.category==='A')return {tone:'warning',title:'提出を見送り、還付を上積み',detail:cause+'を計上。まだ見込み額で、獲得点ではありません。',changes:delta};
    if(b.days===1&&a.days>1)return {major:true,tone:'warning',title:'提出期限は今日',detail:b.canSubmit?'提出できる状態です。':'今日の手番を終える前に、提出できるか確認を。',changes:[]};
    return null;
  }
  function achievement(a,b,method,iid){
    if(method!=='play'||b.result||b.choice)return null;
    const used=a.hand.find(c=>c.iid===iid);if(!used)return null;
    const hits=b.log.slice(a.log.length).filter(e=>e.kind==='combo');
    if(hits.length){const [title,...rest]=hits[0].text.split('：');
      return {kind:used.id==='A7'?'power':'combo',title:hits.length>1?title+' ＋ '+hits[1].text.split('：')[0]:title,detail:rest.join('：')};}
    if(used.id==='F1'&&b.progress>a.progress&&b.days<=3&&!a.canSubmit&&b.canSubmit)
      return {kind:'comeback',title:'閉庁前の駆け込み',detail:'委任で申告書が完成。還付を確定して提出できます。'};
    return null;
  }
  return {describe,changes,achievement};
});
