// ひとくち文庫：読書の記録・お問い合わせ・コメントを、このスプレッドシートに1行ずつ追記する
// v2: コメント共有を追加（doPost kind:'comment' で追記、doGet ?work=ID で該当作品のコメントをJSONで返す）
// v3: 集計APIを追加（doGet ?counts=ID で総いいね数・総お気に入り数を {likes, saves} で返す）
const LOG_SHEET = '記録';
const CONTACT_SHEET = 'お問い合わせ';
const COMMENT_SHEET = 'コメント';
const COMMENT_HEAD = ['受信日時', '作品', '名前', '本文', '端末ID'];
const LOG_HEAD = ['受信日時', '端末ID', '参加番号', '群', '日目', '種類', '作品', '秒数', 'ページ', '全ページ', 'やめ方', 'コメント', '開いた日', '端末の時刻', '通し番号', '版', 'その他'];
const CONTACT_HEAD = ['受信日時', '端末ID', '参加番号', '群', '日目', '内容', '連絡先（任意）', '版'];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const d = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (d.kind === 'comment') {
      const text = cut_(d.text, 200).trim();
      if (d.work && text) {
        sheet_(ss, COMMENT_SHEET, COMMENT_HEAD).appendRow([
          new Date(), cut_(d.work, 100), cut_(d.name, 30).trim() || '読者', text, d.uid,
        ].map(safe_));
      }
    } else if (d.kind === 'contact') {
      sheet_(ss, CONTACT_SHEET, CONTACT_HEAD).appendRow([
        new Date(), d.uid, d.pid, d.group, d.day, cut_(d.text, 1000), cut_(d.reply, 100), d.v,
      ].map(safe_));
    } else if (d.kind === 'log' && d.event) {
      const ev = d.event;
      const known = ['t', 'type', 'work', 'secs', 'page', 'pages', 'kind', 'text', 'date', 'day', 'group', 'pid', 'len', 'chars', 'resumed'];
      const rest = {};
      Object.keys(ev).forEach(function (k) { if (known.indexOf(k) < 0 || k === 'chars' || k === 'resumed') rest[k] = ev[k]; });
      sheet_(ss, LOG_SHEET, LOG_HEAD).appendRow([
        new Date(), d.uid, d.pid, d.group, d.day, ev.type, ev.work, ev.secs, ev.page, ev.pages, ev.kind,
        cut_(ev.text, 200), ev.date, ev.t ? new Date(ev.t) : '', d.seq, d.v,
        Object.keys(rest).length ? JSON.stringify(rest) : '',
      ].map(safe_));
    }
  } catch (err) {
    // 壊れた送信は捨てる（ページ側の読書は止まらない）
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
}

// ?work=作品ID で該当作品のコメントをJSON配列 [{name, text, at}]（古い順、最大200件）で返す。
// ?counts=作品ID で総いいね数・総お気に入り数を {likes, saves} で返す（v3）。
// パラメータなしはURLをブラウザで開いたときの確認用テキスト。
function doGet(e) {
  const params = e && e.parameter ? e.parameter : {};
  if (params.counts) {
    return ContentService.createTextOutput(JSON.stringify(counts_(params.counts)))
      .setMimeType(ContentService.MimeType.JSON);
  }
  const work = params.work;
  if (!work) {
    return ContentService.createTextOutput('ひとくち文庫の受け取り口は動いています');
  }
  let list = [];
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(COMMENT_SHEET);
    if (sh && sh.getLastRow() > 1) {
      const rows = sh.getRange(2, 1, sh.getLastRow() - 1, COMMENT_HEAD.length).getValues();
      list = rows
        .filter(function (r) { return String(r[1]) === String(work); })
        .map(function (r) {
          return { name: String(r[2] || '読者'), text: String(r[3] || ''), at: r[0] instanceof Date ? r[0].getTime() : null };
        })
        .filter(function (c) { return c.text; })
        .slice(-200);
    }
  } catch (err) {
    list = [];
  }
  return ContentService.createTextOutput(JSON.stringify(list)).setMimeType(ContentService.MimeType.JSON);
}

// 「記録」シートから作品ごとの総いいね数・総お気に入り数を数える。
// いいねは連打をまとめた log イベント（type=like、その他列のJSONに n=回数）で届くため n を合算する。
// n がない旧形式の like は1回として数え、旧トグル方式の unlike は -1 する。
// お気に入りは save +1 / unsave -1 の純計。どちらも0未満にはしない。
// 注意: 記録シート全行を走査するので、行数が数万を超えたら集計用シートへの移行を検討する。
function counts_(work) {
  let likes = 0, saves = 0;
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LOG_SHEET);
    if (sh && sh.getLastRow() > 1) {
      // 種類(6列目)・作品(7列目)・その他(17列目) を含む範囲を読む
      const rows = sh.getRange(2, 6, sh.getLastRow() - 1, 12).getValues();
      rows.forEach(function (r) {
        if (String(r[1]) !== String(work)) return;
        const type = String(r[0]);
        if (type === 'like') {
          let n = 1;
          try {
            const rest = JSON.parse(r[11] || '{}');
            if (typeof rest.n === 'number' && rest.n > 0) n = Math.min(rest.n, 10);
          } catch (err) { /* nなしは1回 */ }
          likes += n;
        } else if (type === 'unlike') {
          likes -= 1;
        } else if (type === 'save') {
          saves += 1;
        } else if (type === 'unsave') {
          saves -= 1;
        }
      });
    }
  } catch (err) {
    // 読めなければ0を返す（ページ側は自分の分だけ表示に倒れる）
  }
  return { likes: Math.max(0, likes), saves: Math.max(0, saves) };
}

function sheet_(ss, name, head) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(head);
    sh.setFrozenRows(1);
  }
  return sh;
}

function cut_(v, n) {
  return v == null ? '' : String(v).slice(0, n);
}

// 数式として読まれないようにする（= + - @ で始まる文字に ' を付ける）
function safe_(v) {
  if (v == null) return '';
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}
