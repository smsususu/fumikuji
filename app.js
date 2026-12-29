"use strict";
// 『ふみくじ文庫』（2026-12-17 ひとくち文庫から改名）ランダム無限＋検証ログ
// 表紙（初回のみ）→ ランダムな掌編（タップ送り）→ 開示 → 次のランダム作品（上限なし）
const WORKS = window.ATOGAKI_WORKS || [];
const BY_ID = new Map(WORKS.map((w) => [w.id, w]));
const STATE_KEY = "hitokuchi_state_v2";
const GENRE_KEY = "hitokuchi_genre";        // 3本線メニューで選んだジャンル（2026-12-20）
const RESUME_KEY = "hitokuchi_resume_v1";   // 読みかけをジャンル（文庫＝小説／随筆／詩集）ごとに持つ
const GENRES = ["all","小説","随筆","詩"];
const LOG_KEY = "atogaki_log";
const UID_KEY = "atogaki_uid";
const GROUP_KEY = "atogaki_group";
// 引っ越しの引き継ぎ（2026-12-16、2026-12-17 改名で追加）。古い smsususu.github.io/hitokuchi/ と hitokuchibunko.com の引き継ぎページが
// 「#import=…」を付けてここ（fumikuji.com）へ送ってくる。この端末にまだ記録がないときだけ、いいね・履歴・読んだ数・記録用の番号などを取り込む
(function importFromOldSite(){
  const m=/^#import=([A-Za-z0-9_-]+)$/.exec(location.hash||"");
  if(!m)return;
  try{
    let b=m[1].replace(/-/g,"+").replace(/_/g,"/");while(b.length%4)b+="=";
    const bin=atob(b),txt=typeof TextDecoder!=="undefined"?new TextDecoder().decode(Uint8Array.from(bin,(c)=>c.charCodeAt(0))):decodeURIComponent(escape(bin));
    const d=JSON.parse(txt);
    if(d&&d.v===1&&!localStorage.getItem(STATE_KEY)){
      if(typeof d.state==="string"){const st=JSON.parse(d.state);if(st&&typeof st==="object"&&!Array.isArray(st))localStorage.setItem(STATE_KEY,d.state);}
      if(typeof d.uid==="string"&&/^[A-Za-z0-9-]{1,40}$/.test(d.uid))localStorage.setItem(UID_KEY,d.uid);
      if(d.group==="a"||d.group==="b")localStorage.setItem(GROUP_KEY,d.group);
      if(typeof d.fontsize==="string"&&/^[a-z]{1,12}$/.test(d.fontsize))localStorage.setItem("atogaki_fontsize",d.fontsize);
      if(d.theme==="light"||d.theme==="dark")localStorage.setItem("atogaki_theme",d.theme);
    }
  }catch(e){}
  try{history.replaceState(null,"",location.pathname+location.search);}catch(e){}
})();
const LOG_MAX = 500;

const state = {
  genre: "小説",   // "all"（小説・随筆＝文庫）| "小説" | "随筆" | "詩"
  resume: {},     // {bunko:{id,page}, essay:{id,page}, poem:{id,page}}
  mode: "random", // "random" | "reread"
  currentId: null,
  page: 0,
  pages: [],
  bag: [],        // まだ出していない作品id（シャッフル袋）
  shelf: {},      // id -> {liked, saved, finished, dropped}
  readCount: 0,   // 読了＋離脱の累計
  reads: [],      // 読んだ（読了・やめた）時刻の記録。読書の足あと用
  history: [],    // 読書履歴 [{id,t}]（新しい順）。読み終えた作品と「作者を見て次へ」でやめた作品
  shownId: null,
  shownAt: 0,
};
const el = {};
["progress","menu-button","home","home-search","home-search-input","home-hint","home-intro","titlepage","titlepage-back","titlepage-title","titlepage-open","home-resume","reader-back","home-random","home-essay","home-poem","stats","stats-total","stats-week","stats-streak","stats-back",
 "library","library-heading","library-list","library-prev","library-page-info","library-next","library-back","reader","reader-head","page-text","page-indicator",
 "reveal","reveal-count","reveal-title","reveal-author","reveal-ai-label","reveal-footer","reveal-like","reveal-like-label","reveal-share","reveal-next","reveal-home","toast",
 "sheet-backdrop","sheet-search","search-input","sheet-home","sheet-liked","sheet-history","sheet-stats","sheet-settings","settings","settings-back","sheet-close"].forEach((id)=>{el[id]=document.getElementById(id);});

// ---- ページ分割（既存ロジック再利用） ----
// 本文は縦書き（2026-12-15）。1ページの高さを決めて --page-h に入れ、横幅に収まる分だけを1ページにする
// パソコンの広い画面（マウスで操作する幅900px以上）。style.css の同じ条件と合わせる（2026-12-16）
const WIDE_QUERY="(min-width: 900px) and (hover: hover) and (pointer: fine)";
function isWide(){try{return !!(window.matchMedia&&window.matchMedia(WIDE_QUERY).matches);}catch(e){return false;}}
function textLimit(){
  const app=document.getElementById("app");
  const appH=app.clientHeight, appW=app.clientWidth;
  let pageH=Math.max(200,Math.floor(appH-48-40-36-appH*0.05));
  // 広い画面では1行が長くなりすぎないように、1ページの高さを620pxまでにする（文庫本の1行くらい）
  const wide=isWide();
  if(wide)pageH=Math.min(pageH,620);
  document.documentElement.style.setProperty("--page-h",pageH+"px");
  // 左右の余白：スマホは28pxずつ、広い画面はめくるボタンの分をあけて96pxずつ
  return appW-(wide?192:56)-8;
}
function getProbe(){
  let probe=document.getElementById("page-probe");
  if(!probe){probe=document.createElement("div");probe.id="page-probe";probe.className="page-text";probe.setAttribute("aria-hidden","true");document.getElementById("app").appendChild(probe);}
  return probe;
}
// 読み仮名：本文の「｜親字《よみ》」を <ruby> にして置く（文字はすべて textContent で入れ、HTMLとしては読まない）
const RUBY_RE=/｜([^《]*)《([^》]*)》/g;
function plainText(s){return String(s).replace(RUBY_RE,"$1");}
// 青空文庫の繰り返し記号「／＼」「／″＼」は、縦書き用の「〳〵」「〴〵」で出す（表示だけ。本文のデータは変えない）
function kunoji(t){return t.replace(/／″＼/g,"〴〵").replace(/／＼/g,"〳〵");}
function fillText(node,str){
  str=kunoji(String(str));
  node.textContent="";
  let i=0;
  for(const m of String(str).matchAll(RUBY_RE)){
    if(m.index>i)node.appendChild(document.createTextNode(str.slice(i,m.index)));
    const r=document.createElement("ruby");r.appendChild(document.createTextNode(m[1]));
    const rt=document.createElement("rt");rt.textContent=m[2];r.appendChild(rt);
    node.appendChild(r);i=m.index+m[0].length;
  }
  if(i<str.length)node.appendChild(document.createTextNode(str.slice(i)));
}
// 最後のページは、画面と同じ「—了—」の印を付けて測る（本文だけで測ると印が画面の外に出る）
function fitsWithMark(probe,text,limit){
  fillText(probe,text);
  const m=document.createElement("span");m.className="end-mark";m.textContent="—了—";probe.appendChild(m);
  return probe.offsetWidth<=limit;
}
// 1文（詩は1行）だけで印が入らないとき、読点や改行の後ろで2つに分ける（読み仮名の付いた語は割らない）
function splitForMark(text){
  const atoms=text.match(/｜[^《]*《[^》]*》|[\s\S]/g)||[];
  if(atoms.length<2)return null;
  let cut=0;
  for(let i=atoms.length-1;i>=Math.ceil(atoms.length/2);i--){if(/[、。！？\n　]/.test(atoms[i-1])){cut=i;break;}}
  if(!cut)cut=atoms.length-Math.max(1,Math.floor(atoms.length/4));
  return [atoms.slice(0,cut).join(""),atoms.slice(cut).join("")];
}
// 1行だけで幅に収まらない長い詩の行を、読み仮名の付いた語を割らないよう複数行に分ける
function wrapLongPoemLine(probe,line,limit){
  let atoms=line.match(/｜[^《]*《[^》]*》|[\s\S]/g)||[line];
  const out=[];
  while(atoms.length){
    const whole=atoms.join("");
    fillText(probe,whole);
    if(probe.offsetWidth<=limit){out.push(whole);break;}
    let lo=1,hi=atoms.length;
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2);
      fillText(probe,atoms.slice(0,mid).join(""));
      if(probe.offsetWidth<=limit)lo=mid;else hi=mid-1;
    }
    out.push(atoms.slice(0,lo).join(""));
    atoms=atoms.slice(lo);
  }
  return out;
}
// 詩：縦書きなので1行＝1列。行（改行）単位で詰め、あふれたら直前の連の切れ目（空行）で区切る。行頭の字下げは保持
function splitPoem(body){
  const probe=getProbe(), limit=textLimit();
  const trim=(t)=>t.replace(/^\n+/,"").replace(/\n+$/,"");
  const fits=(t)=>{fillText(probe,trim(t));return probe.offsetWidth<=limit;};
  const hasLayout=limit>0&&probe.offsetHeight>0;
  if(!hasLayout)return [trim(body)];
  const lines=[];
  for(const raw of body.split("\n")){
    if(raw.trim()!==""&&!fits(raw))lines.push(...wrapLongPoemLine(probe,raw,limit));
    else lines.push(raw);
  }
  const pages=[];let cur=[];
  for(const line of lines){
    if(cur.length&&!fits(cur.concat(line).join("\n"))){
      let cut=-1;
      for(let i=cur.length-1;i>0;i--){if(cur[i].trim()===""){cut=i;break;}}
      if(cut>0){
        const head=cur.slice(0,cut),tail=cur.slice(cut+1);
        if(tail.length>0&&fits(tail.concat(line).join("\n"))){pages.push(head);cur=tail;}
        else{pages.push(cur);cur=[];}
      }else{pages.push(cur);cur=[];}
    }
    if(!(cur.length===0&&line.trim()===""))cur.push(line);
  }
  if(cur.length)pages.push(cur);
  // 最後のページには「—了—」が入るので、入らなければ最後の連（なければ最後の1行、1行だけなら行の後半）を次のページへ
  let last=pages[pages.length-1];
  while(last&&!fitsWithMark(probe,trim(last.join("\n")),limit)){
    let rest;
    if(last.length>1){
      let cut=-1;for(let i=last.length-1;i>0;i--){if(last[i].trim()===""){cut=i;break;}}
      if(cut<=0)cut=last.length-1;
      pages[pages.length-1]=last.slice(0,cut);
      rest=last.slice(cut).filter((l,i)=>i>0||l.trim()!=="");
    }else{
      const two=splitForMark(last[0]);
      if(!two)break;
      pages[pages.length-1]=[two[0]];rest=[two[1]];
    }
    if(!rest.length)break;
    pages.push(rest);last=rest;
  }
  return pages.map((l)=>trim(l.join("\n"))).filter((x)=>x);
}
function splitIntoPages(body,isPoem){
  if(isPoem)return splitPoem(body);
  const probe=getProbe(), limit=textLimit();
  const trim=(t)=>t.replace(/^\n+/,"").replace(/\n+$/,"");
  const fits=(t)=>{fillText(probe,trim(t));return probe.offsetWidth<=limit;};
  const hasLayout=limit>0&&probe.offsetHeight>0; // 試験環境など、測れないときは1文ずつ
  let units=body.match(/[^。！？]+[。！？]+[」』）)]*|[^。！？]+$/g)||[body];
  // 1文が1ページに入りきらないときは、入るところで割る（読み仮名の付いた語は割らない）
  if(hasLayout){
    const out=[];
    for(const u of units){
      if(fits(u)){out.push(u);continue;}
      let atoms=u.match(/｜[^《]*《[^》]*》|[\s\S]/g);
      while(atoms.length){
        let lo=1,hi=atoms.length;
        while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(fits(atoms.slice(0,mid).join("")))lo=mid;else hi=mid-1;}
        out.push(atoms.slice(0,lo).join(""));atoms=atoms.slice(lo);
      }
    }
    units=out;
  }
  const pages=[];let current=[];
  for(const u of units){
    if(current.length&&!fits(current.join("")+u)){pages.push(current);current=[u];}else current.push(u);
  }
  if(current.length)pages.push(current);
  if(hasLayout){
    // 最後のページには「—了—」が入るので、入らなければ後ろの文を次のページへ
    let last=pages[pages.length-1];
    while(!fitsWithMark(probe,trim(last.join("")),limit)){
      if(last.length>1)pages.push([last.pop()]);
      else{
        const two=splitForMark(last[0]);
        if(!two)break;
        pages[pages.length-1]=[two[0]];pages.push([two[1]]);
      }
      last=pages[pages.length-1];
    }
    // 最後のページが一言だけにならないよう、入るなら前のページの終わりの文も一緒に送る
    while(pages.length>1&&last.join("").trim().length<20){
      const prev=pages[pages.length-2];
      if(prev.length<2||!fitsWithMark(probe,trim(prev[prev.length-1]+last.join("")),limit))break;
      last.unshift(prev.pop());
    }
    if(pages.length>1){
      const tail=pages[pages.length-1].join(""),prev=pages[pages.length-2].join("");
      if(tail.length<60&&fitsWithMark(probe,trim(prev+tail),limit))pages[pages.length-2].push(...pages.pop());
    }
  }else if(pages.length>1&&pages[pages.length-1].join("").length<60&&fits(pages[pages.length-2].join("")+pages[pages.length-1].join(""))){
    pages[pages.length-2].push(...pages.pop());
  }
  return pages.map((p)=>trim(p.join("")));
}

// ---- 検証: 群分けとログ ----
function resolveGroup(){
  let group=null;
  try{
    const param=new URLSearchParams(location.search).get("g");
    if(param==="a"||param==="b"){group=param;localStorage.setItem(GROUP_KEY,group);}
    else{const saved=localStorage.getItem(GROUP_KEY);if(saved==="a"||saved==="b")group=saved;}
  }catch(e){}
  return group||"a";
}
const GROUP="a"; // 全員後出し（2026-12-14決定。検証の群分けは廃止）
// 受け取り口（Apps Scriptウェブアプリ）。読書ログの自動送信といいねの集計に使う（感想は2026-12-15に廃止）。
// 空文字にすると端末内保存のみに戻る。
const COMMENT_ENDPOINT="https://script.google.com/macros/s/AKfycbxCQtwRFoDiUKUogteM1LF_RGU6UJhthAm9LQ23I9x3kKY_6KD3cJPL5-IiJS9ScMI/exec";
// ---- 開発用の端末の印と、来た経路（2026-12-21）----
// ?dev=1 で開いた端末は「開発用」として記録し（?dev=0 で解除）、読者記録の送信だけを止める。保存・履歴・ホームは通常どおり。
// 来た経路：?from=（英数字・ハイフン・アンダースコア、24文字まで）、なければ参照元のホスト名（自サイトや空は direct）。初回の経路は一度だけ保存し上書きしない。
const DEV_KEY="hitokuchi_dev_v1";
const FROM_KEY="hitokuchi_from_v1";
const OWN_HOSTS=["fumikuji.com","hitokuchibunko.com","smsususu.github.io"];
let IS_DEV=false,FROM_FIRST="direct",FROM_SESSION="direct";
(function initDevAndFrom(){
  let q=null;
  try{q=new URLSearchParams(location.search);}catch(e){}
  try{
    const dv=q&&q.get("dev");
    if(dv==="1")localStorage.setItem(DEV_KEY,"1");
    else if(dv==="0")localStorage.removeItem(DEV_KEY);
    IS_DEV=localStorage.getItem(DEV_KEY)==="1";
  }catch(e){IS_DEV=!!(q&&q.get("dev")==="1");}
  let param="";
  try{const f=q&&q.get("from");if(f&&/^[A-Za-z0-9_-]+$/.test(f))param=f.slice(0,24);}catch(e){}
  let ref="direct";
  try{
    if(document.referrer){
      const h=new URL(document.referrer).hostname.toLowerCase().replace(/^www\./,"");
      const me=(location.hostname||"").toLowerCase().replace(/^www\./,"");
      if(h&&h!==me&&!OWN_HOSTS.includes(h))ref=h.slice(0,60);
    }
  }catch(e){}
  FROM_SESSION=param||ref;
  try{
    const saved=localStorage.getItem(FROM_KEY);
    if(saved)FROM_FIRST=saved;
    else{FROM_FIRST=FROM_SESSION;localStorage.setItem(FROM_KEY,FROM_FIRST);}
  }catch(e){FROM_FIRST=FROM_SESSION;}
  // ?dev と ?from は記録に使った後はURLから消す（共有に紛れないように）。# 以降（引き継ぎ）はそのまま
  try{
    if(q&&(q.has("dev")||q.has("from"))&&history.replaceState){
      q.delete("dev");q.delete("from");
      const rest=q.toString();
      history.replaceState(history.state,"",location.pathname+(rest?"?"+rest:"")+location.hash);
    }
  }catch(e){}
  if(IS_DEV){
    try{
      const b=document.createElement("div");
      b.id="dev-badge";b.textContent="dev";b.setAttribute("aria-hidden","true");
      b.style.cssText="position:fixed;left:6px;bottom:6px;z-index:2147483647;font:13px/1 sans-serif;color:#000;background:#fff;border:1px solid #000;padding:2px 5px;opacity:.85;pointer-events:none";
      document.body.appendChild(b);
    }catch(e){}
  }
})();
function getUid(){
  try{
    let uid=localStorage.getItem(UID_KEY);
    if(!uid){uid=(window.crypto&&crypto.randomUUID)?crypto.randomUUID().slice(0,8):Math.random().toString(36).slice(2,10);localStorage.setItem(UID_KEY,uid);}
    return uid;
  }catch(e){return "unknown";}
}
function localDate(ts){const d=new Date(ts);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;}
function loadLog(){try{return JSON.parse(localStorage.getItem(LOG_KEY)||"[]");}catch(e){return[];}}
// 版の区別（2026-12-21）：題名の画面を挟む版は ui="cover1"。以前の版の記録には ui がない（＝旧）。全ての送信に付ける
const UI_VER="cover1";
const LOG_SEND_TYPES=new Set(["open","cover","show","finish","drop","like","unlike","relike","share"]);
function logEvent(type,data){
  const event=Object.assign({t:Date.now(),type},data||{});
  try{const ev=loadLog();ev.push(event);localStorage.setItem(LOG_KEY,JSON.stringify(ev.slice(-LOG_MAX)));}catch(e){}
  // 読書ログの自動送信（何もしなくても集計できるように）。高頻度イベントは送らない。
  // 失敗しても読書は止めない（no-corsで成否は見ない）。
  if(COMMENT_ENDPOINT&&!IS_DEV&&LOG_SEND_TYPES.has(type)){
    try{
      fetch(COMMENT_ENDPOINT,{method:"POST",mode:"no-cors",keepalive:true,headers:{"Content-Type":"text/plain"},
        body:JSON.stringify({kind:"log",v:2,uid:getUid(),group:GROUP,event,from:FROM_FIRST,from_session:FROM_SESSION,ui:UI_VER})}).catch(()=>{});
    }catch(e){}
  }
}
function secsSinceShown(){return state.shownAt?Math.round((Date.now()-state.shownAt)/1000):null;}
// ---- 状態保存 ----
function saveState(){
  if(state.mode==="random"&&state.currentId&&BY_ID.has(state.currentId)){
    state.resume[cardOfWork(BY_ID.get(state.currentId))]={id:state.currentId,page:state.page,t:Date.now()};
    try{localStorage.setItem(RESUME_KEY,JSON.stringify(state.resume));}catch(e){}
  }
  try{localStorage.setItem(STATE_KEY,JSON.stringify({currentId:state.currentId,page:state.page,bag:state.bag,works:WORKS.length,shelf:state.shelf,readCount:state.readCount,history:state.history,reads:state.reads}));}catch(e){}
  try{if(window.FumikujiSync)window.FumikujiSync.changed();}catch(e){} // ログイン中だけクラウドへ（2026-12-24）
}
function loadState(){
  try{
    const saved=JSON.parse(localStorage.getItem(STATE_KEY)||"null");if(!saved)return;
    if(saved.currentId&&BY_ID.has(saved.currentId))state.currentId=saved.currentId;
    if(typeof saved.page==="number")state.page=saved.page;
    if(Array.isArray(saved.bag))state.bag=saved.bag.filter((id)=>BY_ID.has(id)&&inGenre(BY_ID.get(id)));
    if(saved.shelf&&typeof saved.shelf==="object")state.shelf=saved.shelf;
    for(const id of Object.keys(state.shelf))ensureShelf(id); // 前の版の形を今の形にそろえる
    if(typeof saved.readCount==="number")state.readCount=saved.readCount;
    if(Array.isArray(saved.reads))state.reads=saved.reads.filter((t)=>typeof t==="number"&&t>0);
    if(Array.isArray(saved.history))state.history=saved.history.filter((h)=>h&&BY_ID.has(h.id));
    else{
      // 読書履歴を持っていない前の版から：読み終えた作品を履歴に入れる（読んだ順は分からないので作品順）
      state.history=Object.keys(state.shelf).filter((id)=>BY_ID.has(id)&&state.shelf[id].finished).map((id)=>({id,t:0}));
    }
    // 足あとの記録を持っていない前の版から：履歴の時刻を使う
    if(!Array.isArray(saved.reads))state.reads=state.history.map((h)=>h.t).filter((t)=>t>0).sort((a,b)=>a-b);
    if(saved.works!==WORKS.length)addNewWorksToBag(); // 作品数が変わった最初の1回だけ
  }catch(e){}
}

// ---- ランダム抽選（シャッフル袋） ----
function inGenre(w){return state.genre==="all"?w.genre!=="詩":w.genre===state.genre;} // すべて＝小説・随筆から抽選（文庫カードのまま）。詩は含まない
function cardOfWork(w){return w.genre==="詩"?"poem":w.genre==="随筆"?"essay":"bunko";}
const CARDS=["bunko","essay","poem"],CARD_GENRE=["小説","随筆","詩"];
function cardOfGenre(){return state.genre==="詩"?"poem":state.genre==="随筆"?"essay":"bunko";}
function loadResume(){
  try{state.resume=JSON.parse(localStorage.getItem(RESUME_KEY)||"{}")||{};}catch(e){state.resume={};}
  // 読みかけの記録がまだない端末（前の版から）は、いまの作品を読みかけにする
  // 文庫に入っていた随筆の読みかけは、随筆の側へ移す（2026-12-20）
  for(const k of Object.keys(state.resume)){const r=state.resume[k];if(r&&BY_ID.has(r.id)){const c=cardOfWork(BY_ID.get(r.id));if(c!==k){delete state.resume[k];if(!state.resume[c])state.resume[c]=r;}}}
  if(!Object.keys(state.resume).length&&state.currentId&&BY_ID.has(state.currentId)){state.resume[cardOfWork(BY_ID.get(state.currentId))]={id:state.currentId,page:state.page};}
}
function resumeOne(card){
  const r=state.resume&&state.resume[card];
  if(!r||!BY_ID.has(r.id))return null;
  const sh=ensureShelf(r.id);
  if(cardOfWork(BY_ID.get(r.id))!==card||sh.finished||sh.dropped)return null;
  return r;
}
// 「すべて」の文庫カードは小説・随筆の両方から抽選するので、新しい方の読みかけを使う
function resumeFor(card){
  const a=resumeOne(card);
  if(card==="bunko"&&state.genre==="all"){const b=resumeOne("essay");if(b&&(!a||(b.t||0)>(a.t||0)))return b;}
  return a;
}
function refillBag(excludeId){
  const ids=WORKS.filter(inGenre).map((w)=>w.id).filter((id)=>id!==excludeId);
  state.bag=spreadAuthors(shuffle(ids));
}
function shuffle(ids){
  for(let i=ids.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
  return ids;
}
// 同じ作者に偏らず・なるべく続けて出ないように並べ替える（2026-12-26）
// 1巡目は全作者を均等に1本ずつ出し、2巡目以降は直前3本を避けつつ残り本数の多い作者を優先する
// 袋は後ろから引く（pop）ので、出す順に並べてから逆にする
function spreadAuthors(ids){
  const byAuthor=new Map();
  for(const id of ids){
    const a=BY_ID.get(id).author;
    if(!byAuthor.has(a))byAuthor.set(a,[]);
    byAuthor.get(a).push(id);
  }
  const out=[],recent=[];
  const push=(a)=>{
    const list=byAuthor.get(a);
    out.push(list.pop());
    if(!list.length)byAuthor.delete(a);
    recent.push(a);
    if(recent.length>3)recent.shift();
  };
  // 1巡目：全ユニーク作者を重複なく1本ずつ
  const round=shuffle([...byAuthor.keys()]);
  while(round.length){
    let i=round.findIndex((a)=>!recent.includes(a));
    if(i<0)i=0;
    push(round.splice(i,1)[0]);
  }
  // 2巡目以降：直前3本を避けつつ残り本数の多い作者を優先（同数はシャッフル順）
  while(byAuthor.size){
    const avail=shuffle([...byAuthor.keys()]);
    const nonRecent=avail.filter((a)=>!recent.includes(a));
    const pool=nonRecent.length?nonRecent:avail;
    let best=pool[0],bestCount=byAuthor.get(best).length;
    for(let i=1;i<pool.length;i++){
      const c=byAuthor.get(pool[i]).length;
      if(c>bestCount){best=pool[i];bestCount=c;}
    }
    push(best);
  }
  return out.reverse();
}
// 作品が増えたとき、引きかけの袋にも新しい作品を混ぜる（混ぜないと、袋が空になるまで出てこない）
function addNewWorksToBag(){
  if(!state.bag.length)return;
  const seen=new Set(state.bag);
  for(const h of state.history)seen.add(h.id);
  for(const id of Object.keys(state.shelf))seen.add(id);
  if(state.currentId)seen.add(state.currentId);
  const fresh=WORKS.filter((w)=>inGenre(w)&&!seen.has(w.id)).map((w)=>w.id);
  if(fresh.length)state.bag=spreadAuthors(shuffle(state.bag.concat(fresh)));
}
function drawNext(){
  if(!state.bag.length)refillBag(state.currentId);
  return state.bag.pop();
}

// ---- 画面 ----
const SCREENS=["home","titlepage","stats","settings","library","reader","reveal"];
function showScreen(name){
  if(el.toast&&el.toast.classList.contains("toast-long"))hideToast(); // 画面が変わったら底本・出典の詳細は閉じる
  for(const s of SCREENS)el[s].hidden=s!==name;
  renderProgress(name);
}
function renderProgress(screenName){
  el.progress.innerHTML="";
  if(screenName!=="reader")return; // 感想画面では進み具合の線を出さない（2026-12-15）
  const total=Math.max(state.pages.length,1);
  for(let i=0;i<total;i++){
    const seg=document.createElement("div");seg.className="segment";
    if(screenName==="reveal"||i<state.page)seg.classList.add("done");
    else if(i===state.page)seg.classList.add("current");
    el.progress.appendChild(seg);
  }
}
function currentWork(){return BY_ID.get(state.currentId);}
function startWork(id,page,mode){
  state.mode=mode||"random";state.currentId=id;
  state.pages=splitIntoPages(BY_ID.get(id).body,BY_ID.get(id).genre==="詩");
  state.page=Math.min(page||0,state.pages.length-1);
  if(state.mode==="random"&&state.shownId!==id){
    state.shownId=id;state.shownAt=Date.now();
    logEvent("show",{work:id,chars:plainText(BY_ID.get(id).body).length,resumed:state.page>0});
  }
  saveState();renderPage();showScreen("reader");
}
function startRandom(){
  const r=resumeFor(cardOfGenre());
  if(r&&inGenre(BY_ID.get(r.id))){startWork(r.id,r.page);return;} // 読みかけ再開（ジャンルごと）
  showTitlePage(drawNext());
}
// ---- 題名の画面（2026-12-21）----
// 紙片を押す／「次の作品へ」のあと、本文の前に題名だけを縦書きで見せる。作者・字数は出さない。ここでは作品を保存・履歴に入れず、読みかけにもしない（本文を開いた時から）
// 記録 cover は1作品1回。show は本文を開いた時（これまでどおり）
let tpWork=null,tpShownAt=0,tpLoggedId=null;
function titleSize(n){return n<=7?38:n<=12?32:n<=17?27:n<=22?23:19;}
function showTitlePage(id){
  const w=BY_ID.get(id);if(!w){startWork(id,0);return;}
  tpWork=id;tpShownAt=Date.now();
  const t=plainText(w.title),n=[...t].length;
  el["titlepage-title"].textContent=t;
  el["titlepage-title"].style.fontSize=titleSize(n)+"px";
  showScreen("titlepage");
  if(tpLoggedId!==id){tpLoggedId=id;logEvent("cover",{work:id});}
  try{el["titlepage-open"].focus({preventScroll:true});}catch(e){}
}
function openFromTitlePage(){
  if(!tpWork||el.titlepage.hidden)return;
  const id=tpWork;tpWork=null;state.shownId=null;
  startWork(id,0);
}
function leaveTitlePage(){tpWork=null;showHome();}
function renderPage(){
  const work=currentWork(),isLast=state.page===state.pages.length-1;
  // 読書中は題名だけを上に出し続ける（2026-12-26）。作者は読み終えるまで出さない
  el["reader-head"].hidden=false;
  el["reader-head"].textContent=plainText(work.title);
  fillText(el["page-text"],state.pages[state.page]);
  if(isLast){const m=document.createElement("span");m.className="end-mark";m.textContent="—了—";el["page-text"].appendChild(m);}
  el["page-indicator"].textContent=state.pages.length>1?`${state.page+1} / ${state.pages.length}`:"";
  // めくるボタン：最初のページでは「前へ」を押せないようにする。最後のページの「次へ」は読み終わりへ進む
  const pb=document.getElementById("page-prev");if(pb)pb.disabled=state.page===0;
  renderProgress("reader");
}
function nextPage(){
  if(state.page<state.pages.length-1){state.page++;saveState();renderPage();}
  else if(state.mode==="reread")showReveal();
  else if(state.mode==="search")finishChosen();
  else finishWork();
}
function prevPage(){if(state.page>0){state.page--;saveState();renderPage();}}
function ensureShelf(id){
  if(!state.shelf[id])state.shelf[id]={liked:false,likes:0,saved:false,finished:false,dropped:false};
  const s=state.shelf[id];
  // いいねは1作品1回（押す／外す）。前の版の連打（likes 2〜10）は1回にまとめる（2026-12-15）
  if(typeof s.likes!=="number")s.likes=s.liked?1:0;
  if(s.likes>1)s.likes=1;
  s.liked=s.likes>0;
  // 受け取り口へ「like」を送ったか。前の版でいいね済みなら送信済みとみなす
  if(typeof s.likeSent!=="boolean")s.likeSent=s.likes>0;
  return s;
}
// 読書履歴に入れる（同じ作品はいちばん上に移す）
function addRead(){state.reads.push(Date.now());if(state.reads.length>2000)state.reads=state.reads.slice(-2000);}
// 読書の足あと：これまで・今週（月曜から）・続けて読んだ日（今日か昨日まで続いていれば数える）
function readingStats(now){
  now=now||Date.now();
  const d=new Date(now);d.setHours(0,0,0,0);
  const monday=new Date(d);monday.setDate(d.getDate()-((d.getDay()+6)%7));
  const week=state.reads.filter((t)=>t>=monday.getTime()).length;
  const days=new Set(state.reads.map(localDate));
  const day=new Date(d);
  if(!days.has(localDate(day.getTime())))day.setDate(day.getDate()-1);
  let streak=0;
  while(days.has(localDate(day.getTime()))){streak++;day.setDate(day.getDate()-1);}
  return {total:state.readCount,week,streak};
}
function showStats(){
  const st=readingStats();
  el["stats-total"].textContent=st.total.toLocaleString("ja-JP");
  el["stats-week"].textContent=String(st.week);
  el["stats-streak"].textContent=String(st.streak);
  showScreen("stats");
}
function addHistory(id){
  state.history=state.history.filter((h)=>h.id!==id);
  state.history.unshift({id,t:Date.now()});
}
function finishWork(){
  const s=ensureShelf(state.currentId);
  addHistory(state.currentId);
  if(!s.finished&&!s.dropped){state.readCount++;addRead();}
  s.finished=true;s.dropped=false;
  logEvent("finish",{work:state.currentId,secs:secsSinceShown()});
  saveState();showReveal();
}
// 検索から選んで読んだ話：履歴と本数には入れるが、ランダムに引いた読み方ではないので記録（スプレッドシート）には送らない
function finishChosen(){
  const s=ensureShelf(state.currentId);
  addHistory(state.currentId);
  if(!s.finished&&!s.dropped){state.readCount++;addRead();}
  s.finished=true;s.dropped=false;
  saveState();showReveal();
}
function showReveal(){
  const work=currentWork(),s=ensureShelf(state.currentId);
  el["reveal-count"].textContent=state.mode==="reread"?"読み返し":`これまで ${state.readCount} 本`;
  el["reveal-title"].textContent=work.title;
  el["reveal-author"].textContent=work.author;
  el["reveal-ai-label"].hidden=!work.ai;
  // 底本の行は途中で切れて読めないので、小さなリンクに畳む。押すと全文を出す（2026-12-15）
  const footer=(work.footer||"").replace(/\s+/g," ").trim();
  el["reveal-footer"].textContent="底本・出典";
  el["reveal-footer"].dataset.full=work.footer||"";
  el["reveal-footer"].hidden=!footer;
  el["reveal-next"].textContent=(state.mode==="reread"||state.mode==="search")?"ホームに戻る":"次の作品へ";
  el["reveal-home"].hidden=(state.mode==="reread"||state.mode==="search");
  resetRevealCounts(work.id);
  renderRevealActions();
  fetchCounts(work.id);
  showScreen("reveal");
}
// ---- いいね（1回押す／もう一度押すと外れる）・集計表示 ----
// 集計API（受け取り口v3）から取った総数と、取得時点の自分の分。
// 表示 = 総数 + （自分の現在の分 - 取得時点の自分の分）で、自分の操作を即時反映し二重計上を避ける。
// 2026-12-20：旧版の連打の記録（n:10）が総数に残っているため、総数の表示は止めて自分の保存だけを出す。戻すときは true にする
const SHOW_TOTAL_SAVES=false;
let countsBase=null; // {workId, likes, ownLikes}
function resetRevealCounts(workId){
  const s=ensureShelf(workId);
  countsBase={workId,likes:null,ownLikes:s.likes};
}
function formatCount(n){return n===null||n===undefined?"—":n.toLocaleString("ja-JP");}
function renderRevealActions(){
  const s=ensureShelf(state.currentId);
  el["reveal-like"].classList.toggle("selected",s.likes>0);
  el["reveal-like"].setAttribute("aria-pressed",String(s.likes>0));
  if(!SHOW_TOTAL_SAVES){
    el["reveal-like-label"].textContent=s.likes>0?"保存済み":"保存する";
  }else if(countsBase&&countsBase.workId===state.currentId&&countsBase.likes!==null){
    el["reveal-like-label"].textContent=formatCount(Math.max(0,countsBase.likes+(s.likes-countsBase.ownLikes)));
  }else{
    // 集計が取れるまでは、いいねは自分の分だけ
    el["reveal-like-label"].textContent=formatCount(s.likes);
  }
}
async function fetchCounts(workId){
  if(!SHOW_TOTAL_SAVES||!COMMENT_ENDPOINT)return;
  try{
    const res=await fetch(COMMENT_ENDPOINT+"?counts="+encodeURIComponent(workId));
    if(!res.ok)throw new Error(res.status);
    const data=await res.json();
    if(typeof data.likes!=="number")throw new Error("bad format");
    if(state.currentId!==workId||!countsBase||countsBase.workId!==workId)return;
    countsBase.likes=data.likes;
    renderRevealActions();
  }catch(e){/* 失敗時は自分の分だけ表示のまま */}
}
// いいねの送信：1作品につき1端末1回だけ「like」(n=1)を送る。外したときは「unlike」を記録として送る。
// 受け取り口の集計は like の n を足す前提なので、外しても総数は減らない（付け直しても増えない）。
function goNext(){
  if(state.mode==="reread"||state.mode==="search"){showHome();return;}
  state.shownId=null;
  showTitlePage(drawNext());
}
// ---- ホームと棚 ----
// いいねした話：いいねした作品（前の版で「保存」した作品もここに含める）
function likedWorks(){return WORKS.filter((w)=>{const s=state.shelf[w.id];return s&&(s.likes>0||s.liked||s.saved);});}
function historyWorks(){return state.history.map((h)=>BY_ID.get(h.id)).filter(Boolean);}
// 読書履歴：日付ごとのグループ（新しい日が上、同じ日は新しい順、日付のない古い記録は最後）。2026-12-20
function historyEntries(){
  const es=state.history.filter((h)=>BY_ID.has(h.id)).map((h,i)=>({work:BY_ID.get(h.id),t:h.t>0?h.t:0,i}));
  return es.sort((a,b)=>(b.t>0)-(a.t>0)||b.t-a.t||a.i-b.i);
}
function dayLabel(t){
  if(!(t>0))return "日付不明";
  const d=new Date(t),now=new Date(),day=(x)=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
  const diff=Math.round((day(now)-day(d))/86400000),wd=["日","月","火","水","木","金","土"][d.getDay()];
  if(diff===0)return "今日";
  if(diff===1)return "昨日";
  return (d.getFullYear()!==now.getFullYear()?`${d.getFullYear()}年`:"")+`${d.getMonth()+1}月${d.getDate()}日（${wd}）`;
}
function timeLabel(t){if(!(t>0))return "";const d=new Date(t);return `${d.getHours()}:${String(d.getMinutes()).padStart(2,"0")}`;}
// 検索：作品名と作者名を同じ欄で。全角半角・カタカナひらがな・空白の違いは気にしない
let searchQuery="";
function normalizeForSearch(t){
  return String(t||"").normalize("NFKC").toLowerCase().replace(/[\s　・]/g,"")
    .replace(/[\u30a1-\u30f6]/g,(c)=>String.fromCharCode(c.charCodeAt(0)-0x60));
}
function searchWorks(q){
  const words=String(q||"").split(/[\s　]+/).map(normalizeForSearch).filter(Boolean);
  if(!words.length)return [];
  return WORKS.filter((w)=>{const hay=normalizeForSearch(w.title)+" "+normalizeForSearch(w.author);return words.every((x)=>hay.includes(x));});
}
function listWorks(kind){return kind==="search"?searchWorks(searchQuery):kind==="history"?historyWorks():likedWorks();}
function makeWorkItem(work,time){
  const item=document.createElement("button");item.type="button";item.className="library-item";
  const t=document.createElement("span");t.className="library-item-title";t.textContent=work.title;
  const a=document.createElement("span");a.className="library-item-author";a.textContent=work.author+(work.ai?"　AI":"");
  item.append(t,a);
  if(time){const tm=document.createElement("span");tm.className="library-item-time";tm.textContent=time;item.appendChild(tm);}
  item.addEventListener("click",()=>{
    const sh=ensureShelf(work.id);
    // 検索で見つけた話は、まだ読んでいなければ「検索から」として読む（読み終えると履歴に入る）
    const mode=(libraryKind==="search"&&!sh.finished&&!sh.dropped)?"search":"reread";
    if(mode==="search")state.bag=state.bag.filter((id)=>id!==work.id);
    startWork(work.id,0,mode);
  });
  return item;
}
function showHome(){
  tpWork=null;
  el["home-search-input"].value="";
  showScreen("home");
  syncHome();
}
// ---- ホーム（3枚の紙片。2026-12-20）----
const HINT_KEY="hitokuchi_home_hint_v1"; // 初回の1行ヒント。紙片を一度タップしたら出さない
// 読みかけのうち、いちばん新しいもの（文庫・随筆・詩集をまたいで）
function latestResume(){
  let best=null;
  for(const c of CARDS){const r=resumeOne(c);if(r&&(!best||(r.t||0)>(best.t||0)))best=r;}
  return best;
}
function syncHome(){
  let seen=false;try{seen=!!localStorage.getItem(HINT_KEY);}catch(e){}
  el["home-hint"].hidden=seen;
  el["home-intro"].hidden=!!latestResume(); // 読みかけがある端末には仕組みの説明を出さない（続きからと重ならないように）
  const r=latestResume();
  el["home-resume"].hidden=!r;
  document.getElementById("home-resume-title").textContent=r?plainText(BY_ID.get(r.id).title):""; // どの話の続きかを題名で見せる
}
const LIBRARY_PAGE_SIZE=6;
let libraryKind="liked", libraryPage=0;
function showLibrary(kind){
  libraryKind=kind;libraryPage=0;
  renderLibrary();
  showScreen("library");
}
// ---- 本棚表示（保存した話・読書履歴。2026-12-20）。検索結果は従来の一覧 ----
const SHELF_ROW=8,SHELF_ROWS=3,SHELF_PAGE_SIZE=SHELF_ROW*SHELF_ROWS;
function hashId(id){let x=2166136261;for(let i=0;i<id.length;i++){x^=id.charCodeAt(i);x=Math.imul(x,16777619)>>>0;}return x;}
function makeSpine(work){
  const hv=hashId(work.id),height=112+(hv%29),width=32+2*((hv>>>5)%3);
  const b=document.createElement("button");b.type="button";b.className="spine";
  b.style.height=height+"px";b.style.width=width+"px";b.setAttribute("aria-label",work.title);b.dataset.id=work.id;
  const max=Math.max(3,Math.floor((height-18)/14)),chars=[...work.title];
  const sp=document.createElement("span");sp.textContent=chars.length>max?chars.slice(0,max-1).join("")+"…":work.title;
  b.appendChild(sp);
  b.addEventListener("click",()=>openShelfCover(work,b));
  return b;
}
let coverWork=null,coverSpine=null;
function openShelfCover(work,spineEl){
  const box=document.getElementById("shelf-cover");coverWork=work;
  const ti=document.getElementById("shelf-cover-title"),n=[...work.title].length;ti.textContent=work.title;ti.style.fontSize=(n<=6?28:n<=12?23:n<=20?19:16)+"px";coverSpine=spineEl;
  document.getElementById("shelf-cover-author").textContent=work.author+(work.ai?"　AI":"");
  const hs=state.history.find((x)=>x.id===work.id),dEl=document.getElementById("shelf-cover-date");
  if(hs&&hs.t){const d=new Date(hs.t);dEl.textContent=`読んだ日　${d.getFullYear()}年${d.getMonth()+1}月${d.getDate()}日`;}else dEl.textContent="";
  dEl.hidden=!dEl.textContent;
  box.hidden=false;syncCoverSave();
  const card=box.querySelector(".shelf-cover-card");
  if(card.animate&&!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)){
    const r=spineEl.getBoundingClientRect(),c=card.getBoundingClientRect();
    const dx=(r.left+r.width/2)-(c.left+c.width/2),dy=(r.top+r.height/2)-(c.top+c.height/2);
    card.animate([{transform:`translate(${dx}px,${dy}px) scale(0.35)`,opacity:0.2},{transform:"none",opacity:1}],{duration:260,easing:"ease-out"});
    box.animate([{opacity:0},{opacity:1}],{duration:200,easing:"ease-out"});
  }
  document.getElementById("shelf-cover-read").focus&&document.getElementById("shelf-cover-read").focus({preventScroll:true});
}
function syncCoverSave(){
  const b=document.getElementById("shelf-cover-save"),on=coverWork&&ensureShelf(coverWork.id).likes>0;
  b.classList.toggle("selected",!!on);b.setAttribute("aria-pressed",String(!!on));
  b.setAttribute("aria-label",on?"保存済み（押すと外す）":"保存を外した（押すと保存）");
  const n=document.getElementById("shelf-cover-note");n.hidden=!!on;
}
document.getElementById("shelf-cover-save").addEventListener("click",()=>{
  if(!coverWork)return;toggleSave(coverWork.id);syncCoverSave();
});
function closeShelfCover(animate,silent){
  const box=document.getElementById("shelf-cover");if(box.hidden)return;
  // 保存を外して閉じたら、棚からその本が抜けて詰まる
  const removed=!silent&&libraryKind==="liked"&&coverWork&&ensureShelf(coverWork.id).likes<=0,remSpine=coverSpine;
  if(removed){
    const reduce=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finish=()=>{if(libraryKind==="liked")renderLibrary();};
    if(remSpine&&remSpine.isConnected&&remSpine.animate&&!reduce){const a=remSpine.animate([{opacity:1,transform:"scale(1)"},{opacity:0,transform:"scale(0.6)"}],{duration:180,easing:"ease-out",fill:"forwards"});a.onfinish=finish;a.oncancel=finish;}
    else finish();
  }
  const card=box.querySelector(".shelf-cover-card"),sp=coverSpine;coverWork=null;
  if(animate&&card.animate&&sp&&sp.isConnected&&!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)){
    const r=sp.getBoundingClientRect(),c=card.getBoundingClientRect();
    const dx=(r.left+r.width/2)-(c.left+c.width/2),dy=(r.top+r.height/2)-(c.top+c.height/2);
    const a=card.animate([{transform:"none",opacity:1},{transform:`translate(${dx}px,${dy}px) scale(0.35)`,opacity:0.2}],{duration:200,easing:"ease-out"});
    box.animate([{opacity:1},{opacity:0}],{duration:200,easing:"ease-out"});
    box.style.pointerEvents="none";
    const done=()=>{box.hidden=true;box.style.pointerEvents="";};a.onfinish=done;a.oncancel=done;
  }else box.hidden=true;
}
document.getElementById("shelf-cover").addEventListener("click",(e)=>{if(!e.target.closest(".book")&&!e.target.closest(".shelf-cover-actions"))closeShelfCover(true);});
document.getElementById("shelf-cover-read").addEventListener("click",()=>{
  if(!coverWork)return;const w=coverWork;closeShelfCover(false);ensureShelf(w.id);startWork(w.id,0,"reread");
});
document.addEventListener("keydown",(e)=>{if(e.key==="Escape"&&!document.getElementById("shelf-cover").hidden)closeShelfCover(true);});
function renderLibrary(){
  const kind=libraryKind,shelf=kind==="liked";
  closeShelfCover(false,true);
  el["library-heading"].textContent=kind==="search"?`「${searchQuery}」の検索結果`:kind==="history"?"読書履歴":"保存した話";
  el["library-list"].innerHTML="";
  el["library-list"].classList.toggle("shelf",shelf);
  const items=listWorks(kind),size=shelf?SHELF_PAGE_SIZE:LIBRARY_PAGE_SIZE;
  const pages=Math.max(1,Math.ceil(items.length/size));
  libraryPage=Math.min(Math.max(libraryPage,0),pages-1);
  if(!items.length){
    const p=document.createElement("p");p.className="library-empty";p.textContent=kind==="search"?"見つかりませんでした":"まだありません";
    el["library-list"].appendChild(p);
  }else{
    const part=items.slice(libraryPage*size,(libraryPage+1)*size);
    if(kind==="history"){
      const es=historyEntries().slice(libraryPage*size,(libraryPage+1)*size);let last=null;
      for(const en of es){
        const lab=dayLabel(en.t);
        if(lab!==last){const hd=document.createElement("h3");hd.className="library-day";hd.textContent=lab;el["library-list"].appendChild(hd);last=lab;}
        el["library-list"].appendChild(makeWorkItem(en.work,timeLabel(en.t)));
      }
    }else if(!shelf)for(const work of part)el["library-list"].appendChild(makeWorkItem(work));
    else for(let r=0;r<SHELF_ROWS;r++){
      const rowItems=part.slice(r*SHELF_ROW,(r+1)*SHELF_ROW);
      const rw=document.createElement("div");rw.className="shelf-rw";
      const row=document.createElement("div");row.className="shelf-row";
      for(const work of rowItems)row.appendChild(makeSpine(work));
      const pl=document.createElement("div");pl.className="shelf-plank";
      rw.append(row,pl);el["library-list"].appendChild(rw);
    }
  }
  el["library-page-info"].textContent=items.length?`${libraryPage+1} / ${pages}`:"";
  el["library-prev"].disabled=libraryPage<=0;
  el["library-next"].disabled=libraryPage>=pages-1;
}
el["library-prev"].addEventListener("click",()=>{libraryPage--;renderLibrary();});
el["library-next"].addEventListener("click",()=>{libraryPage++;renderLibrary();});
// ---- イベント ----
// スワイプでもめくる（2026-12-16）。縦書きの本と同じ向き：指を右へ払うと次のページ、左へ払うと前のページ
// 横に40px以上、縦の動きの1.5倍以上、0.8秒以内のときだけスワイプとみなす。スワイプのあとに来るクリックは無視する
let swipeStart=null,swipeAt=0;
el.reader.addEventListener("pointerdown",(e)=>{if(e.isPrimary!==false)swipeStart={x:e.clientX,y:e.clientY,t:Date.now()};});
el.reader.addEventListener("pointercancel",()=>{swipeStart=null;});
el.reader.addEventListener("pointerup",(e)=>{
  const s=swipeStart;swipeStart=null;if(!s)return;
  const dx=e.clientX-s.x,dy=e.clientY-s.y;
  if(Math.abs(dx)<40||Math.abs(dx)<Math.abs(dy)*1.5||Date.now()-s.t>800)return;
  swipeAt=Date.now();
  if(dx>0)nextPage();else prevPage();
});
el.reader.addEventListener("click",(e)=>{
  if(Date.now()-swipeAt<500)return; // スワイプの直後に来るクリックでもう1ページ進まないように
  const rect=el.reader.getBoundingClientRect();
  // 縦書きなので、右端（18%）で前のページ、それ以外（左側）で次のページ
  if(e.clientX-rect.left>rect.width*0.82)prevPage();else nextPage();
});
// パソコン用のめくるボタン（広い画面だけに出る）。本文のクリックと二重にめくらないよう、ここで止める
["page-next","page-prev"].forEach((id)=>{
  const b=document.getElementById(id);if(!b)return;
  b.addEventListener("pointerdown",(e)=>e.stopPropagation());
  b.addEventListener("click",(e)=>{e.stopPropagation();if(id==="page-next")nextPage();else prevPage();});
});
// キーボード：← とスペース・PageDown で次、→ と PageUp で前（縦書きの本と同じ向き）
document.addEventListener("keydown",(e)=>{
  if(el.reader.hidden||!el["sheet-backdrop"].hidden)return;
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  let dir=0;
  if(e.key==="ArrowLeft"||e.key===" "||e.key==="PageDown")dir=1;
  else if(e.key==="ArrowRight"||e.key==="PageUp")dir=-1;
  if(!dir)return;
  e.preventDefault(); // ボタンにフォーカスがあるときに、スペースで二重にめくらないように
  if(dir>0)nextPage();else prevPage();
});
// 保存の付け外し（感想画面と棚の表紙で共通）。like／unlike／relike の送信もここ
function toggleSave(workId){
  const s=ensureShelf(workId);
  const on=!(s.likes>0);
  s.likes=on?1:0;s.liked=on;
  if(on&&!s.likeSent){s.likeSent=true;logEvent("like",{work:workId,n:1});}
  else logEvent(on?"relike":"unlike",{work:workId});
  s.ut=Date.now(); // 付け外しの時刻（端末間で新しい方を採るため）
  saveState();
  return on;
}
el["reveal-like"].addEventListener("click",()=>{
  toggleSave(state.currentId);
  renderRevealActions();
});
// シェア（開示画面）。「選ばない出会い」を売りにするため、作品名・作者は書かない文面にする（題名は読む前に見えるが、シェア文には入れない）。
// 代替案: 読んだ作品への言及として作者名だけ入れる（例:「知らないまま読んだら、○○だった。ふみくじ文庫」）。
//         作品名まで明かすと次の読者の出会いを奪うため、入れるなら作者名までが上限。
const SHARE_URL="https://fumikuji.com/";
const SHARE_TEXT="本選びに疲れたら。誰が書いたか分からない短い名作に、ひとつ出会ってみませんか。";
let toastTimer=0;
// 短い知らせは2.4秒で消える。底本・出典の詳細（long）は×ボタンで閉じるまで出しておく（2026-12-16）
function hideToast(){clearTimeout(toastTimer);el.toast.hidden=true;}
function showToast(message,long){
  el.toast.textContent="";
  const text=document.createElement("span");text.className="toast-text";text.textContent=message;el.toast.appendChild(text);
  el.toast.classList.toggle("toast-long",!!long);
  clearTimeout(toastTimer);
  if(long){
    const close=document.createElement("button");close.type="button";close.className="toast-close";close.id="toast-close";
    close.setAttribute("aria-label","閉じる");close.textContent="×";
    close.addEventListener("click",(e)=>{e.stopPropagation();hideToast();});
    el.toast.appendChild(close);
  }else toastTimer=setTimeout(hideToast,2400);
  el.toast.hidden=false;
}
el["reveal-footer"].addEventListener("click",()=>{
  const full=el["reveal-footer"].dataset.full;
  if(full)showToast(full,true);
});
async function copyShareText(){
  try{await navigator.clipboard.writeText(SHARE_TEXT+"\n"+SHARE_URL);showToast("シェア文をコピーしました");}
  catch(e){showToast("コピーできませんでした");}
}
el["reveal-share"].addEventListener("click",async()=>{
  logEvent("share",{work:state.currentId});
  if(navigator.share){
    try{await navigator.share({title:"ふみくじ文庫",text:SHARE_TEXT,url:SHARE_URL});return;}
    catch(e){if(e&&e.name==="AbortError")return;/* 失敗時はフォールバックへ */}
  }
  const intent="https://twitter.com/intent/tweet?text="+encodeURIComponent(SHARE_TEXT+"\n"+SHARE_URL);
  const opened=window.open(intent,"_blank","noopener");
  if(!opened)copyShareText(); // ポップアップが開けない環境ではコピーに倒す
});
// 感想画面の右側（本文で前に戻るのと同じ右18%）をタップすると本文の最後のページに戻る。ボタンの上は除く（2026-12-15）
function backToText(){if(!state.pages.length||!state.currentId)return;renderPage();showScreen("reader");}
el.reveal.addEventListener("click",(e)=>{
  if(e.target.closest("button,a,input,textarea"))return;
  const rect=el.reveal.getBoundingClientRect();
  if(e.clientX-rect.left>rect.width*0.82)backToText();
});
// パソコン：感想画面でも → キー・PageUp と右の丸ボタンで本文の最後のページに戻る（2026-12-16）
const revealBack=document.getElementById("reveal-prev");
if(revealBack)revealBack.addEventListener("click",(e)=>{e.stopPropagation();backToText();});
document.addEventListener("keydown",(e)=>{
  if(el.reveal.hidden||!el["sheet-backdrop"].hidden)return;
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==="ArrowRight"||e.key==="PageUp"){e.preventDefault();backToText();}
});
el["reveal-next"].addEventListener("click",goNext);
el["reveal-home"].addEventListener("click",showHome);
// 選んだ紙片が上へスッと抜ける（2026-12-30）。抜けてから done（題名の画面など）。視差効果を減らす設定では動かさない
const FLY_MS=400;
let flying=false;
function flyOut(b,done){
  const reduce=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(reduce||!b.animate){done();return;}
  flying=true;el.home.classList.add("is-leaving");b.classList.add("is-flying");
  const a=b.animate([{transform:getComputedStyle(b).transform},{transform:`translateY(-${Math.round(b.getBoundingClientRect().bottom)+40}px)`}],{duration:FLY_MS,easing:"cubic-bezier(.5,0,.75,.4)",fill:"forwards"});
  setTimeout(()=>{
    const stay=!el.home.hidden&&el["sheet-backdrop"].hidden; // 抜けている間にメニューなどで移ったら開かない
    if(stay)done();
    flying=false;a.cancel();el.home.classList.remove("is-leaving");b.classList.remove("is-flying");
  },FLY_MS);
}
// ホーム：紙片をタップ（指を離した時に確定）→ そのジャンルを「読む」と同じ処理で開く（2026-12-20）
// 押している間は少し持ち上げる（CSS）。指が紙片の外へずれたら元に戻し、離しても開かない
document.querySelectorAll(".slip").forEach((b)=>{
  let down=false,cancelled=false;
  const lift=(on)=>b.classList.toggle("is-down",on);
  const inside=(e)=>{const r=b.getBoundingClientRect();return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;};
  b.addEventListener("pointerdown",(e)=>{if(e.isPrimary===false)return;down=true;cancelled=false;lift(true);});
  b.addEventListener("pointermove",(e)=>{if(down&&!cancelled&&!inside(e)){cancelled=true;lift(false);}});
  const off=()=>{down=false;lift(false);};
  b.addEventListener("pointerup",off);b.addEventListener("pointercancel",()=>{off();cancelled=true;});b.addEventListener("pointerleave",(e)=>{if(e.pointerType==="mouse"&&down){cancelled=true;off();}});
  b.addEventListener("click",()=>{
    if(cancelled){cancelled=false;return;}
    if(flying)return; // 連打で二重に開かない
    flyOut(b,()=>{
      try{localStorage.setItem(HINT_KEY,"1");}catch(e){}
      setGenre(CARD_GENRE[CARDS.indexOf(b.dataset.card)]);
      startRandom();
    });
  });
});
el["home-resume"].addEventListener("click",()=>{
  const r=latestResume();if(!r||flying)return;
  setGenre(BY_ID.get(r.id).genre);
  startWork(r.id,r.page);
});
// 本文の左上「←」：ホームへ戻る（読みかけは残る）。本文のタップ・スワイプと二重に働かないよう止める
(function(){
  const b=document.getElementById("reader-back");
  b.addEventListener("pointerdown",(e)=>e.stopPropagation());
  b.addEventListener("pointerup",(e)=>e.stopPropagation());
  b.addEventListener("click",(e)=>{e.stopPropagation();showHome();});
  b.addEventListener("keydown",(e)=>e.stopPropagation());
})();
// 題名の画面：どこかをタップ／「ひらく」／← キー・スペース・Enter で本文へ、左上の「←」・Escapeでホームへ
(function(){
  const sec=el.titlepage,back=el["titlepage-back"],open=el["titlepage-open"];
  sec.addEventListener("click",()=>{if(Date.now()-tpShownAt<350)return;openFromTitlePage();}); // 紙片の二度押しで素通りしないよう、出た直後の0.35秒は受けない
  open.addEventListener("click",(e)=>{e.stopPropagation();openFromTitlePage();});
  back.addEventListener("click",(e)=>{e.stopPropagation();leaveTitlePage();});
  document.addEventListener("keydown",(e)=>{
    if(sec.hidden||!el["sheet-backdrop"].hidden||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==="Escape"){e.preventDefault();leaveTitlePage();}
    else if(e.key==="ArrowLeft"||e.key==="PageDown"){e.preventDefault();openFromTitlePage();}
  });
})();
el["stats-back"].addEventListener("click",showHome);
el["settings-back"].addEventListener("click",showHome);
el["library-back"].addEventListener("click",showHome);
// メニュー
// メニュー・確認ダイアログが開いている間は、表紙のカルーセルを描かない（iOS Safari で重なって見えた対策。2026-12-20）
function syncOverlayOpen(){
  const open=!el["sheet-backdrop"].hidden;
  document.documentElement.classList.toggle("overlay-open",open);
}
new MutationObserver(syncOverlayOpen).observe(el["sheet-backdrop"],{attributes:true,attributeFilter:["hidden"]});
function openMenu(){el["sheet-backdrop"].hidden=false;el["menu-button"].setAttribute("aria-expanded","true");}
function closeMenu(){el["sheet-backdrop"].hidden=true;el["menu-button"].setAttribute("aria-expanded","false");}
el["menu-button"].addEventListener("click",()=>{el["sheet-backdrop"].hidden?openMenu():closeMenu();});
// つまみ（シート上部）を下にドラッグして閉じる（2026-12-20）。transform と背景の濃さだけを rAF で更新
(function(){
  const g=document.getElementById("sheet-grabber"),sheet=document.getElementById("sheet"),bd=el["sheet-backdrop"];
  let sy=0,dy=0,drag=false,samples=[],raf=0,anim=0;
  const rm=()=>window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const paint=()=>{raf=0;const h=sheet.offsetHeight||1;sheet.style.transform=`translate3d(0,${dy.toFixed(1)}px,0)`;bd.style.background=`rgba(0,0,0,${(0.4*Math.max(0,1-dy/h)).toFixed(3)})`;};
  const sched=()=>{if(!raf)raf=requestAnimationFrame(paint);};
  const reset=()=>{sheet.style.transform="";bd.style.background="";dy=0;};
  function animateTo(target,dur,done){
    cancelAnimationFrame(anim);const from=dy;
    if(rm()||dur===0||from===target){dy=target;paint();done&&done();return;}
    const t0=performance.now();
    const step=(now)=>{const u=Math.min(1,(now-t0)/dur),e=1-Math.pow(1-u,3);dy=from+(target-from)*e;paint();if(u<1)anim=requestAnimationFrame(step);else done&&done();};
    anim=requestAnimationFrame(step);
  }
  g.addEventListener("pointerdown",(e)=>{
    cancelAnimationFrame(anim);drag=true;sy=e.clientY;dy=0;samples=[[performance.now(),e.clientY]];
    try{g.setPointerCapture(e.pointerId);}catch(_){}
  });
  g.addEventListener("pointermove",(e)=>{
    if(!drag)return;
    const raw=e.clientY-sy;dy=raw>=0?raw:Math.max(-8,raw*0.08);
    samples.push([performance.now(),e.clientY]);if(samples.length>6)samples.shift();sched();
  });
  const end=()=>{
    if(!drag)return;drag=false;
    const h=sheet.offsetHeight||1,a=samples[0],b=samples[samples.length-1];
    const v=b[0]>a[0]?(b[1]-a[1])/(b[0]-a[0]):0;
    if(dy>=h*0.25||(dy>10&&v>=0.5)){animateTo(h,220,()=>{closeMenu();reset();});}
    else animateTo(0,200,reset);
  };
  g.addEventListener("pointerup",end);g.addEventListener("pointercancel",end);
})();
el["sheet-close"].addEventListener("click",closeMenu);
el["sheet-backdrop"].addEventListener("click",(e)=>{if(e.target===el["sheet-backdrop"])closeMenu();});
document.addEventListener("keydown",(e)=>{if(e.key==="Escape"&&!el["sheet-backdrop"].hidden)closeMenu();});
el["sheet-home"].addEventListener("click",()=>{closeMenu();showHome();});
// 検索はホームの欄とメニューの欄の2か所から（2026-12-29）
function submitSearch(input){
  const q=input.value.trim();if(!q){input.focus();return;}
  searchQuery=q;input.blur();closeMenu();showLibrary("search");
}
el["sheet-search"].addEventListener("submit",(e)=>{e.preventDefault();submitSearch(el["search-input"]);});
el["home-search"].addEventListener("submit",(e)=>{e.preventDefault();submitSearch(el["home-search-input"]);});
el["sheet-liked"].addEventListener("click",()=>{closeMenu();showLibrary("liked");});
el["sheet-history"].addEventListener("click",()=>{closeMenu();showLibrary("history");});
el["sheet-stats"].addEventListener("click",()=>{closeMenu();showStats();});
el["sheet-settings"].addEventListener("click",()=>{closeMenu();showScreen("settings");});
// 設定
const rootEl=document.documentElement;
function repaginate(){
  if(!state.pages.length||!state.currentId)return;
  const offset=state.pages.slice(0,state.page).join("").length;
  const pages=splitIntoPages(currentWork().body,currentWork().genre==="詩");
  let acc=0,page=pages.length-1;
  for(let i=0;i<pages.length;i++){if(offset<acc+pages[i].length){page=i;break;}acc+=pages[i].length;}
  state.pages=pages;state.page=page;
  if(!el.reader.hidden)renderPage();
}
let resizeTimer=0;
window.addEventListener("resize",()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{repaginate();syncHome();},150);});
function applyFontSize(v){
  rootEl.dataset.fontsize=v;
  const r=document.querySelector(`input[name="fontsize"][value="${v}"]`);if(r)r.checked=true;
  repaginate();
}
document.querySelectorAll('input[name="fontsize"]').forEach((r)=>{
  r.addEventListener("change",()=>{applyFontSize(r.value);try{localStorage.setItem("atogaki_fontsize",r.value);}catch(e){}});
});
// ダークモード：オンオフ（鍵 atogaki_theme＝dark／light。未設定はライト）。公開前の hitokuchi_theme_v2 は読み取りだけ（dark→オン、light→オフ）
function loadTheme(){
  try{
    const t=localStorage.getItem("atogaki_theme");if(t==="dark"||t==="light")return t;
    const v=localStorage.getItem("hitokuchi_theme_v2");if(v==="dark")return "dark";
  }catch(e){}
  return "light";
}
function applyTheme(t){rootEl.dataset.theme=t;document.getElementById("dark-toggle").setAttribute("aria-checked",String(t==="dark"));}
document.getElementById("dark-toggle").addEventListener("click",()=>{
  const next=rootEl.dataset.theme==="dark"?"light":"dark";applyTheme(next);
  try{localStorage.setItem("atogaki_theme",next);}catch(e){}
});
try{applyFontSize(localStorage.getItem("atogaki_fontsize")||"medium");}catch(e){applyFontSize("medium");}
applyTheme(loadTheme());
// ジャンル（3本線メニュー。2026-12-20）
// ジャンルは表紙のカルーセルだけで決める（2026-12-20）。旧版で "all"（すべて）が保存されている端末は、文庫（小説）へ読み替える
function loadGenre(){try{const g=localStorage.getItem(GENRE_KEY);if(g==="all"){state.genre="小説";localStorage.setItem(GENRE_KEY,"小説");}else if(GENRES.includes(g))state.genre=g;}catch(e){}}
function syncGenreRadios(){}
function setGenre(g){
  if(!GENRES.includes(g)||g===state.genre)return;
  state.genre=g;
  try{localStorage.setItem(GENRE_KEY,g);}catch(e){}
  state.bag=[];
  closeMenu();syncHome();
  // 読書中で、いまの作品が新しいジャンルに合わないときだけ、次のランダム作品へ（開示中は作品を変えない）
  const w=currentWork();
  if(!el.reader.hidden&&state.mode==="random"&&(!w||!inGenre(w))){state.shownId=null;startWork(drawNext(),0);}
}
// コメント（感想）機能は本人の判断で外した（2026-12-15）。
// スプレッドシートに届いている過去の感想はそのまま残る。受け取り口（COMMENT_ENDPOINT）は読書の記録といいねの集計に引き続き使う。
// 初期表示
loadGenre();syncGenreRadios();
loadState();loadResume();
logEvent("open",{date:localDate(Date.now()),group:GROUP});
// 2回目以降はホーム画面から（開いた瞬間に読み始めない。2026-12-15）
// ---- Googleログイン（任意。sync.js が無い・キーが空なら何も出ない）。2026-12-24 ----
(function(){
  const S=window.FumikujiSync;if(!S)return;
  const $a=(id)=>document.getElementById(id);
  const box=$a("acct");
  S.init({
    getSnapshot:()=>({shelf:state.shelf,history:state.history,reads:state.reads,readCount:state.readCount}),
    isWork:(id)=>BY_ID.has(id),
    applyMerged:(m)=>{
      state.shelf=m.shelf;for(const id of Object.keys(state.shelf))ensureShelf(id);
      state.history=m.history;state.reads=m.reads;state.readCount=m.readCount;
      saveState();syncHome();
      if(!el.library.hidden&&typeof renderLibrary==="function")try{renderLibrary();}catch(e){}
    },
    onStatus:render
  });
  function render(){
    const i=S.info();
    if(!box)return;
    box.hidden=!i.enabled;
    const out=i.status==="out"||i.status==="off";
    $a("acct-title").hidden=out;
    box.classList.toggle("acct-out",out);
    $a("acct-state").hidden=out;
    $a("acct-logout").hidden=out;
    $a("acct-delete").hidden=out;
    if(!out){
      const t={syncing:"同期中…",ok:"同期しました",error:"同期できていません（読書はそのまま続けられます）"}[i.status]||"";
      $a("acct-state").textContent="ログイン中："+i.email+"　"+t;
    }
    const ln=$a("library-login-note");if(ln)ln.hidden=!(i.enabled&&out);
    // メニューの一番上：未ログインは「ログイン」、ログイン中はアカウント表示（押すと設定のアカウント欄へ）
    const sl=$a("sheet-login");
    if(sl){
      sl.hidden=!i.enabled;
      $a("sheet-login-label").textContent=out?"Googleでログイン":"ログイン中："+i.email;
      $a("sheet-login-sub").textContent=out?"":({syncing:"同期中…",ok:"同期しました",error:"同期できていません"}[i.status]||"");
    }
  }
  const sl=$a("sheet-login");
  if(sl)sl.addEventListener("click",()=>{
    if(S.info().status==="out"||S.info().status==="off"){closeMenu();S.login();}
    else el["sheet-settings"].click();
  });
  $a("acct-logout").addEventListener("click",()=>S.logout());
  let armed=0;
  $a("acct-delete").addEventListener("click",(e)=>{
    const b=e.currentTarget;
    if(!armed){armed=1;b.textContent="もう一度押すと、クラウドのデータを削除します";setTimeout(()=>{armed=0;b.textContent="退会（クラウドのデータを削除）";},6000);return;}
    armed=0;b.textContent="退会（クラウドのデータを削除）";
    S.deleteAccount().then((ok)=>{if(ok)showToast("退会しました（この端末の記録は残っています）");});
  });
  const ln=$a("library-login-note");
  if(ln)ln.addEventListener("click",()=>S.login());
  render();
})();
showHome();
