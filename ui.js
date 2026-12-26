/* Filing-desk renderer: treat getView() as the only game input, including
 * what is visible. Never read raw engine state for warnings, haptics or FX. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const categories = {A:'経費',B:'控除',C:'整理',D:'根拠',E:'時短',F:'プロ',G:'事故',H:'出来事',Q:'青色'};
  const doc = document, modal = $('modal'), body = $('modalBody');
  let game, view, dialogKind = '', actionLock = false, audio, toastTimer;
  let opener = null, closingBeat = null;
  const nowSeed = () => {
    const dst = new Uint32Array(1);
    return window.crypto?.getRandomValues ? crypto.getRandomValues(dst)[0] : Date.now() >>> 0;
  };
  const n = v => Number.isFinite(Number(v)) ? Number(v) : 0;
  const el = (tag,cls,value) => {
    const x = doc.createElement(tag); if (cls) x.className=cls;
    if(value!==undefined && value!==null) x.textContent=String(value); return x;
  };
  const set = (id,v) => { $(id).textContent = String(v ?? ''); };
  const safePath = (id,type='cards') => /^[A-Z][0-9]+$/.test(id || '') ? 'assets/'+type+'/'+id+'.svg' : '';
  const getPref = (k,fallback) => {try{return localStorage.getItem('kakutei.'+k) ?? fallback;}catch{return fallback;}};
  const savePref = (k,v) => {try{localStorage.setItem('kakutei.'+k,v);}catch{/* private browsing */}};
  let sound = getPref('sound','on') === 'on';
  let motion = getPref('motion','system');
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  function reduced(){return motion==='low'||(motion==='system'&&mq.matches);}
  const feedback = CardBattleFeedback.create({motion:()=>!reduced(),host:$('filingBeat')});
  const moments=CardBattleMoment.create({host:$('deskMoment'),motion:()=>!reduced()});
  const pack=new URLSearchParams(location.search).get('pack')==='classic'?'classic':'desk';
  function prefs(){
    doc.documentElement.dataset.motion = reduced()?'reduced':'normal';
    $('sound').setAttribute('aria-pressed',String(sound));
    $('sound').setAttribute('title','効果音：'+(sound?'オン':'オフ'));
    $('sound').querySelector('.tool-state').textContent=sound?'音 ON':'音 OFF';
    $('sound').querySelector('.tool-icon').textContent=sound?'♪':'×';
    $('motion').setAttribute('aria-pressed',String(reduced()));
    $('motion').setAttribute('title',reduced()?'演出：弱くする':'演出：通常');
    $('motion').querySelector('.tool-state').textContent=reduced()?'静止':'演出';
  }
  mq.addEventListener?.('change',prefs);
  // A short filtered noise burst: paper turning / a rubber stamp, not music.
  function sfx(kind) {
    if(!sound) return;
    try{
      const Ctx=window.AudioContext||window.webkitAudioContext;
      if(!Ctx) return; audio ||= new Ctx();
      if(audio.state==='suspended') audio.resume().catch(()=>{});
      const sec = kind==='stamp'?.105:kind==='turn'?.09:.035;
      const buffer=audio.createBuffer(1,Math.max(1,Math.round(audio.sampleRate*sec)),audio.sampleRate);
      const wave=buffer.getChannelData(0);
      for(let i=0;i<wave.length;i++) wave[i]=Math.random()*2-1;
      const src=audio.createBufferSource(), filter=audio.createBiquadFilter(), gain=audio.createGain();
      src.buffer=buffer; filter.type=kind==='stamp'?'lowpass':'bandpass';
      filter.frequency.value=kind==='stamp'?720:kind==='turn'?1550:2100;
      const t=audio.currentTime;
      gain.gain.setValueAtTime(.001,t);gain.gain.linearRampToValueAtTime(kind==='stamp'?.13:.058,t+.004);
      gain.gain.exponentialRampToValueAtTime(.001,t+sec);
      src.connect(filter);filter.connect(gain);gain.connect(audio.destination);src.start(t);
      src.onended=()=>{src.disconnect();filter.disconnect();gain.disconnect();};
    }catch{/* Audio is optional. */}
  }
  $('sound').onclick=()=>{sound=!sound;savePref('sound',sound?'on':'off');prefs();if(sound)sfx('tap');};
  $('motion').onclick=()=>{motion=reduced()?'normal':'low';savePref('motion',motion);prefs();};
  prefs();
  CardBattleReadout.preload(Object.values(KakuteiCards.defs).map(d=>d.art));
  function notify(msg) {
    if(!msg)return;set('toast',msg);$('toast').classList.add('show');clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2700);
  }
  function show(k,kicker) {
    if(!modal.open)opener=doc.activeElement;
    dialogKind=k;set('modalKicker',kicker);body.replaceChildren();
    if(!modal.open)modal.showModal();
  }
  function close(){
    if(modal.open)modal.close();
  }
  modal.addEventListener('close',()=>{
    // A new dialog may have reopened before the queued close event fires.
    if(modal.open)return;
    dialogKind='';body.replaceChildren();
    const target=opener?.isConnected?opener:$('hand').querySelector('button')||$('help');
    target?.focus({preventScroll:true});opener=null;
  });
  $('modalClose').onclick=close;
  modal.addEventListener('click',e=>{if(e.target===modal){const b=modal.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom) close();}});
  function hd(text) {const x=el('h2','modal-heading',text);x.id='modalTitle';return x;}
  function btn(label,fn,cls='action-main',id=''){
    const b=el('button',cls,label);b.type='button';if(id)b.id=id;b.onclick=fn;return b;
  }
  function actions(...buttons){const wrap=el('div','modal-actions');wrap.append(...buttons);return wrap;}
  function renderImg(img,path){
    img.hidden=!path;
    img.onerror=()=>{img.hidden=true;};
    if(path&&img.getAttribute('src')!==path)img.src=path;
  }
  function makeCard(card) {
    const b=el('button','card');b.type='button';b.dataset.iid=String(card.iid);
    b.dataset.playable=String(!!card.playable);b.dataset.cat=card.category||'';b.dataset.rarity=card.rarity||'';
    b.setAttribute('aria-label',card.name+'、'+(categories[card.category]||'')+'札。'+(card.playable?'詳細と操作':'詳細：'+(card.reason||'今は使えません')));
    const top=el('span','card-top');
    top.append(el('span','category',categories[card.category]||'札'),el('span','rarity',card.playable&&card.comboNotes.length?'連携可':card.rarity||''));
    const plate=el('span','card-plate'), img=el('img');img.alt='';img.draggable=false;
    renderImg(img,safePath(card.id));
    plate.append(img);
    const cost=card.accident?card.cleanupCost:card.cost;
    plate.append(el('span','coin',cost==null?'!':cost));
    b.append(top,plate,el('span','card-name cb-card-title',card.name),el('span','card-rule',card.description),el('span','card-blazon'));
    b.onclick=()=>{sfx('tap');cardDetail(card.iid);};
    return b;
  }
  function detailArt(id){
    const img=el('img','modal-art');img.alt='';renderImg(img,safePath(id));return img;
  }
  function cardDetail(iid){
    const card=view.hand.find(c=>String(c.iid)===String(iid));
    if(!card){notify('この札はもう手札にありません。');return;}
    show('card','CARD ARCHIVE ／ 札の詳細');
    const title=hd(card.name), badges=el('div','modal-row'), type=categories[card.category]||'手';
    badges.append(el('span','detail-badge',type+'札  ·  '+(card.rarity||'通常')),el('span','cost-pill',
      card.accident ? (card.cleanupCost==null?'手札事故':'解消に必要な精神力 '+card.cleanupCost) : '必要な精神力 '+card.cost));
    const can=card.playable&&!view.choice&&!view.result;
    body.append(el('p','modal-sub','FILE '+card.id),title,badges,detailArt(card.id),el('p','modal-copy',card.description||''));
    const readout=el('div','filing-readout');body.append(readout);
    const notes=[];
    if(card.comboNotes.length)notes.push('条件成立：'+card.comboNotes.join('・')+'。上限で増えない分は加算されません。');
    if(card.pressure)notes.push('この札の疑われやすさ：'+card.pressure+'（札自体の目安。現在の疑惑度ではありません）');
    const observed=view.signals.at(-1);
    if(card.pressure&&observed?.endsWith('調査目前の空気'))notes.push('直近の知らせは「調査目前」。この札で調査に至る可能性があります。現在値は未確認です。');
    if(card.protectedExpense)notes.push('根拠メモがこの1枚に適用されます。使用後は消費。');
    if(card.cost!==card.baseCost)notes.push('本日の行列：基本 '+card.baseCost+' ＋ 追加 1 ＝ 精神力 '+card.cost+'。翌朝に解除。');
    if(card.id==='C2'&&card.cost===card.baseCost)notes.push('現在、行列による追加コストはありません。');
    if(card.forecast.length)notes.push('数値は発動時の見込みです。');
    CardBattleReadout.render(readout,{changes:card.forecast,notes});
    if(card.flavor)body.append(el('p','modal-flavor',card.flavor));
    let why=card.reason||'この札は今は使えません。';
    if(view.choice)why='先に窓口への返答を選んでください。';
    if(view.result)why='この申告は終了しています。';
    const amount=card.accident?card.cleanupCost:card.cost;
    body.append(el('p','modal-tip'+(can?'':' error'),can?'現在の精神力 '+view.energy+' ／ 支払うコスト '+(amount??0):why));
    const go=btn(card.accident?'事故を解消する':'この札を発動',()=>act(card.accident?'clear':'play',iid),'action-main','activate');go.disabled=!can;
    if(can&&view.canSubmit&&card.category==='A')body.append(el('p','modal-tip wager-tip','いま提出すれば還付'+view.refund+'点。もう一枚、経費を計上しますか？'));
    const row=actions(btn('手札に戻る',close,'action-secondary'));
    if(!card.accident){const put=btn('片づける（1日1枚）',()=>act('discard',iid),'action-secondary','discard-card');put.disabled=!card.discardable;row.append(put);}
    row.append(go);body.append(row);
  }
  function render(prev=null){
    view=game.getView();
    set('turn',String(view.turn).padStart(2,'0'));set('days',view.days);set('progress',view.progress);set('refund',view.refund);
    set('energy',view.energy);set('energyMax','／朝 '+view.energyMax);set('deck',view.deckCount);set('discard',view.discardCount);
    $('progressFill').style.width=Math.min(100,Math.max(0,n(view.progress)))+'%';
    $('days').closest('.deadline').classList.toggle('urgent',view.days<=3);
    set('filing',view.blue?'青色申告':'白色申告');$('filing').classList.toggle('blue',!!view.blue);
    const chips=(view.blueConditions||[]).map(c=>{
      const label=(c.label||c.id||'').replace(/^《|》$/g,'').replace('e-Taxで提出する','e-Tax').replace('帳簿を揃える','帳簿');
      const li=el('li',c.collected?'done':'',label);li.setAttribute('aria-label',c.label+'：'+(c.collected?'準備済み':'未準備'));return li;});
    $('blueConditions').replaceChildren(...chips);
    if(view.event){set('eventName',view.event.name);set('eventDesc',view.event.description);set('plate',String(view.event.id||'').replace(/^H/,'').padStart(2,'0'));renderImg($('eventArt'),safePath(view.event.id));}
    else{set('eventName','窓口が開きました');set('eventDesc','きょうの手札で、申告の準備を進めましょう。');renderImg($('eventArt'),'');}
    const signal=(view.signals||[]).at(-1);set('signal',signal||'まだ知らせはありません。');
    set('evidenceReceipt',view.lastEvidence||'');$('evidenceReceipt').hidden=!view.lastEvidence;
    const currentLog=(view.log||[]).at(-1);
    const msg=view.result?view.result.title:view.choice?view.choice.title:view.notice||currentLog?.text||'手札を選んで作業開始。';
    set('headline',msg);$('headline').title=msg;
    $('headline').closest('.stage').dataset.tone=view.choice||view.days<=2?'warn':'normal';
    const recap=(view.log||[]).slice(-4).filter(item=>item.text!==msg).slice(-2).map(item=>item.text).join(' ／ ');
    set('recent',recap);$('recent').title=recap;
    $('publicStates').hidden=!view.activeEffects.length;
    CardBattleReadout.render($('publicStates'),{effects:view.activeEffects.map(x=>({label:x.label,tone:x.tone}))});
    $('energy').parentElement.title='朝の回復基準 '+view.energyMax+'。入金通知・時短札の臨時加算で、この基準を超えることがあります。';
    $('tidy').textContent=view.discardUsed?'片づけ済':'片づける';
    $('tidy').disabled=!!view.choice||!!view.result||!view.hand.some(c=>c.discardable);
    $('tidy').title='1日1枚、通常札を片づける。空いた枠は翌朝に補充。';
    const active=view.effects||[];$('effects').hidden=!active.length;set('effects','効果詳細');$('effects').title=active.join(' ／ ');$('effects').setAttribute('aria-label','有効な効果を確認：'+active.join('、'));
    const cards=(view.hand||[]).map(makeCard);
    const stock=el('div','stock-tile');stock.setAttribute('aria-hidden','true');
    const back=el('img');back.alt='';back.src='assets/card-back.svg';
    stock.append(back,el('span','','翌朝に補充'));
    $('hand').replaceChildren(...cards,stock);
    $('submit').disabled=!view.canSubmit||!!view.choice||!!view.result;
    $('submit').title=view.canSubmit?'今の申告内容を確定します':view.submitReason||'進捗100%で提出できます';
    set('submitHint',view.result?'':view.canSubmit?'提出できます':view.submitReason||'進捗100%で提出');
    set('submit',view.canSubmit?'申告を提出 ✓':'申告を提出');
    $('end').disabled=!!view.choice && !view.result;
    $('end').replaceChildren(doc.createTextNode(view.result?'結果を見る':view.days===1?'最終日を終える':'ターン終了'),el('span','',view.result?' ↗':' →'));
    $('end').title=view.days===1?'この日を終えると決着します':'翌日の朝へ進みます';
    $('choiceOpen').hidden=!view.choice||!!view.result;
    if(prev&&!reduced()&&prev.turn!==view.turn){
      const d=doc.querySelector('.dispatch');d.classList.remove('pulse');void d.offsetWidth;d.classList.add('pulse');
    }
  }
  function act(method,arg){
    if(actionLock||!game||typeof game[method]!=='function')return;
    actionLock=true;
    try{
      const previous=view, out=arg===undefined?game[method]():game[method](arg);
      if(out===false||out?.ok===false){const reason=out?.reason||'いまはこの操作を選べません。';if(modal.open)body.append(el('p','modal-tip error',reason));else notify(reason);return;}
      sfx(method==='endTurn'?'turn':'stamp');close();render(previous);
      const beat=KakuteiMoments.describe(previous,view,method,arg);
      // Small effects stay in the ledger; only actual turning points get a stamp.
      if(!view.result&&!view.choice&&(method==='play'||method==='clear')){
        const receipt=KakuteiMoments.changes(previous,view).map(c=>CardBattleReadout.formatChange(c)).join(' ／ ');
        const usedMemo=previous.hand.find(c=>c.iid===arg)?.protectedExpense;
        const note=usedMemo?'根拠メモを消費：この経費の疑惑上昇を半減':'';
        const entry=[note,receipt].filter(Boolean).join(' ／ ');
        if(entry){set('recent',entry);$('recent').title=entry;}
      }
      // A deliberate new action supersedes a previous invitation to bank a particular amount.
      feedback.clear();moments.clear();
      const receipt=KakuteiMoments.achievement(previous,view,method,arg);
      if(view.result){closingBeat=beat;resultDialog();}
      else if(view.choice)choiceDialog();
      else if(receipt&&pack==='desk'&&(receipt.kind==='comeback'||!beat||!beat.major))moments.show(receipt);
      else if(beat)feedback.show(beat);
    }catch(e){console.error('Failed to resolve action',e);close();notify('操作を反映できませんでした。履歴を確認してください。');}
    finally{actionLock=false;}
  }
  function choiceDialog(){
    if(!view?.choice)return;
    const ch=view.choice;show('choice','INQUIRY ／ 窓口への返答');
    body.append(hd(ch.title),el('p','modal-copy','窓口から返答を求められています。どちらか一つを選んでから、作業を続けてください。'));
    const group=el('div','modal-actions');(ch.options||[]).forEach((option,i)=>group.append(btn(option.label,()=>act('respond',option.id),i===0?'action-main':'action-secondary','choice-'+option.id)));body.append(group);
  }
  function listLogs(items){
    const ul=el('ul','log-list');
    for(const x of [...(items||[])].reverse()){
      const li=el('li');li.append(el('span','turn-tag','T '+String(x.turn??'–').padStart(2,'0')),el('span','',x.text??(typeof x==='string'?x:'')));ul.append(li);
    }
    return ul;
  }
  function showLog(){
    show('log','DESK RECORDS ／ 記録簿');body.append(hd('対戦履歴'),el('p','modal-copy','新しい記録から表示します。'),listLogs(view?.log),actions(btn('机に戻る',close)));
  }
  function tidyDialog(){
    show('tidy','DESK ／ 片づけ');body.append(hd('どの札を片づける？'),el('p','modal-copy','1日1枚だけ。選ぶと効果を使わず捨札に送ります。精神力は不要。空いた枠は翌朝、山札から補充します。'));
    const list=el('div','tidy-list');
    for(const c of view.hand.filter(c=>c.discardable))list.append(btn('《'+c.name+'》を片づける',()=>act('discard',c.iid),'action-secondary'));
    body.append(list,actions(btn('何もしないで戻る',close,'action-secondary')));
  }
  function effectsDialog(){
    show('effects','DESK EFFECTS ／ 状態');body.append(hd('現在の机上の効果'));
    const readout=el('div','filing-readout');body.append(readout);CardBattleReadout.render(readout,{effects:view.activeEffects});
    body.append(actions(btn('机に戻る',close)));
  }
  function rulesDialog(){
    show('help','FIELD MANUAL ／ 遊び方');body.append(hd('申告室の手引き'),el('p','modal-copy','目的は、12日のうちに書類を完成させて提出すること。もう一枚、還付を狙うか。今日のうちに机を離れるか。'));
    for(const [title,line] of [
      ['一日の仕事','朝の出来事を読み、精神力が足りる札を選んで「発動」。整理札で申告進捗を、経費札・控除札で還付見込みを伸ばす。使いたくない札は、1日1枚だけ片づけられます（事故札は除く）。手札は5枚まで。使わず残した札は持ち越し、翌朝は空いた枠だけ補充します。精神力の右側は朝の回復基準で、時短札などの臨時加算は基準を超えて使えます。'],
      ...(pack==='desk'?[['文具六景','同じ山札枚数に6種類の新札が入ります。例：整理の直後に《入金通知の突き合わせ》、その直後に《見開きの検算》。片づけは発動に含まず、札の順番は翌朝リセット。付箋や見出しは日をまたいで残ります。']]:[]),
      ['窓口の気配','強く言い切る経費札ほど疑惑を招きます。現在の数値は見えません。届いた通知と根拠札を手がかりにしてください。最終結果で数値と推移を開示します。'],
      ['青色への切替','机の右上に並ぶ条件札を揃えると、白色から青色の申告に切り替わります。手札事故の札も、タップすると解消方法を確認できます。'],
      ['提出と決着','進捗100%で「申告を提出」が使えます。提出時の調査抽選はありません。疑惑が限度に達すると即敗北。最後の日を終える前に、提出可能か確かめてください。']
    ]){const sec=el('section','modal-section');sec.append(el('h3','',title),el('p','modal-copy',line));body.append(sec);}
    body.append(el('p','modal-tip','これは架空のカードゲームです。実際の税額・申告手続きの説明ではありません。'),actions(btn('机に戻る',close)));
  }
  function restartConfirm(){
    show('restart','NEW FILE ／ 申告のやり直し');body.append(hd('新しい申告を始める？'),el('p','modal-copy','いまの手札と対戦記録を閉じ、別の山札で第1日から始めます。'),actions(btn('やめる',close,'action-secondary'),btn('最初から始める',newGame,'action-main','confirmRestart')));
  }
  function submitConfirm(){
    if(!view.canSubmit)return;
    show('submit','FILE RETURN ／ 提出確認');body.append(hd('この内容で提出する？'),el('p','modal-copy','進捗 '+view.progress+'% ／ 還付見込み '+view.refund+'点 ／ '+(view.blue?'青色':'白色')+'申告。提出後は札を使えません。'),el('p','modal-copy',view.days>1?'期限まであと'+view.days+'日あります。続ければ還付を伸ばせる一方、疑惑が増える札もあります。':'今日が最終日です。'),actions(btn('まだ作業する',close,'action-secondary'),btn('提出を確定',()=>act('submit'),'action-main','confirmSubmit')));
  }
  function finalDayConfirm(){
    show('last','LAST DAY ／ 最終日');body.append(hd('最後の日を終える？'),el('p','modal-copy',view.canSubmit?'申告できる状態です。日を終えるとこの内容で決着します。':(view.submitReason||'いまは提出できません。')+' このまま日を終えると期限切れです。'),actions(btn('机に戻る',close,'action-secondary'),btn('最終日を終える',()=>act('endTurn'),'action-main','confirmEnd')));
  }
  function resultDialog(){
    const r=view?.result;if(!r)return;
    show('result','CLOSED FILE ／ 終局記録');
    const summary=el('section','');summary.id='resultSummary';
    const banner=el('div','result-banner'+(r.won?'':' fail'));banner.append(el('p','modal-sub',r.won?'F I L E D　／　提出済':'C L O S E D　／　受付終了'),hd(r.title||r.ending||'申告終了'));summary.append(banner);
    if(closingBeat){const final=el('p','modal-tip wager-tip');final.id='closingBeat';final.append(el('strong','',closingBeat.title+'：'),doc.createTextNode(closingBeat.detail));summary.append(final);}
    if(r.reason)summary.append(el('p','modal-copy',r.reason));
    const stats=el('div','result-stats');for(const [label,value] of [['進捗',n(r.progress)+'%'],['還付',n(r.refund)+'点'],['最終疑惑度',r.suspicion??'–']]){const box=el('div');box.append(el('small','',label),el('b','',value));stats.append(box);}
    summary.append(stats,el('p','modal-tip',(r.blue?'青色':'白色')+'申告 ／ 最終日：第'+view.turn+'ターン。下の記録で、机上では見えなかった変化を確認できます。'));
    const comp=r.filingComparison;
    const receipt=el('section','filing-receipt');receipt.id='filingRecap';
    receipt.append(el('h3','','提出のタイミング'));
    if(comp){
      const change=comp.difference===0?'差なし':(comp.difference>0?'＋':'−')+Math.abs(comp.difference)+'点';
      receipt.append(el('p','','最初に提出できたのは'+comp.day+'日目。あの時点で提出なら'+comp.refund+'点。'),
        el('p','','実際の獲得は'+r.refund+'点（'+change+'）。'));
    }else{
      receipt.append(el('p','','今回は提出できるタイミングがありませんでした。'));
    }
    if(!r.won&&r.refundEstimate>0)receipt.append(el('p','modal-tip','終了時の還付見込み'+r.refundEstimate+'点は獲得点に含まれません。'));
    summary.append(receipt);
    const chart=el('figure','audit-chart');const cap=el('figcaption','','疑惑度の記録　／　手続き順');chart.append(cap);
    const points=r.history||[];const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 300 70');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');
    const ns=tag=>doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const v of [0,30,60,85,100]){const line=ns('line'),y=66-0.62*v;
      Object.entries({x1:4,x2:296,y1:y,y2:y,stroke:'#b6a88b','stroke-width':.6,'stroke-dasharray':'3 4'}).forEach(([k,v])=>line.setAttribute(k,v));svg.append(line);}
    if(points.length){const xy=points.map((p,i)=>[4+i*292/Math.max(1,points.length-1),66-.62*Math.max(0,Math.min(100,n(p.value??p.to)))]);const line=ns('polyline');
      line.setAttribute('points',xy.map(a=>a.join(',')).join(' '));line.setAttribute('fill','none');line.setAttribute('stroke','#944f39');line.setAttribute('stroke-width','2.4');svg.append(line);
      const last=xy[xy.length-1],pin=ns('circle');pin.setAttribute('cx',last[0]);pin.setAttribute('cy',last[1]);pin.setAttribute('r','3.2');pin.setAttribute('fill','#944f39');svg.append(pin);}
    chart.append(svg);summary.append(chart);
    const hist=el('details');hist.open=false;hist.append(el('summary','','疑惑度の推移を開示'));
    const ul=el('ul','history-list');
    for(const h of (r.history||[])){const li=el('li');li.append(el('span','turn-tag','T '+String(h.turn??'–').padStart(2,'0')),el('span','',(h.label||'変化')+'　'+(h.from??'–')+' → '+(h.to??h.value??'–')+(h.stopped?'（帯域ストップ）':'')));ul.append(li);}
    if(!ul.children.length)ul.append(el('li','','この申告では変化なし。'));
    hist.append(ul);summary.append(hist);
    const logs=el('details');logs.append(el('summary','','全対戦ログ'),listLogs(view.log));summary.append(logs);
    body.append(summary,actions(btn('盤面を見る',close,'action-secondary'),btn('再戦する',newGame,'action-main','newGame')));
  }
  function newGame(){
    try{
      game=window.Kakutei.createGame(nowSeed(),pack);moments.clear();closingBeat=null;feedback.clear();close();
      // close events are queued: remove the previous return's private recap
      // before painting the first turn, not on the next browser frame.
      body.replaceChildren();render();
      if(view.choice)choiceDialog();
    }catch(e){
      console.error('Game initialization failed',e);show('error','FILING DESK ／ 読込エラー');body.append(hd('対戦を準備できませんでした'),el('p','modal-copy','ゲームのファイルが揃っているか確認して、ページを再読み込みしてください。'),actions(btn('再読み込み',()=>location.reload())));
    }
  }
  $('tidy').onclick=tidyDialog;$('effects').onclick=effectsDialog;$('help').onclick=rulesDialog;$('log').onclick=showLog;$('restart').onclick=restartConfirm;$('submit').onclick=submitConfirm;$('choiceOpen').onclick=choiceDialog;
  $('end').onclick=()=>{if(view.result)resultDialog();else if(view.days===1)finalDayConfirm();else act('endTurn');};
  doc.querySelectorAll('.portrait img,.office-portrait img').forEach(img=>{img.onerror=()=>{img.hidden=true;};});
  newGame();
})();
