/* ふみくじ文庫：Googleログインとクラウド同期（任意。ログインしなくても今までどおり読める）。2026-12-24
   - Supabase の URL と publishable キーは公開してよい値（行レベルセキュリティで守る）。secret / service_role は絶対に入れない。
   - supabase-js は、ログイン済みの端末か「ログイン」を押したときだけ読み込む（読む体験を重くしない）。
   - 合体は「足し算のみ」：端末の内容を消さない。保存を外した操作だけ、更新時刻が新しい方を採る。 */
(function(){
"use strict";
var SB_URL="https://yuyxvgkarhbdfmgjpmse.supabase.co";
var SB_KEY="sb_publishable_6hwNxpCqVLEyT5Er9_d9vQ_skbs0ptU";
var LIB="vendor/supabase-js-2.121.0.umd.js";
var HINT="fumikuji_login_hint",BACKUP="fumikuji_backup_before_login",SNAP="fumikuji_sync_snap_v1";
var api=null,client=null,libP=null,user=null,status="out",timer=null,syncing=false,again=false,lastError="";
var snapRemote={}; // 最後にクラウドと一致が分かっている行（差分送信用）

// ---------- 合体（純粋関数・試験できる） ----------
function iso(t){return new Date(t).toISOString();}
function flagsOf(s){return !!(s&&(s.saved||s.liked||s.likes>0||s.finished));}
// local: {shelf, history, reads, readCount}  remote: {shelf:[{work_id,saved,liked,finished,updated_at}], history:[{work_id,read_at}]}
function merge(local,remote,isWork){
  isWork=isWork||function(){return true;};
  var shelf={},id,s;
  for(id in (local.shelf||{})){if(isWork(id))shelf[id]=Object.assign({},local.shelf[id]);}
  (remote.shelf||[]).forEach(function(r){
    var id=r.work_id;if(!isWork(id))return;
    var rt=Date.parse(r.updated_at)||0,l=shelf[id];
    if(!l){ // 端末に無い：クラウドをそのまま取り込む
      shelf[id]={liked:!!r.liked,likes:r.liked?1:0,saved:!!r.saved,finished:!!r.finished,dropped:false,likeSent:!!r.liked,ut:rt>86400000?rt:0};return;
    }
    var lt=l.ut||0,lSaved=!!(l.saved||l.likes>0||l.liked);
    var saved;
    if(lt>0&&rt>86400000&&lt!==rt)saved=lt>rt?lSaved:!!(r.saved||r.liked); // どちらも更新時刻あり：新しい方（外した操作を戻さない）
    else saved=lSaved||!!r.saved||!!r.liked;                              // 分からないときは足し算
    l.saved=saved;l.liked=saved;l.likes=saved?1:0;
    if(saved&&!l.likeSent)l.likeSent=!!r.liked||l.likeSent;
    l.finished=!!(l.finished||r.finished);
    l.ut=Math.max(lt,rt>86400000?rt:0);
  });
  // 履歴：(作品,時刻)の和集合 → 作品ごとに最新を1件
  var latest={};
  (local.history||[]).forEach(function(h){if(h&&isWork(h.id)){latest[h.id]=Math.max(latest[h.id]||0,h.t||0);}});
  var remoteTimes=[];
  (remote.history||[]).forEach(function(r){var t=Date.parse(r.read_at)||0;if(!isWork(r.work_id))return;latest[r.work_id]=Math.max(latest[r.work_id]||0,t);if(t>0)remoteTimes.push(t);});
  var history=Object.keys(latest).map(function(k){return {id:k,t:latest[k]};}).sort(function(a,b){return b.t-a.t;});
  // 読んだ時刻（足あと）：端末の時刻に、5秒以内に同じ時刻が無いクラウド側の時刻を足す
  var reads=(local.reads||[]).slice();
  remoteTimes.sort(function(a,b){return a-b;}).forEach(function(t){
    for(var i=0;i<reads.length;i++){if(Math.abs(reads[i]-t)<=5000)return;}
    reads.push(t);
  });
  reads.sort(function(a,b){return a-b;});
  var finished=0;for(id in shelf){if(shelf[id].finished)finished++;}
  return {shelf:shelf,history:history,reads:reads,readCount:Math.max(local.readCount||0,finished)};
}
// 端末の状態 → クラウドの行
function toRows(snap,uid){
  var shelf=[],history=[],id,s;
  for(id in snap.shelf){s=snap.shelf[id];
    if(flagsOf(s)||s.ut>0)shelf.push({user_id:uid,work_id:id,saved:!!(s.saved||s.likes>0||s.liked),liked:!!(s.liked||s.likes>0),finished:!!s.finished,updated_at:iso(s.ut>0?s.ut:0)});
  }
  (snap.history||[]).forEach(function(h){if(h.t>0)history.push({user_id:uid,work_id:h.id,read_at:iso(h.t)});});
  return {shelf:shelf,history:history};
}
function key(r){return r.work_id+"|"+(r.read_at||"");}
function diffRows(rows,sent){
  return {shelf:rows.shelf.filter(function(r){var k=JSON.stringify([r.saved,r.liked,r.finished,r.updated_at]);return sent["s:"+r.work_id]!==k;}),
          history:rows.history.filter(function(r){return !sent["h:"+key(r)];})};
}
function markSent(rows,sent){rows.shelf.forEach(function(r){sent["s:"+r.work_id]=JSON.stringify([r.saved,r.liked,r.finished,r.updated_at]);});rows.history.forEach(function(r){sent["h:"+key(r)]=1;});}
function maskEmail(e){if(!e)return "";var p=e.split("@");return (p[0].slice(0,1)+"***@"+(p[1]||""));}

// ---------- 状態表示 ----------
function setStatus(s,err){status=s;lastError=err||"";if(api&&api.onStatus)api.onStatus(info());}
function info(){return {enabled:!!SB_KEY,status:status,email:user?maskEmail(user.email):"",error:lastError};}

// ---------- supabase-js の読み込み（必要なときだけ） ----------
function loadLib(){
  if(window.supabase&&window.supabase.createClient)return Promise.resolve();
  if(libP)return libP;
  libP=new Promise(function(res,rej){var sc=document.createElement("script");sc.src=LIB;sc.onload=res;sc.onerror=function(){libP=null;rej(new Error("load"));};document.head.appendChild(sc);});
  return libP;
}
function getClient(){
  return loadLib().then(function(){
    if(!client){
      client=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"pkce"}});
      client.auth.onAuthStateChange(function(ev,session){
        setTimeout(function(){ // コールバックの中で通信しない（公式の注意）
          if(session&&session.user){var first=!user||user.id!==session.user.id;user=session.user;try{localStorage.setItem(HINT,"1");}catch(e){}if(first)startSync();else setStatus(status==="syncing"?"syncing":status);}
          else if(ev==="SIGNED_OUT"){user=null;snapRemote={};try{localStorage.removeItem(HINT);localStorage.removeItem(SNAP);}catch(e){}setStatus("out");}
        },0);
      });
    }
    return client;
  });
}

// ---------- 同期 ----------
function pull(){
  var c=client;
  return Promise.all([
    c.from("shelf").select("work_id,saved,liked,finished,updated_at").range(0,4999),
    c.from("history").select("work_id,read_at").range(0,4999),
    c.from("profiles").select("settings").maybeSingle()
  ]).then(function(r){
    if(r[0].error)throw r[0].error;if(r[1].error)throw r[1].error;if(r[2].error)throw r[2].error;
    return {shelf:r[0].data||[],history:r[1].data||[],settings:(r[2].data&&r[2].data.settings)||{}};
  });
}
function push(rows){
  var c=client,jobs=[];
  if(rows.shelf.length)jobs.push(c.from("shelf").upsert(rows.shelf,{onConflict:"user_id,work_id"}));
  if(rows.history.length)jobs.push(c.from("history").upsert(rows.history,{onConflict:"user_id,work_id,read_at",ignoreDuplicates:true}));
  return Promise.all(jobs).then(function(rs){rs.forEach(function(r){if(r.error)throw r.error;});});
}
function profileRow(){
  var md=(user&&user.user_metadata)||{},st={};
  try{st.fontsize=localStorage.getItem("atogaki_fontsize")||undefined;st.theme=localStorage.getItem("atogaki_theme")||undefined;}catch(e){}
  return {id:user.id,display_name:(md.full_name||md.name||"").slice(0,60)||null,settings:st};
}
function startSync(){
  if(!user||!api)return;
  setStatus("syncing");
  try{if(!localStorage.getItem(BACKUP)){var raw=localStorage.getItem("hitokuchi_state_v2");if(raw)localStorage.setItem(BACKUP,raw);}}catch(e){} // 初回に端末の内容をそのまま退避
  pull().then(function(remote){
    var local=api.getSnapshot(),m=merge(local,remote,api.isWork);
    api.applyMerged(m);
    // クラウドに既にある行は送らない
    snapRemote={};markSent({shelf:(remote.shelf||[]).map(function(r){return {work_id:r.work_id,saved:!!(r.saved||r.liked),liked:!!r.liked,finished:!!r.finished,updated_at:iso(Date.parse(r.updated_at)||0)};}),history:(remote.history||[]).map(function(r){return {work_id:r.work_id,read_at:iso(Date.parse(r.read_at)||0)};})},snapRemote);
    var rows=toRows(api.getSnapshot(),user.id),d=diffRows(rows,snapRemote);
    return client.from("profiles").upsert(profileRow(),{onConflict:"id"}).then(function(r){if(r.error)throw r.error;return push(d);}).then(function(){markSent(d,snapRemote);});
  }).then(function(){setStatus("ok");}).catch(function(e){setStatus("error",String(e&&e.message||e));});
}
function flush(){
  if(!user||!client)return;
  if(syncing){again=true;return;}
  var rows=toRows(api.getSnapshot(),user.id),d=diffRows(rows,snapRemote);
  if(!d.shelf.length&&!d.history.length)return;
  syncing=true;setStatus("syncing");
  push(d).then(function(){markSent(d,snapRemote);setStatus("ok");}).catch(function(e){setStatus("error",String(e&&e.message||e));}).then(function(){syncing=false;if(again){again=false;schedule();}});
}
function schedule(){clearTimeout(timer);timer=setTimeout(flush,1500);}

// ---------- 公開関数 ----------
function changed(){if(user)schedule();}
function login(){
  if(!SB_KEY)return Promise.resolve();
  try{localStorage.setItem(HINT,"1");}catch(e){}
  return getClient().then(function(c){return c.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+"/"}});}).catch(function(e){setStatus("error",String(e&&e.message||e));});
}
function logout(){
  if(!client)return Promise.resolve();
  return client.auth.signOut().catch(function(){}).then(function(){user=null;try{localStorage.removeItem(HINT);}catch(e){}setStatus("out");});
}
// 退会：クラウド上のアカウントとデータを消す（端末の読書記録は残す）
function deleteAccount(){
  if(!client||!user)return Promise.resolve(false);
  return client.rpc("delete_my_account").then(function(r){
    if(r.error)throw r.error;
    return client.auth.signOut().catch(function(){}).then(function(){user=null;snapRemote={};try{localStorage.removeItem(HINT);}catch(e){}setStatus("out");return true;});
  }).catch(function(e){setStatus("error",String(e&&e.message||e));return false;});
}
function init(a){
  api=a;
  if(!SB_KEY){status="off";return;}
  var returning=false;try{returning=localStorage.getItem(HINT)==="1"||/[?&]code=/.test(location.search);}catch(e){}
  if(returning)getClient().then(function(c){return c.auth.getSession();}).then(function(r){if(!r.data||!r.data.session){setStatus("out");}}).catch(function(e){setStatus("error",String(e&&e.message||e));});
  else setStatus("out");
}
window.FumikujiSync={init:init,changed:changed,login:login,logout:logout,deleteAccount:deleteAccount,info:info,merge:merge,toRows:toRows,diffRows:diffRows,maskEmail:maskEmail};
})();
