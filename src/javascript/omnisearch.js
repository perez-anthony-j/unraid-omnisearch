(function () {
  'use strict';
  const cfg = window.omnisearchConfig || {};
  const MAX_RESULTS = 12, MAX_SETTINGS = 5;
  const DOCKER_EVENTS = '/plugins/dynamix.docker.manager/include/Events.php';
  const VM_AJAX = '/plugins/dynamix.vm.manager/include/VMajax.php';
  const SETTINGS_URL = '/Settings/Omnisearch';
  const FAVORITES_URL = '/plugins/omnisearch/include/favorites.php';
  const RECENT_KEY = 'omnisearch.recent', RECENT_KEEP = 20, RECENT_SHOW = 5;
  const SHOW_FAV = cfg.favorites !== false, SHOW_RECENT = cfg.recent !== false;
  const LIST_ORDER = cfg.order;
  const STRINGS = cfg.strings || {};
  const t = (key, ...args) => (STRINGS[key] || key).replace(/%(\d)/g, (m, n) => args[n - 1] ?? m);

  let items = [], byId = {}, favorites = [], unavailable = [], loading = null;
  let isOpenNow = false, lastTouch = 0;
  // Browsers send mouse events after a tap, and some also send pointer events that say "mouse". Go by the time of the last touch.
  const TOUCH_MOUSE_MS = 1000;
  const touching = () => Date.now() - lastTouch < TOUCH_MOUSE_MS;
  let favWrites = 0, favFailed = false;
  let confirmed = [];
  let results = [], resultActs = [], selected = 0, actionSel = 0;
  let statusKind = '', statusTimer = null;
  let $overlay, $input, $list, $status;

  const MODS = ['ctrl', 'alt', 'shift', 'meta'];
  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  function parseHotkey(spec) {
    const parts = String(spec || '').toLowerCase().split('+').map(s => s.trim()).filter(Boolean);
    const key = parts.pop() || '';
    const code = /^[a-z]$/.test(key) ? 'key' + key : /^[0-9]$/.test(key) ? 'digit' + key : key;
    const hk = { code };
    MODS.forEach(m => { hk[m] = parts.includes(m) || (m === 'meta' && parts.includes('cmd')); });
    return hk;
  }
  function hotkeyFromEvent(e) {
    const code = (e.code || '').toLowerCase();
    if (!code || /^(control|alt|shift|meta|os)(left|right)?$/.test(code)) return null;
    const key = code.replace(/^key([a-z])$/, '$1').replace(/^digit([0-9])$/, '$1');
    return MODS.filter(m => e[m + 'Key']).concat(key).join('+');
  }
  function formatHotkey(spec) {
    const hk = parseHotkey(spec);
    const names = { ctrl: IS_MAC ? '⌃ Ctrl' : 'Ctrl', alt: IS_MAC ? '⌥ Option' : 'Alt', shift: 'Shift', meta: IS_MAC ? '⌘ Cmd' : 'Win' };
    const key = hk.code.replace(/^key([a-z])$/, '$1').replace(/^digit([0-9])$/, '$1');
    const pretty = { space: 'Space', slash: '/', period: '.', comma: ',', semicolon: ';', quote: "'", backquote: '`',
      minus: '-', equal: '=', bracketleft: '[', bracketright: ']', backslash: '\\' }[key] || key.toUpperCase();
    return MODS.filter(m => hk[m]).map(m => names[m]).concat(pretty).join(' + ');
  }
  const hotkey = parseHotkey(cfg.hotkey);
  function isHotkey(e) {
    return (e.code || '').toLowerCase() === hotkey.code &&
      MODS.every(m => e[m + 'Key'] === hotkey[m]);
  }

  const CACHE_KEY = 'omnisearch.index.v2';
  try { localStorage.removeItem('omnisearch.index.v1'); } catch (e) {}
  function setIndex(newItems, newFavorites, newUnavailable) {
    items = newItems;
    byId = Object.fromEntries(items.map(it => [it.id, it]));
    favorites = newFavorites;
    unavailable = newUnavailable;
  }
  function readCache() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (c && Array.isArray(c.items)) setIndex(c.items, Array.isArray(c.favorites) ? c.favorites : [], Array.isArray(c.unavailable) ? c.unavailable : []);
    } catch (e) {}
  }
  function writeCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ items, favorites, unavailable, savedAt: Date.now() })); }
    catch (e) {}
  }
  // Item names, icons and links come from containers, VMs and plugins: treat them as hostile.
  const safeUrl = url => typeof url === 'string' && (/^https?:\/\//i.test(url) || /^\/(?![\/\\])/.test(url)) ? url : null;
  const safeImage = src => typeof src === 'string' && (/^data:image\/(png|gif|jpeg|webp);/i.test(src) || safeUrl(src)) ? src : null;
  const safeIconClass = icon => /^(fa|icon)-[A-Za-z0-9-]+$/.test(icon || '') ? icon : null;
  const reloadIndex = () => loading ? loading.then(() => loadIndex()) : loadIndex();
  const parseJSON = res => { try { return (typeof res === 'string' ? JSON.parse(res) : res) || {}; } catch (e) { return {}; } };
  readCache();
  confirmed = favorites;

  function loadIndex() {
    if (loading) {
      if (!items.length) setStatus(t('loading'), 'hint');
      return loading;
    }
    if (!items.length) setStatus(t('loading'), 'hint');
    loading = $.getJSON(cfg.index).then(data => {
      const before = JSON.stringify([items, favorites, unavailable]);
      const failed = data.failed || [];
      const kept = items.filter(it => failed.includes(it.type));
      if (Array.isArray(data.favorites)) confirmed = data.favorites;
      const favs = favWrites || !Array.isArray(data.favorites) ? favorites : data.favorites;
      setIndex((data.items || []).concat(kept), favs, data.unavailable || []);
      writeCache();
      if (!statusIsAction()) {
        if (data.favoritesError) setStatus(data.favoritesError, 'error');
        else if (failed.length) setStatus(t('sourceFailed'), 'warn');
        else if (statusIsHint()) setStatus('');
      }
      return JSON.stringify([items, favorites, unavailable]) !== before;
    }, xhr => {
      console.warn('omnisearch: index request failed', xhr.status, xhr.responseText);
      if (!statusIsAction()) setStatus(t(items.length ? 'refreshFailed' : 'loadFailed'), items.length ? 'warn' : 'error');
      return false;
    }).always(() => { loading = null; });
    return loading;
  }

  if (!items.length) {
    const prefill = () => { if (!items.length && !loading) loadIndex(); };
    const whenIdle = () => ('requestIdleCallback' in window
      ? window.requestIdleCallback(prefill, { timeout: 5000 }) : setTimeout(prefill, 1000));
    if (document.readyState === 'complete') whenIdle(); else window.addEventListener('load', whenIdle, { once: true });
  }

  function score(query, text) {
    if (!query) return 1;
    const q = query.toLowerCase(), t = text.toLowerCase();
    const idx = t.indexOf(q);
    if (idx === 0) return 1000 - t.length;
    if (idx > 0) return 800 - idx - t.length / 10;
    let s = 0, ti = 0, run = 0;
    for (const ch of q) {
      const found = t.indexOf(ch, ti);
      if (found < 0) return 0;
      run = found === ti ? run + 1 : 0;
      s += 10 + run * 5 + (found === 0 || /[\s\-_./(]/.test(t[found - 1]) ? 15 : 0);
      ti = found + 1;
    }
    return s;
  }
  // For the words of the query in any order, also from the name of the page or stack. It is less than score() gives to a name
  // that contains the whole query (700 or more).
  const WORDS_SCORE = 500;
  // One word at least must be from the item itself: the name of a page alone does not find all its settings.
  function wordsScore(query, own, parent) {
    const words = query.toLowerCase().split(/\s+/), ownText = own.toLowerCase(), allText = `${ownText} ${parent.toLowerCase()}`;
    return words.every(w => allText.includes(w)) && words.some(w => ownText.includes(w)) ? WORDS_SCORE : 0;
  }
  function settingScore(query, it) {
    const whole = Math.max(...[it.title, it.en || ''].map(name => name.toLowerCase().includes(query.toLowerCase()) ? score(query, name) : 0));
    return whole || wordsScore(query, [it.title, it.en, it.keywords].join(' '), it.subtitle || '');
  }
  const stackScore = (query, it) => it.stack ? wordsScore(query, `${it.title} ${it.stackName}`, t('composeStack', it.stackName)) : 0;
  const itemScore = (query, it) => it.type === 'setting' ? settingScore(query, it)
    : Math.max(score(query, it.title), score(query, it.en || '') * 0.9, score(query, it.subtitle || '') * 0.5, stackScore(query, it));
  const TYPE_BOOST = { container: 50, vm: 50, share: 30, disk: 30, user: 20, setting: -250 };
  function search(query) {
    query = query.trim();
    if (!query) return [];
    const found = items.map(it => ({ it, s: itemScore(query, it) })).filter(r => r.s > 0)
      .sort((a, b) => (b.s + (TYPE_BOOST[b.it.type] || 0)) - (a.s + (TYPE_BOOST[a.it.type] || 0)))
      .map(r => r.it);
    const settings = found.filter(it => it.type === 'setting');
    const extra = new Set(settings.slice(Math.max(MAX_SETTINGS, MAX_RESULTS - (found.length - settings.length))));
    return found.filter(it => !extra.has(it)).slice(0, MAX_RESULTS);
  }

  const isFav = id => favorites.includes(id);
  function favoriteItems() {
    return favorites.map(id => byId[id] || {
      type: 'missing', id, title: id.slice(id.indexOf(':') + 1), icon: 'fa-question-circle-o',
      subtitle: unavailable.includes(id.slice(0, id.indexOf(':'))) ? t(id.slice(0, id.indexOf(':')) + 'Unavailable') : t('missing'), actions: [],
    });
  }
  function actionsFor(it) { return it.type === 'missing' ? [] : it.actions; }

  function changeFavorite(action, it, extra, newList) {
    favorites = newList; favWrites++;
    writeCache(); rerender();
    const fail = error => { favFailed = true; setStatus(error || t('favSaveFailed'), 'error'); };
    return $.post(FAVORITES_URL, Object.assign({ action, id: it.id }, extra || {})).then(res => {
      const r = parseJSON(res);
      if (!Array.isArray(r.favorites)) return fail(r.error);
      confirmed = r.favorites;
      if (favWrites === 1 && !favFailed) favorites = r.favorites;
    }, xhr => fail(parseJSON(xhr.responseText).error))
      .then(settleFavorites);
  }
  function settleFavorites() {
    if (--favWrites > 0 || !favFailed) { writeCache(); rerender(); return; }
    favFailed = false;
    const fallBack = why => { console.warn('omnisearch: favorites resync failed', why); favorites = confirmed; };
    return $.getJSON(FAVORITES_URL).then(r => {
      if (Array.isArray(r.favorites)) favorites = confirmed = r.favorites;
      else fallBack(r);
    }, xhr => fallBack(xhr.status))
      .always(() => { writeCache(); rerender(); });
  }
  function toggleFavorite(it) {
    return isFav(it.id) ? changeFavorite('remove', it, null, favorites.filter(id => id !== it.id))
                        : changeFavorite('add', it, null, favorites.concat(it.id));
  }
  function moveFavorite(it, dir) {
    const i = favorites.indexOf(it.id), to = i + (dir === 'up' ? -1 : 1);
    if (i < 0 || to < 0 || to >= favorites.length) return;
    const list = favorites.slice(); [list[i], list[to]] = [list[to], list[i]];
    return changeFavorite('move', it, { dir }, list);
  }

  function loadRecent() {
    try { const r = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(r) ? r : []; }
    catch (e) { return []; }
  }
  function saveRecent(list) { try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) {} }
  function addRecent(it) {
    if (!SHOW_RECENT || !it.id || it.type === 'missing') return;
    saveRecent([it.id].concat(loadRecent().filter(id => id !== it.id)).slice(0, RECENT_KEEP));
  }
  function recentItems() {
    return loadRecent().filter(id => byId[id] && !(SHOW_FAV && isFav(id))).slice(0, RECENT_SHOW).map(id => byId[id]);
  }

  const busy = new Set();
  const newest = {};
  const busyKey = (it, a) => it.id + ' ' + a.id;
  const inProgress = (it, a) => Boolean(a.docker || a.vm) && busy.has(busyKey(it, a));
  function command(it, a, { url, data, reply, done, after }) {
    const msg = a.msg || a.id, token = {};
    const report = (text, kind) => { if (newest[it.id] === token) setStatus(text, kind); };
    busy.add(busyKey(it, a)); newest[it.id] = token;
    report(t(msg + 'Wait', it.title), 'busy');
    let ok = false;
    return $.post(url, data).then(res => {
      const r = parseJSON(res), result = reply(r);
      ok = result === true;
      if (ok) report(t(msg + 'Done', it.title), 'done');
      else report(t('commandMessage', it.title, result || t('unknownResponse')), 'error');
      if (done) done(ok, r, report);
    }, (xhr, textStatus) => {
      console.warn('omnisearch: command failed', a.id, xhr.status, textStatus);
      report(t(msg + 'Failed', it.title), 'error');
      if (done) done(false, {}, report);
    }).then(() => reloadIndex()).then(() => {
      if (after) after(ok, report);
      rerender();
    }).always(() => {
      busy.delete(busyKey(it, a));
      if (newest[it.id] === token) delete newest[it.id];
    });
  }
  const dockerEvent = (it, a) => command(it, a, {
    url: DOCKER_EVENTS, data: { action: a.docker, container: it.cid }, reply: r => r.success === true || r.error || r.success,
  });
  function vmEvent(it, a) {
    // Open the window now, while we still have the click; popup blockers stop it after the reply.
    const win = a.vm === 'domain-start-console' ? window.open('', '_blank') : null;
    return command(it, a, {
      url: VM_AJAX, data: { action: a.vm, uuid: it.uuid }, reply: r => r.success === true || r.error,
      done: (ok, r, report) => {
        if (win && ok && safeUrl(r.vmrcurl)) win.location.href = r.vmrcurl;
        else if (win) win.close();
        if (a.vm === 'domain-start-console' && ok && !win) report(t('popupBlocked', it.title), 'warn');
      },
      // VMajax.php reports a stop as done after 30 s even if the guest ignored the shutdown request.
      after: (ok, report) => {
        const stillRunning = (byId[it.id] || {}).state === 'running';
        if (ok && a.vm === 'domain-stop' && stillRunning) report(t('vmStopIgnored', it.title), 'warn');
      },
    });
  }
  let asking = null;
  const ASK_LEAVE_MAX_MS = 1000;
  const reducedMotion = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function run(it, a) {
    if (inProgress(it, a)) return;
    if (a.confirm) { asking = { it, a, phase: 'enter' }; rerender(); if (asking) asking.phase = ''; return; }
    perform(it, a);
  }
  function answer() {
    if (!asking || asking.phase === 'leave') return;
    const id = asking.it.id, actionId = asking.a.id;
    asking = null;
    const it = byId[id], a = it && actionsFor(it).find(x => x.id === actionId);
    rerender();
    if (a && !inProgress(it, a)) perform(it, a);
  }
  function cancelAsk(animate) {
    if (!asking || asking.phase === 'leave') return;
    if (!animate || reducedMotion()) { asking = null; rerender(); return; }
    asking.phase = 'leave';
    const leaving = asking, $row = $list.find('.omni-asking').addClass('omni-asking-leave');
    const finish = () => { if (asking === leaving) { asking = null; rerender(); } };
    $row.find('.omni-ask-text').one('animationend', finish);
    setTimeout(finish, ASK_LEAVE_MAX_MS);
  }
  // Any site can link to the hashes of Omnisearch. Only a link picked in the search box, a short time ago, can show private
  // keys, open the Compose editor or write a message. A pick is good for one page load or one change of the hash.
  const PICK_KEY = 'omnisearch.pick', PICK_MAX_MS = 10000;
  let picked = null;
  function rememberPick(url) {
    try { sessionStorage.setItem(PICK_KEY, JSON.stringify({ hash: new URL(url, location.href).hash, time: Date.now() })); } catch (e) {}
  }
  function takePick() {
    picked = null;
    try {
      const pick = JSON.parse(sessionStorage.getItem(PICK_KEY));
      sessionStorage.removeItem(PICK_KEY);
      if (pick && Math.abs(Date.now() - pick.time) < PICK_MAX_MS) picked = pick.hash;
    } catch (e) {}
  }
  takePick();
  window.addEventListener('hashchange', takePick); // Before the listeners that use the pick.
  function perform(it, a) {
    addRecent(it);
    if (a.docker) dockerEvent(it, a);
    else if (a.vm) vmEvent(it, a);
    else if (a.terminal) {
      if (a.terminal[0] !== 'docker') return console.warn('omnisearch: terminal refused', a.terminal);
      close(); openTerminal(...a.terminal.map(String));
    } else {
      const url = safeUrl(a.url || it.url);
      if (!url) return console.warn('omnisearch: link refused', a.url || it.url);
      close();
      if (a.newTab) window.open(url, '_blank', 'noopener'); else { rememberPick(url); location.assign(url); }
    }
  }

  function build() {
    $overlay = $('<div id="omni-overlay" role="dialog">').attr('aria-label', t('search')).toggleClass('omni-blur', Boolean(cfg.blur)).hide();
    const $box = $('<div class="omni-box">').appendTo($overlay);
    $input = $('<input class="omni-input" type="text" autocomplete="off" spellcheck="false">').attr('placeholder', t('placeholder')).appendTo($box);
    $list = $('<ul class="omni-results" role="listbox">').appendTo($box);
    $status = $('<div class="omni-status" role="status" aria-live="polite">').appendTo($box);
    const $footer = $('<div class="omni-hint">').appendTo($box);
    const $keys = $('<span class="omni-keys">').appendTo($footer);
    [[['↑', '↓'], t('hintSelect')], [['←', '→'], t('hintAction')], [['Enter'], t('hintRun')]].forEach(([keys, label]) => $keys.append(keyHint(keys, label)));
    $('<a class="omni-settings">').attr({ title: t('settings'), 'aria-label': t('settings') })
      .attr('href', SETTINGS_URL).append('<i class="fa fa-cog"></i>')
      .on('mousedown', e => e.preventDefault())
      .on('click', () => close())
      .appendTo($footer);
    $overlay.on('touchstart touchend pointerdown', e => {
      if (e.type !== 'pointerdown' || (e.originalEvent || e).pointerType === 'touch') lastTouch = Date.now();
    });
    if (window.visualViewport) ['resize', 'scroll'].forEach(name => window.visualViewport.addEventListener(name, fitViewport));
    $overlay.on('mousedown', e => { if (e.target === $overlay[0]) close(); });
    $input.on('input', () => { cancelAsk(); selected = 0; actionSel = 0; render($input.val()); });
    $input.on('keydown', onKey);
    $('body').append($overlay);
  }

  function fitViewport() {
    const v = window.visualViewport;
    if (!v || !isOpen()) return;
    $overlay[0].style.setProperty('--omni-view-top', v.offsetTop + 'px');
    $overlay[0].style.setProperty('--omni-view-height', v.height + 'px');
  }

  function heading(text, $extra) {
    const $h = $('<li class="omni-section" role="presentation">').append($('<span>').text(text));
    if ($extra) $h.append($extra);
    return $h;
  }
  function keyHint(keys, label) {
    const $h = $('<span class="omni-key-hint">');
    keys.forEach(k => $h.append($('<kbd class="omni-kbd omni-kbd-small">').text(k)));
    return $h.append(document.createTextNode(label));
  }

  function rerender() {
    if (!$list) return;
    const id = results[selected] && results[selected].id, act = actionSel;
    render($input.val());
    const i = id ? results.findIndex(r => r.id === id) : -1;
    if (i >= 0 && i !== selected) { selected = i; actionSel = act; render($input.val()); }
  }

  function emptyGroups() {
    const fav = SHOW_FAV ? favoriteItems() : [], rec = SHOW_RECENT ? recentItems() : [];
    const byList = {
      favorites: fav.length && { head: heading(t('favorites'), fav.length > 1 ? keyHint(['Alt', '↑', '↓'], t('hintMove')) : null), items: fav },
      recent: rec.length && { head: heading(t('recent'), $('<a class="omni-clear" href="#">').text(t('clear'))
        .on('mousedown', e => { e.preventDefault(); saveRecent([]); render($input.val()); })), items: rec },
    };
    return LIST_ORDER.map(name => byList[name]).filter(Boolean);
  }

  function parentOf(it) {
    if (it.type === 'setting') return { id: it.page, name: it.subtitle };
    return it.stack ? { id: it.stack, name: t('composeStack', it.stackName) } : null;
  }
  function searchGroups(found) {
    const groups = [], byParent = new Map(); // Not an object: a stack can have the name "constructor".
    found.forEach(it => {
      const parent = parentOf(it), key = parent ? parent.id : it.id;
      if (parent && byParent.has(key)) { byParent.get(key).items.push(it); return; }
      const group = { head: parent ? heading(parent.name).addClass('omni-parent-head') : null, items: [it] };
      groups.push(group);
      if (!byParent.has(key)) byParent.set(key, group);
    });
    return groups;
  }

  function askRow(it, i) {
    const { a, phase } = asking, question = t(a.confirm, it.title);
    const hasDetail = Boolean(STRINGS[a.confirm + 'Detail']), detail = hasDetail ? t(a.confirm + 'Detail', it.title) : t('confirmHint');
    const $li = $('<li class="omni-item omni-asking" role="option">').toggleClass('omni-selected', i === selected)
      .toggleClass('omni-asking-enter', phase === 'enter').toggleClass('omni-asking-leave', phase === 'leave')
      .attr('aria-label', question + ' ' + detail);
    const press = fn => e => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (phase === 'enter') $li.append($('<span class="omni-ask-ghost" aria-hidden="true">').text(it.title));
    $('<button type="button" class="omni-ask-cancel">').attr({ title: t('cancel') + ' (Esc)', 'aria-label': t('cancel') })
      .append('<i class="fa fa-times" aria-hidden="true"></i>').on('mousedown', press(() => cancelAsk(true))).appendTo($li);
    $('<span class="omni-text omni-ask-text">').append($('<span class="omni-title">').text(question),
      $('<span class="omni-sub">').toggleClass('omni-sub-keys', !hasDetail).text(detail)).appendTo($li);
    $('<button type="button" class="omni-ask-yes">').text(a.label).append(' ', $('<kbd class="omni-kbd omni-kbd-small">').text('Enter'))
      .on('mousedown', press(answer)).appendTo($li);
    return $li.on('mousedown', e => e.preventDefault());
  }

  function row(it, i, parent) {
    if (asking && asking.it.id === it.id) return askRow(it, i);
    const acts = resultActs[i], fav = isFav(it.id);
    const $li = $('<li class="omni-item" role="option">').toggleClass('omni-selected', i === selected)
      .toggleClass('omni-missing', it.type === 'missing').toggleClass('omni-nested', Boolean(parent));
    const $icon = $('<span class="omni-icon">'), glyph = name => $('<i class="omni-glyph">').addClass(name.startsWith('fa-') ? 'fa ' + name : name);
    const iconClass = safeIconClass(it.icon), image = !iconClass && safeImage(it.icon);
    if (iconClass) $icon.append(glyph(iconClass));
    else if (image) $icon.append($('<img alt="">').on('error', () => { if (it.type === 'container') $icon.empty().append(glyph('icon-docker')); }).attr('src', image));
    const $text = $('<span class="omni-text">').append($('<span class="omni-title">').text(it.title));
    const showActs = i === selected && acts.length > 1;
    if (showActs) $li.attr('title', it.subtitle || '');
    else if (!parent || parent.name !== it.subtitle) $text.append($('<span class="omni-sub">').text(it.subtitle || ''));
    $li.append($icon, $text);
    if (it.state) $li.append($('<span class="omni-state">').addClass('omni-state-' + it.state).text(t(it.state)));
    if (SHOW_FAV) $('<button type="button" class="omni-star">').toggleClass('omni-star-on', fav)
      .attr({ title: t(fav ? 'favRemove' : 'favAdd'), 'aria-label': t(fav ? 'favRemove' : 'favAdd') })
      .append($('<i class="fa">').addClass(fav ? 'fa-star' : 'fa-star-o'))
      .on('mousedown', e => { e.preventDefault(); e.stopPropagation(); toggleFavorite(it); })
      .appendTo($li);
    if (showActs) {
      const $acts = $('<span class="omni-actions">');
      acts.forEach((a, ai) => $acts.append(
        $('<button type="button" class="omni-action">').text(a.label).toggleClass('omni-active', ai === actionSel)
          .on('mousedown', e => { e.preventDefault(); e.stopPropagation(); run(it, a); })));
      $text.append($acts);
    }
    // mousemove: mouseenter also fires when the list redraws under a still pointer.
    return $li.on('mousemove', () => { if (!touching() && !asking && selected !== i) select(i); })
      .on('mousedown', e => {
        e.preventDefault();
        if (touching() && acts.length !== 1) {
          if (i !== selected) { cancelAsk(false); select(i); }
          return;
        }
        if (acts.length) run(it, acts[0]);
      });
  }

  // Draws only the rows that change, and keeps their icons: a fast pointer crosses many rows.
  function select(i, act = 0) {
    const old = selected, $rows = $list.children('.omni-item');
    selected = i; actionSel = act;
    new Set([old, i]).forEach(n => {
      if (!results[n]) return;
      const $old = $rows.eq(n), $icon = $old.find('.omni-icon'), $new = row(results[n], n, $input.val().trim() ? parentOf(results[n]) : null);
      if ($icon.length) $new.find('.omni-icon').replaceWith($icon);
      $old.replaceWith($new);
    });
  }
  // Only for the keys: scrollIntoView makes the browser calculate the layout immediately, and the pointer is already on its row.
  function selectByKey(i, act) { select(i, act); showActiveAction(); }
  function showActiveAction() {
    const active = $list.find('.omni-action.omni-active')[0];
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function render(query) {
    const empty = !query.trim();
    const groups = empty ? emptyGroups() : searchGroups(search(query));
    results = [].concat(...groups.map(g => g.items));
    resultActs = results.map(actionsFor);
    if (asking && !results.some((r, i) => r.id === asking.it.id && resultActs[i].some(x => x.id === asking.a.id))) asking = null;
    if (selected >= results.length) selected = Math.max(0, results.length - 1);
    if (actionSel >= (resultActs[selected] || []).length) actionSel = 0;

    $list.empty();
    let n = 0;
    groups.forEach(g => {
      if (g.head && g.items.length) $list.append(g.head);
      g.items.forEach(it => $list.append(row(it, n++, empty ? null : parentOf(it))));
    });
    showActiveAction();
    const waiting = loading && !items.length;
    if (waiting) return;
    const none = !results.length, canReplaceStatus = statusIsHint() || !statusKind;
    if (none && canReplaceStatus) setStatus(t(empty ? (SHOW_FAV ? 'typeToSearchFav' : 'typeToSearch') : 'noResults'), 'hint');
    else if (!none && statusIsHint()) setStatus('');
  }

  const SELECT_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  function onKey(e) {
    // A held Enter must not answer the question it just opened. jQuery's event has no .repeat.
    if (e.key === 'Enter' && (e.originalEvent || e).repeat) { e.preventDefault(); return; }
    if (asking && (e.key === 'Enter' || e.key === 'Escape')) {
      e.preventDefault(); e.stopPropagation();
      return e.key === 'Enter' ? answer() : cancelAsk(true);
    }
    if (asking && SELECT_KEYS.includes(e.key)) cancelAsk(false);
    const it = results[selected], acts = resultActs[selected] || [];
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      if (SHOW_FAV && it && !$input.val().trim() && isFav(it.id)) moveFavorite(it, e.key === 'ArrowUp' ? 'up' : 'down');
      return;
    }
    switch (e.key) {
      case 'Escape': e.preventDefault(); close(); return;
      case 'ArrowDown': e.preventDefault(); selectByKey(Math.max(0, Math.min(selected + 1, results.length - 1))); return;
      case 'ArrowUp': e.preventDefault(); selectByKey(Math.max(selected - 1, 0)); return;
      case 'ArrowRight': if (!acts.length || $input[0].selectionStart < $input.val().length) return;
        e.preventDefault(); selectByKey(selected, Math.min(actionSel + 1, acts.length - 1)); return;
      case 'ArrowLeft': if (!it || actionSel === 0) return;
        e.preventDefault(); selectByKey(selected, actionSel - 1); return;
      case 'Enter': e.preventDefault(); if (it && acts.length) run(it, acts[actionSel]); return;
    }
  }

  const STATUS_ICONS = { busy: 'fa-circle-o-notch fa-spin', done: 'fa-check', warn: 'fa-exclamation-triangle', error: 'fa-times-circle' };
  const DONE_SHOWN_MS = 5000;
  const statusIsHint = () => statusKind === 'hint';
  const statusIsAction = () => statusKind === 'busy' || statusKind === 'error';
  function setStatus(text, kind) {
    clearTimeout(statusTimer);
    statusKind = text ? kind : '';
    if (!$status) return;
    $status.attr('class', 'omni-status' + (text ? ' omni-status-' + kind : '')).empty();
    if (!text) return;
    if (STATUS_ICONS[kind]) $status.append($('<i class="fa" aria-hidden="true">').addClass(STATUS_ICONS[kind]));
    $status.append($('<span>').text(text));
    if (kind === 'done') statusTimer = setTimeout(() => setStatus(''), DONE_SHOWN_MS);
  }

  function open() {
    if (!$overlay) build();
    if ($('[role="modal"]').is(':visible') || $('.sweet-alert').is(':visible')) return;
    $overlay.show(); isOpenNow = true;
    fitViewport();
    $input.val('').trigger('focus');
    selected = 0; actionSel = 0;
    setStatus('');
    const refresh = loadIndex();
    render('');
    refresh.then(changed => { if (changed && isOpen()) rerender(); });
  }
  function close() { asking = null; if ($overlay) $overlay.hide(); isOpenNow = false; }
  function isOpen() { return isOpenNow; }

  // The same keys as in Unraid's gui_search.page, which does not use them in the sidebar themes.
  const isUnraidSearchKey = e => e.code === 'KeyK' && !e.shiftKey && !e.altKey && (IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
  function replaceUnraidSearch() {
    // The icon calls this function by its name. The sidebar themes also call it when the pointer is over the icon.
    $('.nav-item.gui_search').off('mouseenter mouseleave');
    window.gui_search = open;
  }
  if (cfg.replaceSearch) $(replaceUnraidSearch);

  window.addEventListener('keydown', e => {
    if (e.target && e.target.closest && e.target.closest('[data-omnisearch-settings-record]')) return;
    // Capture phase, so this runs before the webGui's own handlers (GUI Search also uses Ctrl+K).
    const replaced = cfg.replaceSearch && isUnraidSearchKey(e);
    if (isHotkey(e) || replaced) { e.preventDefault(); e.stopPropagation(); isOpen() ? close() : open(); }
  }, true);

  function addTouchButton() {
    const $up = $('.back_to_top').first(), $down = $('.move_to_end').first();
    const $btn = $('<a href="#" class="omnisearch-touch" role="button">').attr({ title: t('search'), 'aria-label': t('search') })
      .append('<i class="fa fa-circle" aria-hidden="true"></i><i class="fa fa-search" aria-hidden="true"></i>')
      // iOS shows the keyboard only when the focus happens inside the tap handler.
      .on('click', e => { e.preventDefault(); open(); });
    if (!$up.length || !$down.length) { $('body').append($btn); return; }
    const shown = $arrow => $arrow.css('display') !== 'none';
    function place() {
      const first = parseFloat($down.css('right')), second = parseFloat($up.css('right'));
      $btn.css({ bottom: $down.css('bottom'), right: shown($up) ? 2 * second - first : shown($down) ? second : first });
    }
    place();
    $btn.insertAfter($up);
    const observer = new MutationObserver(place);
    [$up[0], $down[0]].forEach(el => observer.observe(el, { attributes: true, attributeFilter: ['style', 'class'] }));
  }
  if (cfg.touchButton) $(addTouchButton);

  const JUMP_WAIT_MS = 2000, JUMP_ANIMATION_MS = 1000, JUMP_RETRY_MS = 200, NOTICE_MS = 12000;
  const plainLabel = text => text.replace(/\s+/g, ' ').trim().replace(/\s*:$/, '');
  const labelText = text => plainLabel(text).toLowerCase();
  // The names in a link, divided by |, are those that the page can show: translated, English, or with characters that are not valid.
  // A * after a name says that the page shows more text after it.
  function parseNames(link) {
    try {
      return link.split('|').map(part => ({ title: decodeURIComponent(part.replace(/\*$/, '')), cut: part.endsWith('*') }))
        .map(name => ({ ...name, text: labelText(name.title) })).filter(name => name.text);
    } catch (e) { return []; }
  }
  function findLabels(names) {
    const labels = [...document.querySelectorAll('dt')].map(el => ({ el, text: labelText(el.textContent) }));
    const exact = labels.filter(l => names.some(name => l.text === name.text));
    return (exact.length ? exact : labels.filter(l => names.some(name => name.cut && l.text.startsWith(name.text)))).map(l => l.el);
  }
  // Unraid 7.0 and 7.1 make tabs from radio buttons.
  function closedTab(el) {
    const panel = el.closest('[role="tabpanel"]');
    const tab = panel && document.getElementById(panel.getAttribute('aria-labelledby'));
    if (tab) return tab.getAttribute('aria-selected') === 'true' ? null : tab;
    const radio = el.closest('.tab') && el.closest('.tab').querySelector('input[type="radio"]');
    return radio && !radio.checked ? radio : null;
  }
  // The markup is that of Unraid's WG0.page. A click on the icon, not .show(), keeps the direction of its arrow correct.
  const ARROWS = 'i.fa-chevron-down[onclick]', KEYS = 'i.fa-key[onclick]:not(.key-off)';
  function sectionIcon(section, withKeys) {
    const form = section.closest('form') || document;
    const opensById = icon => section.id && icon.id === section.id;
    const opensByClass = icon => form.contains(icon) &&
      [...section.classList].some(name => icon.getAttribute('onclick').includes(`'div.${name}'`));
    return [...document.querySelectorAll(withKeys ? `${ARROWS}, ${KEYS}` : ARROWS)].find(icon => opensById(icon) || opensByClass(icon));
  }
  function closedSectionIcons(el, withKeys) {
    const icons = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (getComputedStyle(e).display !== 'none') continue;
      const icon = sectionIcon(e, withKeys);
      if (!icon) return [];
      icons.unshift(icon);
    }
    return icons;
  }
  function markSetting(el) {
    el.scrollIntoView({ block: 'center' });
    const $mark = $(el).add($(el).next('dd')).removeClass('omnisearch-jump');
    void el.offsetWidth; // Without a layout between them, the browser ignores the remove and the add.
    $mark.addClass('omnisearch-jump').one('animationend', function () { $(this).removeClass('omnisearch-jump'); });
  }
  function showNotice(text) {
    $('.omnisearch-notice').remove();
    const $notice = $('<div class="omnisearch-notice" role="status">').text(text).on('click', () => $notice.remove()).appendTo('body');
    setTimeout(() => $notice.remove(), NOTICE_MS);
  }
  // The search list comes from the page files: it has settings that the page hides or leaves out at this time.
  function explainNoJump(name, labels) {
    if (!labels.length) return showNotice(t('jumpMissing', name));
    const above = [...document.querySelectorAll('dt')].filter(el => labelText(el.textContent) && $(el).is(':visible') &&
      (el.compareDocumentPosition(labels[0]) & Node.DOCUMENT_POSITION_FOLLOWING)).pop();
    if (!above) return showNotice(t('jumpHidden', name));
    markSetting(above);
    showNotice(t('jumpHiddenBelow', name, plainLabel(above.textContent)));
  }
  let currentJump = null;
  const visibleLabel = labels => labels.find(el => $(el).is(':visible'));
  function openTab(jump, labels) {
    const tab = !jump.tabOpened && labels.map(closedTab).find(Boolean);
    if (tab) { jump.tabOpened = true; tab.click(); }
  }
  function openSections(jump, labels) {
    const icons = !jump.sectionsOpened && labels.map(el => closedSectionIcons(el, jump.own)).find(list => list.length);
    if (icons) { jump.sectionsOpened = true; icons.forEach(icon => icon.click()); }
  }
  function openAround(jump, labels) {
    if (!visibleLabel(labels)) openTab(jump, labels);
    // Not on the first look: the page's own scripts set its sections after this one runs.
    if (jump.pageReady && !visibleLabel(labels)) openSections(jump, labels);
    jump.pageReady = true;
  }
  // The page's own scripts can show the setting some time after the page loads.
  function lookForSetting(jump) {
    if (jump !== currentJump) return;
    const labels = findLabels(jump.names);
    openAround(jump, labels);
    const el = visibleLabel(labels), now = Date.now();
    const moving = el && now < jump.until + JUMP_ANIMATION_MS && $(el).parents().is(':animated');
    if (el && !moving) markSetting(el);
    else if (moving || now < jump.until) setTimeout(() => lookForSetting(jump), JUMP_RETRY_MS);
    else if (jump.own) explainNoJump(jump.names[0].title, labels);
  }
  function jumpToSetting() {
    const link = /^#omnisearch=(.+)$/.exec(location.hash);
    if (!link) return;
    const jump = currentJump = { names: parseNames(link[1]), own: picked === location.hash, until: Date.now() + JUMP_WAIT_MS };
    // Without the hash, a reload does not jump again and the same link operates a second time.
    history.replaceState(history.state, '', location.pathname + location.search);
    $('.omnisearch-notice').remove();
    if (jump.names.length) lookForSetting(jump);
  }
  $(jumpToSetting);
  window.addEventListener('hashchange', jumpToSetting);

  const COMPOSE_HASH = '#omni-compose&';
  // Compose Manager has no link to its editor, so the Edit YAML and Edit ENV links carry the stack in the hash.
  function openComposeEditor() {
    if (!location.hash.startsWith(COMPOSE_HASH)) return;
    // The page cannot confirm the stack instead: Compose Manager Plus loads its rows after the page.
    if (picked !== location.hash) return;
    const p = new URLSearchParams(location.hash.slice(1)), folder = p.get('folder'), name = p.get('name') || folder;
    if (!folder) return;
    const file = p.get('file') === 'env' ? 'env' : 'compose';
    // Without this, picking the same action again on this page does not change the hash.
    history.replaceState(history.state, '', location.pathname + location.search);
    try {
      // Compose Manager Plus, then the original Compose Manager.
      if (typeof window.openEditorModalByProject === 'function') return window.openEditorModalByProject(folder, name, file);
      const stack = $('.ca_nameEdit').get().find(el => el.getAttribute('data-scriptname') === folder);
      const edit = window[file === 'env' ? 'editEnv' : 'editComposeFile'];
      if (stack && typeof edit === 'function') return edit(stack.id);
      console.warn('omnisearch: no Compose Manager editor for', folder);
    } catch (e) { console.warn('omnisearch: the Compose Manager editor failed', e); }
    open();
    setStatus(t('composeEditFailed', name), 'error');
  }
  // Compose Manager prepares its editor in ready handlers. jQuery can run them after the load event, so queue behind them.
  const openWhenReady = () => $(openComposeEditor);
  if (document.readyState === 'complete') openWhenReady(); else window.addEventListener('load', openWhenReady, { once: true });
  window.addEventListener('hashchange', openComposeEditor);

  window.omnisearch = { open, close, reload: () => loadIndex().then(() => rerender()), parseHotkey, hotkeyFromEvent, formatHotkey, isMac: IS_MAC };
})();
