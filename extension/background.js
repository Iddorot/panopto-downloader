// Watches Panopto pages for the video playlist (.m3u8) and, when the toolbar
// icon is clicked, shows a download box on the page.

const M3U8 = /\.m3u8(\?|#|$)/i;
const WATCH = ["*://*.panopto.com/*", "*://*.panopto.eu/*", "*://*.cloudfront.net/*"];

let tabs = {};
const ready = chrome.storage.session.get("tabs").then(o => { tabs = o.tabs || {}; });
const save = () => chrome.storage.session.set({ tabs });

function markFound(tabId) {
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#0b6b5c" });
  chrome.action.setBadgeText({ tabId, text: "✓" });
  chrome.action.setTitle({ tabId, title: "נמצאה הרצאה: לחצו כדי להוריד" });
}

chrome.webRequest.onBeforeRequest.addListener(d => {
  if (d.tabId < 0) return;
  ready.then(() => {
    const list = tabs[d.tabId] || [];
    if (d.type === "main_frame") { delete tabs[d.tabId]; save(); return; }
    if (d.type === "sub_frame") {
      tabs[d.tabId] = list.filter(x => x.frameId !== d.frameId); save(); return;
    }
    if (!M3U8.test(d.url) || list.some(x => x.url === d.url)) return;
    list.push({ url: d.url, frameId: d.frameId });
    tabs[d.tabId] = list;
    save();
    markFound(d.tabId);
  });
}, { urls: WATCH });

chrome.tabs.onRemoved.addListener(id => ready.then(() => { delete tabs[id]; save(); }));

chrome.action.onClicked.addListener(async tab => {
  await ready;
  const list = tabs[tab.id] || [];
  const frameId = list.length ? list[list.length - 1].frameId : 0;
  const urls = list.filter(x => x.frameId === frameId).map(x => x.url);
  const inject = async target => {
    await chrome.scripting.executeScript({ target, world: "MAIN", files: ["mux.min.js"] }).catch(() => {});
    await chrome.scripting.executeScript({ target, world: "MAIN", func: grab, args: [urls] });
  };
  try {
    await inject({ tabId: tab.id, frameIds: [frameId] });
  } catch (e) {
    await inject({ tabId: tab.id }).catch(() => {});
  }
});

// Runs inside the Panopto page. Finds the video playlist, downloads every
// segment (decrypting if needed), joins them and saves one file.
function grab(given) {
  var ID = "pd-box", old = document.getElementById(ID);
  if (old) old.remove();
  var RX = /\.m3u8(\?|#|$)/i, names = (given || []).slice();
  try { performance.getEntriesByType("resource").forEach(function (e) { if (RX.test(e.name)) names.push(e.name); }); } catch (e) {}
  names = Array.from(new Set(names));
  var masters = names.filter(function (x) { return /master\.m3u8/i.test(x); });
  var list = masters.length ? masters : names, seen = {};
  list = list.filter(function (x) { var k = x.split("?")[0]; if (seen[k]) return false; seen[k] = 1; return true; });

  var ACC = "#0b6b5c", MUT = "#5a6b67";
  function el(t, css, txt) { var e = document.createElement(t); if (css) e.style.cssText = css; if (txt != null) e.textContent = txt; return e; }
  var box = el("div", "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#fff;color:#14211e;font:15px/1.5 Arial,sans-serif;padding:18px 20px;border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.35);width:min(440px,92vw);box-sizing:border-box;text-align:right");
  box.id = ID; box.dir = "rtl";
  var x = el("button", "float:left;border:0;background:none;font-size:22px;line-height:1;cursor:pointer;color:#14211e;padding:0", "×");
  x.onclick = function () { if (!busy) box.remove(); };
  box.appendChild(x);
  var qs = new URLSearchParams(location.search);
  var sid = qs.get("id") || qs.get("sessionId") || qs.get("deliveryId");
  if (sid && !/^[0-9a-f-]{36}$/i.test(sid)) sid = null;
  box.appendChild(el("div", "font-weight:bold;font-size:17px;margin-bottom:6px", (list.length || sid) ? "הורדת ההרצאה" : "לא נמצא סרטון בדף"));
  document.body.appendChild(box);
  if (!list.length && !sid) {
    box.appendChild(el("div", "", "לחצו Play, חכו כמה שניות ולחצו שוב על סמל התוסף. אם זה לא עוזר: רעננו את הדף (F5), לחצו Play ונסו שוב."));
    return;
  }
  if (!list.length) box.appendChild(el("div", "font-size:14px;color:" + MUT + ";margin-bottom:6px", "כדי להוריד את הסרטון לחצו Play ושוב על סמל התוסף. את הכתוביות אפשר לייצא כבר עכשיו."));
  if (list.length > 1) box.appendChild(el("div", "font-size:13px;color:" + MUT + ";margin-bottom:6px", "בהרצאה הזו יש " + list.length + " ערוצים (למשל מצלמה ומסך). כל אחד יורד כקובץ נפרד."));

  var busy = false, btns = [];
  var btnCss = "background:" + ACC + ";color:#fff;border:0;border-radius:8px;padding:10px 16px;font:bold 15px Arial,sans-serif;cursor:pointer;width:100%;margin:4px 0";
  list.forEach(function (u, i) {
    var b = el("button", btnCss, list.length > 1 ? "הורדת ערוץ " + (i + 1) : "הורדה למחשב");
    b.onclick = function () { run(u, i); };
    btns.push(b); box.appendChild(b);
  });
  var capRow = el("div", "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px;padding-top:10px;border-top:1px solid #e2e8e6");
  capRow.appendChild(el("span", "font-weight:bold;font-size:14px;margin-left:auto", "כתוביות:"));
  var capCss = "background:#fff;color:" + ACC + ";border:1.5px solid " + ACC + ";border-radius:8px;padding:6px 12px;font:bold 14px Arial,sans-serif;cursor:pointer";
  var capTxt = el("button", capCss, "טקסט (TXT)"), capSrt = el("button", capCss, "עם זמנים (SRT)");
  capTxt.onclick = function () { captions("txt"); };
  capSrt.onclick = function () { captions("srt"); };
  capRow.appendChild(capTxt); capRow.appendChild(capSrt);
  btns.push(capTxt, capSrt);
  box.appendChild(capRow);
  var prog = el("progress", "width:100%;height:10px;margin-top:10px"); prog.hidden = true; box.appendChild(prog);
  var status = el("div", "margin-top:6px;font-size:14px"); box.appendChild(status);

  function baseName() {
    return (document.title || "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "panopto";
  }
  function save(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 600000);
  }
  function tsec(s) {
    var p = s.trim().replace(",", ".").split(":").map(Number);
    return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
  }
  // Reads SRT or WebVTT text into [{start, end, text}]
  function parseCues(t) {
    var out = [];
    t.replace(/\r/g, "").split(/\n\s*\n/).forEach(function (b) {
      var L = b.split("\n"), k = L.findIndex(function (l) { return l.indexOf("-->") >= 0; });
      if (k < 0) return;
      var m = L[k].split("-->"), text = L.slice(k + 1).join(" ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      if (text) out.push({ start: tsec(m[0]), end: tsec(m[1].trim().split(/\s/)[0]), text: text });
    });
    return out;
  }
  async function fromPanopto() {
    if (!sid) return null;
    var base = location.origin + "/Panopto/Pages/Transcription/GenerateSRT.ashx?id=" + sid;
    var tries = [""];
    for (var n = 0; n <= 60; n++) tries.push("&language=" + n);
    for (var i = 0; i < tries.length; i += 8) {
      var got = await Promise.all(tries.slice(i, i + 8).map(function (q) {
        return fetch(base + q, { credentials: "include" }).then(function (r) { return r.ok ? r.text() : ""; }).catch(function () { return ""; });
      }));
      for (var j = 0; j < got.length; j++) { var c = parseCues(got[j]); if (c.length) return c; }
    }
    return null;
  }
  async function fromStream() {
    for (var i = 0; i < list.length; i++) {
      try {
        var t = await txt(list[i]), m = /#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*URI="([^"]+)"/.exec(t);
        if (!m) continue;
        var pl = new URL(m[1], list[i]).href, p = parse(await txt(pl), pl), all = [];
        for (var k = 0; k < p.segs.length; k++) all.push(await txt(p.segs[k].url));
        var c = parseCues(all.join("\n\n"));
        if (c.length) return c;
      } catch (e) {}
    }
    return null;
  }
  async function fromPlayer() {
    var vids = document.querySelectorAll("video"), c = [];
    vids.forEach(function (v) { for (var i = 0; i < v.textTracks.length; i++) if (v.textTracks[i].mode === "disabled") v.textTracks[i].mode = "hidden"; });
    await wait(1500);
    vids.forEach(function (v) {
      for (var i = 0; i < v.textTracks.length; i++) {
        var cues = v.textTracks[i].cues;
        if (cues && cues.length > c.length) c = Array.from(cues).map(function (q) { return { start: q.startTime, end: q.endTime, text: String(q.text || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() }; }).filter(function (q) { return q.text; });
      }
    });
    return c.length ? c : null;
  }
  function stamp(s) {
    var ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, x = Math.floor(ms / 1000) % 60;
    function z(n, w) { return String(n).padStart(w, "0"); }
    return z(h, 2) + ":" + z(m, 2) + ":" + z(x, 2) + "," + z(ms % 1000, 3);
  }
  function toSrt(c) {
    return c.map(function (q, i) { return (i + 1) + "\n" + stamp(q.start) + " --> " + stamp(q.end) + "\n" + q.text; }).join("\n\n") + "\n";
  }
  function toTxt(c) {
    var paras = [], cur = [], last = null, prevEnd = 0;
    c.forEach(function (q) {
      if (q.text === last) return;
      if (cur.length && (q.start - prevEnd > 4 || cur.join(" ").length > 600)) { paras.push(cur.join(" ")); cur = []; }
      cur.push(q.text); last = q.text; prevEnd = q.end;
    });
    if (cur.length) paras.push(cur.join(" "));
    return paras.join("\n\n") + "\n";
  }
  async function captions(kind) {
    if (busy) return;
    setBusy(true);
    status.textContent = "מחפש כתוביות...";
    try {
      var c = await fromPanopto() || await fromStream() || await fromPlayer();
      if (!c) { status.textContent = "לא נמצאו כתוביות להרצאה הזו. ייתכן שלא נוצרו לה כתוביות ב-Panopto."; return; }
      c.sort(function (a, b) { return a.start - b.start; });
      var body = kind === "srt" ? toSrt(c) : toTxt(c);
      save(new Blob(["﻿" + body], { type: "text/plain;charset=utf-8" }), baseName() + "." + kind);
      status.textContent = "הכתוביות נשמרו בתיקיית ההורדות ✓ (" + c.length + " שורות)";
    } catch (e) {
      status.textContent = "ייצוא הכתוביות נכשל (" + (e && e.message || e) + "). נסו שוב.";
    } finally {
      setBusy(false);
    }
  }

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function txt(u) { var r = await fetch(u); if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); }
  async function bin(u) {
    for (var t = 0; ; t++) {
      try { var r = await fetch(u); if (!r.ok) throw new Error("HTTP " + r.status); return await r.arrayBuffer(); }
      catch (e) { if (t >= 3) throw e; await wait(800 * (t + 1)); }
    }
  }
  async function media(u) {
    var t = await txt(u);
    if (t.indexOf("#EXT-X-STREAM-INF") < 0) return { url: u, text: t, audio: false };
    var L = t.split(/\r?\n/), best = null, bw = -1, bestLine = "";
    for (var i = 0; i < L.length; i++) {
      if (L[i].indexOf("#EXT-X-STREAM-INF") !== 0) continue;
      var m = /BANDWIDTH=(\d+)/.exec(L[i]), b = m ? +m[1] : 0, j = i + 1;
      while (j < L.length && (!L[j].trim() || L[j].charAt(0) === "#")) j++;
      if (j < L.length && b > bw) { bw = b; best = new URL(L[j].trim(), u).href; bestLine = L[i]; }
    }
    if (!best) throw new Error("playlist");
    var r = await media(best);
    r.audio = /AUDIO="/.test(bestLine) && /TYPE=AUDIO[^\n]*URI=/.test(t);
    return r;
  }
  function parse(text, base) {
    var L = text.split(/\r?\n/), seq = 0, key = null, segs = [], map = null, n = 0;
    for (var i = 0; i < L.length; i++) {
      var l = L[i].trim(), m;
      if (l.indexOf("#EXT-X-MEDIA-SEQUENCE:") === 0) seq = parseInt(l.split(":")[1], 10) || 0;
      else if (l.indexOf("#EXT-X-KEY:") === 0) {
        m = /METHOD=([^,\s]+)/.exec(l);
        if (!m || m[1] === "NONE") key = null;
        else {
          var ku = /URI="([^"]+)"/.exec(l), iv = /IV=0x([0-9a-f]+)/i.exec(l);
          key = { method: m[1], uri: ku ? new URL(ku[1], base).href : null, iv: iv ? iv[1] : null };
        }
      } else if (l.indexOf("#EXT-X-MAP:") === 0) { m = /URI="([^"]+)"/.exec(l); if (m) map = new URL(m[1], base).href; }
      else if (l && l.charAt(0) !== "#") { segs.push({ url: new URL(l, base).href, key: key, sn: seq + n }); n++; }
    }
    return { segs: segs, map: map };
  }
  var keys = {};
  function getKey(k) {
    if (!keys[k.uri]) keys[k.uri] = bin(k.uri).then(function (b) { return crypto.subtle.importKey("raw", b, { name: "AES-CBC" }, false, ["decrypt"]); });
    return keys[k.uri];
  }
  function ivFor(k, sn) {
    var iv = new Uint8Array(16);
    if (k.iv) { var h = k.iv.padStart(32, "0"); for (var i = 0; i < 16; i++) iv[i] = parseInt(h.substr(i * 2, 2), 16); }
    else new DataView(iv.buffer).setUint32(12, sn);
    return iv;
  }
  async function seg(s) {
    var d = await bin(s.url);
    if (s.key) {
      if (s.key.method !== "AES-128" || !s.key.uri) throw new Error("הצפנה לא נתמכת");
      d = await crypto.subtle.decrypt({ name: "AES-CBC", iv: ivFor(s.key, s.sn) }, await getKey(s.key), d);
    }
    return d;
  }
  function toMp4(ts) {
    var tm = new window.muxjs.mp4.Transmuxer(), init = null, out = [];
    tm.on("data", function (s) { if (!init) init = s.initSegment; out.push(s.data); });
    for (var i = 0; i < ts.length; i++) { tm.push(new Uint8Array(ts[i])); tm.flush(); }
    if (!init || !out.length) throw new Error("mux");
    return [init].concat(out);
  }
  function setBusy(v) { busy = v; btns.forEach(function (b) { b.disabled = v; b.style.opacity = v ? ".5" : "1"; }); }

  async function run(u, i) {
    if (busy) return;
    setBusy(true);
    status.textContent = "מתחיל...";
    try {
      var m = await media(u), p = parse(m.text, m.url), total = p.segs.length;
      if (!total) throw new Error("רשימת הקטעים ריקה");
      var parts = new Array(total), done = 0, next = 0, bytes = 0;
      prog.hidden = false; prog.max = total; prog.value = 0;
      async function worker() {
        while (next < total) {
          var k = next++;
          parts[k] = await seg(p.segs[k]);
          bytes += parts[k].byteLength; done++; prog.value = done;
          status.textContent = "מוריד... " + Math.floor(done * 100 / total) + "% (" + Math.round(bytes / 1048576) + " MB). השאירו את הדף פתוח.";
        }
      }
      await Promise.all([0, 1, 2, 3, 4, 5].map(worker));
      var mp4 = !!p.map, out = mp4 ? [await bin(p.map)].concat(parts) : parts;
      if (!mp4 && window.muxjs) {
        status.textContent = "ממיר ל-MP4...";
        await wait(30);
        try { out = toMp4(parts); mp4 = true; } catch (e) { out = parts; }
      }
      parts = null;
      var blob = new Blob(out, { type: mp4 ? "video/mp4" : "video/mp2t" });
      var name = baseName();
      if (list.length > 1) name += " - " + (i + 1);
      save(blob, name + (mp4 ? ".mp4" : ".ts"));
      status.textContent = "הקובץ נשמר בתיקיית ההורדות ✓" +
        (mp4 ? "" : " אם הוא לא נפתח בנגן הרגיל, פתחו אותו ב-VLC (חינמי).") +
        (m.audio ? " שימו לב: ייתכן שהשמע של ההרצאה הזו נמצא בערוץ נפרד." : "");
    } catch (e) {
      status.textContent = "ההורדה נכשלה (" + (e && e.message || e) + "). רעננו את הדף, לחצו Play ונסו שוב.";
    } finally {
      setBusy(false);
    }
  }
}
