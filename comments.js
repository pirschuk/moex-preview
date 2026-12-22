/* Комментарии поверх прототипа, как в Figma.
   Клик в режиме комментирования ставит пин, к пину можно отвечать и отмечать «Решено».
   Свои комментарии хранятся в браузере (localStorage). Общие — в ../pins-data.json, их добавляют при обновлении снимка. */
(function () {
  'use strict';
  var CFG = window.PIN_CONFIG || {};
  var PAGE = CFG.page || location.pathname;
    var LS_KEY = 'pins:' + PAGE;
  var NAME_KEY = 'pins:name';

  /* ---------- хранилище ---------- */
  var BAKED_URL = CFG.baked || '../pins-data.json';
  var OV_KEY = 'pins:ov:' + PAGE;
  var api = {
    all: function () { try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch (e) { return []; } },
    save: function (a) { localStorage.setItem(LS_KEY, JSON.stringify(a)); },
    ov: function () { try { return JSON.parse(localStorage.getItem(OV_KEY)) || {}; } catch (e) { return {}; } },
    baked: null,
    list: function () {
      var self = this;
      var b = this.baked ? Promise.resolve(this.baked) : fetch(BAKED_URL, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; })
        .then(function (a) { self.baked = (a || []).filter(function (c) { return c.page === PAGE; }).map(function (c) { c.baked = true; return c; }); return self.baked; });
      return b.then(function (bk) {
        var ov = self.ov();
        bk.forEach(function (c) { if (c.id in ov) c.resolved = ov[c.id]; });
        return bk.concat(self.all()).sort(function (x, y) { return x.created_at < y.created_at ? -1 : 1; });
      });
    },
    add: function (row) {
      var a = this.all();
      row.id = 'l' + Date.now() + Math.random().toString(36).slice(2, 6);
      row.created_at = new Date().toISOString(); row.resolved = false;
      a.push(row); this.save(a); return Promise.resolve(row);
    },
    del: function (id) { this.save(this.all().filter(function (c) { return c.id !== id && c.parent_id !== id; })); return Promise.resolve(); },
    resolve: function (id, v) {
      var a = this.all(), hit = false;
      a.forEach(function (c) { if (c.id === id) { c.resolved = v; hit = true; } });
      if (hit) this.save(a); else { var ov = this.ov(); ov[id] = v; localStorage.setItem(OV_KEY, JSON.stringify(ov)); }
      return Promise.resolve();
    }
  };

  /* ---------- состояние ---------- */
  var S = { on: false, items: [], open: null, draft: null, showResolved: false, panel: false, err: '', hover: null, show: localStorage.getItem('pins:hide') !== '1' };
  var screen = function () { return location.hash.slice(1) || 'home'; };

  /* ---------- привязка к элементу ---------- */
  function selectorOf(el) {
    var parts = [];
    while (el && el.nodeType === 1 && el !== document.body) {
      var p = el.parentElement, i = 1, s = el;
      while ((s = s.previousElementSibling)) if (s.tagName === el.tagName) i++;
      parts.unshift(el.tagName.toLowerCase() + ':nth-of-type(' + i + ')');
      el = p;
    }
    return 'body>' + parts.join('>');
  }
  function posOf(c) {
    var el = null;
    try { el = c.selector && document.querySelector(c.selector); } catch (e) { }
    if (el) {
      var r = el.getBoundingClientRect();
      if (r.width || r.height) {
        var x = r.left + c.rx * r.width, y = r.top + c.ry * r.height;
        for (var a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
          var cs = getComputedStyle(a);
          if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
            var ar = a.getBoundingClientRect();
            if (x < ar.left - 2 || x > ar.right + 2 || y < ar.top - 2 || y > ar.bottom + 2) return { x: x, y: y, hidden: true };
          }
        }
        return { x: x, y: y };
      }
    }
    if (c.selector) return null;
    return { x: c.px - scrollX, y: c.py - scrollY };
  }

  /* ---------- DOM ---------- */
  var css = '\
#pins-root{position:fixed;inset:0;pointer-events:none;z-index:2147483000;font:14px/20px Inter,system-ui,sans-serif;color:#212121}\
#pins-root *{box-sizing:border-box}\
.pins-catch{position:fixed;inset:0;pointer-events:auto;cursor:crosshair;background:transparent}\
.pins-bar{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);display:flex;gap:4px;align-items:center;background:#1f2129;color:#fff;border-radius:12px;padding:6px;pointer-events:auto;box-shadow:0 8px 24px rgba(0,0,0,.25)}\
.pins-bar button{all:unset;cursor:pointer;padding:6px 12px;border-radius:8px;font:500 14px/20px Inter,system-ui,sans-serif;color:#fff;white-space:nowrap}\
.pins-bar button:hover{background:rgba(255,255,255,.12)}\
.pins-bar button.on{background:#3d57d0}\
.pins-bar button:focus-visible{outline:2px solid #8fa2ff}\
.pins-bar .cnt{opacity:.7;margin-left:4px}\
.pin{position:fixed;width:28px;height:28px;margin:-28px 0 0 0;border-radius:14px 14px 14px 2px;background:#3d57d0;color:#fff;font:600 12px/28px Inter,system-ui,sans-serif;text-align:center;pointer-events:auto;cursor:pointer;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3)}\
.pin.res{background:#9aa0b0}\
.pin.draft{background:#e0533d}\
.pin:focus-visible{outline:2px solid #1f2129}\
.pins-pop{position:fixed;width:320px;max-height:420px;overflow:auto;background:#fff;border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.25);pointer-events:auto;padding:12px}\
.pins-pop .hd{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-weight:600}\
.pins-pop.peek{width:260px;pointer-events:none;padding:8px 12px}\
.pins-pop .hd button,.pins-pop .lnk{all:unset;cursor:pointer;color:#3d57d0;font-size:12px;font-weight:500}\
.pins-pop .x{color:#616161!important;font-size:18px!important;line-height:16px;padding:0 4px}\
.pins-msg{padding:8px 0;border-top:1px solid #eceef3}\
.pins-msg:first-of-type{border-top:0}\
.pins-msg .who{font-weight:600;font-size:13px}\
.pins-msg .when{color:#616161;font-size:12px;margin-left:6px;font-weight:400}\
.pins-msg .txt{white-space:pre-wrap;word-wrap:break-word;margin-top:2px}\
.pins-pop textarea,.pins-pop input{width:100%;border:1px solid #b9bbc6;border-radius:8px;padding:8px;font:14px/20px Inter,system-ui,sans-serif;resize:vertical;margin-top:8px}\
.pins-pop textarea{min-height:64px}\
.pins-pop textarea:focus,.pins-pop input:focus{outline:none;border-color:#3d57d0}\
.pins-pop .act{display:flex;justify-content:flex-end;gap:8px;margin-top:8px}\
.pins-btn{all:unset;cursor:pointer;white-space:nowrap;padding:6px 12px;border-radius:8px;font:500 14px/20px Inter,system-ui,sans-serif;background:#3d57d0;color:#fff}\
.pins-btn.sec{background:#fff;color:#212121;box-shadow:inset 0 0 0 1px #b9bbc6}\
.pins-btn:disabled{opacity:.5;cursor:default}\
.pins-side{position:fixed;top:0;right:0;bottom:0;width:340px;background:#fff;box-shadow:-8px 0 24px rgba(0,0,0,.15);pointer-events:auto;display:flex;flex-direction:column}\
.pins-side .hd{padding:16px;font-weight:600;font-size:16px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #eceef3}\
.pins-side .bd{overflow:auto;flex:1;padding:8px 16px 80px}\
.pins-side .grp{color:#3d57d0;font-size:12px;font-weight:500;margin:16px 0 4px;text-transform:uppercase;letter-spacing:.0075em}\
.pins-side .it{all:unset;display:block;width:100%;cursor:pointer;padding:8px;border-radius:8px}\
.pins-side .it:hover{background:#f5f5f5}\
.pins-side .it.res{opacity:.55}\
.pins-side .it .txt{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}\
.pins-side input[type=checkbox]{width:16px;height:16px;margin:0;accent-color:#3d57d0}\
.pins-side .tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:12px 16px;border-bottom:1px solid #eceef3}\
.pins-side label{display:flex;gap:6px;align-items:center;font-size:13px;font-weight:400;cursor:pointer}\
.pins-err{position:fixed;left:50%;bottom:112px;transform:translateX(-50%);background:#e0533d;color:#fff;padding:6px 12px;border-radius:8px;pointer-events:auto}\
.pins-hint{position:fixed;left:50%;bottom:72px;transform:translateX(-50%);background:#1f2129;color:#fff;padding:6px 12px;border-radius:8px;font-size:13px}\
';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  var root = document.createElement('div'); root.id = 'pins-root'; document.documentElement.appendChild(root);
  var peekBox = document.createElement('div'); peekBox.id = 'pins-root'; peekBox.className = 'pins-peekbox'; document.documentElement.appendChild(peekBox);

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function when(iso) { var d = new Date(iso); return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); }
  function name() { return localStorage.getItem(NAME_KEY) || ''; }
  function tops() { return S.items.filter(function (c) { return !c.parent_id; }); }
  function replies(id) { return S.items.filter(function (c) { return c.parent_id === id; }); }
  function numOf(c) { return tops().indexOf(c) + 1; }
  function visibleTops() { var sc = screen(); return tops().filter(function (c) { return c.screen === sc && (S.showResolved || !c.resolved || S.open === c.id); }); }

  /* ---------- рендер ---------- */
  function render() {
    var h = '';
    if (S.on && !S.draft) h += '<div class="pins-catch" data-a="catch"></div><div class="pins-hint">Кликни в любое место, чтобы оставить комментарий · Esc — выйти</div>';
    if (S.show || S.on) {
      visibleTops().forEach(function (c) {
        h += '<button class="pin' + (c.resolved ? ' res' : '') + '" data-a="open" data-id="' + c.id + '" data-pin="' + c.id + '" aria-label="Комментарий ' + numOf(c) + '">' + numOf(c) + '</button>';
      });
      if (S.draft) h += '<div class="pin draft" data-pin="draft">+</div>';
      if (S.draft) h += popDraft();
      else if (S.open) { var c = S.items.filter(function (x) { return x.id === S.open; })[0]; if (c) h += popThread(c); }
      if (S.panel) h += side();
    }
    var open = tops().filter(function (c) { return !c.resolved; }).length;
    h += '<div class="pins-bar"><button data-a="toggle" class="' + (S.on ? 'on' : '') + '" title="Клавиша C">💬 Комментировать</button>' +
      '<button data-a="panel" class="' + (S.panel ? 'on' : '') + '">Все<span class="cnt">' + open + '</span></button>' +
      '<button data-a="show" title="Показать или скрыть пины">' + (S.show ? 'Скрыть пины' : 'Показать пины') + '</button></div>';
    if (S.err) h += '<div class="pins-err"' + (S.ok ? ' style="background:#1f2129"' : '') + '>' + esc(S.err) + '</div>';
    var ta = root.querySelector('textarea'), keep = ta && { v: ta.value, id: ta.dataset.k };
    root.innerHTML = h; if (S.hover && !root.querySelector('[data-pin="' + S.hover + '"]')) S.hover = null; peekBox.innerHTML = '';
    if (S.hover) peekBox.innerHTML = (S.hover !== S.open && !S.draft) ? popPeek(S.items.filter(function (x) { return x.id === S.hover; })[0] || {}) : '';
    if (keep) { var t2 = root.querySelector('textarea[data-k="' + keep.id + '"]'); if (t2) t2.value = keep.v; }
    place();
    var f = root.querySelector('[autofocus]'); if (f && document.activeElement !== f && !keep) f.focus();
  }
  function popDraft() {
    return '<div class="pins-pop" data-pop="draft"><div class="hd">Новый комментарий<button class="x" data-a="cancel" aria-label="Закрыть">×</button></div>' +
      '<input data-k="name" placeholder="Ваше имя" value="' + esc(name()) + '"' + (name() ? '' : ' autofocus') + '>' +
      '<textarea data-k="new" placeholder="Комментарий…"' + (name() ? ' autofocus' : '') + '></textarea>' +
      '<div class="act"><button class="pins-btn sec" data-a="cancel">Отмена</button><button class="pins-btn" data-a="send">Отправить</button></div></div>';
  }
  function popPeek(c) {
    var n = replies(c.id).length;
    return '<div class="pins-pop peek" data-pop="' + c.id + '"><div class="pins-msg"><div class="who">' + esc(c.author) + '<span class="when">' + when(c.created_at) + '</span></div><div class="txt">' + esc(c.body) + '</div></div>' +
      (n ? '<div class="when" style="color:#616161;font-size:12px">Ответов: ' + n + '</div>' : '') + '</div>';
  }
  function popThread(c) {
    var msgs = [c].concat(replies(c.id)).map(function (m) {
      return '<div class="pins-msg"><div class="who">' + esc(m.author) + '<span class="when">' + when(m.created_at) + '</span></div><div class="txt">' + esc(m.body) + '</div></div>';
    }).join('');
    return '<div class="pins-pop" data-pop="' + c.id + '"><div class="hd">#' + numOf(c) + (c.resolved ? ' · решено' : '') +
      '<span><button data-a="resolve" data-id="' + c.id + '">' + (c.resolved ? 'Вернуть' : '✓ Решено') + '</button> ' + (c.baked ? '' : '<button data-a="del" data-id="' + c.id + '" style="color:#c62828">Удалить</button> ') + '<button class="x" data-a="close" aria-label="Закрыть">×</button></span></div>' + msgs +
      (name() ? '' : '<input data-k="name" placeholder="Ваше имя">') +
      '<textarea data-k="reply-' + c.id + '" placeholder="Ответить…" autofocus></textarea>' +
      '<div class="act"><button class="pins-btn" data-a="reply" data-id="' + c.id + '">Ответить</button></div></div>';
  }
  function side() {
    var by = {}; tops().forEach(function (c) { if (!S.showResolved && c.resolved) return; (by[c.screen] = by[c.screen] || []).push(c); });
    var b = Object.keys(by).map(function (sc) {
      return '<div class="grp">Экран: ' + esc(sc) + '</div>' + by[sc].map(function (c) {
        var n = replies(c.id).length;
        return '<button class="it' + (c.resolved ? ' res' : '') + '" data-a="goto" data-id="' + c.id + '"><div class="pins-msg"><div class="who">#' + numOf(c) + ' ' + esc(c.author) + '<span class="when">' + when(c.created_at) + (n ? ' · ответов: ' + n : '') + '</span></div><div class="txt">' + esc(c.body) + '</div></div></button>';
      }).join('');
    }).join('') || '<p style="color:#616161">Комментариев пока нет.</p>';
    return '<div class="pins-side"><div class="hd">Комментарии<button class="pins-btn sec" data-a="panel" aria-label="Закрыть" style="padding:2px 8px">×</button></div><div class="tools"><button class="pins-btn sec" data-a="export" title="Скачать свои комментарии файлом">Скачать мои</button><button class="pins-btn sec" data-a="import" title="Показать комментарии из файлов коллег">Загрузить чужие</button><label><input type="checkbox" data-a="showres"' + (S.showResolved ? ' checked' : '') + '>Решённые</label></div><div class="bd">' + b + '</div></div>';
  }

  function peek() {
    var c = S.hover && S.hover !== S.open && !S.draft && S.items.filter(function (x) { return x.id === S.hover; })[0];
    peekBox.innerHTML = c ? popPeek(c) : ''; place();
  }
  function place() {
    var W = innerWidth, H = innerHeight;
    root.querySelectorAll('[data-pin]').forEach(function (el) {
      var id = el.dataset.pin, c = id === 'draft' ? S.draft : S.items.filter(function (x) { return x.id === id; })[0];
      if (!c) return; var p = posOf(c);
      if (!p || p.hidden) { el.style.display = 'none'; var pp = root.querySelector('[data-pop="' + id + '"]'); if (pp && id !== 'draft') pp.style.display = 'none'; return; }
      var pp2 = root.querySelector('[data-pop="' + id + '"]'); if (pp2) pp2.style.display = '';
      el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
      el.style.display = (p.y < -30 || p.y > H + 30) ? 'none' : '';
      var pop = root.querySelector('[data-pop="' + id + '"]') || (id === S.hover && peekBox.querySelector('[data-pop="' + id + '"]'));
      if (pop) {
        var right = S.panel ? 340 : 0, x = p.x + 36, y = p.y - 28;
        if (x + 320 > W - right - 8) x = p.x - 328;
        y = Math.max(8, Math.min(y, H - pop.offsetHeight - 8));
        pop.style.left = Math.max(8, x) + 'px'; pop.style.top = y + 'px';
      }
    });
  }
  (function loop() { place(); requestAnimationFrame(loop); })();

  /* ---------- данные ---------- */
  function load() {
    return api.list().then(function (a) { S.items = a; if (S.err && !S.ok) S.err = ''; render(); })
      .catch(function () { S.err = 'Не удалось загрузить комментарии'; render(); });
  }
  function fail() { S.err = 'Не удалось сохранить, попробуйте ещё раз'; render(); setTimeout(function () { S.err = ''; render(); }, 4000); }
  function readName() {
    var i = root.querySelector('input[data-k="name"]');
    if (i) { var v = i.value.trim(); if (!v) { i.focus(); return null; } localStorage.setItem(NAME_KEY, v); }
    return name() || null;
  }

  /* ---------- события ---------- */
  root.addEventListener('click', function (e) {
    var t = e.target.closest('[data-a]'); if (!t) return;
    var a = t.dataset.a, id = t.dataset.id;
    if (a === 'toggle') { S.on = !S.on; if (S.on) S.show = true; S.draft = null; S.open = null; render(); if (S.on) load(); return; }
    if (a === 'panel') { S.panel = !S.panel; if (S.panel) S.show = true; render(); return; }
    if (a === 'show') { S.show = !S.show; localStorage.setItem('pins:hide', S.show ? '0' : '1'); if (!S.show) { S.open = null; S.panel = false; } render(); return; }
    if (a === 'showres') { S.showResolved = t.checked; render(); return; }
    if (a === 'catch') {
      root.style.display = 'none'; var el = document.elementFromPoint(e.clientX, e.clientY); root.style.display = '';
      if (S.open) { S.open = null; render(); return; }
      var r = el ? el.getBoundingClientRect() : { left: 0, top: 0, width: 1, height: 1 };
      S.draft = { selector: el ? selectorOf(el) : '', rx: (e.clientX - r.left) / (r.width || 1), ry: (e.clientY - r.top) / (r.height || 1), px: e.clientX + scrollX, py: e.clientY + scrollY, screen: screen() };
      render(); return;
    }
    if (a === 'cancel') { S.draft = null; render(); return; }
    if (a === 'close') { S.open = null; render(); return; }
    if (a === 'open') { S.open = S.open === id ? null : id; S.draft = null; render(); return; }
    if (a === 'goto') {
      var c = S.items.filter(function (x) { return x.id === id; })[0]; if (!c) return;
      if (screen() !== c.screen) location.hash = c.screen === 'home' ? '' : c.screen;
      S.open = id; S.draft = null; render();
      setTimeout(function () { var el = null; try { el = c.selector && document.querySelector(c.selector); } catch (e) { } if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 150);
      return;
    }
    if (a === 'send') {
      var who = readName(); if (!who) return;
      var tx = root.querySelector('textarea[data-k="new"]'), body = tx.value.trim(); if (!body) { tx.focus(); return; }
      t.disabled = true;
      var d = S.draft, row = { page: PAGE, screen: d.screen, selector: d.selector, rx: d.rx, ry: d.ry, px: d.px, py: d.py, author: who, body: body };
      api.add(row).then(function (c) { S.draft = null; S.items.push(c); S.open = c.id; render(); }).catch(function () { t.disabled = false; fail(); });
      return;
    }
    if (a === 'reply') {
      var who2 = readName(); if (!who2) return;
      var tr = root.querySelector('textarea[data-k="reply-' + id + '"]'), b = tr.value.trim(); if (!b) { tr.focus(); return; }
      var p0 = S.items.filter(function (x) { return x.id === id; })[0];
      t.disabled = true;
      api.add({ page: PAGE, screen: p0.screen, parent_id: id, author: who2, body: b }).then(function (c) { tr.value = ''; S.items.push(c); render(); }).catch(function () { t.disabled = false; fail(); });
      return;
    }
    if (a === 'export') {
      var mine = api.all().filter(function (c) { return !c.imported; }); if (!mine.length) { S.err = 'Своих комментариев пока нет'; render(); setTimeout(function () { S.err = ''; render(); }, 3000); return; }
      var blob = new Blob([JSON.stringify(mine, null, 1)], { type: 'application/json' }), u = URL.createObjectURL(blob), aEl = document.createElement('a');
      aEl.href = u; aEl.download = 'comments-' + PAGE + '-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json'; document.body.appendChild(aEl); aEl.click(); setTimeout(function () { aEl.remove(); URL.revokeObjectURL(u); }, 1000);
      return;
    }
    if (a === 'import') {
      var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json'; inp.multiple = true;
      inp.onchange = function () {
        var files = [].slice.call(inp.files || []); if (!files.length) return;
        Promise.all(files.map(function (f) { return f.text().then(function (t) { try { return JSON.parse(t); } catch (e) { return null; } }); })).then(function (lists) {
          var mine = api.all(), have = {}, added = 0, bad = 0;
          S.items.forEach(function (c) { have[c.id] = 1; });
          lists.forEach(function (l) {
            if (!Array.isArray(l)) { bad++; return; }
            l.forEach(function (c) {
              if (!c || !c.id || !c.body || !c.author || have[c.id]) return;
              if (c.page && c.page !== PAGE) return;
              c.page = PAGE; c.imported = true; have[c.id] = 1; mine.push(c); added++;
            });
          });
          api.save(mine); S.ok = !bad; S.err = bad ? 'Часть файлов не прочиталась' : 'Добавлено комментариев: ' + added; load();
          setTimeout(function () { S.err = ''; S.ok = false; render(); }, 3500);
        });
      };
      inp.click(); return;
    }
    if (a === 'del') {
      if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'Точно удалить?'; return; }
      api.del(id).then(function () { S.items = S.items.filter(function (x) { return x.id !== id && x.parent_id !== id; }); S.open = null; render(); }).catch(fail);
      return;
    }
    if (a === 'resolve') {
      var c2 = S.items.filter(function (x) { return x.id === id; })[0], v = !c2.resolved;
      api.resolve(id, v).then(function () { c2.resolved = v; if (v) S.open = null; render(); }).catch(fail);
    }
  });
  root.addEventListener('wheel', function (e) {
    if (!e.target.classList || !e.target.classList.contains('pins-catch')) return;
    root.style.display = 'none'; var el = document.elementFromPoint(e.clientX, e.clientY); root.style.display = '';
    for (; el && el !== document.documentElement; el = el.parentElement) {
      var cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight) { el.scrollBy(e.deltaX, e.deltaY); e.preventDefault(); return; }
    }
    scrollBy(e.deltaX, e.deltaY);
  }, { passive: false });
  document.addEventListener('mouseover', function (e) {
    var p = e.target.closest && e.target.closest('.pin[data-id]'), id = p ? p.dataset.id : null;
    if (id !== S.hover) { S.hover = id; peek(); }
  });
  root.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      var b = root.querySelector('[data-a="send"],[data-a="reply"]'); if (b) b.click();
    }
  });
  document.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase(), typing = tag === 'input' || tag === 'textarea' || e.target.isContentEditable;
    if (e.key === 'Escape' && (S.on || S.open || S.panel)) { if (S.draft || S.open) { S.draft = null; S.open = null; } else if (S.panel) S.panel = false; else S.on = false; render(); }
    else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'c' || e.key === 'с' || e.key === 'C' || e.key === 'С')) { S.on = !S.on; S.draft = null; S.open = null; render(); if (S.on) load(); }
  });
  addEventListener('hashchange', function () { S.draft = null; if (S.open) { var c = S.items.filter(function (x) { return x.id === S.open; })[0]; if (!c || c.screen !== screen()) S.open = null; } render(); });

  load();
  if (/[?&]comments\b/.test(location.search)) { S.on = true; render(); }
})();
