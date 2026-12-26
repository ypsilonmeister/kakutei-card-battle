'use strict';
// End-to-end assertions against the actual rendered HTML and pointer controls.
// The seeded Node controller is separate from the browser; compare every visible
// state after clicking its corresponding UI action, not by mutating browser state.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const {createGame} = require('../game.js');
const source=pathToFileURL(path.join(__dirname,'..','index.html')).href;
const impact={C1:15,C2:20,C4:15,B2:10,Q1:8,Q2:8,Q3:8,F1:30,F2:10};
async function start(browser,width,height,seed) {
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,reducedMotion:'reduce'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(n=>{window.crypto.getRandomValues=a=>{a.fill(n);return a;};},seed);
  await page.goto(source);await page.locator('#hand button').first().waitFor();
  return {page,errors,model:createGame(seed)};
}
async function checkView(p,v) {
  for(const [id,n] of [['days',v.days],['progress',v.progress],['refund',v.refund],['energy',v.energy]])
    assert.equal(Number(await p.locator('#'+id).textContent()),n,`${id} mismatch`);
  const cards=await p.locator('#hand button[data-iid]').evaluateAll(a=>a.map(x=>x.dataset.iid));
  assert.deepEqual(cards,v.hand.map(c=>String(c.iid)),'hand order/identity mismatch');
  assert.equal(await p.locator('#submit').isEnabled(),!!v.canSubmit&&!v.choice&&!v.result,'submission availability mismatch');
  if(!v.result){
    assert.equal(await p.locator('#resultSummary, #filingRecap, #closingBeat').count(),0,'result-only information must not be mounted');
    const live=await p.locator('.cb-feedback-live').textContent();
    assert.doesNotMatch(live,/疑惑度[：: 　±＋－]*[0-9０-９]|suspicion|stopUsed|risk[.:]/i);
    const labels=await p.locator('.cb-feedback__label').allTextContents();
    assert(labels.every(x=>['進捗 (%)','還付見込み (点)','精神力'].includes(x)));
  }
}
async function issue(p,m,method,arg) {
  const v=m.getView();
  const played=(method==='play'||method==='clear')?v.hand.find(c=>c.iid===arg):null;
  if(method==='play'||method==='clear'){
    const c=p.locator(`#hand button[data-iid="${String(arg)}"]`);
    await c.click();assert(await p.locator('#activate').isEnabled(),'legal card action disabled');
    if(v.canSubmit&&played.category==='A')assert.match(await p.locator('#modal .wager-tip').innerText(),new RegExp('いま提出すれば還付'+v.refund+'点'));
    await p.locator('#activate').click();
  }else if(method==='discard'){
    await p.locator(`#hand button[data-iid="${String(arg)}"]`).click();
    assert(await p.locator('#discard-card').isEnabled(),'discard disabled');await p.locator('#discard-card').click();
  }else if(method==='respond'){
    await p.locator('#choice-'+arg).click();
  }else if(method==='submit'){
    await p.locator('#submit').click();await p.locator('#confirmSubmit').click();
  }else if(method==='endTurn'){
    await p.locator('#end').click();if(v.days===1)await p.locator('#confirmEnd').click();
  }
  const out=arg===undefined?m[method]():m[method](arg);assert(out.ok,out.reason);
  const next=m.getView();await checkView(p,next);
  if(!v.canSubmit&&next.canSubmit&&!next.result&&!next.choice){
    assert.match(await p.locator('.cb-feedback__title').textContent(),/提出できる/);
    assert.match(await p.locator('.cb-feedback-live').textContent(),new RegExp('還付'+next.refund+'点を確定'));
    assert.equal(await p.locator('.cb-feedback').getAttribute('data-motion'),'false');
    const accessible=await p.locator('.cb-feedback').evaluate(el=>{
      const r=el.getBoundingClientRect(),st=window.getComputedStyle(el);
      const overlaps=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
      return !el.hidden&&st.pointerEvents==='none'&&r.width>0&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&
        !['#submit','#end','#hand button'].some(s=>[...document.querySelectorAll(s)].some(x=>overlaps(r,x.getBoundingClientRect())));
    });assert(accessible,'the two choices and hand must remain visible with the receipt');
    await snap(p,'filing-choice-'+p.viewportSize().width);
  }else if(v.canSubmit&&next.canSubmit&&v.refund!==next.refund&&!next.result){
    assert.doesNotMatch(await p.locator('.cb-feedback-live').innerText(),new RegExp('還付'+v.refund+'点を確定'));
  }
  if(next.result){
    assert(await p.locator('#closingBeat').isVisible());
    assert.equal(await p.locator('.cb-feedback-live').textContent(),'');
  }
}
async function resolveChoice(p,m) {
  if(m.getView().choice)await issue(p,m,'respond','proof');
}
async function layout(p,w,h) {
  const bounds=await p.evaluate(()=>({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,bodyHeight:document.body.scrollHeight,controls:['restart','end','submit','help','log','sound','motion'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return {id,x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height};}),badImages:[...document.images].filter(i=>!i.hidden&&i.getAttribute('src')&&(!i.complete||!i.naturalWidth)).map(i=>i.getAttribute('src'))}));
  assert(bounds.width<=w&&bounds.height<=h&&bounds.bodyHeight<=h,`page overflow ${JSON.stringify(bounds)}`);
  for(const c of bounds.controls)assert(c.w>0&&c.h>0&&c.x>=-1&&c.y>=-1&&c.right<=w+1&&c.bottom<=h+1,`outside viewport ${JSON.stringify(c)}`);
  assert.deepEqual(bounds.badImages,[],'card artwork broken');
  console.log(`layout ${w}x${h}: scroll ${bounds.width}x${bounds.height}; all 7 controls reachable`);
}
async function snap(p,name){if(process.env.SCREENSHOT_DIR){fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,name+'.png')});}}
async function safeWin(p,m) {
  for(let step=0;step<300;step++){
    const v=m.getView();if(v.result)return v.result;
    if(v.choice){await issue(p,m,'respond','proof');continue;}
    if(v.canSubmit){await issue(p,m,'submit');continue;}
    let best=null,high=-Infinity;
    for(const c of v.hand.filter(c=>c.playable)){
      let score=1;if(v.progress<100)score+=impact[c.id]||0;
      if(c.category==='A')score-=6;
      if(c.id==='E1'||c.id==='E2')score+=22;
      score-=c.cost*.5;if(c.category==='B'&&c.id!=='B4')score+=1;
      if(score>high){high=score;best=c;}
    }
    if(best&&high>-100)await issue(p,m,best.accident?'clear':'play',best.iid);
    else await issue(p,m,'endTurn');
  }
  throw Error('match did not terminate');
}
(async()=>{
 const executablePath=process.env.CHROMIUM_EXECUTABLE;
 const browser=await chromium.launch({headless:true,...(executablePath?{executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote']}: {})});
 try {
   for(const [w,h] of [[390,844],[360,740],[1363,936]]){
     const {page:p,errors,model:m}=await start(browser,w,h,123);
     await resolveChoice(p,m);await checkView(p,m.getView());await layout(p,w,h);await snap(p,`kakutei-${w}`);
     const c=m.getView().hand.find(c=>!c.playable&&!c.accident)||m.getView().hand[0];
     await p.locator(`#hand button[data-iid="${c.iid}"]`).click();assert(await p.locator('#modal').isVisible());assert.equal(await p.locator('#activate').isEnabled(),c.playable);await snap(p,`detail-${w}`);await p.locator('#modalClose').click();
     await p.locator('#help').click();assert.match(await p.locator('#modal').textContent(),/架空のカードゲーム/);await p.locator('#modalClose').click();
     await p.locator('#log').click();assert.match(await p.locator('#modal').textContent(),/対戦履歴/);await p.locator('#modalClose').click();
     await resolveChoice(p,m);
     await issue(p,m,'discard',m.getView().hand.find(c=>c.discardable).iid);
     assert(m.getView().hand.every(c=>!c.discardable),'second discard allowed on the same day');
     assert.deepEqual(errors,[]);await p.close();
   }
   {
     const {page:p,errors,model:m}=await start(browser,390,844,1);const r=await safeWin(p,m);
     assert(r.won&&r.ending==='proper',`expected proper filing, got ${r.ending}`);
     assert.match(await p.locator('#resultSummary').textContent(),/最終疑惑度/);assert.match(await p.locator('#resultSummary').textContent(),new RegExp(r.title));
     assert.deepEqual(r.filingComparison,{day:8,refund:10,difference:0});
     assert.match(await p.locator('#filingRecap').innerText(),/8日目。あの時点で提出なら10点。/);
     assert.match(await p.locator('#filingRecap').innerText(),/獲得は10点（差なし）/);
     await snap(p,'win-390');console.log(`winning browser match: ${r.title} (${r.progress}% / refund ${r.refund} / final suspicion ${r.suspicion})`);
     await p.locator('#newGame').click();assert.equal(Number(await p.locator('#days').textContent()),12);assert.equal(Number(await p.locator('#progress').textContent()),0);
     assert.deepEqual(errors,[]);await p.close();
   }
   {
     const {page:p,errors,model:m}=await start(browser,360,740,123);
     for(let i=0;i<20&&!m.getView().result;i++){await resolveChoice(p,m);await issue(p,m,'endTurn');}
     const r=m.getView().result;assert(r&&!r.won&&r.ending==='deadline');assert.match(await p.locator('#resultSummary').textContent(),/期限切れ/);assert.match(await p.locator('#filingRecap').innerText(),/提出できるタイミングがありません/);await snap(p,'loss-360');console.log('losing browser match: deadline + result history');assert.deepEqual(errors,[]);await p.close();
   }
   // Repeatable first-filing wager: seed 1 can bank 20 on day 8, but this
   // route plays on and is audited on day 10 with an estimate of 29.
   {
     const {page:p,errors,model:m}=await start(browser,360,740,1);
     const days=['A1 -D3','','C4','C1 A1','Q1 Q1 B1 -D3','C1 C1 F2 D1','A3 A5 B3','B2 C1 A1 G1','E2 A1 A4 C4 Q2','E3 E1 E2 A5'];
     for(const [i,line] of days.entries()){
       for(const token of line.split(' ').filter(Boolean)){
         const discard=token.startsWith('-'),id=discard?token.slice(1):token;
         const c=m.getView().hand.find(c=>c.id===id);assert(c,token);
         await issue(p,m,discard?'discard':c.accident?'clear':'play',c.iid);
       }
       if(i<days.length-1)await issue(p,m,'endTurn');
     }
     assert.equal(m.getView().result.ending,'audit');
     assert.match(await p.locator('#closingBeat').innerText(),/《.+?》の処理後、税務調査に。還付見込み29点/);
     const recap=await p.locator('#filingRecap').innerText();
     assert.match(recap,/8日目。あの時点で提出なら20点。/);
     assert.match(recap,/実際の獲得は0点（−20点）/);
     assert.match(recap,/終了時の還付見込み29点/);
     await snap(p,'audit-recap-360');
     await p.locator('#newGame').click();
     assert.equal(await p.locator('#filingRecap').count(),0);
     assert.equal(Number(await p.locator('#progress').textContent()),0);
     assert.deepEqual(errors,[]);await p.close();
   }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
