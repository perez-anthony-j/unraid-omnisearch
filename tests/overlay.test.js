// JQUERY=<path> runs the tests against another jQuery build, such as Unraid's /usr/local/emhttp/webGui/javascript/dynamix.js.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const JQ = process.env.JQUERY || require.resolve('jquery/dist/jquery.js');
const PLUGIN = path.join(__dirname, '../src');
const OMNI = path.join(PLUGIN, 'javascript/omnisearch.js');
const EN = JSON.parse(fs.readFileSync(path.join(__dirname, '../translations/en_US.json'), 'utf8'));
const STRINGS = Object.assign({}, ...Object.entries(EN).filter(([section]) => section !== 'help').map(([, keys]) => keys));
const T = (key, ...args) => STRINGS[key].replace(/%(\d)/g, (m, n) => args[n - 1]);

let pass = 0, fail = 0;
const ok = (cond, msg) => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + msg); };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)}`);
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function boot({ cache, recent, cfg = {}, body = '', hash = '', picked = hash, pickedAgo = 0, globals = {} } = {}) {
  const dom = new JSDOM(`<!DOCTYPE html><body>${body}</body>`, { url: 'http://tower.local/Dashboard' + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  Object.assign(w, globals);
  if (cache) w.localStorage.setItem('omnisearch.index.v2', JSON.stringify(cache));
  if (picked) w.sessionStorage.setItem('omnisearch.pick', JSON.stringify({ hash: picked, time: Date.now() - pickedAgo }));
  if (recent) w.localStorage.setItem('omnisearch.recent', JSON.stringify(recent));
  w.requestIdleCallback = fn => w.setTimeout(fn, 0);
  w.eval(fs.readFileSync(JQ, 'utf8'));
  const $ = w.jQuery;
  const server = { index: [], favGets: [], posts: [] };
  $.getJSON = url => { const d = $.Deferred(); (url === '/idx' ? server.index : server.favGets).push(d); return d.promise(); };
  $.post = (url, data) => { const d = $.Deferred(); server.posts.push({ url, data, d }); return d.promise(); };
  w.opened = []; w.open = url => { w.opened.push(url); return w.popupBlocked ? null : (w.popup = { location: {}, closed: false, close() { this.closed = true; } }); };
  w.terminals = []; w.openTerminal = (...args) => w.terminals.push(args);
  w.confirm = () => { throw new Error('the browser confirm() dialog was used'); };
  w.omnisearchConfig = Object.assign({ hotkey: 'ctrl+space', index: '/idx', favorites: true, recent: true, order: ['favorites', 'recent'], strings: STRINGS }, cfg);
  w.eval(fs.readFileSync(OMNI, 'utf8'));
  const q = sel => w.document.querySelector(sel);
  const t = {
    w, $, server,
    titles: () => [...w.document.querySelectorAll('#omni-overlay .omni-item .omni-title')].map(e => e.textContent),
    selected: () => (q('#omni-overlay .omni-item.omni-selected .omni-title') || {}).textContent,
    q,
    status: () => q('#omni-overlay .omni-status').textContent,
    question: () => { const r = q('#omni-overlay .omni-asking'); return r && [...r.querySelectorAll('.omni-title, .omni-sub')].map(e => e.textContent); },
    cached: () => JSON.parse(w.localStorage.getItem('omnisearch.index.v2') || 'null'),
    key: (k, extra = {}) => q('#omni-overlay .omni-input').dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true }, extra))),
    type: text => { const i = q('#omni-overlay .omni-input'); i.value = text; i.dispatchEvent(new w.Event('input', { bubbles: true })); },
    star: i => w.document.querySelectorAll('#omni-overlay .omni-star')[i].dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true })),
    settle: () => new Promise(r => w.setTimeout(() => w.setTimeout(r, 0), 0)),
  };
  t.answer = async (d, body) => { d.resolve(body); await t.settle(); };
  t.refuse = async (d, status, body) => { d.reject({ status, responseText: body ? JSON.stringify(body) : '' }); await t.settle(); };
  return t;
}
const item = (id, title, extra = {}) => Object.assign({ type: id.split(':')[0], id, title, subtitle: '', icon: 'fa-file-o', url: '/x', actions: [{ id: 'open', label: 'Open' }] }, extra);
const CT_ACTIONS = [{ id: 'webui', label: 'Open WebUI', url: 'http://p', newTab: true }, { id: 'logs', label: 'Logs', terminal: ['docker', 'plex', '.log'] },
                    { id: 'stop', label: 'Stop', docker: 'stop', confirm: 'stopConfirm' }];
const VM = (state, actions) => item('vm:Win 11', 'Win 11', { state, uuid: 'u-1', actions });
const VM_RUNNING = VM('running', [{ id: 'vmConsole', label: 'Console', url: '/vnc.html', newTab: true },
  { id: 'vmStop', label: 'Stop', vm: 'domain-stop', confirm: 'vmStopConfirm' }, { id: 'vmForceStop', label: 'Force stop', vm: 'domain-destroy', confirm: 'vmForceStopConfirm' }]);
const VM_STOPPED = VM('stopped', [{ id: 'vmStart', label: 'Start', vm: 'domain-start' }, { id: 'vmStartConsole', label: 'Start with console', vm: 'domain-start-console', msg: 'vmStart' }]);
const ITEMS = [item('container:plex', 'plex', { state: 'running', cid: 'abc123', url: 'http://p', actions: CT_ACTIONS }),
               item('container:sonarr', 'sonarr'), item('page:SMB', 'SMB'), item('page:Shares', 'Shares')];
const index = (favorites, extra = {}) => Object.assign({ items: ITEMS, favorites, failed: [], unavailable: [] }, extra);

test('the cache in the format before v2 is deleted', async () => {
  const dom = boot();
  dom.w.localStorage.setItem('omnisearch.index.v1', '{}');
  dom.w.eval(fs.readFileSync(OMNI, 'utf8'));
  ok(dom.w.localStorage.getItem('omnisearch.index.v1') === null, 'removed');
});

test('open draws from the cache at once and refreshes in the background', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['container:plex', 'page:SMB'] } });
  t.w.omnisearch.open();
  eq(t.titles(), ['plex', 'SMB'], 'favorites from the cache');
  ok(t.status() !== T('loading'), 'no loading message');
  ok(t.server.index.length === 1, 'one background refresh');
});

test('refresh redraws changes and keeps the selection on the same item', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['container:plex', 'page:SMB'] } });
  t.w.omnisearch.open();
  t.key('ArrowDown');
  const fresh = ITEMS.map(i => i.id === 'container:plex' ? Object.assign({}, i, { state: 'stopped' }) : i);
  await t.answer(t.server.index[0], index(['container:sonarr', 'container:plex', 'page:SMB'], { items: fresh }));
  eq(t.titles(), ['sonarr', 'plex', 'SMB'], 'list after refresh');
  eq(t.selected(), 'SMB', 'selection');
  ok(!!t.w.document.querySelector('#omni-overlay .omni-state.omni-state-stopped'), 'state class updated');
  eq(t.cached().favorites.length, 3, 'cache updated');
});

test('no cache: Wait message, then the list', async () => {
  const t = boot();
  t.w.omnisearch.open();
  eq(t.status(), T('loading'), 'loading message');
  await t.answer(t.server.index[0], index(['page:Shares']));
  eq(t.titles(), ['Shares'], 'list');
  ok(t.status() !== T('loading'), 'loading message cleared');
});

test('a failed source keeps its cached items', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  await t.answer(t.server.index[0], index([], { items: ITEMS.filter(i => i.type === 'page'), failed: ['container'] }));
  eq(t.status(), T('sourceFailed'), 'message');
  t.type('plex');
  eq(t.titles(), ['plex'], 'cached container still found');
  eq(t.cached().items.length, 4, 'cache keeps it');
});

test('Docker stopped: a container favorite says so', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['container:plex'] } });
  t.w.omnisearch.open();
  await t.answer(t.server.index[0], index(['container:plex'], { items: ITEMS.filter(i => i.type === 'page'), unavailable: ['container'] }));
  eq(t.w.document.querySelector('#omni-overlay .omni-sub').textContent, T('containerUnavailable'), 'subtitle');
});

test('VM service stopped: a VM favorite says so', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['vm:Win 11'] } });
  t.w.omnisearch.open();
  await t.answer(t.server.index[0], index(['vm:Win 11'], { unavailable: ['vm'] }));
  eq(t.w.document.querySelector('#omni-overlay .omni-sub').textContent, T('vmUnavailable'), 'subtitle');
});

test('an unreadable favorites file keeps the shown favorites and reports the error', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['page:SMB'] } });
  t.w.omnisearch.open();
  await t.answer(t.server.index[0], index(null, { favoritesError: 'Omnisearch cannot read the favorites file X.' }));
  eq(t.titles(), ['SMB'], 'favorites kept');
  ok(/cannot read the favorites/.test(t.status()), 'error shown');
});

test('a failed refresh with a cache says the list is the saved one', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['page:SMB'] } });
  const warn = console.warn; console.warn = () => {};
  t.w.omnisearch.open();
  await t.refuse(t.server.index[0], 502);
  console.warn = warn;
  eq(t.titles(), ['SMB'], 'list kept');
  eq(t.status(), T('refreshFailed'), 'message');
});

test('no cache and a failed request: says the list cannot load', async () => {
  const t = boot();
  await t.settle();
  const warn = console.warn; console.warn = () => {};
  t.w.omnisearch.open();
  await t.refuse(t.server.index[0], 502);
  console.warn = warn;
  eq(t.status(), T('loadFailed'), 'message');
});

test('prefill: no cache fills it once after page load, then the first open is instant', async () => {
  const t = boot();
  ok(t.server.index.length === 0, 'waits until idle');
  await t.settle();
  ok(t.server.index.length === 1, 'one prefill request');
  await t.answer(t.server.index[0], index(['page:SMB']));
  ok(t.cached() && t.cached().items.length === 4, 'cache written');
  t.w.omnisearch.open();
  ok(t.titles()[0] === 'SMB' && t.status() !== T('loading'), 'first open instant');
  ok(t.server.index.length === 2, 'open still refreshes');
});

test('prefill: nothing is fetched on page load with a cache', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  await t.settle();
  ok(t.server.index.length === 0, 'no request');
});

test('prefill: open during the prefill shares the request', async () => {
  const t = boot();
  await t.settle();
  t.w.omnisearch.open();
  ok(t.server.index.length === 1, 'one request');
  eq(t.status(), T('loading'), 'loading message');
  await t.answer(t.server.index[0], index(['page:Shares']));
  eq(t.titles(), ['Shares'], 'list drawn');
});

test('star: optimistic, then the server list', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['page:SMB'] } });
  t.w.omnisearch.open();
  t.type('plex'); t.star(0);
  ok(t.w.document.querySelector('#omni-overlay .omni-star').classList.contains('omni-star-on'), 'on at once');
  eq(t.server.posts[0].data, { action: 'add', id: 'container:plex' }, 'request');
  await t.answer(t.server.posts[0].d, { favorites: ['page:SMB', 'container:plex'] });
  eq(t.cached().favorites, ['page:SMB', 'container:plex'], 'saved');
});

test('star: an {error} reply resyncs from the server and shows the message', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['page:SMB'] } });
  t.w.omnisearch.open();
  t.star(0);
  eq(t.titles(), [], 'removed at once');
  await t.refuse(t.server.posts[0].d, 400, { error: 'The item is not valid.' });
  eq(t.status(), 'The item is not valid.', 'server message shown');
  ok(t.server.favGets.length === 1, 'resync request');
  await t.answer(t.server.favGets[0], { favorites: ['page:SMB'] });
  eq(t.titles(), ['SMB'], 'server list restored');
});

test('star: with two changes in flight, a failure of the first ends on the server list', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  t.type('s');
  const [a, b] = t.titles().map(title => ITEMS.find(i => i.title === title).id);
  t.star(0); t.star(1);
  eq(t.server.posts.map(p => p.data.id), [a, b], 'two requests');
  await t.refuse(t.server.posts[0].d, 500, { error: 'Omnisearch cannot save the favorites.' });
  ok(t.server.favGets.length === 0, 'no resync while a change is in flight');
  await t.answer(t.server.posts[1].d, { favorites: [b] });
  ok(t.server.favGets.length === 1, 'resync after the last change');
  await t.answer(t.server.favGets[0], { favorites: [b] });
  eq(t.cached().favorites, [b], 'final list is the server list');
});

test('star: if the save and the resync fail, the last confirmed list is shown and saved', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['page:SMB'] } });
  const warn = console.warn; console.warn = () => {};
  t.w.omnisearch.open();
  t.star(0);
  eq(t.cached().favorites, [], 'the refused change was in the cache meanwhile');
  await t.refuse(t.server.posts[0].d, 500, { error: 'Omnisearch cannot save the favorites.' });
  await t.refuse(t.server.favGets[0], 502);
  console.warn = warn;
  eq(t.titles(), ['SMB'], 'shown list is the confirmed one');
  eq(t.cached().favorites, ['page:SMB'], 'and so is the cache');
  ok(/cannot save/.test(t.status()), 'the save error stays shown');
});

test('Alt+Down moves a favorite at once and keeps it selected', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['container:sonarr', 'container:plex'] } });
  t.w.omnisearch.open();
  t.key('ArrowDown', { altKey: true });
  eq(t.titles(), ['plex', 'sonarr'], 'moved');
  eq(t.selected(), 'sonarr', 'selection');
  eq(t.server.posts[0].data, { action: 'move', id: 'container:sonarr', dir: 'down' }, 'request');
});

test('a refresh during an unconfirmed change keeps the change', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['container:plex'] } });
  t.w.omnisearch.open();
  t.star(0);
  await t.answer(t.server.index[0], index(['container:plex']));
  ok(!t.cached().favorites.includes('container:plex'), 'local change kept');
});

test('Recent first: a moved favorite stays selected', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['container:plex', 'container:sonarr'] }, recent: ['page:SMB'], cfg: { order: ['recent', 'favorites'] } });
  t.w.omnisearch.open();
  eq(t.titles(), ['SMB', 'plex', 'sonarr'], 'order');
  t.key('ArrowDown'); t.key('ArrowDown', { altKey: true });
  eq(t.titles(), ['SMB', 'sonarr', 'plex'], 'moved');
  eq(t.selected(), 'plex', 'selection');
});

test('ranking: prefix, then substring, then fuzzy; containers first on ties', async () => {
  const many = [item('page:Shares', 'Shares'), item('page:UserShares', 'User Shares'), item('page:SysHealth', 'System Health Ares'),
                item('container:sharesync', 'sharesync'), ...Array.from({ length: 20 }, (_, i) => item('page:Share' + i, 'Share ' + i))];
  const t = boot({ cache: { items: many, favorites: [] } });
  t.w.omnisearch.open();
  t.type('shares');
  const r = t.titles();
  eq(r.slice(0, 2), ['sharesync', 'Shares'], 'container prefix boosted, then page prefix');
  ok(r.indexOf('User Shares') > r.indexOf('Shares'), 'substring after prefix');
  t.type('share');
  ok(t.titles().length === 12, 'capped at 12 results');
  t.type('shh');
  eq(t.titles(), ['System Health Ares'], 'fuzzy match on word starts');
});

test('hotkey: parse, format, record and trigger', async () => {
  const t = boot({ cfg: { hotkey: 'ctrl+shift+k' } });
  const os = t.w.omnisearch;
  eq(os.parseHotkey('Ctrl+Shift+K'), { code: 'keyk', ctrl: true, alt: false, shift: true, meta: false }, 'parse');
  eq(os.parseHotkey('cmd+slash').meta, true, 'cmd is meta');
  eq(os.formatHotkey('ctrl+space'), os.isMac ? '⌃ Ctrl + Space' : 'Ctrl + Space', 'format');
  eq(os.hotkeyFromEvent({ code: 'Digit5', altKey: true }), 'alt+5', 'record digit');
  eq(os.hotkeyFromEvent({ code: 'ShiftLeft', shiftKey: true }), null, 'modifier alone ignored');
  const press = extra => t.w.dispatchEvent(new t.w.KeyboardEvent('keydown', Object.assign({ code: 'KeyK', bubbles: true, cancelable: true }, extra)));
  press({ ctrlKey: true });
  ok(!t.w.document.getElementById('omni-overlay'), 'Ctrl+K alone does not open');
  press({ ctrlKey: true, shiftKey: true });
  ok(t.w.document.getElementById('omni-overlay').style.display !== 'none', 'Ctrl+Shift+K opens');
  press({ ctrlKey: true, shiftKey: true });
  ok(t.w.document.getElementById('omni-overlay').style.display === 'none', 'pressed again closes');
});

test('container actions: stop asks first, posts the container id and refreshes', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  t.type('plex');
  t.key('ArrowRight'); t.key('ArrowRight'); t.key('Enter');
  eq(t.question(), [T('stopConfirm', 'plex'), T('confirmHint')], 'the row turns into the question');
  ok(t.q('#omni-overlay .omni-asking.omni-asking-enter .omni-ask-ghost'), 'it animates in, from the old title');
  ok(t.server.posts.length === 0, 'stop not sent without confirmation');
  t.key('Escape');
  ok(t.q('#omni-overlay .omni-asking-leave'), 'Esc animates it back');
  t.q('#omni-overlay .omni-ask-text').dispatchEvent(new t.w.Event('animationend'));
  ok(t.w.document.getElementById('omni-overlay').style.display !== 'none' && !t.question() && t.server.posts.length === 0, 'Esc cancels and keeps the search box open');
  eq(JSON.parse(t.w.localStorage.getItem('omnisearch.recent') || '[]').length, 0, 'a canceled action is not added to Recent');
  t.key('Enter');
  ok(t.server.posts.length === 0 && (t.question() || [])[0] === T('stopConfirm', 'plex'), 'asked again');
  t.key('Enter');
  eq(t.server.posts[0].data, { action: 'stop', container: 'abc123' }, 'stop request');
  await t.answer(t.server.posts[0].d, { success: true });
  eq(t.status(), T('stopDone', 'plex'), 'status');
  await t.answer(t.server.index[0], index([]));
  ok(t.server.index.length === 2, 'a new refresh after the action, not the one from before it');
});

test('container actions: a failed request says so', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  t.type('plex'); t.key('ArrowRight'); t.key('ArrowRight'); t.key('Enter'); t.key('Enter');
  await t.refuse(t.server.posts[0].d, 500);
  eq(t.status(), T('stopFailed', 'plex'), 'message');
});

test('container actions: an error message in "success" is shown', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  t.type('plex'); t.key('ArrowRight'); t.key('ArrowRight'); t.key('Enter'); t.key('Enter');
  await t.answer(t.server.posts[0].d, JSON.stringify({ success: 'Container is busy' }));
  eq(t.status(), 'plex: Container is busy', 'message');
});

test('container actions: Logs opens a terminal', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  t.type('plex'); t.key('ArrowRight'); t.key('Enter');
  eq(t.w.terminals, [['docker', 'plex', '.log']], 'terminal');
});

test('VM actions: start posts the uuid to VMajax and reports the result', async () => {
  const t = boot({ cache: { items: [VM_STOPPED], favorites: [] } });
  t.w.omnisearch.open();
  t.type('win'); t.key('Enter');
  eq({ url: t.server.posts[0].url, data: t.server.posts[0].data }, { url: '/plugins/dynamix.vm.manager/include/VMajax.php', data: { action: 'domain-start', uuid: 'u-1' } }, 'request');
  eq(t.status(), T('vmStartWait', 'Win 11'), 'wait message');
  await t.answer(t.server.posts[0].d, { success: true, state: 'running' });
  eq(t.status(), T('vmStartDone', 'Win 11'), 'done message');
  ok(t.server.index.length === 1, 'refresh after the action');
});

test('VM actions: a stop that the guest ignored is reported', async () => {
  const t = boot({ cache: { items: [VM_RUNNING], favorites: [] } });
  t.w.omnisearch.open();
  t.type('win'); t.key('ArrowRight'); t.key('Enter'); t.key('Enter');
  await t.answer(t.server.posts[0].d, { success: true, state: 'running' });
  eq(t.status(), T('vmStopDone', 'Win 11'), 'Unraid says done');
  await t.answer(t.server.index[0], index([], { items: [VM_RUNNING] }));
  await t.answer(t.server.index[1], index([], { items: [VM_RUNNING] }));
  await t.settle();
  eq(t.status(), T('vmStopIgnored', 'Win 11'), 'the refreshed state corrects it');
  eq(t.q('#omni-overlay .omni-status').className, 'omni-status omni-status-warn', 'as a warning, which stays');
});

test('VM actions: a stop that worked keeps its message', async () => {
  const t = boot({ cache: { items: [VM_RUNNING], favorites: [] } });
  t.w.omnisearch.open();
  t.type('win'); t.key('ArrowRight'); t.key('Enter'); t.key('Enter');
  await t.answer(t.server.posts[0].d, { success: true, state: 'running' });
  const stopped = Object.assign({}, VM_RUNNING, { state: 'stopped' });
  await t.answer(t.server.index[0], index([], { items: [stopped] }));
  await t.answer(t.server.index[1], index([], { items: [stopped] }));
  await t.settle();
  eq(t.status(), T('vmStopDone', 'Win 11'), 'message kept');
});

test('VM actions: Force stop works while a stop that the VM ignores is still waiting', async () => {
  const t = boot({ cache: { items: [VM_RUNNING], favorites: [] } });
  t.w.omnisearch.open();
  t.type('win'); t.key('ArrowRight'); t.key('Enter'); t.key('Enter');
  eq(t.server.posts[0].data.action, 'domain-stop', 'stop sent');
  t.type('wi'); t.type('win');
  eq(t.status(), T('vmStopWait', 'Win 11'), 'the Wait message stays while the list redraws');
  t.key('ArrowRight'); t.key('Enter');
  eq(t.server.posts.length, 1, 'Stop again: ignored while it waits');
  t.key('ArrowRight'); t.key('Enter'); t.key('Enter');
  eq(t.server.posts.length === 2 && t.server.posts[1].data.action, 'domain-destroy', 'Force stop sent at once');
  await t.answer(t.server.posts[1].d, { success: true });
  eq(t.status(), T('vmForceStopDone', 'Win 11'), 'force stop result');
  await t.answer(t.server.posts[0].d, { success: true, state: 'shutoff' });
  eq(t.status(), T('vmForceStopDone', 'Win 11'), 'the late stop answer does not replace it');
  for (let round = 0; round < 3; round++) {
    for (const d of t.server.index) await t.answer(d, index([], { items: [VM_RUNNING] }));
    await t.settle();
  }
  eq(t.status(), T('vmForceStopDone', 'Win 11'), 'nor does its "still running" check after the refresh');
});

function askStop(t) { t.type('plex'); t.key('ArrowRight'); t.key('ArrowRight'); t.key('Enter'); }

test('confirm: a held Enter does not answer the question it opened', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  askStop(t);
  t.key('Enter', { repeat: true }); t.key('Enter', { repeat: true });
  ok(t.question() && t.server.posts.length === 0, 'still asking, nothing sent');
  t.key('Enter');
  ok(t.server.posts.length === 1, 'a new press answers');
});

test('confirm: keys that do not change the search or the selection keep the question', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  askStop(t);
  for (const k of ['Tab', 'CapsLock', 'F5', 'Shift']) t.key(k);
  t.key('c', { ctrlKey: true });
  ok(t.question(), 'still asking');
  t.key('Enter');
  eq(t.server.posts.length === 1 && t.server.posts[0].data.action, 'stop', 'Enter still answers it');
});

test('confirm: typing cancels the question', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  askStop(t);
  t.type('ple');
  ok(!t.question(), 'gone');
  t.key('Enter');
  ok(t.server.posts.length === 0, 'Enter runs the selected action, not the old question');
});

test('confirm: the × cancels, with the leave animation; Enter during it sends nothing', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  askStop(t);
  t.q('#omni-overlay .omni-ask-cancel').dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true }));
  ok(t.q('#omni-overlay .omni-asking-leave'), 'animates out');
  t.key('Enter');
  ok(t.server.posts.length === 0, 'Enter while it animates out sends nothing');
  t.q('#omni-overlay .omni-ask-text').dispatchEvent(new t.w.Event('animationend'));
  ok(!t.question() && t.server.posts.length === 0, 'gone, nothing sent');
});

test('confirm: with reduced motion, Esc drops the question at once', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.matchMedia = q => ({ matches: /reduce/.test(q) });
  t.w.omnisearch.open();
  askStop(t);
  t.key('Escape');
  ok(!t.question(), 'gone without waiting');
});

test('confirm: closing the search box drops the question', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['container:plex'] } });
  t.w.omnisearch.open();
  t.key('ArrowRight'); t.key('ArrowRight'); t.key('Enter');
  ok(t.question(), 'asked');
  t.w.omnisearch.close(); t.w.omnisearch.open();
  ok(!t.question(), 'not shown again');
  t.key('Enter');
  ok(t.server.posts.length === 0, 'and Enter does not answer it');
});

test('confirm: a refresh that turns a favorite into "not found" drops the question', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['container:plex'] } });
  t.w.omnisearch.open();
  t.key('ArrowRight'); t.key('ArrowRight'); t.key('Enter');
  await t.answer(t.server.index[0], index(['container:plex'], { items: ITEMS.filter(it => it.id !== 'container:plex') }));
  await t.settle();
  ok(!t.question() && t.q('#omni-overlay .omni-item .omni-sub').textContent === T('missing'), 'the row says not found, with no question');
});

test('confirm: a refresh that removes the item drops the question', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  askStop(t);
  await t.answer(t.server.index[0], index([], { items: ITEMS.filter(it => it.id !== 'container:plex') }));
  await t.settle();
  ok(!t.question(), 'gone with its row');
  t.key('Enter');
  ok(t.server.posts.length === 0, 'Enter sends nothing for the removed item');
});

test('confirm: the answer uses the item as the last refresh gave it', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  askStop(t);
  const recreated = ITEMS.map(it => it.id === 'container:plex' ? Object.assign({}, it, { cid: 'new456' }) : it);
  await t.answer(t.server.index[0], index([], { items: recreated }));
  await t.settle();
  t.key('Enter');
  eq(t.server.posts[0].data, { action: 'stop', container: 'new456' }, 'the current container id');
});

test('confirm: the second line is its own string, so a "?" in a name or a translation does not split it', async () => {
  const odd = Object.assign({}, VM_RUNNING, { id: 'vm:what?', title: 'what? (test)' });
  const t = boot({ cache: { items: [odd], favorites: [] } });
  t.w.omnisearch.open();
  t.type('what'); t.key('ArrowRight'); t.key('Enter');
  eq(t.question(), [T('vmStopConfirm', 'what? (test)'), T('confirmHint')], 'no detail string: how to answer');
  t.key('ArrowRight'); t.key('Enter');
  eq(t.question(), [T('vmForceStopConfirm', 'what? (test)'), T('vmForceStopConfirmDetail')], 'with its detail string');
});

test('status: a search with no results does not replace an error', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  askStop(t); t.key('Enter');
  await t.refuse(t.server.posts[0].d, 500);
  eq(t.status(), T('stopFailed', 'plex'), 'error');
  t.type('zzzz');
  eq(t.status(), T('stopFailed', 'plex'), 'kept');
});

test('status: a refresh does not replace an action that is still running', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] } });
  t.w.omnisearch.open();
  askStop(t); t.key('Enter');
  await t.answer(t.server.index[0], index([], { failed: ['page'] }));
  await t.settle();
  eq(t.status(), T('stopWait', 'plex'), 'the Wait message stays');
});

test('status: the 5 s timer of a done message does not clear a later error', async () => {
  const stopped = item('container:radarr', 'radarr', { state: 'stopped', cid: 'def789', actions: [{ id: 'start', label: 'Start', docker: 'start' }] });
  const t = boot({ cache: { items: ITEMS.concat(stopped), favorites: [] } });
  const queued = new Map(); let next = 1;
  const realSet = t.w.setTimeout, realClear = t.w.clearTimeout;
  t.w.setTimeout = (fn, ms, ...rest) => ms === 5000 ? (queued.set(next, fn), next++) : realSet(fn, ms, ...rest);
  t.w.clearTimeout = id => { queued.delete(id); realClear(id); };
  t.w.omnisearch.open();
  t.type('radarr'); t.key('Enter');
  await t.answer(t.server.posts[0].d, { success: true });
  ok(t.status() === T('startDone', 'radarr') && queued.size === 1, 'done, with its timer queued');
  askStop(t); t.key('Enter');
  await t.refuse(t.server.posts[1].d, 500);
  for (const fn of queued.values()) fn();
  eq(t.status(), T('stopFailed', 'plex'), 'the error stays');
  t.w.setTimeout = realSet; t.w.clearTimeout = realClear;
});

test('status: a done message has its style and clears after 5 s; an error stays', async () => {
  const t = boot({ cache: { items: [VM_STOPPED], favorites: [] } });
  const timers = [], real = t.w.setTimeout;
  t.w.setTimeout = (fn, ms, ...rest) => ms === 5000 ? timers.push(fn) : real(fn, ms, ...rest);
  const bar = () => t.w.document.querySelector('#omni-overlay .omni-status');
  t.w.omnisearch.open();
  t.type('win'); t.key('Enter');
  eq([bar().className, !!bar().querySelector('.fa-spin')], ['omni-status omni-status-busy', true], 'busy: spinner');
  await t.answer(t.server.posts[0].d, { success: true });
  eq([bar().className, !!bar().querySelector('.fa-check'), t.status()], ['omni-status omni-status-done', true, T('vmStartDone', 'Win 11')], 'done: check mark');
  eq(bar().getAttribute('role'), 'status', 'screen readers hear it');
  await t.answer(t.server.index[0], index([], { items: [VM_STOPPED] }));
  await t.answer(t.server.index[1], index([], { items: [VM_STOPPED] }));
  await t.settle();
  eq(t.status(), T('vmStartDone', 'Win 11'), 'the refresh does not clear it');
  eq(timers.length, 1, 'one 5 s timer');
  timers.shift()();
  eq([t.status(), bar().className], ['', 'omni-status'], 'cleared after 5 s');
  t.key('Enter');
  await t.answer(t.server.posts[1].d, { success: false, error: 'Requested operation is not valid' });
  eq([bar().className, !!bar().querySelector('.fa-times-circle')], ['omni-status omni-status-error', true], 'error: its own style');
  eq(timers.length, 0, 'an error has no timer');
  t.w.setTimeout = real;
});

test('VM actions: a failed request says so, closes the console window and refreshes', async () => {
  const t = boot({ cache: { items: [VM_STOPPED], favorites: [] } });
  const warn = console.warn; let warned; console.warn = (...a) => { warned = a; };
  t.w.omnisearch.open();
  t.type('win'); t.key('ArrowRight'); t.key('Enter');
  await t.refuse(t.server.posts[0].d, 504);
  console.warn = warn;
  eq(t.status(), T('vmStartFailed', 'Win 11'), 'message');
  ok(t.w.popup.closed, 'empty window closed');
  ok(warned && warned.includes(504), 'status logged: ' + JSON.stringify(warned));
  await t.answer(t.server.index[0], index([], { items: [VM_STOPPED] }));
  ok(t.server.index.length === 2, 'a new refresh follows, as the command can have run');
});

test('VM actions: a second Enter while the command runs sends nothing', async () => {
  const t = boot({ cache: { items: [VM_STOPPED], favorites: [] } });
  t.w.omnisearch.open();
  t.type('win'); t.key('ArrowRight'); t.key('Enter');
  t.key('Enter');
  ok(t.server.posts.length === 1 && t.w.opened.length === 1, 'one request, one window');
  await t.answer(t.server.posts[0].d, { success: true, vmrcurl: '/x' });
  await t.answer(t.server.index[0], index([], { items: [VM_STOPPED] }));
  await t.answer(t.server.index[1], index([], { items: [VM_STOPPED] }));
  await t.settle();
  t.key('Enter');
  ok(t.server.posts.length === 2, 'possible again once the list is refreshed');
});

test('VM actions: a refresh that throws still frees the item for the next command', async () => {
  const t = boot({ cache: { items: [VM_STOPPED], favorites: [] } });
  const warn = console.warn; console.warn = () => {};
  t.w.omnisearch.open();
  t.type('win'); t.key('ArrowRight'); t.key('Enter');
  await t.answer(t.server.posts[0].d, { success: true, vmrcurl: '/x' });
  await t.answer(t.server.index[0], index([], { items: [VM_STOPPED] }));
  await t.answer(t.server.index[1], null);
  await t.settle();
  console.warn = warn;
  t.w.omnisearch.open(); t.type('win'); t.key('ArrowRight'); t.key('Enter');
  ok(t.server.posts.length === 2, 'the next command is sent');
});

test('VM actions: libvirt error is shown', async () => {
  const t = boot({ cache: { items: [VM_STOPPED], favorites: [] } });
  t.w.omnisearch.open();
  t.type('win'); t.key('Enter');
  await t.answer(t.server.posts[0].d, { error: 'Requested operation is not valid: PCI device in use' });
  eq(t.status(), T('commandMessage', 'Win 11', 'Requested operation is not valid: PCI device in use'), 'message');
});

test('VM actions: start with console opens the window at once, then points it to the console', async () => {
  const t = boot({ cache: { items: [VM_STOPPED], favorites: [] } });
  t.w.omnisearch.open();
  t.type('win'); t.key('ArrowRight'); t.key('Enter');
  eq(t.w.opened, [''], 'window opened during the key press');
  eq(t.server.posts[0].data.action, 'domain-start-console', 'request');
  await t.answer(t.server.posts[0].d, { success: true, vmrcurl: '/plugins/dynamix.vm.manager/vnc.html?x' });
  eq(t.w.popup.location.href, '/plugins/dynamix.vm.manager/vnc.html?x', 'console loaded');
  eq(t.status(), T('vmStartDone', 'Win 11'), 'status uses the start strings');
  await t.answer(t.server.index[0], index([], { items: [VM_STOPPED] }));
  await t.answer(t.server.index[1], index([], { items: [VM_STOPPED] }));
  await t.settle();
  t.w.omnisearch.open(); t.type('win'); t.key('ArrowRight'); t.key('Enter');
  await t.answer(t.server.posts[1].d, { success: true, vmrcurl: 'javascript:alert(1)' });
  ok(t.w.popup.closed, 'a reply that is not a console link closes the window');
});

test('VM actions: a failed start with console closes the empty window; a blocked one is reported', async () => {
  let t = boot({ cache: { items: [VM_STOPPED], favorites: [] } });
  t.w.omnisearch.open();
  t.type('win'); t.key('ArrowRight'); t.key('Enter');
  await t.answer(t.server.posts[0].d, { error: 'no' });
  ok(t.w.popup.closed, 'window closed');
  t = boot({ cache: { items: [VM_STOPPED], favorites: [] } });
  t.w.popupBlocked = true;
  t.w.omnisearch.open();
  t.type('win'); t.key('ArrowRight'); t.key('Enter');
  await t.answer(t.server.posts[0].d, { success: true, vmrcurl: '/x' });
  ok(/blocked the console window/.test(t.status()), 'message: ' + t.status());
});

test('confirm: the pointer crossing another row keeps the question and the selection', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['container:plex', 'page:SMB'] } });
  t.w.omnisearch.open();
  t.key('ArrowRight'); t.key('ArrowRight'); t.key('Enter');
  eq((t.question() || [])[0], T('stopConfirm', 'plex'), 'asked');
  const other = [...t.w.document.querySelectorAll('#omni-overlay .omni-item')].find(li => !li.classList.contains('omni-asking'));
  other.dispatchEvent(new t.w.MouseEvent('mousemove', { bubbles: true }));
  eq([t.selected(), (t.question() || [])[0]], [T('stopConfirm', 'plex'), T('stopConfirm', 'plex')], 'the pointer does not move the selection; the question stays');
  t.key('Enter');
  eq(t.server.posts.length === 1 && t.server.posts[0].data, { action: 'stop', container: 'abc123' }, 'Enter answers it');
});

test('VM actions: Console opens a new tab; stop and force stop ask first', async () => {
  const t = boot({ cache: { items: [VM_RUNNING], favorites: [] } });
  const asked = [];
  t.w.omnisearch.open();
  t.type('win'); t.key('Enter');
  eq(t.w.opened, ['/vnc.html'], 'console');
  t.w.omnisearch.open(); t.type('win'); t.key('ArrowRight'); t.key('Enter');
  asked.push(t.question());
  t.key('ArrowRight');
  ok(!t.question(), 'moving to another action cancels at once');
  t.key('Enter');
  asked.push(t.question());
  ok(t.server.posts.length === 0, 'nothing sent without confirmation');
  eq(asked, [[T('vmStopConfirm', 'Win 11'), T('confirmHint')], [T('vmForceStopConfirm', 'Win 11'), T('vmForceStopConfirmDetail')]],
     'questions: the first sentence, then the rest or how to answer');
  eq([t.q('#omni-overlay .omni-ask-yes').textContent, t.q('#omni-overlay .omni-ask-cancel').getAttribute('aria-label')],
     ['Force stop Enter', 'Cancel'], 'buttons: the action with its key, and the cancel ×');
  t.q('#omni-overlay .omni-ask-yes').dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true }));
  eq(t.server.posts.length === 1 && t.server.posts[0].data.action, 'domain-destroy', 'a click on the button runs it');
});

const loaded = t => t.w.document.readyState === 'complete' ? t.settle() : new Promise(r => t.w.addEventListener('load', () => t.settle().then(r)));
test('compose links open the editor of Compose Manager Plus, once', async () => {
  const calls = [];
  const t = boot({ hash: '#omni-compose&folder=oauth2-proxy&name=OAuth+%26+proxy&file=env', globals: { openEditorModalByProject: (...a) => calls.push(a) } });
  await loaded(t);
  eq(calls, [['oauth2-proxy', 'OAuth & proxy', 'env']], 'folder, display name and tab');
  eq(t.w.location.hash, '', 'the hash is removed, so a reload does not open it again');
  const url = '/Dashboard#omni-compose&folder=b&name=B+%26+b&file=compose';
  const ct = item('container:b', 'b', { url: '', actions: [{ id: 'editCompose', label: 'Edit YAML', url }] });
  for (const n of [2, 3]) {
    t.w.omnisearch.open();
    await t.answer(t.server.index.pop(), index([], { items: [ct] }));
    t.type('b'); t.key('Enter');
    await new Promise(r => t.w.setTimeout(r, 20));
    eq([calls.length, calls[n - 1]], [n, ['b', 'B & b', 'compose']], 'the action picked on the Compose page itself');
  }
});

test('a compose link that was not picked in the search box does nothing', async () => {
  const calls = [];
  const globals = { openEditorModalByProject: (...a) => calls.push(a) };
  const foreign = '#omni-compose&folder=evil&name=evil&file=env';
  for (const picked of ['', '#omni-compose&folder=a&name=a&file=env']) {
    const t = boot({ hash: foreign, picked, globals });
    await loaded(t);
    ok(!t.q('#omni-overlay'), 'no message');
  }
  await loaded(boot({ hash: foreign, pickedAgo: 60000, globals }));
  eq(calls, [], 'picked too long ago');
  const t = boot({ globals });
  await loaded(t);
  t.w.location.hash = foreign;
  await new Promise(r => t.w.setTimeout(r, 20));
  const bare = boot({ hash: '#omni-compose&file=env', globals });
  await loaded(bare);
  ok(!bare.q('#omni-overlay'), 'no folder: no message');
  eq(calls, [], 'the editor stays closed');
});

test('compose links open the editor of the original Compose Manager', async () => {
  const calls = [];
  const globals = { editComposeFile: id => calls.push(['yml', id]), editEnv: id => calls.push(['env', id]) };
  const body = '<span class="ca_nameEdit" id="namea" data-scriptname="a"></span><span class="ca_nameEdit" id="nameb-c" data-scriptname="b.c"></span>';
  for (const file of ['compose', 'env']) await loaded(boot({ hash: `#omni-compose&folder=b.c&name=x&file=${file}`, globals, body }));
  eq(calls, [['yml', 'nameb-c'], ['env', 'nameb-c']], 'the row of the stack');
});

test('a compose link waits for the ready handlers of Compose Manager, which can run after load', async () => {
  const calls = [];
  const t = boot({ hash: '#omni-compose&folder=a&name=a&file=compose', body: '<span class="ca_nameEdit" id="namea" data-scriptname="a"></span>' });
  t.$(() => { t.w.editComposeFile = id => calls.push(id); });
  await loaded(t); await t.settle();
  eq(calls, ['namea'], 'the editor opens');
});

test('a compose link without an editor says so', async () => {
  const t = boot({ hash: '#omni-compose&folder=a&name=a&file=env' });
  await loaded(t);
  ok(t.status().includes('did not open the file for a'), 'message: ' + t.status());
  const calls = [];
  const gone = boot({ hash: '#omni-compose&folder=gone&name=Gone&file=compose', globals: { editComposeFile: id => calls.push(id) },
    body: '<span class="ca_nameEdit" id="namea" data-scriptname="a"></span>' });
  await loaded(gone);
  ok(gone.status().includes('did not open the file for Gone'), 'original Compose Manager without a row for the stack: ' + gone.status());
  eq([calls, gone.w.location.hash], [[], ''], 'nothing opens and the hash is removed');
  const other = boot({ hash: '#other' });
  await loaded(other);
  eq(other.w.location.hash, '#other', 'other hashes are left alone');
});

test('recent: records opened items, leaves out favorites, Clear empties it', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['page:SMB'] } });
  t.w.omnisearch.open();
  t.type('plex'); t.key('Enter');
  eq(t.w.opened, ['http://p'], 'WebUI opened');
  eq(JSON.parse(t.w.localStorage.getItem('omnisearch.recent')), ['container:plex'], 'recorded');
  t.w.omnisearch.open();
  eq(t.titles(), ['SMB', 'plex'], 'favorites, then recent');
  t.w.document.querySelector('#omni-overlay .omni-clear').dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true }));
  eq(t.titles(), ['SMB'], 'cleared');
});

test('the selected row shows its actions in place of the subtitle, with the subtitle as a tooltip', async () => {
  const t = boot({ cache: { items: [item('container:a', 'a', { subtitle: 'img-a', actions: CT_ACTIONS }), item('container:b', 'b', { subtitle: 'img-b', actions: CT_ACTIONS })], favorites: [] } });
  t.w.omnisearch.open();
  t.type('a');
  const row = t.w.document.querySelector('#omni-overlay .omni-item.omni-selected');
  ok(row.querySelector('.omni-actions') && !row.querySelector('.omni-sub') && row.getAttribute('title') === 'img-a', 'selected row');
});

test('the pointer selects a row, which shows its actions', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: ['page:SMB'] }, recent: ['container:plex'] });
  t.w.omnisearch.open();
  eq(t.titles(), ['SMB', 'plex'], 'favorite, then recent');
  const rows = () => t.w.document.querySelectorAll('#omni-overlay .omni-item');
  rows()[1].dispatchEvent(new t.w.MouseEvent('mousemove', { bubbles: true }));
  eq(t.selected(), 'plex', 'selected');
  const logs = [...rows()[1].querySelectorAll('.omni-action')].find(b => b.textContent === 'Logs');
  logs.dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true }));
  eq(t.w.terminals, [['docker', 'plex', '.log']], 'the clicked action runs');
});

test('moving the selection draws only the rows that change, and keeps their icons', async () => {
  const items = ['row a', 'row b', 'row c', 'row d'].map(n => item('container:' + n, n, { state: 'running', cid: n, icon: '/x.png', actions: CT_ACTIONS }));
  const t = boot({ cache: { items, favorites: [] } });
  t.w.omnisearch.open();
  t.type('row');
  const rows = () => [...t.w.document.querySelectorAll('#omni-overlay .omni-item')];
  const before = rows(), icons = before.map(r => r.querySelector('.omni-icon')), titles = t.titles();
  eq([before.length, icons.every(Boolean)], [4, true], 'four rows with icons');
  let scrolls = 0;
  t.w.Element.prototype.scrollIntoView = () => { scrolls++; };
  before[2].dispatchEvent(new t.w.MouseEvent('mousemove', { bubbles: true }));
  eq(scrolls, 0, 'the pointer does not scroll');
  eq(rows().map((r, i) => r === before[i]), before.map((r, i) => i !== 0 && i !== 2), 'pointer: only the old and the new row');
  t.key('ArrowDown');
  eq(rows().map(r => r.classList.contains('omni-selected')), before.map((r, i) => i === 3), 'key: one selected row');
  ok(rows()[1] === before[1], 'key: the other rows stay');
  eq(scrolls, 1, 'a key scrolls to the active action');
  eq([rows().every((r, i) => r.querySelector('.omni-icon') === icons[i]), t.titles()], [true, titles], 'icons and order stay');
});

test('moving the selection keeps the rows of a stack nested, and only in search results', async () => {
  const items = ['row a', 'row b', 'row c'].map(n => item('container:' + n, n, { subtitle: 'Compose › media', stack: 'media', stackName: 'media', actions: CT_ACTIONS.slice(0, 1) }));
  const t = boot({ cache: { items, favorites: items.map(it => it.id) } });
  const rows = () => [...t.w.document.querySelectorAll('#omni-overlay .omni-item')].map(r => [r.classList.contains('omni-nested'), Boolean(r.querySelector('.omni-sub'))]);
  t.w.omnisearch.open();
  t.key('ArrowDown');
  eq(rows(), items.map(() => [false, true]), 'empty box: not nested, with subtitle');
  t.type('row');
  t.key('ArrowDown');
  eq(rows(), items.map(() => [true, false]), 'results: nested, without the subtitle of the heading');
});

test('arrow keys: up and left go back, and stop at the ends', async () => {
  const items = ['row a', 'row b'].map(n => item('container:' + n, n, { state: 'running', cid: n, actions: CT_ACTIONS }));
  const t = boot({ cache: { items, favorites: [] } });
  const active = () => [...t.w.document.querySelectorAll('#omni-overlay .omni-action')].findIndex(b => b.classList.contains('omni-active'));
  const press = (key, n = 1) => { while (n--) t.key(key); return [t.selected(), active()]; };
  t.w.omnisearch.open();
  t.type('row');
  const last = CT_ACTIONS.length - 1;
  eq([press('ArrowDown'), press('ArrowDown'), press('ArrowUp'), press('ArrowUp')], [['row b', 0], ['row b', 0], ['row a', 0], ['row a', 0]], 'down and up');
  eq([press('ArrowRight', last), press('ArrowRight'), press('ArrowLeft'), press('ArrowLeft', last + 1)], [['row a', last], ['row a', last], ['row a', last - 1], ['row a', 0]], 'right and left');
});

test('the page behind is blurred only if the setting is on', async () => {
  const blurred = blur => { const t = boot({ cfg: { blur } }); t.w.omnisearch.open(); return t.q('#omni-overlay').classList.contains('omni-blur'); };
  eq([blurred(true), blurred(false)], [true, false], 'class');
});

test('recent: a hidden list records nothing', async () => {
  const t = boot({ cache: { items: ITEMS, favorites: [] }, cfg: { recent: false } });
  t.w.omnisearch.open();
  t.type('plex'); t.key('Enter');
  ok(t.w.localStorage.getItem('omnisearch.recent') === null, 'nothing stored');
});

test('ArrowRight on a row without actions keeps a valid action', async () => {
  const t = boot({ cache: { items: ITEMS.filter(i => i.id !== 'container:plex'), favorites: ['container:plex'] } });
  t.w.omnisearch.open();
  t.key('ArrowRight');
  await t.answer(t.server.index[0], index(['container:plex']));
  t.key('Enter');
  eq(t.w.opened, ['http://p'], 'Enter runs the first action once the item is back');
});

test('a hostile name or description is shown as text, not markup', async () => {
  const evil = '<img src=x onerror="window.pwned=1">';
  const t = boot({ cache: { items: [item('vm:' + evil, evil, { subtitle: evil })], favorites: [] } });
  t.w.omnisearch.open();
  t.type('img');
  eq(t.titles(), [evil], 'title as text');
  ok(!t.w.document.querySelector('#omni-overlay .omni-text img') && !t.w.pwned, 'no element created');
});

test('links that are not http(s) or a path on this server are refused', async () => {
  const urls = ['javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,<script>1</script>', '//evil.example/x', '/\\evil.example'];
  const t = boot({ cache: { items: urls.map((url, i) => item('container:c' + i, 'c' + i, { actions: [{ id: 'webui', label: 'Open WebUI', url, newTab: true }] })), favorites: [] } });
  const warn = console.warn; console.warn = () => {};
  t.w.omnisearch.open();
  urls.forEach((u, i) => { t.type('c' + i); t.key('Enter'); });
  console.warn = warn;
  eq(t.w.opened, [], 'nothing opened');
});

test('icons: only images and plain icon classes', async () => {
  const icons = ['javascript:alert(1)', 'fa-x" onmouseover="x', 'fa-a fa-spin evil', 'data:image/svg+xml,<svg onload=alert(1)>', 'fa-windows', '/plugins/x.png'];
  const t = boot({ cache: { items: icons.map((icon, i) => item('vm:v' + i, 'v' + i, { icon })), favorites: [] } });
  t.w.omnisearch.open();
  t.type('v');
  const shown = [...t.w.document.querySelectorAll('#omni-overlay .omni-icon')].map(e => e.innerHTML);
  eq(shown, ['', '', '', '', '<i class="omni-glyph fa fa-windows"></i>', '<img alt="" src="/plugins/x.png">'], 'icons');
});

test('only the Docker terminal can be opened', async () => {
  const t = boot({ cache: { items: [item('container:x', 'x', { actions: [{ id: 'logs', label: 'Logs', terminal: ['ttyd', 'x', '/'] }] })], favorites: [] } });
  t.w.omnisearch.open();
  t.type('x'); t.key('Enter');
  eq(t.w.terminals, [], 'refused');
});

test('translated strings are used, with placeholders filled', async () => {
  const strings = Object.assign({}, STRINGS, { noResults: 'Keine Ergebnisse.', stopConfirm: 'Container %1 stoppen?', favorites: 'Favoriten' });
  const t = boot({ cache: { items: ITEMS, favorites: ['page:SMB'] }, cfg: { strings } });
  t.w.omnisearch.open();
  eq(t.w.document.querySelector('#omni-overlay .omni-section span').textContent, 'Favoriten', 'heading');
  t.type('zzzz');
  eq(t.status(), 'Keine Ergebnisse.', 'status');
  t.type('plex'); t.key('ArrowRight'); t.key('ArrowRight'); t.key('Enter');
  eq((t.question() || [])[0], 'Container plex stoppen?', 'confirm with placeholder');
});

test('a translated page title is also found by its English name', async () => {
  const t = boot({ cache: { items: [item('page:Shares', 'Freigaben', { en: 'Shares' })], favorites: [] } });
  t.w.omnisearch.open();
  t.type('shares');
  eq(t.titles(), ['Freigaben'], 'found');
});

test('no id or class that Unraid gives its own elements: the Plugins page row of this plugin has id "omnisearch"', async () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'omnisearch.css'), 'utf8');
  const js = fs.readFileSync(OMNI, 'utf8');
  eq([...css.matchAll(/#omnisearch(?![-\w])/g)].length, 0, 'the stylesheet does not select #omnisearch');
  eq([...js.matchAll(/id=["']omnisearch["']/g)].length, 0, 'the script makes no element with id "omnisearch"');
});

test('mobile search button: opens the search box and is not one of the Unraid arrows', async () => {
  const t = boot({ cfg: { touchButton: true }, body: '<a class="move_to_end" style="right: 12px; bottom: 30px"></a><a class="back_to_top" style="right: 40px"></a>' });
  await t.settle();
  const btn = t.q('.back_to_top + .omnisearch-touch');
  ok(btn, 'after the arrows');
  eq(btn.className, 'omnisearch-touch', 'no Unraid arrow class');
  eq(btn.style.bottom, '30px', 'same height as the arrows');
  const click = new t.w.MouseEvent('click', { bubbles: true, cancelable: true });
  btn.dispatchEvent(click);
  ok(click.defaultPrevented, 'the page does not jump to the top');
  ok(t.w.document.activeElement === t.q('#omni-overlay .omni-input'), 'the search input has the focus');
});

test('mobile search button: takes the slot of an arrow that does not show', async () => {
  const t = boot({ cfg: { touchButton: true }, body: '<a class="move_to_end" style="right: 12px; display: none"></a><a class="back_to_top" style="right: 40px; display: none"></a>' });
  await t.settle();
  const right = () => t.q('.omnisearch-touch').style.right, show = async (sel, on) => { t.q(sel).style.display = on ? 'inline' : 'none'; await t.settle(); };
  eq(right(), '12px', 'no arrows');
  await show('.move_to_end', true); eq(right(), '40px', 'down arrow only');
  await show('.back_to_top', true); eq(right(), '68px', 'both arrows');
  await show('.back_to_top', false); eq(right(), '40px', 'back at the top');
});

test('confirm: only the text about keys is marked as a key hint', async () => {
  for (const [it, action, keys] of [[ITEMS[0], 2, true], [VM_RUNNING, 2, false]]) {
    const t = boot({ cache: { items: [it], favorites: [], unavailable: [] } });
    t.w.omnisearch.open(); t.type(it.title);
    t.w.document.querySelectorAll('#omni-overlay .omni-action')[action].dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    eq(Boolean(t.q('#omni-overlay .omni-asking .omni-sub-keys')), keys, it.title);
  }
});

test('touch: a tap on a row selects it, and only the action buttons run', async () => {
  const second = item('container:plexpy', 'plexpy', { state: 'running', cid: 'def456', url: 'http://q', actions: [Object.assign({}, CT_ACTIONS[0], { url: 'http://q' }), ...CT_ACTIONS.slice(1)] });
  const t = boot({ cache: { items: [ITEMS[0], second, item('container:plexweb', 'plexweb', { actions: [{ id: 'webui', label: 'Open WebUI', url: 'http://r', newTab: true }] })], favorites: [], unavailable: [] } });
  t.w.omnisearch.open(); t.type('plex');
  const input = (i, type, t2 = t) => {
    const t = t2;
    const el = t.w.document.querySelectorAll('#omni-overlay .omni-item')[i];
    el.dispatchEvent(Object.assign(new t.w.Event('pointerdown', { bubbles: true }), { pointerType: type }));
    for (const name of ['mousemove', 'mousedown']) t.w.document.querySelectorAll('#omni-overlay .omni-item')[i].dispatchEvent(new t.w.MouseEvent(name, { bubbles: true, cancelable: true }));
  };
  const at = title => t.titles().indexOf(title);
  input(at('plexpy'), 'touch');
  eq([t.selected(), t.w.opened], ['plexpy', []], 'first tap selects only');
  eq(t.w.document.querySelectorAll('#omni-overlay .omni-action').length, 3, 'its actions show');
  input(at('plexpy'), 'touch');
  eq(t.w.opened, [], 'a second tap on the row runs nothing');
  const button = t.q('#omni-overlay .omni-action');
  button.dispatchEvent(new t.w.Event('touchstart', { bubbles: true }));
  button.dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  eq(t.w.opened, ['http://q'], 'a tap on the action runs it');
  t.w.omnisearch.open(); t.type('plex'); input(0, 'touch');
  eq(t.w.opened, ['http://q'], 'the top row, selected from the start, runs nothing');
  t.w.omnisearch.open(); t.type('plex'); input(at('plexweb'), 'touch');
  eq(t.w.opened, ['http://q', 'http://r'], 'a row with one action opens with one tap');
  const m = boot({ cache: { items: [ITEMS[0], second], favorites: [], unavailable: [] } });
  m.w.omnisearch.open(); m.type('plex'); input(m.titles().indexOf('plexpy'), 'mouse', m);
  eq(m.w.opened, ['http://q'], 'a mouse click still runs at once');
});

test('touch: a pointer event that says "mouse" after a tap does not make it a click', async () => {
  const t = boot({ cache: { items: [ITEMS[0], VM_RUNNING], favorites: [], unavailable: [] } });
  t.w.omnisearch.open(); t.type('plex');
  const el = t.q('#omni-overlay .omni-item');
  el.dispatchEvent(new t.w.Event('touchstart', { bubbles: true }));
  el.dispatchEvent(Object.assign(new t.w.Event('pointerdown', { bubbles: true }), { pointerType: 'mouse' }));
  for (const name of ['mousemove', 'mousedown']) el.dispatchEvent(new t.w.MouseEvent(name, { bubbles: true, cancelable: true }));
  eq(t.w.opened, [], 'nothing ran');
});

test('on-screen keyboard: the box follows the visible part of the screen', async () => {
  const t = boot();
  const view = t.w.visualViewport = Object.assign(new t.w.EventTarget(), { offsetTop: 0, height: 664 });
  t.w.omnisearch.open();
  const css = () => ['top', 'height'].map(k => t.q('#omni-overlay').style.getPropertyValue('--omni-view-' + k));
  eq(css(), ['0px', '664px'], 'open');
  Object.assign(view, { offsetTop: 40, height: 330 }); view.dispatchEvent(new t.w.Event('resize'));
  eq(css(), ['40px', '330px'], 'keyboard shows');
});

test('touch: a tap on another row drops the question', async () => {
  const t = boot({ cache: { items: [ITEMS[0], VM_RUNNING], favorites: ['container:plex', 'vm:Win 11'], unavailable: [] } });
  t.w.omnisearch.open();
  eq(t.titles(), ['plex', 'Win 11'], 'the two favorites show');
  const press = el => { el.dispatchEvent(Object.assign(new t.w.Event('pointerdown', { bubbles: true }), { pointerType: 'touch' })); el.dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true, cancelable: true })); };
  press(t.w.document.querySelectorAll('#omni-overlay .omni-action')[2]);
  ok(t.question(), 'question shows');
  press(t.w.document.querySelector('#omni-overlay .omni-item:not(.omni-asking)'));
  eq([t.question(), t.server.posts.length], [null, 0], 'question gone, nothing ran');
});

test('mobile search button: off, and without the Unraid arrows', async () => {
  const off = boot({ cfg: { touchButton: false } }), alone = boot({ cfg: { touchButton: true } });
  await off.settle(); await alone.settle();
  eq([Boolean(off.q('.omnisearch-touch')), Boolean(alone.q('.omnisearch-touch'))], [false, true], 'off, alone');
});

const unraidSearch = async replaceSearch => {
  const t = boot({ cfg: { replaceSearch }, body: '<div class="nav-item gui_search util"><a href="#">Search</a></div>' });
  t.unraid = 0;
  t.w.gui_search = () => t.unraid++;
  // Unraid's own code, registered before Omnisearch's ready handler runs.
  t.$('.nav-item.gui_search').hover(() => t.w.gui_search(), () => {});
  t.w.addEventListener('keydown', e => { if (e.ctrlKey && e.keyCode === 75) t.w.gui_search(); });
  await t.settle();
  t.isOpen = () => Boolean(t.q('#omni-overlay')) && t.q('#omni-overlay').style.display !== 'none';
  t.press = (extra = {}) => t.w.document.body.dispatchEvent(new t.w.KeyboardEvent('keydown', Object.assign({ key: 'k', code: 'KeyK', keyCode: 75, ctrlKey: true, bubbles: true, cancelable: true }, extra)));
  return t;
};

test('Unraid search: replaced', async () => {
  const t = await unraidSearch(true);
  t.$('.nav-item.gui_search').trigger('mouseenter');
  eq([t.isOpen(), t.unraid], [false, 0], 'the pointer over the icon opens nothing');
  t.w.gui_search();
  eq([t.isOpen(), t.unraid], [true, 0], 'the icon opens Omnisearch');
  t.w.omnisearch.close();
  t.press(); ok(t.isOpen(), 'Ctrl+K opens');
  t.press(); ok(!t.isOpen(), 'Ctrl+K again closes');
  t.press({ shiftKey: true, ctrlKey: false }); ok(!t.isOpen(), 'not with other keys');
  eq(t.unraid, 0, 'the Unraid search never opened');
});

test('Unraid search: not replaced', async () => {
  const t = await unraidSearch(false);
  t.press(); t.w.gui_search(); t.$('.nav-item.gui_search').trigger('mouseenter');
  eq([t.isOpen(), t.unraid], [false, 3], 'Unraid keeps its icon, shortcut and hover');
});

const setting = (title, extra = {}) => item('setting:Docker:' + title, title, Object.assign({ page: 'page:Docker', subtitle: 'Docker', url: '/Settings/Docker#omnisearch=' + encodeURIComponent(title) }, extra));
const search = (items, query) => { const t = boot({ cache: { items, favorites: [] } }); t.w.omnisearch.open(); t.type(query); return t.titles(); };

test('settings: below the other results, with a limit', async () => {
  const many = [...Array(8)].map((x, i) => setting('Docker option ' + i));
  eq(search([...many, item('page:Docker', 'Docker')], 'docker').slice(0, 2), ['Docker', 'Docker option 0'], 'the page is first');
  const pages = [...Array(9)].map((x, i) => item('page:p' + i, 'Docker page ' + i));
  const found = search([...many, ...pages], 'docker');
  eq([found.length, found.filter(n => n.includes('option')).length], [12, 3], 'nine pages, then settings');
  const loose = [...Array(9)].map((x, i) => item('page:p' + i, 'dxoxcxkxexr ' + i));
  eq(search([...many, ...loose], 'docker').filter(n => n.includes('option')).length, 5, 'never more than five while others fill the list');
  eq(search(many, 'docker').length, 8, 'no limit when there is room');
  eq(search([setting('Docker PID Limit'), item('page:Mine', 'My Docker')], 'docker'), ['My Docker', 'Docker PID Limit'], 'below a page, even if the setting matches better');
});

test('settings: grouped by page', async () => {
  const wg = (title, page = 'WG0', subtitle = 'VPN Manager › Tunnel wg0') => item(`setting:${page}:${title}`, title, { subtitle, page: 'page:' + page });
  const items = [wg('Peer address'), wg('IP address', 'Eth0', 'Interface eth0'), wg('Local tunnel address'), item('page:Address', 'Address book')];
  const t = boot({ cache: { items, favorites: [] } });
  const lines = () => [...t.w.document.querySelectorAll('#omni-overlay .omni-results > li')].map(li =>
    li.classList.contains('omni-section') ? '# ' + li.textContent : (li.classList.contains('omni-nested') ? '- ' : '') + li.querySelector('.omni-title').textContent);
  t.w.omnisearch.open();
  t.type('address');
  eq(lines(), ['Address book', '# Interface eth0', '- IP address', '# VPN Manager › Tunnel wg0', '- Peer address', '- Local tunnel address'], 'one heading for each page');
  t.type('vpn address');
  eq([lines()[0], t.selected()], ['# VPN Manager › Tunnel wg0', 'Peer address'], 'the page name matches too; Enter opens a setting, not the heading');
  t.key('ArrowDown');
  eq(t.selected(), 'Local tunnel address', 'the arrows follow the order on the screen');
  const d = boot({ cache: { items: [setting('Docker PID Limit'), item('container:d', 'docker-proxy'), item('page:Docker', 'Docker')], favorites: [] } });
  d.w.omnisearch.open(); d.type('docker');
  eq(d.titles(), ['docker-proxy', 'Docker', 'Docker PID Limit'], 'below the row of the page');
  ok(!d.q('.omni-parent-head') && !d.q('.omni-nested .omni-sub'), 'no heading and no second page name');
});

test('settings: every word must match, in any order', async () => {
  const items = [setting('Docker PID Limit'), setting('Stop Timeout'), setting('Theme', { subtitle: 'Display', keywords: 'dark light' }), setting('Sprache', { en: 'Language', subtitle: 'Anzeige' })];
  eq(search(items, 'limit pid'), ['Docker PID Limit'], 'words in a different order');
  eq(search(items, 'docker timeout'), ['Stop Timeout'], 'one word from the page name');
  eq(search(items, 'docker'), ['Docker PID Limit'], 'the page name alone does not match');
  eq(search(items, 'dpl'), [], 'no loose match');
  eq([search(items, 'dark'), search(items, 'language')], [['Theme'], ['Sprache']], 'keywords and the English name');
});

test('stacks: containers of a stack are together below its name', async () => {
  const ct = (name, stack, extra = {}) => item('container:' + name, name, Object.assign({ subtitle: 'image/' + name }, stack ? { stack, stackName: stack } : {}, extra));
  const items = [ct('web-server'), ct('shop-web', 'shop'), ct('blog-web', 'blog'), ct('shop-db', 'shop'), ct('cron', 'jobs', { stackName: 'My Jobs' }), item('page:Shop', 'Shop')];
  const t = boot({ cache: { items, favorites: ['container:shop-db'] } });
  const list = () => [...t.w.document.querySelectorAll('#omni-overlay .omni-section, #omni-overlay .omni-title')].map(e => e.textContent);
  t.w.omnisearch.open();
  eq([list().some(x => x.includes('Compose')), t.q('.omni-nested')], [false, null], 'the favorites have no groups');
  t.type('web');
  eq(list(), ['web-server', 'Compose › shop', 'shop-web', 'Compose › blog', 'blog-web'], 'a heading for each stack, none for other containers');
  eq([t.w.document.querySelectorAll('.omni-nested').length, t.w.document.querySelectorAll('.omni-nested .omni-sub').length], [2, 2], 'they keep the image name');
  t.type('shop');
  eq(list(), ['Compose › shop', 'shop-db', 'shop-web', 'Shop'], 'a page with the name of the stack stays separate');
  t.type('my jobs');
  eq(list(), ['Compose › My Jobs', 'cron'], 'found by the name of the stack');
  t.type('jobs cron');
  eq(list(), ['Compose › My Jobs', 'cron'], 'words from both names');
  t.type('compose jobs');
  eq(list(), ['Compose › My Jobs', 'cron'], 'words from the heading');
  t.type('compose');
  eq(list(), [], '"compose" alone does not find every container of a stack');
  t.type('jobs web');
  eq(list(), [], 'not if a word is in neither');
  t.type('server web');
  eq(list(), [], 'the order of the words is free only for a container of a stack');
  t.type('shop'); t.key('ArrowDown');
  eq(t.selected(), 'shop-web', 'the arrow keys follow the list');
});

test('stacks: a better match in a stack brings the others to it', async () => {
  const ct = (name, stack) => item('container:' + name, name, stack ? { stack, stackName: stack } : {});
  const t = boot({ cache: { items: [ct('db', 'x'), ct('db-two'), ct('x-old-db', 'x')], favorites: [] } });
  t.w.omnisearch.open(); t.type('db');
  eq(t.titles(), ['db', 'x-old-db', 'db-two'], 'one group, at the place of its best match');
});

test('stacks: two stacks with the same name are not mixed', async () => {
  const ct = (name, stack) => item('container:' + name, name, { stack, stackName: 'Media' });
  const t = boot({ cache: { items: [ct('a1', 'one'), ct('b1', 'two'), ct('a2', 'one')], favorites: [] } });
  t.w.omnisearch.open(); t.type('media');
  eq([t.titles(), t.w.document.querySelectorAll('.omni-parent-head').length], [['a1', 'a2', 'b1'], 2], 'one heading each');
});

test('stacks: a stack with the name of an object property', async () => {
  const ct = name => item('container:' + name, name, { stack: 'constructor', stackName: 'constructor' });
  const t = boot({ cache: { items: [ct('a'), ct('b')], favorites: [] } });
  t.w.omnisearch.open(); t.type('constructor');
  eq(t.titles(), ['a', 'b'], 'it is a group like the others');
});

test('an icon image that does not load: the Docker icon for a container', async () => {
  const items = [item('container:a', 'a one', { icon: '/gone.png' }), item('page:a', 'a two', { icon: '/gone.png' })];
  const t = boot({ cache: { items, favorites: [] } });
  t.w.omnisearch.open(); t.type('a');
  const icons = () => [...t.w.document.querySelectorAll('.omni-icon')].map(e => e.innerHTML);
  eq(icons(), ['<img alt="" src="/gone.png">', '<img alt="" src="/gone.png">'], 'the images first');
  t.w.document.querySelectorAll('.omni-icon img').forEach(img => img.dispatchEvent(new t.w.Event('error')));
  eq(icons(), ['<i class="omni-glyph icon-docker"></i>', '<img alt="" src="/gone.png">'], 'only the container changes');
});

const jumpBoot = (body, options = {}) => {
  const t = boot({ body, ...options });
  t.scrolled = [];
  // jsdom has no layout: an element is visible if no parent has display: none.
  t.w.Element.prototype.getClientRects = function () { for (let e = this; e; e = e.parentElement) if (e.style.display === 'none') return []; return [{}]; };
  t.w.Element.prototype.scrollIntoView = function () { t.scrolled.push(this.textContent); };
  // A clock that only wait() moves: the script's and jQuery's timers do not depend on the speed of the computer.
  let now = 0, timers = [], lastId = 0;
  const at = (fn, ms) => { timers.push({ fn, time: now + (ms || 0), id: ++lastId }); return lastId; };
  t.w.Date.now = () => now;
  t.w.setTimeout = at;
  t.w.clearTimeout = id => { timers = timers.filter(x => x.id !== id); };
  t.w.requestAnimationFrame = fn => at(() => fn(now), 16);
  t.wait = ms => {
    const end = now + ms;
    for (;;) {
      const next = timers.filter(x => x.time <= end).sort((a, b) => a.time - b.time || a.id - b.id)[0];
      if (!next) break;
      timers = timers.filter(x => x !== next); now = next.time; next.fn();
    }
    now = end;
  };
  t.timers = () => timers.length;
  t.jump = async (hash, { own = true } = {}) => {
    if (own) t.w.sessionStorage.setItem('omnisearch.pick', JSON.stringify({ hash, time: t.w.Date.now() }));
    t.w.location.hash = hash;
    t.wait(0); // jsdom sends hashchange from a timer of the window.
  };
  t.marked = () => [...t.w.document.querySelectorAll('.omnisearch-jump')].map(e => e.textContent);
  return t;
};

test('jump: scrolls to the setting and marks it', async () => {
  const t = jumpBoot('<dl><dt>PID Limit extra:</dt><dd>a</dd><dt> PID\n Limit: </dt><dd>b</dd></dl>');
  await t.jump('#omnisearch=PID%20Limit');
  eq(t.marked(), [' PID\n Limit: ', 'b'], 'an exact name goes before a longer one');
  eq([t.scrolled.length, t.w.location.hash], [1, ''], 'scrolled once; the hash is removed');
  await t.jump('#other');
  eq([t.scrolled.length, t.w.location.hash], [1, '#other'], 'a different hash is left alone');
  t.q('.omnisearch-jump').dispatchEvent(new t.w.Event('animationend'));
  eq(t.marked(), ['b'], 'the mark goes when its animation ends');
});

test('jump: a name cut at PHP, and a page without the translation', async () => {
  const t = jumpBoot('<dl><dt>Network on interface br0:</dt><dd>a</dd><dt>Language:</dt><dd>b</dd></dl>');
  await t.jump('#omnisearch=Network%20on%20interface*');
  eq(t.scrolled, ['Network on interface br0:'], 'found by its start');
  await t.jump('#omnisearch=Sprache|Language');
  eq(t.scrolled[1], 'Language:', 'found by the English name');
  await t.jump('#omnisearch=Network');
  t.wait(2400);
  eq([t.scrolled.length, t.q('.omnisearch-notice').textContent], [2, T('jumpMissing', 'Network')], 'a full name does not match a longer one');
});

test('jump: skips a hidden copy, opens a closed tab', async () => {
  const t = jumpBoot(`<button role="tab" id="tab1" aria-selected="true"></button><button role="tab" id="tab2" aria-selected="false"></button>
    <section role="tabpanel" aria-labelledby="tab1"><dl><dt style="display:none">Size:</dt><dt>Size: </dt></dl></section>
    <section role="tabpanel" aria-labelledby="tab2" style="display: none"><dl><dt>Port:</dt></dl></section>`);
  const tab = t.q('#tab2');
  let clicks = 0;
  tab.addEventListener('click', () => { clicks++; tab.setAttribute('aria-selected', 'true'); t.w.document.querySelectorAll('section')[1].style.display = ''; });
  await t.jump('#omnisearch=Size');
  eq([t.scrolled, clicks], [['Size: '], 0], 'the visible copy');
  await t.jump('#omnisearch=Port');
  eq([t.scrolled[1], clicks], ['Port:', 1], 'the tab opens');
});

test('jump: opens a radio button tab, waits for a setting that shows late', async () => {
  const t = jumpBoot('<div class="tab"><input type="radio" name="tabs"><div class="content" style="display:none"><dl><dt>Late:</dt></dl></div></div>');
  await t.jump('#omnisearch=Late');
  eq([t.q('input[type=radio]').checked, t.scrolled.length], [true, 0], 'the tab opens, the setting is not visible yet');
  t.q('.content').style.display = '';
  t.wait(200);
  eq(t.scrolled, ['Late:'], 'found when it shows');
});

// The functions are those of Unraid's WG0.page, without the parts for the keys.
const vpnBoot = ({ block = 'none', protocol = '' } = {}) => {
  // The other tunnel has the same class names, and comes first.
  const t = jumpBoot(`<form name="wg1"><i id="chevron-wg1-1" class="fa fa-chevron-down" onclick="openClose($(document.wg1),this,'div.zone1')"></i>
    <i class="fa fa-key zone1" id="key-wg1" onclick="openClose($(document.wg1),null,'div.key1')"></i></form><i id="block-wg0" class="fa fa-chevron-${block ? 'down' : 'up'}" onclick="blockToggle('wg0')"></i>
    <div id="block-wg0" style="display:${block}"><form name="wg0">
    <i class="fa fa-key zone0 key-off" onclick="openClose($(document.wg0),null,'div.key0')"></i>
    <div class="keys wg0 key0" style="display:none"><dl><dt>Local private key:</dt></dl></div>
    <i id="chevron-wg0-0" class="fa fa-chevron-down" onclick="openClose($(document.wg0),this,'div.zone0')"></i>
    <div class="advanced wg0 zone0" style="display:none"><dl><dt>MTU size:</dt></dl></div>
    <i class="fa fa-key zone1" onclick="openClose($(document.wg0),null,'div.key1')"></i>
    <i id="chevron-wg0-1" class="fa fa-chevron-down" onclick="openClose($(document.wg0),this,'div.zone1')"></i>
    <div class="keys wg0 key1" style="display:none"><dl><dt>Peer private key:</dt></dl></div>
    <div class="advanced wg0 zone1" style="display:none"><div class="ipv4 wg0" style="display:${protocol}"><dl><dt>Peer tunnel address:</dt></dl></div></div>
    </form></div>`);
  t.clicks = [];
  t.w.blockToggle = name => t.$('div#block-' + name).toggle('slow');
  t.w.openClose = (form, icon, zone) => {
    form.find(zone).toggle('slow');
    if (icon) t.$(icon).toggleClass('fa-chevron-down fa-chevron-up');
  };
  // The page runs outside-only scripts, so jsdom does not run onclick attributes.
  t.w.document.querySelectorAll('i[onclick]').forEach(icon => icon.addEventListener('click', () => {
    t.clicks.push(icon.id || 'key');
    const zone = (icon.getAttribute('onclick').match(/'(div\.[a-z0-9]+)'/) || [])[1];
    if (zone) t.w.openClose(t.$(icon.closest('form')), icon.id ? icon : null, zone); else t.w.blockToggle('wg0');
  }));
  t.shown = sel => t.q(sel).style.display !== 'none';
  return t;
};

test('jump: opens collapsed sections with the icons of the page', async () => {
  const t = vpnBoot();
  await t.jump('#omnisearch=Peer%20tunnel%20address');
  eq(t.clicks, [], 'waits for the scripts of the page');
  t.wait(300);
  eq([t.clicks, t.scrolled], [['block-wg0', 'chevron-wg0-1'], []], 'opens the outer section, then the inner one; no scroll while they open');
  t.wait(1100);
  eq([t.scrolled, t.marked()], [['Peer tunnel address:'], ['Peer tunnel address:']], 'scrolls when they are open');
  eq([t.shown('div.zone0'), t.shown('.key1'), t.q('#chevron-wg0-1').className], [false, false, 'fa fa-chevron-up'], 'other sections stay closed; the arrow is correct');
});

test('jump: opens the keys, leaves an open section alone', async () => {
  const t = vpnBoot({ block: '' });
  await t.jump('#omnisearch=Peer%20private%20key');
  t.wait(1400);
  eq([t.clicks, t.scrolled], [['key'], ['Peer private key:']], 'only the key icon of this tunnel');
  await t.jump('#omnisearch=Peer%20private%20key');
  t.wait(400);
  eq([t.clicks.length, t.scrolled.length], [1, 2], 'a second jump does not close them');
  await t.jump('#omnisearch=Local%20private%20key');
  t.wait(2400);
  eq([t.clicks.length, t.q('.omnisearch-notice').textContent], [1, T('jumpHidden', 'Local private key')], 'an icon that is off is not used');
});

test('jump: a link from another site does not show the keys', async () => {
  const t = vpnBoot({ block: '' });
  await t.jump('#omnisearch=Peer%20private%20key', { own: false });
  t.wait(2400);
  eq([t.clicks, t.shown('.key1')], [[], false], 'they stay closed');
  await t.jump('#omnisearch=Your%20server%20has%20a%20virus', { own: false });
  t.wait(2400);
  eq(t.q('.omnisearch-notice'), null, 'and it cannot write a notice');
  await t.jump('#omnisearch=Peer%20private%20key');
  t.wait(1400);
  t.w.document.querySelector('.key1').style.display = 'none';
  await t.jump('#omnisearch=Peer%20private%20key', { own: false });
  t.wait(2400);
  eq([t.clicks, t.shown('.key1')], [['key'], false], 'also not after the same jump from the search box');
  const s = boot({ cache: { items: [setting('PID Limit', { url: '/Dashboard#omnisearch=PID%20Limit' })], favorites: [] } });
  s.w.omnisearch.open(); s.type('pid'); s.key('Enter');
  eq(s.w.sessionStorage.getItem('omnisearch.pick') && JSON.parse(s.w.sessionStorage.getItem('omnisearch.pick')).hash, '#omnisearch=PID%20Limit', 'a jump from the search box is known');
});

test('jump: at page load', async () => {
  const load = async options => { const t = jumpBoot('<dl><dt>Port:</dt></dl>', options); await new Promise(r => t.w.addEventListener('load', r)); t.wait(2400); return t; };
  const t = await load({ hash: '#omnisearch=Port' });
  eq([t.scrolled, t.w.location.hash], [['Port:'], ''], 'goes to the setting');
  const notice = async options => { const t = await load({ hash: '#omnisearch=Gone', ...options }); return !!t.q('.omnisearch-notice'); };
  eq([await notice({}), await notice({ pickedAgo: 60000 }), await notice({ picked: '#omnisearch=Port' })], [true, false, false], 'own: only the same link, picked a short time ago');
  const other = await load({ picked: '#omnisearch=Gone' });
  eq(other.w.sessionStorage.getItem('omnisearch.pick'), null, 'each page load removes the pick');
});

test('jump: opens nothing if the setting stays hidden', async () => {
  const t = vpnBoot({ protocol: 'none' });
  await t.jump('#omnisearch=Peer%20tunnel%20address');
  t.wait(500);
  eq([t.clicks, t.scrolled], [[], []], 'the protocol hides it');
  t.wait(2000);
  eq([t.q('.omnisearch-notice').textContent, t.clicks], [T('jumpHidden', 'Peer tunnel address'), []], 'a notice says so');
});

test('jump: says why it cannot show a setting', async () => {
  const t = jumpBoot(`<dl><dt>Show advanced filters:</dt><dd>No</dd></dl>
    <div style="display:none"><dl><dt>Use ATIME:</dt></dl><dl><dt>Sparseness:</dt></dl></div><dl><dt>Later:</dt></dl>`);
  await t.jump('#omnisearch=Sparseness');
  ok(!t.q('.omnisearch-notice'), 'not while it waits for the page');
  t.wait(2400);
  eq(t.q('.omnisearch-notice').textContent, T('jumpHiddenBelow', 'Sparseness', 'Show advanced filters'), 'names the visible setting above it');
  eq(t.marked(), ['Show advanced filters:', 'No'], 'and marks that setting');
  await t.jump('#omnisearch=%3Cb%3EGone');
  ok(!t.q('.omnisearch-notice'), 'the next jump removes the notice');
  t.wait(2400);
  eq([t.q('.omnisearch-notice').textContent, t.q('.omnisearch-notice b')], [T('jumpMissing', '<b>Gone'), null], 'a setting that is not on the page; the name is text, not HTML');
  t.q('.omnisearch-notice').click();
  ok(!t.q('.omnisearch-notice'), 'a click closes it');
});

test('jump: a page with characters that are not valid', async () => {
  const t = jumpBoot('<dl><dt>Gr\uFFFD\uFFFDe:</dt></dl>');
  await t.jump('#omnisearch=' + encodeURIComponent('Größe') + '|' + encodeURIComponent('Gr\uFFFD\uFFFDe'));
  eq(t.scrolled.length, 1, 'found by the text that the browser shows');
});

test('jump: a new jump stops the one before it', async () => {
  const t = jumpBoot('<dl><dt>Port:</dt></dl>');
  await t.jump('#omnisearch=Gone');
  t.wait(1000);
  await t.jump('#omnisearch=Port');
  t.wait(5000);
  eq([t.scrolled, t.q('.omnisearch-notice'), t.timers()], [['Port:'], null, 0], 'no late notice');
});

test('jump: a broken link stops the one before it', async () => {
  const t = jumpBoot('<dl></dl>');
  await t.jump('#omnisearch=Gone');
  await t.jump('#omnisearch=%E0%A4%A');
  t.wait(5000);
  eq([t.scrolled, t.q('.omnisearch-notice'), t.timers()], [[], null, 0], 'no late notice');
});

test('jump: does not wait for an animation that never ends', async () => {
  const t = jumpBoot('<div class="spin"><dl><dt>Port:</dt></dl></div>');
  const again = () => t.$('.spin').animate({ opacity: 0.5 }, 400).animate({ opacity: 1 }, 400, again);
  again();
  await t.jump('#omnisearch=Port');
  t.wait(2800);
  eq(t.scrolled, [], 'waits first');
  t.wait(400);
  eq(t.scrolled, ['Port:'], 'then goes to the setting');
});

test('the styles change only Omnisearch, not the webGui', async () => {
  const w = new JSDOM('<style></style>').window, style = w.document.querySelector('style');
  style.textContent = fs.readFileSync(path.join(PLUGIN, 'styles/omnisearch.css'), 'utf8');
  const rules = list => [...list].flatMap(r => r.selectorText ? [r] : r.media ? rules(r.cssRules) : []);
  const all = rules(style.sheet.cssRules), roots = all.filter(r => r.selectorText === ':root');
  const selectors = all.filter(r => !roots.includes(r)).flatMap(r => r.selectorText.split(/,(?![^(]*\))/)).map(s => s.trim());
  ok(selectors.length > 100, 'the selectors are read: ' + selectors.length);
  // The last part of a selector is the element that it changes.
  eq(selectors.filter(s => !/^#(omni-overlay|omnisearch-settings)\b/.test(s) && !/^\.omnisearch-/.test(s) && !/\.omnisearch-/.test(s.split(/[\s>~+]+/).pop())), [], 'each one is limited to Omnisearch');
  eq(roots.flatMap(r => Array.from(r.style)).filter(name => !name.startsWith('--omni-')), [], ':root has only our variables');
  eq(selectors.filter(s => /\[class/.test(s)), [], 'none finds an element by a part of a class name');
});

test('every string key the script uses exists in en_US.json', async () => {
  const src = fs.readFileSync(OMNI, 'utf8');
  const calls = [...src.matchAll(/\bt\(/g)].map(m => {
    let depth = 1, i = m.index + m[0].length;
    for (; i < src.length && depth; i++) depth += src[i] === '(' ? 1 : src[i] === ')' ? -1 : 0;
    return src.slice(m.index + m[0].length, i - 1);
  });
  const used = calls.flatMap(args => [...args.matchAll(/(?<![+]\s*)'([A-Za-z]+)'(?!\s*\+)/g)].map(m => m[1]))
    .concat('running', 'stopped', 'paused');
  eq(used.filter(k => !(k in STRINGS)), [], 'missing keys');
});

(async () => {
  process.exitCode = 1; // Node stops with 0 if a test waits for something that never comes.
  for (const [name, fn] of tests) {
    console.log(`\n# ${name}`);
    try { await fn(); } catch (e) { fail++; console.log('FAIL threw: ' + e.stack); }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
