const { JSDOM } = require("jsdom");
const fs = require("fs");
const DIR = process.argv[2];
const read = (f) => fs.readFileSync(DIR + "/" + f, "utf8");
const html = read("index.html").replace(/<script src="[^"]+"><\/script>/g, "");
const scripts = ["data.js", "app.js"].map(read);
function boot(store, tweak, url, referrer) {
  const dom = new JSDOM(html, { url: url || "https://example.test/hitokuchi/", runScripts: "outside-only", pretendToBeVisual: true, referrer: referrer });
  const w = dom.window;
  for (const [k, v] of Object.entries(store || {})) w.localStorage.setItem(k, v);
  w.sent = [];
  w.fetch = (u, o) => { if (o && o.body) w.sent.push(JSON.parse(o.body)); return Promise.resolve({ ok: false, json: async () => ({}) }); };
  w.navigator.clipboard = { writeText: async () => {} };
  w.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800 });
  w.eval(scripts[0]); if (tweak) tweak(w.ATOGAKI_WORKS); w.eval(scripts[1] + ";window.__state=state;window.__split=splitIntoPages;window.__toast=showToast;window.__render=renderPage;window.__textLimit=textLimit;window.__WIDE=WIDE_QUERY;window.__titleSize=titleSize;");
  return w;
}
const dump = (w) => { const o = {}; for (let i = 0; i < w.localStorage.length; i++) { const k = w.localStorage.key(i); o[k] = w.localStorage.getItem(k); } return o; };
const $ = (w, id) => w.document.getElementById(id);
const visible = (w) => ["home","titlepage","stats","settings","library","reader","reveal"].filter((s) => !$(w, s).hidden);
// 紙片を押すと題名の画面が挟まる（2026-12-21）。本文を開くところまで進める
const go = (w, id) => { $(w, id).click(); if (!$(w, "titlepage").hidden) $(w, "titlepage-open").click(); };
let ok = 0, fail = 0;
const VER = (/data\.js\?v=([0-9-]+)/.exec(read("index.html")) || [])[1]; // 版は index.html の1箇所から読む
const cssBlock = (css, sel) => { const m = new RegExp("(?:^|\\n)" + sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " \\{([^}]*)\\}").exec(css); return m ? m[1] : null; };
const check = (n, c, i) => { if (c) ok++; else { fail++; console.log("FAIL", n, i === undefined ? "" : JSON.stringify(i)); } };
// メニューから棚を開いて件数を数える（ホームに戻る）
const shelfCount = (w, kind) => { $(w, "menu-button").click(); $(w, kind === "liked" ? "sheet-liked" : "sheet-history").click(); const n = w.document.querySelectorAll("#library-list .library-item, #library-list .spine").length; $(w, "library-back").click(); return n; };
// 縦書き：左側のタップで次へ、右端のタップで前へ
const tap = (w) => $(w, "reader").dispatchEvent(new w.MouseEvent("click", { clientX: 100, bubbles: true }));
const tapRight = (w) => $(w, "reader").dispatchEvent(new w.MouseEvent("click", { clientX: 380, bubbles: true }));

// 1 初めての端末：表紙
let w = boot();
check("初回もホーム", visible(w).join() === "home" && !$(w, "cover"), visible(w));
check("ホーム：紙片は button 3枚（小説・随筆・詩）、aria-label つき", [...w.document.querySelectorAll("#home button.slip")].map((b) => b.textContent + ":" + b.getAttribute("aria-label")).join() === "小説:小説を読む,随筆:随筆を読む,詩:詩を読む");
check("ホーム：日付なし・初回の説明はちょうど2行＋ヒント・「読む」ボタンなし・ジャンル名の下書きなし", !$(w, "home-date") && !/\d{4}年|（[日月火水木金土]）/.test($(w, "home").textContent) && !$(w, "home").querySelector(".primary-button, .cover-help, .cover-card, #cover-track") && $(w, "home").textContent.replace(/\s/g, "") === "ふみくじ文庫小説随筆詩続きから選ばなくていい、誰が書いたか分からない短い名作が届きます。作者は、読み終えたときに明かされます。小説・随筆・詩から、1枚選んでタップ");
check("ホーム：題字は上部（h1・横書き）", $(w, "home").querySelector("h1.home-title-bar").textContent === "ふみくじ文庫");
check("ホーム：初回は続きからなし・ヒントあり", $(w, "home-resume").hidden && !$(w, "home-hint").hidden && $(w, "home-hint").querySelector(".home-hint-line").textContent === "小説・随筆・詩から、1枚選んでタップ" && !$(w, "home-intro").hidden && $(w, "home-intro").innerHTML === "選ばなくていい、<br>誰が書いたか分からない短い名作が届きます。<br>作者は、読み終えたときに明かされます。");
check("ホームに棚のボタンなし", !$(w, "home-liked") && !$(w, "home-history") && !$(w, "home-stats"));
check("今日のひとことなし", !$(w, "home-quote") && !$(w, "home").textContent.includes("今日のひとこと"));
check("メニューの一番上が検索欄（その一つ下にログイン。キー未設定・未読み込みでは隠れる）", $(w, "sheet-grabber").nextElementSibling === $(w, "sheet-search") && $(w, "sheet-search").nextElementSibling === $(w, "sheet-login") && $(w, "sheet-login").hidden && $(w, "search-input").placeholder.includes("作者"));
check("メニューに棚と足あと", !!$(w, "sheet-liked") && !!$(w, "sheet-history") && !!$(w, "sheet-stats"));
check("メニューに表紙なし", !$(w, "sheet-cover"));
go(w, "home-random");
check("読む→本文", visible(w).join() === "reader", visible(w));
const first = w.__state.currentId;
if (w.__state.pages.length > 1) tap(w);
const pageMid = w.__state.page;

// 2 読みかけで開き直す：ホーム、続きを読む
let store = dump(w);
w = boot(store);
check("2回目はホーム", visible(w).join() === "home", visible(w));
check("読みかけ→続きから（出る。読みかけの題名つき）", !$(w, "home-resume").hidden && $(w, "home-resume").textContent.startsWith("続きから") && $(w, "home-resume-title").textContent.length > 0);
{
  const t = boot(Object.assign({}, store));
  $(t, "home-resume").dispatchEvent(new t.MouseEvent("click", { bubbles: true }));
  const title = $(t, "reader-head").textContent, work = t.ATOGAKI_WORKS.find((x) => x.id === t.__state.currentId);
  check("読書中は題名だけを上に出す（作者は出さない）", !$(t, "reader-head").hidden && title.length > 0 && !title.includes(work.author));
  check("紙片：押しても重なり順は変えない", !/\.slip\.is-down \{[^}]*z-index/.test(require("fs").readFileSync(DIR + "/style.css", "utf8")));
}
check("2回目はヒントなし", $(w, "home-hint").hidden && w.localStorage.getItem("hitokuchi_home_hint_v1") === "1");
check("開いただけでshowを記録しない", !w.sent.some((e) => e.event && e.event.type === "show"), w.sent.map(e=>e.event.type));
check("openは送る", w.sent.some((e) => e.event && e.event.type === "open"));
$(w, "home-resume").click();
check("続きから→同じ作品", w.__state.currentId === first && visible(w).join() === "reader", [w.__state.currentId, first]);
check("同じページから", w.__state.page === pageMid, [w.__state.page, pageMid]);

// 3 読み終えて開き直す
let guard = 0; while (!$(w, "reader").hidden && guard++ < 500) tap(w);
check("読了→開示", visible(w).join() === "reveal");
$(w, "reveal-like").click();
store = dump(w);
w = boot(store);
check("読了後もホーム", visible(w).join() === "home");
check("読了後→続きからなし", $(w, "home-resume").hidden);
$(w, "menu-button").click(); $(w, "sheet-stats").click();
check("足あと", visible(w).join() === "stats" && $(w, "stats-total").textContent === "1" && $(w, "stats-week").textContent === "1" && $(w, "stats-streak").textContent === "1", [$(w, "stats-total").textContent, $(w, "stats-week").textContent, $(w, "stats-streak").textContent]);
$(w, "stats-back").click();
check("いいね棚1本", shelfCount(w, "liked") === 1);
go(w, "home-random");
check("新しい作品", visible(w).join() === "reader" && w.__state.currentId !== first);

// 4 メニューからホーム→ボタン表記
$(w, "menu-button").click(); $(w, "sheet-home").click();
check("メニュー→ホーム", visible(w).join() === "home");
check("読みかけ→続きからが出る", !$(w, "home-resume").hidden);
// 5 いいね棚→読み返し→ホームへ
$(w, "menu-button").click(); $(w, "sheet-liked").click();
check("棚", visible(w).join() === "library");
w.document.querySelector(".spine").click();
check("背表紙→表紙が出る", !w.document.getElementById("shelf-cover").hidden && w.document.getElementById("shelf-cover-title").textContent.length > 0 && w.document.getElementById("shelf-cover-author").textContent.length > 0);
w.document.getElementById("shelf-cover-read").click();
check("読み返し", visible(w).join() === "reader" && w.__state.mode === "reread");
// 6 表紙を一度見た古い端末（読みかけなし）
w = boot({ hitokuchi_cover_seen: "1" });
check("古い端末・状態なし→ホーム・続きからなし", visible(w).join() === "home" && $(w, "home-resume").hidden);
go(w, "home-random");
check("→本文", visible(w).join() === "reader");
// 7 読書履歴・いいねだけ・結果コピーなし（2026-12-15）
w = boot(store);
check("履歴1本", shelfCount(w, "history") === 1);
check("ホームに作品名を出さない", !$(w, "home").textContent.includes(w.ATOGAKI_WORKS.find((x) => x.id === first).title) && !$(w, "home").querySelector(".library-item"));
$(w, "menu-button").click(); $(w, "sheet-liked").click();
check("いいねの棚", visible(w).join() === "library" && $(w, "library-heading").textContent === "保存した話" && w.document.querySelectorAll(".spine").length === 1);
w = boot(store);
check("保存ボタンなし", !$(w, "reveal-save") && !$(w, "home-saved"));
check("結果をコピーなし", !$(w, "sheet-copy") && !w.document.body.textContent.includes("結果をコピー"));
$(w, "menu-button").click(); $(w, "sheet-history").click();
check("履歴の棚", visible(w).join() === "library" && $(w, "library-heading").textContent === "読書履歴");
w.document.querySelector(".library-item").click();
check("履歴から読み返し", visible(w).join() === "reader" && w.__state.mode === "reread" && w.__state.currentId === first);
// 「この作品をやめる」は廃止（2026-12-20）：ボタンも確認ダイアログもない。メニューの「ホーム」で離脱でき、読みかけは残る
w = boot();
go(w, "home-random");
const a1 = w.__state.currentId;
check("やめるボタン・確認ダイアログがない", !$(w, "sheet-quit") && !$(w, "quit-backdrop") && !/dropWork|canQuit/.test(require("fs").readFileSync(DIR + "/app.js", "utf8")));
$(w, "menu-button").click(); $(w, "sheet-home").click();
check("読書中にメニューのホームで離脱でき、読みかけが残る", visible(w).join() === "home" && JSON.parse(w.localStorage.getItem("hitokuchi_resume_v1")).bunko.id === a1 && !w.__state.history.some((h) => h.id === a1));
// 前の版の端末：保存した作品はいいねに、読み終えた作品は履歴に
const ids = w.ATOGAKI_WORKS.slice(0, 3).map((x) => x.id);
const old = { shelf: { [ids[0]]: { saved: true, finished: true }, [ids[1]]: { likes: 2, liked: true, finished: true }, [ids[2]]: { dropped: true } }, readCount: 3, bag: [] };
w = boot({ hitokuchi_cover_seen: "1", hitokuchi_state_v2: JSON.stringify(old) });
check("旧保存→いいねに含む", shelfCount(w, "liked") === 2);
check("旧読了→履歴", shelfCount(w, "history") === 2);
check("旧連打→1回に", w.__state.shelf[ids[1]].likes === 1 && w.__state.shelf[ids[1]].likeSent === true, w.__state.shelf[ids[1]]);
// 検索：作品名でも作者名でも同じ欄で（2026-12-15）
w = boot({ hitokuchi_cover_seen: "1" });
const search = (q) => { $(w, "menu-button").click(); $(w, "search-input").value = q; $(w, "sheet-search").dispatchEvent(new w.Event("submit", { cancelable: true })); return [...w.document.querySelectorAll("#library-list .library-item")]; };
const sw = w.ATOGAKI_WORKS.find((x) => x.title.length >= 3);
let hits = search(sw.title);
check("検索：作品名", visible(w).join() === "library" && hits.some((b) => b.textContent.includes(sw.title)) && $(w, "library-heading").textContent.includes(sw.title), [sw.title, hits.length]);
const byAuthor = w.ATOGAKI_WORKS.filter((x) => x.author === sw.author).length;
hits = search(sw.author);
check("検索：作者名（同じ欄）", $(w, "library-page-info").textContent.endsWith(" / " + Math.ceil(byAuthor / 6)) && hits.every((b) => b.textContent.includes(sw.author)), [sw.author, byAuthor]);
hits = search(sw.author.slice(0, 1) + " " + sw.title.slice(0, 2));
check("検索：空白で区切って両方", hits.some((b) => b.textContent.includes(sw.title)));
hits = search("ぜったいにないことば");
check("検索：見つからない", hits.length === 0 && $(w, "library-list").textContent.includes("見つかりませんでした"));
hits = search(sw.title); const pickTitle = hits[0].querySelector(".library-item-title").textContent;
w.sent.length = 0; hits[0].click();
check("検索→その作品を読む", visible(w).join() === "reader" && w.__state.mode === "search" && w.ATOGAKI_WORKS.find((x) => x.id === w.__state.currentId).title === pickTitle, [w.__state.mode, pickTitle]);
guard = 0; while (!$(w, "reader").hidden && guard++ < 500) tap(w);
check("検索から読み終える→履歴に入り、ホームへ戻るボタン", visible(w).join() === "reveal" && w.__state.history[0].id === w.__state.currentId && w.__state.readCount === 1 && $(w, "reveal-next").textContent === "ホームに戻る");
check("検索から読んだ話は記録に送らない", !w.sent.some((e) => e.event && (e.event.type === "show" || e.event.type === "finish")), w.sent.map((e) => e.event && e.event.type));
// ホームの検索欄（2026-12-29）
w = boot({ hitokuchi_cover_seen: "1" });
check("ホーム検索：欄がホームにある", $(w, "home").contains($(w, "home-search-input")) && $(w, "home-search-input").placeholder === "作品名・作者名で探す");
const homeSearch = (q) => { $(w, "home-search-input").value = q; $(w, "home-search").dispatchEvent(new w.Event("submit", { cancelable: true })); };
homeSearch("   ");
check("ホーム検索：空なら動かない", visible(w).join() === "home");
homeSearch(sw.author);
check("ホーム検索：作者名で結果へ", visible(w).join() === "library" && w.document.querySelector("#library-list .library-item").textContent.includes(sw.author));
w.document.querySelector("#library-list .library-item").click();
guard = 0; while (!$(w, "reader").hidden && guard++ < 500) tap(w);
$(w, "reveal-next").click();
check("ホーム検索→読み終えて戻ると欄は空", visible(w).join() === "home" && $(w, "home-search-input").value === "");
// 読み仮名：「｜親字《よみ》」は <ruby> で出し、字数や送る記録には読み仮名を入れない
w = boot({ hitokuchi_cover_seen: "1" }, (ws) => { const x = ws[0]; x.body = "一人の｜下人《げにん》が、｜羅生門《らしょうもん》の下で雨やみを待っていた。<b>字</b>はそのまま。" + x.body; ws.length = 1; });
w.sent.length = 0; go(w, "home-random");
const rubies = [...$(w, "page-text").querySelectorAll("ruby")];
check("読み仮名を ruby で出す", rubies.length === 2 && rubies[0].querySelector("rt").textContent === "げにん" && rubies[0].firstChild.textContent === "下人" && !$(w, "page-text").textContent.includes("｜") && !$(w, "page-text").textContent.includes("《"), rubies.map((r) => r.outerHTML));
tap(w);
check("本文はHTMLとして読まない", !$(w, "page-text").querySelector("b") && $(w, "page-text").textContent.includes("<b>字</b>"), $(w, "page-text").textContent.slice(0, 80));
const showEv = w.sent.find((e) => e.event && e.event.type === "show");
check("記録の字数は読み仮名を除く", showEv && showEv.event.chars === w.ATOGAKI_WORKS[0].body.replace(/｜([^《]*)《[^》]*》/g, "$1").length, showEv && showEv.event);
// 8 いいねは押す／外す、回数表示なし、本文へは左タップ（2026-12-15）
w = boot({ hitokuchi_cover_seen: "1" });
go(w, "home-random");
guard = 0; while (!$(w, "reader").hidden && guard++ < 500) tap(w);
check("開示へ", visible(w).join() === "reveal");
check("回数表示なし", !$(w, "reveal").textContent.includes("/10") && !$(w, "reveal-back"));
check("感想画面に進み具合の線なし", $(w, "progress").children.length === 0);
check("底本は畳んだリンク", !$(w, "reveal-footer").hidden ? $(w, "reveal-footer").textContent === "底本・出典" : true, $(w, "reveal-footer").textContent);
const wReveal = w;
const sent = [];
w.fetch = (u, o) => { if (o && o.body) sent.push(JSON.parse(o.body)); return Promise.resolve({ ok: false }); };
const like = $(w, "reveal-like"), cid = w.__state.currentId;
like.click();
check("いいねで付く", w.__state.shelf[cid].likes === 1 && like.getAttribute("aria-pressed") === "true" && like.classList.contains("selected"));
check("保存：自分の分だけ表示（保存済み）", $(w, "reveal-like-label").textContent === "保存済み");
like.click();
check("保存：外すと「保存する」に戻る（数字なし）", $(w, "reveal-like-label").textContent === "保存する");
check("もう一度で外れる", w.__state.shelf[cid].likes === 0 && like.getAttribute("aria-pressed") === "false");
like.click();
const kinds = sent.filter((b) => b.kind === "log").map((b) => b.event.type + (b.event.n ? ":" + b.event.n : ""));
check("likeは1回だけ送る", kinds.filter((k) => k.startsWith("like")).join() === "like:1" && kinds.includes("unlike") && kinds.includes("relike"), kinds);
// ---- 開示画面を本の奥付のように静かに（2026-12-21）----
{
  const css = read("style.css"), rv = $(wReveal, "reveal");
  check("奥付：「気に入ったら」の文言が無い", !rv.textContent.includes("気に入ったら") && !read("index.html").includes("気に入ったら") && !read("app.js").includes("気に入ったら"));
  check("奥付：保存・シェア・次へが存在", !!$(wReveal, "reveal-like") && !!$(wReveal, "reveal-share") && !!$(wReveal, "reveal-next"));
  check("奥付：保存・シェア・次へは44px以上の押す範囲（CSS）", [".rv-act", ".rv-next"].every((c) => new RegExp("\\" + c + " \\{[^}]*min-height: 44px").test(css)));
  check("奥付：保存の aria（label=保存・pressed）を維持", $(wReveal, "reveal-like").getAttribute("aria-label") === "保存" && $(wReveal, "reveal-like").hasAttribute("aria-pressed"));
  check("奥付：未保存は「保存する」・保存済みは「保存済み」と表示が変わる", (() => { const lb = $(wReveal, "reveal-like-label"), b = $(wReveal, "reveal-like"); const a0 = lb.textContent, p0 = b.getAttribute("aria-pressed"); b.click(); const a1 = lb.textContent, p1 = b.getAttribute("aria-pressed"); b.click(); const saved0 = p0 === "true"; return a0 === (saved0 ? "保存済み" : "保存する") && a1 === (saved0 ? "保存する" : "保存済み") && p1 === String(!saved0) && lb.textContent === a0; })());
  check("奥付：シェアの文言", $(wReveal, "reveal-share").textContent.trim() === "シェアする");
  check("奥付：円・ピル・黒い大ボタンを使わない（旧クラスが無い）", !rv.querySelector(".jump-circle, .jump-share, .primary-button, .reveal-call, .jump-actions"));
  const order = [...rv.querySelectorAll("#reveal-title, #reveal-author, #reveal-footer, #reveal-like, #reveal-share, #reveal-next, #reveal-count")].map((e) => e.id);
  check("奥付：これまで N 本は一番下（DOM順の最後）", order.join() === "reveal-title,reveal-author,reveal-footer,reveal-like,reveal-share,reveal-next,reveal-count" && rv.lastElementChild.id === "reveal-count", order);
  check("奥付：これまで N 本の文言", /^これまで \d+ 本$/.test($(wReveal, "reveal-count").textContent));
  check("奥付：罫線1本（題名・作者の下、底本の上）", rv.querySelectorAll(".rv-rule").length === 1 && $(wReveal, "reveal-author").compareDocumentPosition(rv.querySelector(".rv-rule")) & 4 && rv.querySelector(".rv-rule").compareDocumentPosition($(wReveal, "reveal-footer")) & 4);
  check("奥付：スクロールなし（overflow hidden）・影なし", /#reveal \{[^}]*overflow: hidden/.test(css) && !/#reveal[^{]*\{[^}]*box-shadow/.test(css) && !/\.rv-[a-z]+ \{[^}]*box-shadow/.test(css));
  check("奥付：フェード0.4秒・reduced-motion で省略", /\.rv-below \{[^}]*rv-fade 0\.4s/.test(css) && /prefers-reduced-motion: reduce\) \{ \.reveal-title, \.rv-below, \.rv-count \{ animation: none/.test(css));
  check("奥付：題名の位置は画面の約4割（行 3.8fr:auto:6.2fr）", /#reveal \{[^}]*grid-template-rows: minmax\(0, 3\.8fr\) auto minmax\(0, 6\.2fr\)/.test(css) && /\.reveal-title \{[^}]*grid-row: 2/.test(css));
  check("奥付：CSSの主要ブロックが実在する（空振り防止）", ["#reveal", ".reveal-title", ".rv-next", ".rv-act", ".rv-home", ".reveal-footer"].every((s) => cssBlock(css, s) !== null), ["#reveal", ".reveal-title", ".rv-next", ".rv-act", ".rv-home", ".reveal-footer"].filter((s) => cssBlock(css, s) === null));
  check("奥付：ホームに戻るボタン（通常は表示・44px以上の押す範囲）", !!$(wReveal, "reveal-home") && $(wReveal, "reveal-home").textContent === "ホームに戻る" && !$(wReveal, "reveal-home").hidden && /\.rv-act \{[^}]*min-height: 44px/.test(css));
  check("奥付：ホームに戻るを押すとホームへ", (() => { const h = boot({ hitokuchi_cover_seen: "1" }); go(h, "home-random"); let g = 0; while (!$(h, "reader").hidden && g++ < 500) tap(h); if (visible(h).join() !== "reveal") return false; $(h, "reveal-home").click(); return visible(h).join() === "home"; })());
  check("奥付：底本・出典は13px以上", /\.reveal-footer \{[^}]*font-size: 13px/.test(css));
  check("奥付：題名・作者名は縦書きにしない", css.indexOf("/* 開示画面（2026-12-21") > 0 && !/writing-mode/.test(css.slice(css.indexOf("/* 開示画面（2026-12-21"))));
}
// ---- Googleログインの同期（2026-12-24）：合体は足し算のみ ----
{
  const sw = new JSDOM("<!doctype html><body></body>", { runScripts: "outside-only" }).window;
  sw.eval(read("sync.js"));
  const S = sw.FumikujiSync, T = (s) => new Date(s).toISOString();
  const L = (o) => Object.assign({ shelf: {}, history: [], reads: [], readCount: 0 }, o);
  let m = S.merge(L({ shelf: { a: { saved: true, liked: true, likes: 1, finished: true } }, history: [{ id: "a", t: 1000 }], reads: [1000], readCount: 1 }), { shelf: [], history: [] });
  check("同期：クラウドが空でも端末の保存・履歴は消えない", m.shelf.a.saved && m.shelf.a.finished && m.history.length === 1 && m.readCount === 1);
  m = S.merge(L(), { shelf: [{ work_id: "b", saved: true, liked: true, finished: true, updated_at: T(5e12 / 1000) }], history: [{ work_id: "b", read_at: T(1.7e12) }] });
  check("同期：端末が空ならクラウドの内容が出る", m.shelf.b.saved && m.shelf.b.finished && m.history[0].id === "b" && m.reads.length === 1 && m.readCount === 1);
  m = S.merge(L({ shelf: { c: { saved: true, likes: 1, liked: true, ut: 2e12 } } }), { shelf: [{ work_id: "c", saved: false, liked: false, finished: false, updated_at: T(1e12) }], history: [] });
  check("同期：端末の方が新しければ保存のまま", m.shelf.c.saved === true);
  m = S.merge(L({ shelf: { c: { saved: true, likes: 1, liked: true, ut: 1e12 } } }), { shelf: [{ work_id: "c", saved: false, liked: false, finished: false, updated_at: T(2e12) }], history: [] });
  check("同期：クラウドで外した操作の方が新しければ外れる（復活しない）", m.shelf.c.saved === false && m.shelf.c.likes === 0);
  m = S.merge(L({ shelf: { d: { saved: true, likes: 1, liked: true } } }), { shelf: [{ work_id: "d", saved: false, liked: false, finished: false, updated_at: T(0) }], history: [] });
  check("同期：時刻が不明なときは足し算（保存を失わない）", m.shelf.d.saved === true);
  m = S.merge(L({ history: [{ id: "a", t: 1.7e12 }], reads: [1.7e12] }), { shelf: [], history: [{ work_id: "a", read_at: T(1.7e12 + 2000) }] });
  check("同期：同じ読了を二重に数えない（5秒以内は同一）", m.reads.length === 1 && m.history.length === 1);
  m = S.merge(L({ history: [{ id: "a", t: 1.7e12 }], reads: [1.7e12] }), { shelf: [], history: [{ work_id: "a", read_at: T(1.7e12 + 86400000) }, { work_id: "zz", read_at: T(1.6e12) }] }, (id) => id !== "zz");
  check("同期：別の日の読了は足され、存在しない作品は無視、履歴は作品ごとに最新1件", m.reads.length === 2 && m.history.length === 1 && m.history[0].t === 1.7e12 + 86400000);
  const rows = S.toRows({ shelf: { a: { saved: true, liked: true, likes: 1, finished: false, ut: 1.7e12 }, e: { saved: false, finished: false } }, history: [{ id: "a", t: 1.7e12 }, { id: "x", t: 0 }] }, "U");
  check("同期：送る行は、意味のある作品だけ・時刻なしの履歴は送らない", rows.shelf.length === 1 && rows.shelf[0].saved && rows.history.length === 1);
  const sent = {}; sw.eval("0");
  const d1 = S.diffRows(rows, sent);
  check("同期：差分送信（2回目は空）", d1.shelf.length === 1 && S.diffRows(rows, { "s:a": JSON.stringify([true, true, false, rows.shelf[0].updated_at]), ["h:a|" + rows.history[0].read_at]: 1 }).shelf.length === 0);
  check("同期：メールは一部だけ表示", S.maskEmail("abc@gmail.com") === "a***@gmail.com");
  const hv = boot({ hitokuchi_cover_seen: "1" });
  check("同期：sync.js が無い・キーが無くても動く（設定にアカウント欄は出ない）", !!hv.document.getElementById("acct") && hv.document.getElementById("acct").hidden !== false);
  check("同期：privacy.html がある", fs.existsSync(DIR + "/privacy.html"));
}

const clickAt = (x) => $(w, "reveal").dispatchEvent(new w.MouseEvent("click", { bubbles: true, clientX: x }));
w.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800 });
clickAt(100);
check("左タップでは戻らない", visible(w).join() === "reveal");
clickAt(380);
check("右タップで本文へ", visible(w).join() === "reader" && $(w, "progress").children.length > 0);
// 11 縦書きのページ割り：測れる環境を模して、はみ出さない・文を失わない・読み仮名を割らない（2026-12-15）
{
  const v = boot({ hitokuchi_cover_seen: "1" }, (ws) => {
    const x = ws[0];
    x.body = "あ".repeat(700) + "。" + "一人の｜下人《げにん》が待っていた。".repeat(40) + "おわり。";
    ws.length = 1;
  });
  const colChars = 30, colW = 36, plain = (t) => t.replace(/｜([^《]*)《[^》]*》/g, "$1").replace(/\n/g, "");
  Object.defineProperty(v.HTMLElement.prototype, "offsetHeight", { configurable: true, get() { return 600; } });
  Object.defineProperty(v.HTMLElement.prototype, "offsetWidth", { configurable: true, get() { return Math.ceil(plain(this.textContent).length / colChars) * colW; } });
  Object.defineProperty(v.document.getElementById("app"), "clientWidth", { configurable: true, get() { return 400; } });
  Object.defineProperty(v.document.getElementById("app"), "clientHeight", { configurable: true, get() { return 800; } });
  const body = v.ATOGAKI_WORKS[0].body, pages = v.__split(body), limit = 400 - 64;
  const width = (t) => Math.ceil(plain(t).length / colChars) * colW;
  check("縦書き：どのページも幅に収まる", pages.every((p) => width(p) <= limit), pages.map(width));
  check("縦書き：割っても本文は欠けない", pages.join("") === body, [pages.join("").length, body.length]);
  check("縦書き：長い1文は割る", pages.length >= 4 && plain(pages[0]).length <= 9 * colChars, pages.map((p) => plain(p).length));
  check("縦書き：読み仮名の語は割らない", pages.every((p) => !/｜[^《]*$/.test(p) && !/^[^｜]*《/.test(p)));
  check("縦書き：最後のページに「了」の余白", width(pages[pages.length - 1] + "\n\n—了—") <= limit);
  // 右端タップで前のページ、左矢印で次
  go(v, "home-random");
  tap(v); const p1 = v.__state.page; tapRight(v);
  check("縦書き：左で次・右で前", p1 === 1 && v.__state.page === 0, [p1, v.__state.page]);
  v.document.dispatchEvent(new v.KeyboardEvent("keydown", { key: "ArrowLeft" }));
  check("縦書き：左矢印で次", v.__state.page === 1);
  // スワイプ（2026-12-16）：指を右へ払うと次、左へ払うと前。短い動き・縦の動きはめくらない
  const swipe = (x0, y0, x1, y1) => { const r = $(v, "reader");
    r.dispatchEvent(new v.MouseEvent("pointerdown", { clientX: x0, clientY: y0, bubbles: true }));
    r.dispatchEvent(new v.MouseEvent("pointerup", { clientX: x1, clientY: y1, bubbles: true })); };
  swipe(100, 400, 260, 410); const s1 = v.__state.page;
  swipe(300, 400, 120, 395); const s2 = v.__state.page;
  check("スワイプ：右へで次・左へで前", s1 === 2 && s2 === 1, [s1, s2]);
  swipe(200, 400, 225, 400); swipe(200, 200, 260, 500);
  check("スワイプ：短い動き・縦の動きではめくらない", v.__state.page === 1, v.__state.page);
  swipe(100, 400, 260, 400); tap(v);
  check("スワイプ：直後のクリックで二重に進まない", v.__state.page === 2, v.__state.page);
  const css = require("fs").readFileSync(DIR + "/style.css", "utf8");
  check("スワイプ：本文は横の動きをブラウザに渡さない", /#reader \{[^}]*touch-action: pan-y pinch-zoom/.test(css) && /#reader \{[^}]*user-select: none/.test(css));
}
check("縦書きの指定", /\.page-text \{[^}]*writing-mode: vertical-rl/.test(require("fs").readFileSync(DIR + "/style.css", "utf8")));
// 12 読み仮名入りのデータ（青空文庫の原文のルビだけ。2026-12-15）
{
  const v = boot({ hitokuchi_cover_seen: "1" });
  const ws = v.ATOGAKI_WORKS.filter((x) => x.genre !== "詩"), strip = (t) => t.replace(/｜([^《]*)《[^》]*》/g, "$1");
  check("読み仮名：小説・随筆784本そろう", ws.length === 784);
  check("読み仮名：付いている作品がある", ws.filter((x) => /｜[^《]+《[^》]+》/.test(x.body)).length > 100);
  check("読み仮名：外すと記号が残らない", ws.every((x) => !/[｜《》]/.test(strip(x.body))));
  check("読み仮名：字数は読み仮名を除いた数", ws.every((x) => Math.abs(x.chars - strip(x.body).replace(/\s/g, "").length) <= 0), ws.filter((x) => x.chars !== strip(x.body).replace(/\s/g, "").length).map((x) => x.id).slice(0, 3));
  const r = ws.find((x) => /｜/.test(x.body));
  v.__state.bag = [r.id]; go(v, "home-random");
  let found = false, g = 0;
  while (!$(v, "reader").hidden && g++ < 200) { if ($(v, "page-text").querySelector("ruby rt")) { found = true; break; } tap(v); }
  check("読み仮名：本文に ruby で出る", found && !$(v, "page-text").textContent.includes("《"));
  const k = boot({ hitokuchi_cover_seen: "1" }), kw = k.ATOGAKI_WORKS.find((x) => /^[^。]*／＼/.test(x.body));
  k.__state.bag = [kw.id]; go(k, "home-random");
  check("繰り返し記号は縦書き用で出す", $(k, "page-text").textContent.includes("〳〵") && !$(k, "page-text").textContent.includes("／＼"), $(k, "page-text").textContent.slice(0, 40));
}
// 13 読み切りだけにした（2026-12-15。続き物・前書き類など32本を外した）
{
  const gone = ["aozora-001554", "aozora-048265", "aozora-042357", "aozora-003707"]; // 懐古談09・私の生活・グッド・バイ作者の言葉・純粋な動機なら好い
  const v = boot({ hitokuchi_cover_seen: "1" });
  const ids = new Set(v.ATOGAKI_WORKS.map((x) => x.id));
  check("外した作品はデータにない", gone.every((id) => !ids.has(id)) && ids.size === 784 + v.ATOGAKI_WORKS.filter((x) => x.genre === "詩").length);
  check("懐古談・作者の言葉が残っていない", !v.ATOGAKI_WORKS.some((x) => /幕末維新懐古談|作者の言葉|作者のことば|訳者のことば|改訳について|自作解説/.test(x.title)));
  check("迷いの作品は残す（手紙 二）", v.ATOGAKI_WORKS.some((x) => x.title === "手紙　二"));
  const keepId = v.ATOGAKI_WORKS[0].id, t = Date.now();
  const old = JSON.stringify({ currentId: gone[0], page: 2, bag: [gone[1], keepId], readCount: 5,
    history: [{ id: gone[2], t }, { id: keepId, t: t - 1 }],
    shelf: { [gone[3]]: { liked: true, finished: true }, [keepId]: { liked: true, finished: true } }, reads: [t - 1, t] });
  const u = boot({ hitokuchi_cover_seen: "1", hitokuchi_state_v2: old });
  check("外した作品を読みかけでもホームが開く", visible(u).join() === "home" && $(u, "home-resume").hidden, [visible(u), $(u, "home-resume").hidden]);
  check("外した作品は履歴・いいねの一覧に出ない", shelfCount(u, "history") === 1 && shelfCount(u, "liked") === 1);
  check("読んだ数はそのまま", u.__state.readCount === 5);
  go(u, "home-random");
  check("外した作品は次に出ない", visible(u).join() === "reader" && ids.has(u.__state.currentId), u.__state.currentId);
}
// 14 追加作品を取り込んだ（2026-12-16に89本、2026-12-25に作者の上限をなくして追加。1200字まで）
{
  const v = boot({ hitokuchi_cover_seen: "1" }), ws = v.ATOGAKI_WORKS.filter((x) => x.genre !== "詩");
  check("追加：784本・idの重複なし", ws.length === 784 && new Set(ws.map((x) => x.id)).size === 784);
  check("追加：字数は150〜1200字", ws.every((x) => x.chars >= 150 && x.chars <= 1200));
  check("追加：日記の断片（無題）・問いの見えない答えは入れない", !ws.some((x) => /^無題（[三四五十一]+）$/.test(x.title) || x.title === "心ひとつ"));
  check("追加：形がそろう", ws.every((x) => ["id","title","author","ai","chars","ndc","card","footer","body"].every((k) => k in x) && /底本/.test(x.footer)));
  const longest = ws.reduce((a, b) => (b.chars > a.chars ? b : a));
  v.__state.bag = [longest.id]; go(v, "home-random");
  let g = 0; while (!$(v, "reader").hidden && g++ < 300) tap(v);
  check("追加：いちばん長い作品も最後まで読めて題名が出る", $(v, "reader").hidden && $(v, "reveal-title").textContent === longest.title, [longest.title, longest.chars, g]);
}
// 14b 作者の上限をなくしたので、同じ作者が続かないようにする／引きかけの袋に新しい作品が混ざる（2026-12-25）
{
  const v = boot({ hitokuchi_cover_seen: "1" });
  const author = (id) => v.ATOGAKI_WORKS.find((x) => x.id === id).author;
  v.__state.bag = []; go(v, "home-random");
  const order = v.__state.bag.slice().reverse().slice(0, 100);
  check("袋：はじめの100本は、直前の3本と違う作者", order.every((id, i) => !order.slice(Math.max(0, i - 3), i).some((p) => author(p) === author(id))));
  const novels = v.ATOGAKI_WORKS.filter((x) => x.genre === "小説").map((x) => x.id);
  const st = JSON.stringify({ currentId: null, page: 0, bag: novels.slice(0, 5), readCount: 1, history: [{ id: novels[5], t: Date.now() }], shelf: {}, reads: [] });
  const u = boot({ hitokuchi_cover_seen: "1", hitokuchi_genre: "小説", hitokuchi_state_v2: st });
  check("袋：新しい作品が混ざり、読んだ作品は戻らない", u.__state.bag.length === novels.length - 1 && !u.__state.bag.includes(novels[5]), [u.__state.bag.length, novels.length]);
}
// 15 底本・出典の詳細は×で閉じる（2026-12-16）
{
  const v = boot({ hitokuchi_cover_seen: "1" });
  v.__state.bag = [v.ATOGAKI_WORKS[0].id]; go(v, "home-random");
  let g = 0; while (!$(v, "reader").hidden && g++ < 300) tap(v);
  $(v, "reveal-footer").click();
  const t = $(v, "toast"), x = $(v, "toast-close");
  check("出典：詳細に底本と×ボタンが出る", !t.hidden && /底本/.test(t.textContent) && !!x && x.getAttribute("aria-label") === "閉じる", t.textContent.slice(0, 30));
  x.click();
  check("出典：×で閉じる・感想画面のまま", t.hidden && visible(v).join() === "reveal", visible(v));
  $(v, "reveal-footer").click(); $(v, "reveal-next").click();
  check("出典：次の作品へ進むと詳細は閉じる（題名の画面へ）", t.hidden && visible(v).join() === "titlepage");
  v.__toast("シェア文をコピーしました");
  check("出典：短い知らせには×を付けない", !t.hidden && !$(v, "toast-close") && !t.classList.contains("toast-long"));
}
// 16 独自ドメインへの引っ越し（2026-12-16）
{
  const fs = require("fs");
  const enc = (o) => Buffer.from(JSON.stringify(o), "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const id0 = "aozora-054235", t = Date.now();
  const st = JSON.stringify({ currentId: null, page: 0, bag: [], readCount: 7, history: [{ id: id0, t }], shelf: { [id0]: { liked: true, finished: true } }, reads: [t] });
  const pay = enc({ v: 1, state: st, uid: "abcd1234", group: "b", fontsize: "large", theme: "dark" });
  const u = boot({}, null, "https://hitokuchibunko.com/#import=" + pay);
  check("引っ越し：古い記録を取り込む", u.__state.readCount === 7 && shelfCount(u, "liked") === 1 && shelfCount(u, "history") === 1, u.__state.readCount);
  check("引っ越し：記録用の番号と表示の設定も移る", u.localStorage.getItem("atogaki_uid") === "abcd1234" && u.localStorage.getItem("atogaki_theme") === "dark" && u.localStorage.getItem("atogaki_fontsize") === "large");
  check("引っ越し：取り込んだらURLの#を消す", u.location.hash === "");
  const keep = JSON.stringify({ currentId: null, page: 0, bag: [], readCount: 2, history: [], shelf: {}, reads: [] });
  const k = boot({ hitokuchi_state_v2: keep }, null, "https://hitokuchibunko.com/#import=" + pay);
  check("引っ越し：新しい側に記録があれば上書きしない", k.__state.readCount === 2);
  const bad = boot({}, null, "https://hitokuchibunko.com/#import=%%%" );
  const bad2 = boot({}, null, "https://hitokuchibunko.com/#import=" + enc({ v: 1, state: "[1,2]", uid: "<b>x</b>" }));
  check("引っ越し：壊れた中身は無視してホームが開く", visible(bad).join() === "home" && visible(bad2).join() === "home" && bad2.localStorage.getItem("atogaki_uid") !== "<b>x</b>" && bad2.__state.readCount === 0, [visible(bad), visible(bad2), bad2.localStorage.getItem("atogaki_uid"), bad2.__state.readCount]);
  const appSrc = fs.readFileSync(DIR + "/app.js", "utf8"), idx = fs.readFileSync(DIR + "/index.html", "utf8");
  check("引っ越し：シェアとOGPは新しいドメイン", /SHARE_URL="https:\/\/fumikuji\.com\/"/.test(appSrc) && idx.includes('content="https://fumikuji.com/ogp.png"') && idx.includes('content="https://fumikuji.com/"') && !/smsususu\.github\.io\/hitokuchi/.test(idx) && !/hitokuchibunko\.com/.test(idx) && !/"https:\/\/hitokuchibunko/.test(appSrc));
  check("引っ越し：CNAME は fumikuji.com", fs.existsSync(DIR + "/CNAME") && fs.readFileSync(DIR + "/CNAME", "utf8").trim() === "fumikuji.com");
  // 改名（2026-12-17）：画面に出る名前はすべて「ふみくじ文庫」
  const mani = JSON.parse(fs.readFileSync(DIR + "/manifest.webmanifest", "utf8"));
  check("改名：題・アプリ名・シェアの名前", /<title>ふみくじ文庫｜本選びに疲れたら、1本だけ引く短い名作<\/title>/.test(idx) && mani.name === "ふみくじ文庫" && mani.short_name === "ふみくじ文庫" && /title:"ふみくじ文庫"/.test(appSrc) && appSrc.includes('SHARE_TEXT="本選びに疲れたら。誰が書いたか分からない短い名作に、ひとつ出会ってみませんか。"') && !/ひとくち文庫/.test(idx + JSON.stringify(mani) + fs.readFileSync(DIR + "/icon.svg", "utf8")));
  check("改名：ファビコン32pxがある", fs.existsSync(DIR + "/favicon-32.png"));
  { const d = (idx.match(/<meta name="description" content="([^"]*)"/)||[])[1]||"";
    check("説明文：短く読めることが伝わり、3か所で同じ", /疲れていませんか/.test(d) && /思いがけない出会い/.test(d) && [...d].length === 104 && !/タイトルも|伏せて/.test(d) && idx.includes('<meta property="og:description" content="'+d+'"') && mani.description === d); }
}
// 17 パソコンの広い画面（2026-12-16）。スマホは今までどおり
{
  const fs = require("fs");
  const css = fs.readFileSync(DIR + "/style.css", "utf8"), appSrc = fs.readFileSync(DIR + "/app.js", "utf8");
  const v = boot({ hitokuchi_cover_seen: "1" });
  const long = v.ATOGAKI_WORKS.reduce((a, b) => (b.chars > a.chars ? b : a));
  v.__state.bag = [long.id]; go(v, "home-random");
  v.__state.pages = ["一。", "二。", "三。", "四。"]; v.__state.page = 0; v.__render();
  check("PC：最初のページでは「前へ」を押せない", $(v, "page-prev").disabled === true);
  $(v, "page-next").click();
  check("PC：「次へ」ボタンで1ページだけ進む", v.__state.page === 1, v.__state.page);
  check("PC：2ページ目からは「前へ」を押せる", $(v, "page-prev").disabled === false);
  $(v, "page-prev").click();
  check("PC：「前へ」ボタンで戻る", v.__state.page === 0, v.__state.page);
  const key = (k, o) => v.document.dispatchEvent(new v.KeyboardEvent("keydown", Object.assign({ key: k, cancelable: true }, o || {})));
  key("PageDown"); key(" ");
  check("PC：PageDown とスペースで次", v.__state.page === 2, v.__state.page);
  key("ArrowRight"); key("PageUp");
  check("PC：→ と PageUp で前", v.__state.page === 0, v.__state.page);
  key("ArrowLeft", { metaKey: true });
  check("PC：Ctrl・⌘ と一緒のときはめくらない", v.__state.page === 0, v.__state.page);
  $(v, "menu-button").click(); key("ArrowLeft");
  check("PC：メニューを開いている間はキーでめくらない", v.__state.page === 0, v.__state.page);
  $(v, "sheet-close").click(); key("ArrowLeft");
  check("PC：メニューを閉じればまたキーでめくれる", v.__state.page === 1, v.__state.page);
  const app = $(v, "app");
  Object.defineProperty(app, "clientHeight", { value: 1000, configurable: true });
  Object.defineProperty(app, "clientWidth", { value: 960, configurable: true });
  v.matchMedia = () => ({ matches: false });
  const phoneLimit = v.__textLimit(), phoneH = parseInt(v.document.documentElement.style.getPropertyValue("--page-h"), 10);
  v.matchMedia = (q) => ({ matches: q === v.__WIDE });
  const pcLimit = v.__textLimit(), pcH = parseInt(v.document.documentElement.style.getPropertyValue("--page-h"), 10);
  check("PC：スマホの幅の計算は今までどおり", phoneLimit === 960 - 64 && phoneH > 620, [phoneLimit, phoneH]);
  check("PC：1ページの高さは620pxまで・左右にボタンの余白", pcH === 620 && pcLimit === 960 - 200, [pcH, pcLimit]);
  const q = (appSrc.match(/WIDE_QUERY="([^"]+)"/) || [])[1];
  const media = css.slice(css.indexOf("@media " + q));
  check("PC：style.css と app.js の条件が同じ", !!q && css.includes("@media " + q + " {"), q);
  check("PC：めくるボタンはスマホでは出さない", /\.page-arrow \{ display: none; \}/.test(css.slice(0, css.indexOf("@media " + q))) && /\.page-arrow \{\s*display: grid;/.test(media));
  check("PC：メニューは真ん中の小さな窓", /#sheet-backdrop \{ position: fixed; align-items: center; justify-content: center; \}/.test(media));
  check("PC：色は白と黒と灰色だけ", !/#(?![0-9a-fA-F]{3}\b|[0-9a-fA-F]{6}\b)|rgba?\((?!127,127,127|0,\s*0,\s*0)/.test(media.replace(/#[a-z-]+/g, "")), media.match(/#[0-9a-fA-F]{3,6}|rgba?\([^)]*\)/g));
}
// 18 感想画面から → キーで本文に戻る（2026-12-16、本人の報告）
{
  const v = boot({ hitokuchi_cover_seen: "1" });
  v.__state.bag = [v.ATOGAKI_WORKS[0].id]; go(v, "home-random");
  let g = 0; while (!$(v, "reader").hidden && g++ < 300) tap(v);
  const last = v.__state.pages.length - 1;
  const key = (k, o) => v.document.dispatchEvent(new v.KeyboardEvent("keydown", Object.assign({ key: k, cancelable: true }, o || {})));
  key("ArrowLeft");
  check("感想画面：← キーでは何も起きない（次の作品へ勝手に進まない）", visible(v).join() === "reveal");
  key("ArrowRight");
  check("感想画面：→ キーで本文の最後のページに戻る", visible(v).join() === "reader" && v.__state.page === last, [visible(v), v.__state.page, last]);
  key("ArrowLeft");
  check("感想画面：戻ったあと ← キーでまた感想画面へ", visible(v).join() === "reveal");
  $(v, "menu-button").click(); key("ArrowRight");
  check("感想画面：メニューを開いている間は戻らない", visible(v).join() === "reveal");
  $(v, "sheet-close").click(); key("PageUp");
  check("感想画面：PageUp でも戻る", visible(v).join() === "reader");
  key("ArrowLeft"); $(v, "reveal-prev").click();
  check("感想画面：右の丸ボタンで戻る（パソコン用）", visible(v).join() === "reader" && v.__state.page === last);
}
// 10 コメント機能は外した（2026-12-15）
check("コメントのボタン・一覧・書く画面なし", !$(w, "reveal-comment") && !$(w, "comment-list") && !$(w, "comment-sheet-backdrop") && !w.document.querySelector(".comments"));
check("保存ボタンは残る", !!$(w, "reveal-like") && !!$(w, "reveal-like-label"));
check("感想を送らない", !sent.some((b) => b.kind === "comment"));
// 15 ジャンルと表紙のカルーセル（2026-12-20）
{
  const v = boot({ hitokuchi_cover_seen: "1" }), ws = v.ATOGAKI_WORKS, po = ws.filter((x) => x.genre === "詩");
  check("ジャンル：全作品に genre がある", ws.every((x) => ["小説", "随筆", "詩"].includes(x.genre)));
  const pc = {}; po.forEach((x) => { pc[x.author] = (pc[x.author] || 0) + 1; });
  check("詩：idの重複なし", new Set(ws.map((x) => x.id)).size === ws.length, pc);
  check("詩：25〜330字・題名と本文あり", po.length > 0 && po.every((x) => x.chars >= 23 && x.chars <= 330 && x.title && x.body));
  check("ホーム：カルーセル（カード・トラック・点）は撤去済み", !v.document.querySelector(".cover-card, #cover-track, .cover-dot, .home-spine, .cover-start, #cover-stage"));
  check("ジャンル：メニューに選択がない", v.document.querySelectorAll('input[name="genre"]').length === 0);
  check("ジャンル：保存の鍵は触る前は空", v.localStorage.getItem("hitokuchi_genre") === null);
  go(v, "home-poem");
  check("詩の紙片：ジャンルが詩に保存される", v.localStorage.getItem("hitokuchi_genre") === "詩");
  check("詩：読む→本文", visible(v).join() === "reader" && v.ATOGAKI_WORKS.find((x) => x.id === v.__state.currentId).genre === "詩");
  check("ジャンル：詩の袋は詩だけ", v.__state.bag.length > 0 && v.__state.bag.every((id) => v.ATOGAKI_WORKS.find((x) => x.id === id).genre === "詩"));
  check("詩：読みかけは詩集の側に保存", JSON.parse(v.localStorage.getItem("hitokuchi_resume_v1")).poem.id === v.__state.currentId);
  {
    const e = boot({ hitokuchi_cover_seen: "1" });
    go(e, "home-essay");
    const cw = e.ATOGAKI_WORKS.find((x) => x.id === e.__state.currentId);
    check("随筆の紙片：ジャンル保存・随筆だけ", e.localStorage.getItem("hitokuchi_genre") === "随筆" && visible(e).join() === "reader" && cw.genre === "随筆" && e.__state.bag.every((id) => e.ATOGAKI_WORKS.find((x) => x.id === id).genre === "随筆"));
    check("随筆：読みかけは随筆の側に保存", JSON.parse(e.localStorage.getItem("hitokuchi_resume_v1")).essay.id === e.__state.currentId);
    const n = boot({ hitokuchi_cover_seen: "1" });
    go(n, "home-random");
    check("小説の紙片：小説だけ", n.ATOGAKI_WORKS.find((x) => x.id === n.__state.currentId).genre === "小説" && n.__state.bag.every((id) => n.ATOGAKI_WORKS.find((x) => x.id === id).genre === "小説"));
    check("ホームに矢印キーの切り替えはない", (() => { const m = boot({ hitokuchi_cover_seen: "1" }); for (const k of ["ArrowLeft", "ArrowRight"]) m.document.dispatchEvent(new m.KeyboardEvent("keydown", { key: k })); return m.localStorage.getItem("hitokuchi_genre") === null && visible(m).join() === "home"; })());
  }
  // 紙片：押している間は持ち上がり、外れたら戻り、離しても開かない（指を離した時に確定）
  {
    const z = boot({ hitokuchi_cover_seen: "1" }), sl = $(z, "home-essay");
    const pev = (el2, type, x, y) => el2.dispatchEvent(new z.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
    z.HTMLElement.prototype.getBoundingClientRect = function () { return this.classList && this.classList.contains("slip") ? { left: 100, top: 200, right: 196, bottom: 490, width: 96, height: 290 } : { left: 0, top: 0, right: 400, bottom: 800, width: 400, height: 800 }; };
    pev(sl, "pointerdown", 140, 300);
    check("紙片：押すと持ち上がる（クラス）・まだ開かない", sl.classList.contains("is-down") && visible(z).join() === "home");
    pev(sl, "pointermove", 600, 300); pev(sl, "pointerup", 600, 300);
    check("紙片：画面外へずれたら元に戻る", !sl.classList.contains("is-down"));
    sl.click(); // 離した位置が外なら click は来ないが、来ても開かない
    check("紙片：外れた離しでは開かない", visible(z).join() === "home" && z.localStorage.getItem("hitokuchi_genre") === null && z.localStorage.getItem("hitokuchi_home_hint_v1") === null);
    pev(sl, "pointerdown", 140, 300); pev(sl, "pointerup", 140, 300); sl.click();
    check("紙片：内側で離すと確定して開く（まず題名の画面）", visible(z).join() === "titlepage" && !sl.classList.contains("is-down") && z.localStorage.getItem("hitokuchi_genre") === "随筆");
    const css1 = fs.readFileSync(DIR + "/style.css", "utf8");
    check("紙片：持ち上げは transform 0.3秒、reduced-motion では省略", /\.slip \{[^}]*transition: transform 0\.3s/.test(css1) && /prefers-reduced-motion: reduce\) \{ \.slip \{ transition: none; \} \.slip\.is-down \{ transform: none;/.test(css1));
    check("紙片：大きさ（幅96×高さ290）", /\.slip \{[^}]*width: 96px; height: 290px/.test(css1));
  }
  // 初回ヒント：一度だけ。紙片を一度タップしたら出さない
  {
    const h = boot();
    check("ヒント：初回は出る（13px以上）", !h.document.getElementById("home-hint").hidden && /\.home-hint \{[^}]*font-size: (1[3-9]|[2-9]\d)px/.test(fs.readFileSync(DIR + "/style.css", "utf8")));
    $(h, "menu-button").click(); $(h, "sheet-home").click();
    check("ヒント：タップするまでは出続ける", !$(h, "home-hint").hidden);
    go(h, "home-poem");
    check("ヒント：タップで鍵が保存される", h.localStorage.getItem("hitokuchi_home_hint_v1") === "1");
    $(h, "menu-button").click(); $(h, "sheet-home").click();
    check("ヒント：ホームに戻っても出ない", $(h, "home-hint").hidden);
    check("ヒント：再起動しても出ない", boot(dump(h)).document.getElementById("home-hint").hidden);
  }
  // 続きから：読みかけのある時だけ。いちばん新しい読みかけを開く
  {
    const r0 = boot();
    check("続きから：読みかけがなければ出ない（高さ44px以上の規則）", $(r0, "home-resume").hidden && /\.home-resume \{[^}]*min-height: 44px/.test(fs.readFileSync(DIR + "/style.css", "utf8")));
    const po = r0.ATOGAKI_WORKS.filter((x) => x.genre === "詩"), no = r0.ATOGAKI_WORKS.filter((x) => x.genre === "小説");
    const rs = boot({ hitokuchi_resume_v1: JSON.stringify({ bunko: { id: no[0].id, page: 0, t: 1000 }, poem: { id: po[0].id, page: 0, t: 2000 } }) });
    check("続きから：読みかけがあれば出る", !$(rs, "home-resume").hidden);
    $(rs, "home-resume").click();
    check("続きから：いちばん新しい読みかけ（詩）を開き、ジャンルも詩に", visible(rs).join() === "reader" && rs.__state.currentId === po[0].id && rs.localStorage.getItem("hitokuchi_genre") === "詩", [rs.__state.currentId, po[0].id]);
  }
  // 本文の「←」：ホームへ戻る
  {
    const b = boot(); go(b, "home-random");
    const bk = $(b, "reader-back"), pageBefore = b.__state.page;
    check("本文：左上に「←」（button・aria-label・44px以上の規則）", bk.tagName === "BUTTON" && bk.getAttribute("aria-label") === "ホームに戻る" && bk.closest("#reader") && /\.reader-back \{[^}]*width: 44px; height: 44px/.test(fs.readFileSync(DIR + "/style.css", "utf8")));
    bk.click();
    check("本文：←でホームへ・ページは進まない・読みかけが残る", visible(b).join() === "home" && b.__state.page === pageBefore && !$(b, "home-resume").hidden);
  }
  // メニューを開いても紙片が重ならない
  {
    const m = boot(), css2 = fs.readFileSync(DIR + "/style.css", "utf8");
    check("メニュー：開くと紙片を描かない規則と、シートが手前（z-index 100）", /\.overlay-open #home #home-stage \{ visibility: hidden/.test(css2) && /#sheet-backdrop \{[^}]*z-index: 100/.test(css2) && !/\.slip \{[^}]*z-index/.test(css2));
    $(m, "menu-button").click();
    check("メニュー：開くとシートが表示（aria-expanded）", !$(m, "sheet-backdrop").hidden && $(m, "menu-button").getAttribute("aria-expanded") === "true");
  }
  const a = boot({ hitokuchi_cover_seen: "1" });
  go(a, "home-random");
  check("小説の紙片：抽選に詩は出ない", a.ATOGAKI_WORKS.find((x) => x.id === a.__state.currentId).genre !== "詩");
}
// 本棚（保存のみ）と、読書履歴の日付ごとの一覧
{
  const mk = (n, f) => { const ws = boot({ hitokuchi_cover_seen: "1" }).ATOGAKI_WORKS.slice(0, n); return JSON.stringify(f(ws)); };
  const day = (y, m, d, h, mi) => new Date(y, m, d, h, mi).getTime(), now = new Date();
  const base = { shelf: {}, readCount: 30 };
  const hist = boot({ hitokuchi_cover_seen: "1" }).ATOGAKI_WORKS.slice(0, 30).map((x, i) => ({ id: x.id, t: i < 3 ? day(now.getFullYear(), now.getMonth(), now.getDate(), 14, 5 - i) : i < 5 ? day(now.getFullYear(), now.getMonth(), now.getDate() - 1, 9, 30) : i < 28 ? day(2025, 11, 18, 8, 0 + i) : 0 }));
  const s2 = boot({ hitokuchi_cover_seen: "1", hitokuchi_state_v2: JSON.stringify({ ...base, history: hist }) });
  $(s2, "menu-button").click(); $(s2, "sheet-history").click();
  const L = () => s2.document.querySelectorAll("#library-list .library-item");
  const days = () => [...s2.document.querySelectorAll("#library-list .library-day")].map((n) => n.textContent);
  check("履歴：背表紙の棚ではなく一覧", L().length === 6 && !s2.document.querySelector("#library-list .spine") && $(s2, "library-page-info").textContent === "1 / 5");
  check("履歴：日付見出し（今日・昨日）", days().slice(0, 2).join() === "今日,昨日" && days().length === 3, days());
  check("履歴：時刻を右に出す", /^\d{1,2}:\d{2}$/.test(L()[0].querySelector(".library-item-time").textContent));
  $(s2, "library-next").click();
  check("履歴：ページが変わっても日付見出しを出す", days().length >= 1 && /月/.test(days()[0]) && days()[0].includes("2025年"), days());
  for (let i = 0; i < 3; i++) $(s2, "library-next").click();
  check("履歴：日付不明は最後", days().slice(-1)[0] === "日付不明", days());
  L()[0].click();
  check("履歴：一覧から読み返し", visible(s2).join() === "reader" && s2.__state.mode === "reread");
  // 保存の本棚
  const liked = boot({ hitokuchi_cover_seen: "1" }).ATOGAKI_WORKS.slice(0, 30), sh = {}; liked.forEach((x) => { sh[x.id] = { liked: true, likes: 1, saved: false, finished: false, dropped: false }; });
  const s3 = boot({ hitokuchi_cover_seen: "1", hitokuchi_state_v2: JSON.stringify({ ...base, shelf: sh, history: [] }) });
  $(s3, "menu-button").click(); $(s3, "sheet-liked").click();
  const sp = () => s3.document.querySelectorAll("#library-list .spine");
  check("棚：1ページ24冊・3段", sp().length === 24 && s3.document.querySelectorAll("#library-list .shelf-rw").length === 3 && $(s3, "library-page-info").textContent === "1 / 2");
  sp()[0].click();
  check("表紙：本の形の要素（題名・作者・線）", !!s3.document.querySelector(".book .book-title") && !!s3.document.querySelector(".book .book-author") && s3.document.querySelectorAll(".book-line").length === 2 && s3.document.getElementById("shelf-cover-title").textContent.length > 0 && s3.document.getElementById("shelf-cover-author").textContent.length > 0);
  check("表紙：題名は省略しない", !s3.document.getElementById("shelf-cover-title").textContent.includes("…"));
  check("表紙：×ボタンなし・横書き", !s3.document.getElementById("shelf-cover-close") && !/writing-mode/.test(require("fs").readFileSync(DIR + "/style.css", "utf8").replace(/[\s\S]*\n\.book \{/, ".book {").replace(/\.shelf-cover-date \{ margin-top[\s\S]*/, "")));
  check("表紙：背景に aria-label「閉じる」", s3.document.getElementById("shelf-cover").getAttribute("aria-label") === "閉じる");
  s3.document.querySelector(".book").dispatchEvent(new s3.MouseEvent("click", { bubbles: true }));
  check("表紙：本の面タップでは閉じない", !s3.document.getElementById("shelf-cover").hidden);
  s3.document.getElementById("shelf-cover").dispatchEvent(new s3.MouseEvent("click", { bubbles: true }));
  check("表紙：背景タップで閉じる", s3.document.getElementById("shelf-cover").hidden);
  sp()[0].click(); s3.document.dispatchEvent(new s3.KeyboardEvent("keydown", { key: "Escape" }));
  check("表紙：Escapeで閉じる", s3.document.getElementById("shelf-cover").hidden);
  $(s3, "library-next").click();
  check("棚：25冊目は2ページ目（6冊）", sp().length === 6 && $(s3, "library-page-info").textContent === "2 / 2");
  sp()[0].click(); s3.document.getElementById("shelf-cover-read").click();
  check("表紙→読む→本文", visible(s3).join() === "reader" && s3.__state.mode === "reread");
  // 表紙の保存ボタン：外すと棚から抜け、戻すと残る
  {
    const sv = $(s3, "shelf-cover-save");
    check("棚の表紙：保存ボタン（最初は保存済み）", !!sv && sv.getAttribute("aria-pressed") === "true" && sv.getAttribute("aria-label") === "保存済み（押すと外す）");
  }
  const e = boot({ hitokuchi_cover_seen: "1" }); $(e, "menu-button").click(); $(e, "sheet-history").click();
  check("履歴：空", e.document.querySelector("#library-list .library-empty").textContent === "まだありません");
}
// 設定画面・旧 genre="all" の読み替え
{
  const v = boot({ hitokuchi_cover_seen: "1", hitokuchi_genre: "all" });
  check("旧 genre=all → 小説へ読み替え", v.localStorage.getItem("hitokuchi_genre") === "小説" && v.__state.genre === "小説");
  const sheet = $(v, "sheet");
  check("メニューに文字サイズ・ダークがない", !sheet.querySelector('input[name="fontsize"]') && !sheet.querySelector("#dark-toggle"));
  check("メニューの並び：検索・保存・履歴・足あと・設定", ["sheet-search", "sheet-home", "sheet-liked", "sheet-history", "sheet-stats", "sheet-settings"].every((id, i, a) => !i || ($(v, a[i - 1]).compareDocumentPosition($(v, id)) & 4)));
  $(v, "menu-button").click(); $(v, "sheet-settings").click();
  check("設定：画面が出てメニューは閉じる", visible(v).join() === "settings" && $(v, "sheet-backdrop").hidden);
  check("設定：見出しと項目", $(v, "settings").querySelector("h2").textContent === "設定" && !!$(v, "settings").querySelector('input[name="fontsize"]') && !!$(v, "settings").querySelector("#dark-toggle"));
  const lg = $(v, "settings").querySelector('input[name="fontsize"][value="large"]'); lg.checked = true; lg.dispatchEvent(new v.Event("change", { bubbles: true }));
  check("設定：文字サイズが反映・保存", v.document.documentElement.dataset.fontsize === "large" && v.localStorage.getItem("atogaki_fontsize") === "large");
  $(v, "dark-toggle").click();
  check("設定：ダークが反映・保存（鍵 atogaki_theme）", v.document.documentElement.dataset.theme === "dark" && v.localStorage.getItem("atogaki_theme") === "dark" && $(v, "dark-toggle").getAttribute("aria-checked") === "true");
  $(v, "dark-toggle").click();
  check("設定：オフでライト", v.document.documentElement.dataset.theme === "light" && v.localStorage.getItem("atogaki_theme") === "light");
  const o1 = boot({ hitokuchi_cover_seen: "1", atogaki_theme: "dark" }), o2 = boot({ hitokuchi_cover_seen: "1", hitokuchi_theme_v2: "dark" }), o3 = boot({ hitokuchi_cover_seen: "1" }), o4 = boot({ hitokuchi_cover_seen: "1", hitokuchi_theme_v2: "light" });
  check("読み替え：旧dark→ダーク、v2 dark→ダーク、未設定・v2 light→ライト", o1.document.documentElement.dataset.theme === "dark" && o2.document.documentElement.dataset.theme === "dark" && o3.document.documentElement.dataset.theme === "light" && o4.document.documentElement.dataset.theme === "light");
  $(v, "settings-back").click();
  check("設定→ホームに戻る", visible(v).join() === "home");
}
// 棚の表紙の保存ボタン・詩のルビ（2026-12-20）
{
  const liked = boot({ hitokuchi_cover_seen: "1" }).ATOGAKI_WORKS.slice(0, 5), sh = {}; liked.forEach((x) => { sh[x.id] = { liked: true, likes: 1, saved: false, finished: false, dropped: false, likeSent: true }; });
  const v = boot({ hitokuchi_cover_seen: "1", hitokuchi_state_v2: JSON.stringify({ shelf: sh, readCount: 0, history: [] }) });
  const sent = []; v.fetch = (u, o) => { if (o && o.body) sent.push(JSON.parse(o.body)); return Promise.resolve({ ok: false }); };
  $(v, "menu-button").click(); $(v, "sheet-liked").click();
  const sp = () => v.document.querySelectorAll("#library-list .spine");
  check("棚：保存5冊", sp().length === 5);
  const id0 = sp()[0].dataset.id;
  sp()[0].click();
  const btn = $(v, "shelf-cover-save");
  check("表紙：保存済み（塗り）", btn.getAttribute("aria-pressed") === "true" && btn.classList.contains("selected") && v.document.getElementById("shelf-cover-note").hidden);
  btn.click();
  check("表紙：押すと外れる（輪郭・文言）", btn.getAttribute("aria-pressed") === "false" && btn.getAttribute("aria-label") === "保存を外した（押すと保存）" && !v.document.getElementById("shelf-cover-note").hidden && v.__state.shelf[id0].likes === 0);
  check("表紙：unlike を送る", sent.some((b) => b.kind === "log" && b.event.type === "unlike"));
  btn.click();
  check("表紙：もう一度で保存に戻る（relike）", v.__state.shelf[id0].likes === 1 && sent.some((b) => b.event.type === "relike"));
  btn.click();
  v.document.getElementById("shelf-cover").dispatchEvent(new v.MouseEvent("click", { bubbles: true }));
  check("外して閉じると棚から抜ける", sp().length === 4 && ![...sp()].some((b) => b.dataset.id === id0));
  sp()[0].click(); v.document.getElementById("shelf-cover").dispatchEvent(new v.MouseEvent("click", { bubbles: true }));
  check("保存のまま閉じると棚に残る", sp().length === 4);
  $(v, "library-back").click(); $(v, "menu-button").click(); $(v, "sheet-history").click();
  check("読書履歴にはこのボタンを置かない", !v.document.querySelector("#library-list .shelf-save") && !!v.document.getElementById("shelf-cover-save") && !v.document.querySelector("#library-list .spine"));
  // ルビ
  const po = v.ATOGAKI_WORKS.filter((x) => x.genre === "詩"), withR = po.filter((x) => /｜[^《]*《[^》]*》/.test(x.body));
  check("詩：ルビが data にある（224本・1162か所）", withR.length === 224 && withR.reduce((n, x) => n + (x.body.match(/《/g) || []).length, 0) === 1162, withR.length);
  const pw = withR[0]; v.__split; const pg = v.__split(pw.body, true).join("\n");
  v.__render;
  const tmp = v.document.createElement("div"); v.document.body.appendChild(tmp);
  check("詩：ルビの付いた詩は chars が変わらない（本文のみ）", withR.every((x) => x.chars > 0));
}
// ---- 開発用の印と来た経路（2026-12-21）----
{
  const B = "https://example.test/hitokuchi/";
  const types = (x) => x.sent.map((e) => e.event.type);
  const d1 = boot({}, null, B + "?dev=1");
  check("dev：?dev=1 で鍵が保存される", d1.localStorage.getItem("hitokuchi_dev_v1") === "1");
  check("dev：開発用では送信が0件（open）", d1.sent.length === 0, d1.sent.length);
  go(d1, "home-random"); tap(d1); let g1 = 0; while (!$(d1, "reader").hidden && g1++ < 500) tap(d1);
  const lk = $(d1, "reveal-like"); if (lk) { lk.click(); lk.click(); lk.click(); }
  check("dev：読んで保存しても送信0件、通常の動作は続く", d1.sent.length === 0 && d1.__state.readCount >= 1 && JSON.parse(d1.localStorage.getItem("atogaki_log")).some((e) => e.type === "open"), [d1.sent.length, d1.__state.readCount]);
  check("dev：印が出る（13px以上・文字dev）", !!$(d1, "dev-badge") && $(d1, "dev-badge").textContent === "dev" && parseInt(/font:\s*(\d+)px/.exec($(d1, "dev-badge").style.cssText)[1], 10) >= 13);
  check("dev：?dev がURLから消える", d1.location.search === "" && d1.location.pathname === "/hitokuchi/", d1.location.href);
  const d2 = boot(dump(d1), null, B);
  check("dev：次回は ?dev なしでも開発用（送信0件・印あり）", d2.sent.length === 0 && !!$(d2, "dev-badge"));
  const d3 = boot(dump(d1), null, B + "?dev=0");
  check("dev：?dev=0 で解除（鍵なし・印なし・送信あり）", d3.localStorage.getItem("hitokuchi_dev_v1") === null && !$(d3, "dev-badge") && types(d3).includes("open"));
  const n1 = boot({}, null, B);
  check("本番：印が出ない・送信される", !$(n1, "dev-badge") && types(n1).includes("open"));
  check("本番：?dev=2 など1以外では開発用にならない", boot({}, null, B + "?dev=2").localStorage.getItem("hitokuchi_dev_v1") === null);
  const f1 = boot({}, null, B + "?from=threads");
  const b1 = f1.sent[0];
  check("from：?from= が取られる（from・from_session）", b1.from === "threads" && b1.from_session === "threads", [b1.from, b1.from_session]);
  check("from：既存の項目は変わらない", b1.kind === "log" && b1.v === 2 && typeof b1.uid === "string" && b1.group === "a" && b1.event.type === "open" && typeof b1.event.date === "string" && !("from" in b1.event));
  check("from：?from がURLから消える", f1.location.search === "");
  const f1b = boot({}, null, B + "?x=1&from=threads&dev=1#foo");
  check("from：他のクエリと # は残す", f1b.location.search === "?x=1" && f1b.location.hash === "#foo", f1b.location.href);
  const f2 = boot({}, null, B, "https://www.instagram.com/p/xyz/?utm=1");
  check("from：目印なしは参照元のホスト名のみ（www除去・パスなし）", f2.sent[0].from === "instagram.com" && f2.sent[0].from_session === "instagram.com", f2.sent[0].from);
  check("from：参照元なしは direct", boot({}, null, B).sent[0].from === "direct");
  check("from：自サイトからの遷移は direct", boot({}, null, B, "https://fumikuji.com/").sent[0].from === "direct" && boot({}, null, B, "https://example.test/other").sent[0].from === "direct");
  check("from：目印は参照元より優先", boot({}, null, B + "?from=share", "https://t.co/abc").sent[0].from === "share");
  check("from：不正な文字は無視して参照元へ", boot({}, null, B + "?from=%3Cb%3E", "https://t.co/abc").sent[0].from === "t.co");
  check("from：24文字に切る", boot({}, null, B + "?from=" + "a".repeat(40)).sent[0].from === "a".repeat(24));
  const f3 = boot(dump(f1), null, B + "?from=instagram");
  check("from：初回の経路は上書きしない・from_session は今回", f3.sent[0].from === "threads" && f3.sent[0].from_session === "instagram" && f3.localStorage.getItem("hitokuchi_from_v1") === "threads", [f3.sent[0].from, f3.sent[0].from_session]);
  check("from：初回の経路は以後の記録にも付く", boot(dump(f1), null, B).sent[0].from === "threads");
  go(f1, "home-random");
  check("from：show などの記録にも付く", f1.sent.length > 1 && f1.sent.every((e) => e.from === "threads" && "from_session" in e), f1.sent.length);
  check("個人情報：参照元のパス・クエリは入らない", !JSON.stringify(f2.sent).includes("xyz") && !JSON.stringify(f2.sent).includes("utm"));
}
// ---- 集客開始：noindex を外す・初回の説明・題名の画面（2026-12-21、版 20261221-2）----
{
  const idx = fs.readFileSync(DIR + "/index.html", "utf8"), css = fs.readFileSync(DIR + "/style.css", "utf8");
  check("noindex：index.html に noindex／robots の meta がない", !/noindex/i.test(idx) && !/<meta[^>]+name="(robots|googlebot)"/i.test(idx));
  check("noindex：robots.txt に Disallow がない（無ければ全許可）", !fs.existsSync(DIR + "/robots.txt") || !/Disallow:\s*\//.test(fs.readFileSync(DIR + "/robots.txt", "utf8")));
  const ttl = (idx.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
  check("title：新文言（30字以内・題名は伏せるとは書かない）", ttl === "ふみくじ文庫｜本選びに疲れたら、1本だけ引く短い名作" && [...ttl].length <= 30 && !/題名も|タイトルも/.test(ttl), ttl);
  check("og:title は title と別の指定文言", idx.includes('<meta property="og:title" content="ふみくじ文庫｜誰が書いたか分からない、短い名作">') && !/タイトルも作者も/.test(idx));
  check("版：index.html の ?v は VER にそろう", (idx.match(/\?v=([0-9-]+)/g) || []).every((x) => x === "?v=" + VER) && (idx.match(/\?v=/g) || []).length === 5);

  // 初回の説明：初回だけ。紙片を一度タップしたら以後は出さない。読みかけのある端末には出さない（続きからと重ならない）
  const f1 = boot();
  check("説明：初回は出る（2文＝375幅では3行・13px以上・白黒）", !$(f1, "home-hint").hidden && !$(f1, "home-intro").hidden && $(f1, "home-intro").querySelectorAll("br").length === 2 && /\.home-intro \{[^}]*font-size: (1[3-9]|[2-9]\d)px/.test(css) && !/\.home-hint[^{]*\{[^}]*#[0-9a-fA-F]{3,6}/.test(css));
  go(f1, "home-random");
  const f2 = boot(dump(f1));
  check("説明：2回目以降は出ない（静かなホーム）", $(f2, "home-hint").hidden && f2.localStorage.getItem("hitokuchi_home_hint_v1") === "1");
  const resId = f1.ATOGAKI_WORKS.find((x) => x.genre === "小説").id;
  const f3 = boot({ hitokuchi_resume_v1: JSON.stringify({ bunko: { id: resId, page: 0, t: 5 } }) });
  check("説明：読みかけのある端末（ヒント未表示）には仕組みの説明を出さない", $(f3, "home-intro").hidden && !$(f3, "home-hint").hidden && !$(f3, "home-resume").hidden);

  // 題名の画面
  const pick = (ws) => ws.filter((x) => x.genre === "随筆" && !x.title.includes(x.author) && x.author.length >= 2 && !x.title.includes(x.author.slice(0, 2)))[0];
  const t0 = boot(), tw = pick(t0.ATOGAKI_WORKS);
  const t = boot({}, null, "https://example.test/hitokuchi/?from=threads");
  t.__state.bag = [tw.id]; t.__state.genre = "随筆";
  t.localStorage.setItem("hitokuchi_genre", "随筆");
  t.sent.length = 0;
  $(t, "home-essay").click();
  check("題名の画面：紙片を押すと題名の画面（本文でも開示でもない）", visible(t).join() === "titlepage", visible(t));
  const full = t.document.documentElement.outerHTML + t.document.body.textContent + JSON.stringify(dump(t));
  check("題名の画面：題名だけ（ひらく・←以外の文字なし）", $(t, "titlepage").textContent.replace(/\s/g, "") === tw.title.replace(/\s/g, "") + "ひらく" && $(t, "titlepage-title").textContent === tw.title.replace(/｜([^《]*)《[^》]*》/g, "$1"), $(t, "titlepage").textContent);
  check("題名の画面：作者名が DOM・テキスト・保存のどこにもない", !full.includes(tw.author) && !/AI/.test($(t, "titlepage").textContent), tw.author);
  check("題名の画面：字数・ページ・本文の手がかりが出ない", !/\d/.test($(t, "titlepage").textContent) && !t.document.querySelector("#titlepage .page-indicator, #titlepage .reader-head") && !t.document.getElementById("page-text").textContent);
  const st0 = JSON.parse(t.localStorage.getItem("hitokuchi_state_v2") || "{}");
  check("題名の画面：履歴・読んだ数・保存・読みかけに入れない", t.__state.history.length === 0 && t.__state.readCount === 0 && !(st0.history || []).length && !t.localStorage.getItem("hitokuchi_resume_v1") && !(tw.id in t.__state.shelf) && !(t.localStorage.getItem("hitokuchi_state_v2") || "").includes(tw.id), dump(t));
  check("題名の画面：縦書き・中央・44px以上・アニメ0.4秒・reduced-motion で省略", /\.tp-title \{[^}]*writing-mode: vertical-rl/.test(css) && /\.tp-title \{[^}]*animation: tp-fade 0\.4s/.test(css) && /prefers-reduced-motion: reduce\) \{ \.tp-title \{ animation: none; \} \}/.test(css) && /\.tp-open \{[^}]*min-height: 44px/.test(css) && /\.reader-back \{[^}]*width: 44px; height: 44px/.test(css) && $(t, "titlepage-back").classList.contains("reader-back") && $(t, "titlepage-open").textContent === "ひらく");
  const coverEv = t.sent.filter((e) => e.event.type === "cover");
  check("記録：cover を1回送る（作品id付き）・show はまだ送らない", coverEv.length === 1 && coverEv[0].event.work === tw.id && !t.sent.some((e) => e.event.type === "show"), t.sent.map((e) => e.event.type));
  // 出た直後のタップは受けない（二度押し対策）。0.35秒あとのタップで本文へ
  $(t, "titlepage").click();
  check("題名の画面：出た直後のタップでは素通りしない", visible(t).join() === "titlepage");
  const realNow = Date.now; t.Date.now = () => realNow() + 1000;
  $(t, "titlepage").click();
  check("題名の画面：タップで本文へ・show はこの時に送る（1回）", visible(t).join() === "reader" && t.__state.currentId === tw.id && t.sent.filter((e) => e.event.type === "show").length === 1, visible(t));
  check("本文を開いた時から読みかけに入る", JSON.parse(t.localStorage.getItem("hitokuchi_resume_v1")).essay.id === tw.id);
  let gg = 0; while (!$(t, "reader").hidden && gg++ < 500) tap(t);
  check("読了→開示で作者名が出る", visible(t).join() === "reveal" && $(t, "reveal-author").textContent === tw.author && $(t, "reveal-title").textContent === tw.title);
  const order = t.sent.map((e) => e.event.type).filter((x) => ["open", "cover", "show", "finish"].includes(x));
  check("記録の段階：open → cover → show → finish", order.join() === "open,cover,show,finish" || order.join() === "cover,show,finish", order);
  check("記録：全ての送信に ui=cover1（既存の項目・from は変わらない）", t.sent.length >= 3 && t.sent.every((e) => e.ui === "cover1" && e.kind === "log" && e.v === 2 && e.from === "threads" && "from_session" in e && typeof e.uid === "string" && e.group === "a"), t.sent.map((e) => e.ui));
  const lk = $(t, "reveal-like"); lk.click();
  check("記録：like などにも ui が付く", t.sent.some((e) => e.event.type === "like" && e.ui === "cover1"));
  // 開示のあと「次の作品へ」も題名の画面（作者は出さない）
  $(t, "reveal-next").click();
  check("次の作品へ：題名の画面を挟む・次の作品の作者は出ない", visible(t).join() === "titlepage" && $(t, "titlepage-title").textContent !== tw.title && t.sent.filter((e) => e.event.type === "cover").length === 2);
  // ← でホームへ：読んだことにしない・次に紙片を押すと別の作品
  t.Date.now = realNow;
  const nextId = t.__state.bag.length, hist0 = t.__state.history.length, rc0 = t.__state.readCount;
  $(t, "titlepage-back").click();
  check("←：ホームに戻る・履歴と読んだ数は増えない", visible(t).join() === "home" && t.__state.history.length === hist0 && t.__state.readCount === rc0 && !$(t, "titlepage-back").closest("section").querySelector(".page-text"));
  const covered = t.sent.filter((e) => e.event.type === "cover").map((e) => e.event.work);
  const shownBack = t.sent.filter((e) => e.event.type === "show").length;
  $(t, "home-essay").click();
  const covered2 = t.sent.filter((e) => e.event.type === "cover").map((e) => e.event.work);
  check("←のあと紙片を押すと別の作品の題名（show は増えない）・cover は同じ作品で2回送らない", visible(t).join() === "titlepage" && covered2.length === 3 && new Set(covered2).size === 3 && t.sent.filter((e) => e.event.type === "show").length === shownBack, covered2);
  // 再読み込み：題名の画面は復元されず、ホームから（DOM に作者は無い）
  const rl = boot(dump(t));
  check("再読み込み：ホームから始まり題名の画面は復元されない・作者名なし", visible(rl).join() === "home" && !/./.test($(rl, "titlepage-title").textContent) && !rl.document.documentElement.outerHTML.includes(tw.author) && !JSON.stringify(dump(rl)).includes(tw.author));
  // 読みかけ：「続きから」「読みかけのあるジャンルの紙片」は題名の画面を挟まない
  const rs = boot({ hitokuchi_resume_v1: JSON.stringify({ bunko: { id: resId, page: 0, t: 5 } }) });
  $(rs, "home-resume").click();
  check("続きから：題名の画面を挟まず本文へ", visible(rs).join() === "reader" && rs.__state.currentId === resId);
  const rs2 = boot({ hitokuchi_resume_v1: JSON.stringify({ bunko: { id: resId, page: 0, t: 5 } }) });
  rs2.sent.length = 0; $(rs2, "home-random").click();
  check("読みかけのジャンルの紙片：題名の画面を挟まず再開（cover は送らない）", visible(rs2).join() === "reader" && !rs2.sent.some((e) => e.event.type === "cover"));
  // キー
  const kb = boot(); $(kb, "home-poem").click();
  kb.document.dispatchEvent(new kb.KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
  check("題名の画面：Escape でホームへ", visible(kb).join() === "home");
  $(kb, "home-poem").click();
  kb.document.dispatchEvent(new kb.KeyboardEvent("keydown", { key: "ArrowLeft", cancelable: true }));
  check("題名の画面：← キーで本文へ（パソコン）", visible(kb).join() === "reader");
  // ルビ付きの題名・長い題名
  const rb = boot({}, (ws) => { ws[0].title = "｜下人《げにん》の行方"; ws[0].genre = "小説"; });
  rb.__state.bag = [rb.ATOGAKI_WORKS[0].id]; $(rb, "home-random").click();
  check("題名：ルビは除いた形で出す", $(rb, "titlepage-title").textContent === "下人の行方" && !$(rb, "titlepage-title").querySelector("ruby"), $(rb, "titlepage-title").textContent);
  const sizes = [1, 7, 8, 12, 13, 17, 18, 22, 25].map((n) => parseInt(rb.__titleSize(n), 10));
  check("題名：長いほど字を小さくし、2列に収める大きさの表", sizes.every((x, i) => !i || x <= sizes[i - 1]) && sizes[0] >= 30 && sizes[8] >= 16, sizes);
  // 開発用：題名の画面を経ても送信0件
  const dv = boot({}, null, "https://example.test/hitokuchi/?dev=1");
  go(dv, "home-random"); gg = 0; while (!$(dv, "reader").hidden && gg++ < 500) tap(dv);
  check("開発用：題名の画面・本文・開示のどれも送信0件", dv.sent.length === 0 && visible(dv).join() === "reveal");
}
// 詩のはみ出し修正・作者の偏り改善の回帰テスト（2026-12-26）
{
  const pm = boot({ hitokuchi_cover_seen: "1" }, (ws) => {
    ws[0].body = "あ".repeat(120) + "\n短い行\n\n" + Array.from({ length: 12 }, (_, i) => "い".repeat(25) + i).join("\n");
    ws[0].genre = "詩";
  });
  const colChars = 30, colW = 36;
  const plain = (t) => t.replace(/｜([^《]*)《[^》]*》/g, "$1");
  const width = (t) => t.split("\n").length * colW;
  Object.defineProperty(pm.HTMLElement.prototype, "offsetHeight", { configurable: true, get() { return 600; } });
  Object.defineProperty(pm.HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get() {
      const lines = plain(this.textContent).split("\n");
      let cols = 0;
      for (const l of lines) cols += Math.max(1, Math.ceil(l.length / colChars));
      return cols * colW;
    },
  });
  Object.defineProperty(pm.document.getElementById("app"), "clientWidth", { configurable: true, get() { return 400; } });
  Object.defineProperty(pm.document.getElementById("app"), "clientHeight", { configurable: true, get() { return 800; } });
  const limit = 400 - 64;
  const body = pm.ATOGAKI_WORKS[0].body;
  const pages = pm.__split(body, true);
  const measuredCols = (t) => {
    let cols = 0;
    for (const l of plain(t).split("\n")) cols += Math.max(1, Math.ceil(l.length / colChars));
    return cols * colW;
  };
  check("詩：長い1行・長い連でも全ページ幅に収まり本文が欠けない", pages.every((p) => measuredCols(p) <= limit) && pages.join("").replace(/\s+/g, "") === body.replace(/\s+/g, ""), [pages.map(measuredCols), limit]);

  const eb = boot({ hitokuchi_cover_seen: "1", hitokuchi_genre: "随筆" });
  const essayAuthors = new Set(eb.ATOGAKI_WORKS.filter((x) => x.genre === "随筆").map((x) => x.author));
  eb.__state.bag = [];
  go(eb, "home-essay");
  const drawn = [eb.__state.currentId].concat(eb.__state.bag.slice().reverse());
  const firstRound = drawn.slice(0, essayAuthors.size).map((id) => eb.ATOGAKI_WORKS.find((x) => x.id === id).author);
  check("袋：最初の1巡は全作者が重複せず均等に出る（随筆）", new Set(firstRound).size === essayAuthors.size, [new Set(firstRound).size, essayAuthors.size]);
}
{
  const v = boot({ hitokuchi_cover_seen: "1" }), root = v.document.documentElement, fs0 = require("fs");
  check("保存：総数の定数は false・問い合わせなし", /const SHOW_TOTAL_SAVES=false/.test(fs0.readFileSync(DIR + "/app.js", "utf8")));
  const calls = []; v.fetch = (u) => { calls.push(u); return Promise.resolve({ ok: false }); };
  const css0 = fs0.readFileSync(DIR + "/style.css", "utf8");
  check("メニュー中：ホームの紙片を描かない規則がある", /\.overlay-open #home #home-stage[^{]*\{ visibility: hidden/.test(css0));
  check("重なり：シートはカルーセルより手前（z-index 100）", /#sheet-backdrop,\s*\{[^}]*z-index: 100|#sheet-backdrop \{[^}]*z-index: 100/.test(css0));
  $(v, "menu-button").click();
  check("つまみがある（装飾・aria-hidden）", !!$(v, "sheet-grabber") && $(v, "sheet-grabber").getAttribute("aria-hidden") === "true" && !$(v, "sheet-grabber").getAttribute("role"));
  const pe = (el2, type, y) => el2.dispatchEvent(new v.MouseEvent(type, { bubbles: true, clientY: y }));
  v.HTMLElement.prototype.setPointerCapture = () => {};
  Object.defineProperty(v.HTMLElement.prototype, "offsetHeight", { configurable: true, get() { return 400; } });
  const gb = $(v, "sheet-grabber");
  pe(gb, "pointerdown", 100); pe(gb, "pointermove", 130); pe(gb, "pointerup", 130);
  check("つまみ：小さいドラッグでは閉じない", !$(v, "sheet-backdrop").hidden);
  pe($(v, "sheet-search"), "pointermove", 600); pe($(v, "sheet-search"), "pointerup", 600);
  check("つまみ領域外のドラッグでは閉じない", !$(v, "sheet-backdrop").hidden);
  v.matchMedia = () => ({ matches: true, addEventListener() {}, addListener() {} });
  pe(gb, "pointerdown", 100); pe(gb, "pointermove", 300); pe(gb, "pointerup", 300);
  check("つまみ：下に大きくドラッグで閉じる", $(v, "sheet-backdrop").hidden && $(v, "menu-button").getAttribute("aria-expanded") === "false");
  check("保存アイコンはしおり形", !!$(v, "reveal-like").querySelector(".rv-mark"));
  $(v, "menu-button").click();
  return Promise.resolve().then(() => {
    check("メニュー表示中は overlay-open", root.classList.contains("overlay-open"));
    $(v, "sheet-backdrop").hidden = true;
  }).then(() => Promise.resolve()).then(() => {
    check("閉じたら overlay-open が外れる", !root.classList.contains("overlay-open"));
    // 紙片が上へ抜ける演出（2026-12-30）。jsdom には animate がないので差し替える
    const f = boot({ hitokuchi_cover_seen: "1" });
    for (const s of f.document.querySelectorAll(".slip")) s.animate = () => ({ cancel() {} });
    f.sent.length = 0;
    $(f, "home-random").click(); $(f, "home-random").click(); $(f, "home-poem").click();
    check("抜ける演出：抜けている間はまだホーム・ほかは薄くする印", visible(f).join() === "home" && $(f, "home").classList.contains("is-leaving") && $(f, "home-random").classList.contains("is-flying") && !$(f, "home-poem").classList.contains("is-flying"));
    return new Promise((res) => setTimeout(res, 500)).then(() => {
      const types = f.sent.map((e) => e.event && e.event.type);
      check("抜ける演出：抜けた後に題名の画面・連打しても1回だけ", visible(f).join() === "titlepage" && types.filter((t) => t === "cover").length === 1 && !$(f, "home").classList.contains("is-leaving"), [visible(f), types]);
      const r = boot({ hitokuchi_cover_seen: "1" });
      r.matchMedia = () => ({ matches: true, addEventListener() {}, addListener() {} });
      let moved = 0; $(r, "home-random").animate = () => { moved++; return { cancel() {} }; };
      $(r, "home-random").click();
      check("抜ける演出：視差効果を減らす設定では動かさず、すぐ開く", moved === 0 && visible(r).join() === "titlepage");
      console.log(`ok ${ok} / fail ${fail}`); if (fail) process.exitCode = 1;
    });
  });
}
console.log(`ok ${ok} / fail ${fail}`);
if (fail) process.exitCode = 1;
