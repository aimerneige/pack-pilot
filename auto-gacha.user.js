// ==UserScript==
// @name         四万分之一 · 自动抽卡
// @namespace    https://ani.linxy.dev/
// @version      1.8.0
// @description  自动打开已有卡包，编辑和备份本地游戏存档
// @author       aimerneige
// @license      MIT
// @homepageURL  https://github.com/aimerneige/pack-pilot
// @supportURL   https://github.com/aimerneige/pack-pilot/issues
// @match        https://ani.linxy.dev/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==

(async () => {
  'use strict';

  const byId = id => document.getElementById(id);
  const pollInterval = 250;
  const stallTimeout = 20_000;
  const saveKey = 'anime-archive-1';
  const backupKey = `${saveKey}:editor-backup`;
  const catalogKey = `${saveKey}:pack-catalog`;
  const allowedWorksKey = `${saveKey}:allowed-works`;

  function readAllowedWorks(raw) {
    try {
      const ids = JSON.parse(raw);
      return new Set(Array.isArray(ids) ? ids.filter(id => Number.isSafeInteger(id) && id >= 0) : []);
    } catch {
      return new Set();
    }
  }

  function allowSelectedWorks(pool) {
    if (typeof pool?.isWorkCandidate !== 'function') return;
    let allowed;
    try {
      allowed = readAllowedWorks(localStorage.getItem(allowedWorksKey));
    } catch {
      return;
    }
    if (!allowed.size) return;
    const native = pool.isWorkCandidate;
    pool.isWorkCandidate = id => native(id) || (allowed.has(Number(id)) && pool.workInfo(Number(id))?.size > 0);
  }

  // 游戏脚本载入存档时就会降级未获准的作品包，必须在卡池赋值时放开选中的作品。
  if (window.ANIME) {
    allowSelectedWorks(window.ANIME);
  } else if (!Object.hasOwn(window, 'ANIME')) {
    Object.defineProperty(window, 'ANIME', {
      configurable: true,
      set(pool) {
        Object.defineProperty(window, 'ANIME', { value: pool, writable: true, enumerable: true, configurable: true });
        allowSelectedWorks(pool);
      },
    });
  }

  if (document.readyState === 'loading') {
    await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  }

  const panel = document.createElement('div');
  panel.className = 'ag-panel';
  panel.innerHTML = `
    <label class="ag-target">开包数 <input type="number" min="1" max="99999" step="1" value="10" required></label>
    <button type="button" class="ag-primary">开始自动抽卡</button>
    <button type="button">编辑存档</button>
    <label class="ag-acceleration"><input type="checkbox"> 全开加速 <small>每轮最多花 20 星辰</small></label>
    <div class="ag-run-status" role="status" aria-live="polite"></div>`;
  document.body.append(panel);

  const input = panel.querySelector('input');
  const allowAll = panel.querySelector('input[type="checkbox"]');
  allowAll.closest('label').hidden = !byId('allOpen');
  const [toggle, edit] = panel.querySelectorAll('button');
  const status = panel.querySelector('[role="status"]');
  let run = null;
  let timer;

  function available(button) {
    return button && !button.matches(':disabled') && !button.closest('[hidden]') && button.getClientRects().length > 0;
  }

  function packCount() {
    const value = document.querySelector('#homeCount strong')?.textContent.trim();
    if (!value || !/^\d[\d,]*$/.test(value)) return null;
    const count = Number(value.replaceAll(',', ''));
    return Number.isSafeInteger(count) ? count : null;
  }

  function stop(message) {
    clearTimeout(timer);
    run = null;
    input.disabled = false;
    allowAll.disabled = false;
    edit.disabled = false;
    toggle.textContent = '开始自动抽卡';
    status.textContent = message;
  }

  function tryAllOpen(remaining, freeSize) {
    const button = byId('allOpen');
    const dialog = byId('dialog');
    if (!run.useAll || remaining <= freeSize || !available(button) || !dialog) return false;

    button.click();
    if (!dialog.open) return false;
    if (dialog.querySelector('#dialogTitle')?.textContent.trim() !== '全开') return true;

    // 只确认刚才打开的全开报价，批次和费用以网站显示为准。
    const confirm = dialog.querySelector('button[data-all-go]');
    const quote = confirm?.textContent.trim().match(/^(?:免费开|花\s+([\d,]+)\s+星辰[，,]\s*开)\s+([\d,]+)\s+包$/);
    const cost = Number(quote?.[1]?.replaceAll(',', '') ?? 0);
    const size = Number(quote?.[2].replaceAll(',', ''));
    if (available(confirm) && cost >= 0 && cost <= 20 && size > freeSize && size <= remaining) {
      confirm.click();
      return true;
    }

    dialog.close();
    // 报价不合适时，这一轮改用普通连开或单包，避免反复弹窗。
    run.useAll = false;
    return false;
  }

  function tick() {
    if (!run) return;
    if (document.hidden) {
      run.progressAt = Date.now();
      status.textContent = '切回此标签页后继续';
      timer = setTimeout(tick, pollInterval);
      return;
    }

    const count = packCount();
    if (count === null || count < run.start) return stop('开包计数不可用，已停止');
    const opened = count - run.start;
    const progress = `已开 ${opened} / ${run.limit} 包`;
    const screen = document.body.dataset.screen;
    const pouch = byId('pouch');
    const busy = pouch?.getAttribute('aria-busy') === 'true';
    const gridDone = byId('gridView')?.classList.contains('ten-done');
    const again = byId('againButton');
    const resultReady = available(again) && !again.closest('.waiting') && !byId('cardStage')?.classList.contains('advancing');

    if (!['home', 'grid', 'result'].includes(screen)) return stop(`${progress}，已离开开包页面`);
    if (screen !== run.screen || count !== run.count) {
      run.screen = screen;
      run.count = count;
      run.progressAt = Date.now();
    }
    if (Date.now() - run.progressAt > stallTimeout) return stop(`${progress}，页面长时间无进展`);

    if (byId('dialog')?.open) return stop(`${progress}，请先处理网站弹窗`);
    if (opened >= run.limit && ((screen === 'home' && !busy) || (screen === 'grid' && gridDone) || (screen === 'result' && resultReady))) {
      return stop(`${progress}，已完成`);
    }
    if (status.textContent !== progress) status.textContent = progress;

    const levelOk = byId('levelDialogOk');
    if (available(levelOk)) {
      levelOk.click();
    } else if (screen === 'grid') {
      // 「再来十连」在某些卡包上会花费星辰，由主页决定下一次开包。
      const next = byId(gridDone ? 'tenBack' : 'tenSkip');
      if (available(next)) next.click();
    } else if (screen === 'result') {
      if (resultReady) again.click();
    } else if (!busy && !document.body.classList.contains('chest-collecting') && !byId('stage')?.classList.contains('swapping')) {
      if (byId('stage')?.classList.contains('no-packs')) return stop(`${progress}，卡包已用完`);

      // 等本次开包离开主页后再发起下一次，避免动画或弹窗导致重复点击。
      if (!run.opening) {
        const remaining = run.limit - opened;
        const batch = byId('baseTen');
        const size = Number(batch?.getAttribute('aria-label')?.match(/一次开\s+(\d+)\s+包/)?.[1]);
        const useBatch = available(batch) && size >= 10 && size <= remaining;
        const next = useBatch ? batch : pouch;
        if (tryAllOpen(remaining, useBatch ? size : 1)) {
          run.opening = true;
        } else if (available(next)) {
          run.opening = true;
          next.click();
        }
      }
    }

    if (screen !== 'home') run.opening = false;
    timer = setTimeout(tick, pollInterval);
  }

  toggle.addEventListener('click', () => {
    if (run) return stop(`已开 ${run.count - run.start} / ${run.limit} 包，已手动停止`);
    if (!input.reportValidity()) return;
    const start = packCount();
    if (start === null || document.documentElement.classList.contains('anime-loading')) {
      status.textContent = '卡池尚未加载，请稍后重试';
      return;
    }
    if (document.body.dataset.screen !== 'home' || byId('pouch')?.getAttribute('aria-busy') === 'true') {
      status.textContent = '请在开包主页空闲时开始';
      return;
    }

    run = { start, count: start, limit: input.valueAsNumber, screen: 'home', progressAt: Date.now(), opening: false, useAll: allowAll.checked };
    input.disabled = true;
    allowAll.disabled = true;
    edit.disabled = true;
    toggle.textContent = '停止';
    tick();
  });

  const styles = document.createElement('style');
  styles.textContent = `
    :is(.ag-panel,.ag-editor){--ag-ink:#272139;--ag-muted:#615974;--ag-line:#e6e0ef;--ag-tint:#f7f4fc;--ag-accent:#533a91;color:var(--ag-ink);font:14px/1.45 system-ui,sans-serif}
    :is(.ag-panel,.ag-editor) button{padding:6px 10px;border:1px solid var(--ag-line);border-radius:8px;background:#fff;color:var(--ag-ink);font:inherit;cursor:pointer}
    :is(.ag-panel,.ag-editor) button:disabled{opacity:.55;cursor:default}
    :is(.ag-panel,.ag-editor) .ag-primary{background:var(--ag-accent);border-color:var(--ag-accent);color:#fff;font-weight:600}
    :is(.ag-panel,.ag-editor) :is(button,input,select,textarea,summary):focus-visible{outline:2px solid var(--ag-accent);outline-offset:2px}
    .ag-panel{position:fixed;top:calc(env(safe-area-inset-top) + 8px);right:8px;z-index:2147483647;display:grid;grid-template-columns:auto auto auto;align-items:center;gap:8px;box-sizing:border-box;max-width:calc(100vw - 16px);padding:9px 10px;border:1px solid var(--ag-line);border-radius:12px;background:#fff;box-shadow:0 4px 16px #2a1e4526;font-size:13px}
    .ag-target{display:flex;align-items:center;gap:4px;white-space:nowrap}
    .ag-target input{width:5.6em;min-width:0;padding:5px 4px;border:1px solid var(--ag-line);border-radius:6px;background:var(--ag-tint);color:inherit;font:inherit}
    .ag-acceleration,.ag-run-status{grid-column:1/-1}
    .ag-acceleration{display:flex;align-items:center;gap:5px;margin:0;color:var(--ag-ink)}
    .ag-acceleration[hidden],.ag-run-status:empty{display:none}
    .ag-acceleration input{margin:0;accent-color:var(--ag-accent)}
    .ag-acceleration small{margin-inline-start:auto;color:var(--ag-muted);font-size:11px}
    .ag-run-status{padding:5px 8px;border-radius:6px;background:var(--ag-tint);color:var(--ag-ink);overflow-wrap:anywhere}
    .ag-editor{box-sizing:border-box;width:min(44rem,calc(100vw - 24px));max-height:88dvh;margin:auto;padding:0;overflow:hidden;border:1px solid var(--ag-line);border-radius:16px;background:#fff;box-shadow:0 16px 52px #2a1e4540}
    .ag-editor form{display:flex;flex-direction:column;max-height:88dvh;margin:0}
    .ag-editor header,.ag-footer{padding:12px 20px;background:var(--ag-tint)}
    .ag-editor header{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid var(--ag-line)}
    .ag-editor h2,.ag-editor h3{margin:0;color:var(--ag-ink);font:650 18px/1.3 system-ui,sans-serif}
    .ag-editor h2{overflow-wrap:anywhere}
    .ag-editor header button{flex:none}
    .ag-editor h3{font-size:15px}
    .ag-body{overflow:auto;padding:0 20px 14px;min-height:0}
    .ag-editor fieldset{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:14px 0 12px;padding:10px;border:1px solid var(--ag-line);border-radius:10px;background:var(--ag-tint);min-width:0}
    .ag-editor label{display:block;color:var(--ag-muted);font-size:13px}
    .ag-editor input,.ag-editor select,.ag-editor textarea{box-sizing:border-box;min-width:0;width:100%;padding:7px 8px;border:1px solid #cfc6dc;border-radius:7px;background:#fff;color:var(--ag-ink);font:inherit}
    .ag-editor fieldset input,.ag-editor textarea{margin-top:4px}
    .ag-editor .ag-stock{animation:none}
    .ag-stock-toolbar{position:sticky;top:0;z-index:1;padding-block:6px 2px;background:#fff}
    .ag-stock-head,.ag-stock-actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
    .ag-stock-head{justify-content:space-between;margin-bottom:8px}
    .ag-stock-actions button{padding:4px 8px;font-size:12px}
    .ag-stock-controls{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px}
    .ag-editor [data-stock-status]{margin:6px 0;color:var(--ag-muted);font-size:12px}
    .ag-editor ul{list-style:none;margin:0;padding:0;border-top:1px solid var(--ag-line)}
    .ag-editor li{display:grid;grid-template-columns:minmax(0,1fr) 8em;align-items:center;gap:12px;padding:8px 2px;border-bottom:1px solid var(--ag-line)}
    .ag-editor li label{color:var(--ag-ink);font-weight:600;overflow-wrap:anywhere}
    .ag-editor li small{display:block;color:var(--ag-muted);font:12px/1.5 ui-monospace,monospace}
    .ag-editor li input{text-align:right;font-variant-numeric:tabular-nums}
    .ag-editor li[data-stock-state="zero"] input{background:var(--ag-tint);color:var(--ag-muted)}
    .ag-editor ul[data-filter="owned"] li[data-stock-state="zero"],.ag-editor ul[data-filter="zero"] li[data-stock-state="owned"]{display:none}
    .ag-editor details{margin-top:12px;border:1px solid var(--ag-line);border-radius:8px;padding:6px 10px}
    .ag-editor summary{cursor:pointer;color:var(--ag-muted)}
    .ag-editor textarea{font:13px/1.5 ui-monospace,monospace;resize:vertical}
    .ag-footer{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;border-top:1px solid var(--ag-line)}
    .ag-footer [data-save-status]{margin:0;margin-inline-end:auto;flex:1 1 12rem;color:var(--ag-muted);font-size:13px;align-self:center}
    .ag-work-editor :is(fieldset,.ag-stock-controls,details,[data-zero-packs],[data-backup]){display:none}
    .ag-work-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:6px}
    .ag-work-action{padding:6px 8px;border:1px solid var(--line,#e6e0ef);border-radius:8px;color:var(--accent-text,#533a91);background:var(--panel,#fff);font:600 12px/1.3 system-ui,sans-serif;cursor:pointer;white-space:nowrap}
    #workHead>.ag-work-action{float:right;margin-left:8px}
    @media(max-width:480px){.ag-editor header,.ag-body,.ag-footer{padding-left:12px;padding-right:12px}.ag-editor li{grid-template-columns:minmax(0,1fr) 6em}.ag-footer [data-save-status]{flex-basis:100%}.ag-panel button{padding-inline:6px}.ag-target input{width:4.7em}}
  `;
  document.head.append(styles);

  const editor = document.createElement('dialog');
  editor.className = 'ag-editor';
  editor.setAttribute('aria-label', '编辑本地存档');
  editor.innerHTML = `
    <form>
      <header><h2>编辑本地存档</h2><button type="button" data-close>关闭</button></header>
      <div class="ag-body">
        <fieldset aria-label="常用字段">
          <label>星辰 <input type="number" name="stardust" min="0" step="1"></label>
          <label>已开包数 <input type="number" name="draws" min="0" step="1"></label>
          <label title="修改等级会清空当前等级的经验">等级 <input type="number" name="level" min="1" step="1"></label>
        </fieldset>
        <section class="ag-stock" aria-labelledby="ag-stock-title">
          <div class="ag-stock-toolbar">
            <div class="ag-stock-head">
              <h3 id="ag-stock-title">卡包库存</h3>
              <div class="ag-stock-actions">
                <button type="button" data-zero-packs>全部卡包归零</button>
                <button type="button" data-refresh title="放弃未保存的修改并读取当前存档">重新读取存档</button>
              </div>
            </div>
            <div class="ag-stock-controls">
              <input type="search" aria-label="搜索卡包" placeholder="名称、作品或编号" title="可搜索尚未持有的作品包，输入 #作品编号可精确查找" autocomplete="off">
              <select aria-label="按库存筛选卡包">
                <option value="all">全部卡包</option>
                <option value="owned">有库存</option>
                <option value="zero">零库存</option>
              </select>
            </div>
            <p data-stock-status role="status"></p>
          </div>
          <ul data-stock></ul>
        </section>
        <details>
          <summary>完整 JSON</summary>
          <textarea aria-label="完整存档 JSON" rows="12" spellcheck="false"></textarea>
        </details>
      </div>
      <footer class="ag-footer">
        <p data-save-status role="status">保存前会备份当前存档。</p>
        <button type="button" data-backup>载入上次备份</button>
        <button type="submit" class="ag-primary">保存并刷新</button>
      </footer>
    </form>`;
  document.body.append(editor);

  const form = editor.querySelector('form');
  const fields = form.querySelector('fieldset');
  const json = form.querySelector('textarea');
  const feedback = form.querySelector('[data-save-status]');
  const backup = form.querySelector('[data-backup]');
  const search = form.querySelector('input[type="search"]');
  const stockFilter = form.querySelector('select');
  const stock = form.querySelector('[data-stock]');
  const stockStatus = form.querySelector('[data-stock-status]');
  let packCatalog = new Map();
  let draft = null;
  let originalSave;
  let editedWorkId = null;

  function canEditSave(screen) {
    return !run && document.body.dataset.screen === screen && !document.documentElement.classList.contains('anime-loading') &&
      byId('pouch')?.getAttribute('aria-busy') !== 'true' && !byId('dialog')?.open && byId('levelDialog')?.hidden &&
      !byId('stage')?.classList.contains('swapping') && !document.body.classList.contains('chest-collecting');
  }

  function parseSave(value) {
    const data = JSON.parse(value);
    const isObject = item => item && typeof item === 'object' && !Array.isArray(item);
    if (!isObject(data) || !Array.isArray(data.keys) || !isObject(data.packs) || !isObject(data.level)) {
      throw new Error('存档需要包含 keys 数组、packs 对象和 level 对象');
    }
    return data;
  }

  function fillFields(data) {
    fields.disabled = !data;
    form.elements.stardust.value = data?.stardust ?? 0;
    form.elements.draws.value = data?.draws ?? 0;
    form.elements.level.value = data?.level.lv ?? 1;
  }

  function workPackKeys(id) {
    // 作品十连来自星辰商店，只生成普通货架包和稀有货架包。
    return [`work:3:${id}`, `work:5:${id}`, `workRare:3:${id}`];
  }

  function scanPackCatalog(packs) {
    const stored = localStorage.getItem(catalogKey);
    let previous;
    try {
      previous = JSON.parse(stored);
    } catch {
      previous = null;
    }
    const labels = new Map([...packCatalog, ...Object.entries(previous ?? {})]);
    for (const key of Object.keys(packs ?? {})) {
      if (!labels.has(key)) labels.set(key, '');
    }
    for (const slot of document.querySelectorAll('#tray [data-pack][aria-label]')) {
      labels.set(slot.dataset.pack, slot.getAttribute('aria-label').replace(/\s+\d+\s*张$/, ''));
    }

    const pool = window.ANIME;
    for (const key of [...labels.keys()]) {
      const id = key.match(/^(?:work:(?:3|5|10)|workRare:3):(\d{1,6})$/)?.[1];
      if (!id || pool?.isWorkCandidate?.(Number(id)) === false) continue;
      for (const variant of workPackKeys(id)) {
        if (!labels.has(variant)) labels.set(variant, '');
      }
    }
    packCatalog = labels;
    const updated = JSON.stringify(Object.fromEntries(labels));
    if (updated !== stored) localStorage.setItem(catalogKey, updated);
  }

  function scanCurrentPacks(packs) {
    try {
      scanPackCatalog(packs ?? JSON.parse(localStorage.getItem(saveKey))?.packs);
    } catch (error) {
      console.warn('Could not update the pack catalog', error);
    }
  }

  function refreshStockView() {
    const filter = stockFilter.value;
    stock.dataset.filter = filter;
    if (!draft) return;

    const total = stock.childElementCount;
    const owned = stock.querySelectorAll('[data-stock-state="owned"]').length;
    const visible = filter === 'owned' ? owned : filter === 'zero' ? total - owned : total;
    const unfiltered = filter === 'all' && !search.value.trim();
    if (unfiltered) stockStatus.textContent = total ? `有库存 ${owned} 种 · 已记录 ${total} 种` : '库存里没有卡包';
    else stockStatus.textContent = visible ? `显示 ${visible} 种卡包` : '没有匹配的卡包';
  }

  function renderStock(packs) {
    stock.replaceChildren();
    if (!packs) {
      stockStatus.textContent = '请先修正存档 JSON';
      return;
    }

    const query = search.value.normalize('NFKC').toLowerCase().trim();
    const terms = query.split(/\s+/).filter(Boolean);
    const exactWorkId = editedWorkId ?? query.match(/^#(\d{1,6})$/)?.[1];
    const entries = Object.entries(packs).filter(([, count]) => Number.isSafeInteger(count) && count >= 0);
    const pool = window.ANIME;
    const inventory = new Map(entries);
    for (const key of packCatalog.keys()) {
      if (!Object.hasOwn(packs, key)) inventory.set(key, 0);
    }
    if (query || exactWorkId) {
      const workIds = exactWorkId
        ? (editedWorkId !== null || pool?.isWorkCandidate?.(exactWorkId) ? [Number(exactWorkId)] : [])
        : (pool?.workCandidates?.() ?? []);
      for (const id of workIds) {
        for (const key of workPackKeys(id)) {
          if (!Object.hasOwn(packs, key)) inventory.set(key, 0);
        }
      }
    }
    const rows = document.createDocumentFragment();
    let matches = 0;
    for (const [key, count] of inventory) {
      const [kind, size, workId] = key.split(':');
      const isWork = kind === 'work' || kind === 'workRare';
      const work = isWork ? pool?.workInfo?.(Number(workId)) : null;
      const siteName = work ? `${kind === 'workRare' ? '稀有' : ''}${work.title}包` : pool?.packNames?.[kind];
      const scannedName = packCatalog.get(key);
      const fallback = kind === 'base' ? '基础包' : key;
      const title = (typeof scannedName === 'string' && scannedName) || (typeof siteName === 'string' ? siteName : fallback);
      const searchable = `${title} ${key} ${work?.title ?? ''}`.normalize('NFKC').toLowerCase();
      const matchesQuery = exactWorkId ? isWork && Number(workId) === Number(exactWorkId) : terms.every(term => searchable.includes(term));
      if (!matchesQuery) continue;

      const row = document.createElement('li');
      const label = document.createElement('label');
      const meta = document.createElement('small');
      const quantity = document.createElement('input');
      row.dataset.stockState = count > 0 ? 'owned' : 'zero';
      quantity.id = `ag-stock-${++matches}`;
      quantity.type = 'number';
      quantity.min = '0';
      quantity.step = '1';
      quantity.value = String(count);
      quantity.dataset.stockKey = key;
      label.htmlFor = quantity.id;
      label.textContent = title;
      meta.textContent = /^\d+$/.test(size) ? `${key} · 每包 ${size} 张` : key;
      if (!Object.hasOwn(packs, key)) meta.textContent += ' · 可添加';
      label.append(meta);
      row.append(label, quantity);
      rows.append(row);
    }
    stock.append(rows);
    refreshStockView();
  }

  function syncDraftJson() {
    json.value = JSON.stringify(draft, null, 2);
  }

  function renderDraft() {
    fillFields(draft);
    renderStock(draft?.packs);
  }

  function loadDraft(data) {
    draft = data;
    syncDraftJson();
    renderDraft();
  }

  function readCurrentSave() {
    const raw = localStorage.getItem(saveKey);
    if (raw === null) throw new Error('当前没有存档，请先开一包让游戏创建存档');
    const data = parseSave(raw);
    scanCurrentPacks(data.packs);
    loadDraft(data);
    originalSave = raw;
    backup.disabled = localStorage.getItem(backupKey) === null;
  }

  function openSaveEditor(workId = null) {
    const screen = workId === null ? 'home' : 'binder';
    if (!canEditSave(screen)) {
      status.textContent = workId === null ? '请在开包主页空闲时编辑存档' : '请等图鉴空闲后再编辑卡包';
      return;
    }
    try {
      editedWorkId = workId;
      editor.classList.toggle('ag-work-editor', workId !== null);
      const title = workId === null ? '编辑本地存档' : `${window.ANIME.workInfo(Number(workId)).title} · 卡包`;
      editor.querySelector('h2').textContent = title;
      editor.setAttribute('aria-label', title);
      search.value = '';
      stockFilter.value = 'all';
      readCurrentSave();
      feedback.textContent = workId !== null && !window.ANIME.isWorkCandidate(workId)
        ? '填入数量并保存后启用该作品卡包，稀有度取决于作品卡池。'
        : '保存前会备份当前存档。';
      editor.showModal();
    } catch (error) {
      status.textContent = `读取存档失败：${error.message}`;
    }
  }

  edit.addEventListener('click', () => openSaveEditor());

  json.addEventListener('input', () => {
    try {
      draft = parseSave(json.value);
      feedback.textContent = '';
    } catch {
      draft = null;
      feedback.textContent = '请检查 JSON 格式和存档字段';
    }
    renderDraft();
  });

  search.addEventListener('input', () => {
    if (draft) renderStock(draft.packs);
  });
  stockFilter.addEventListener('change', refreshStockView);

  stock.addEventListener('change', ({ target }) => {
    const key = target.dataset.stockKey;
    if (!draft || !key) return;
    const quantity = target.valueAsNumber;
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      target.value = String(draft.packs[key] ?? 0);
      feedback.textContent = '卡包数量必须是非负整数';
      return;
    }
    if (quantity === 0 && !Object.hasOwn(draft.packs, key)) return;
    draft.packs[key] = quantity;
    if (key === 'base:1') draft.baseLimited = true;
    target.closest('li').dataset.stockState = quantity > 0 ? 'owned' : 'zero';
    syncDraftJson();
    refreshStockView();
    feedback.textContent = '';
  });

  fields.addEventListener('change', ({ target }) => {
    if (!draft) return;
    const value = target.valueAsNumber;
    if (!Number.isSafeInteger(value) || value < Number(target.min)) {
      fillFields(draft);
      feedback.textContent = '请输入有效的整数';
      return;
    }
    if (target.name === 'level') {
      if (draft.level.lv !== value) Object.assign(draft.level, { lv: value, charge: 0, tints: [] });
    } else {
      draft[target.name] = value;
    }
    syncDraftJson();
    feedback.textContent = '';
  });

  form.querySelector('[data-refresh]').addEventListener('click', () => {
    try {
      readCurrentSave();
      feedback.textContent = '已重新读取当前存档';
    } catch (error) {
      feedback.textContent = `读取存档失败：${error.message}`;
    }
  });

  form.querySelector('[data-zero-packs]').addEventListener('click', () => {
    if (!draft) return;
    for (const key of Object.keys(draft.packs)) draft.packs[key] = 0;
    draft.baseLimited = true;
    syncDraftJson();
    renderStock(draft.packs);
    feedback.textContent = '草稿中的卡包数量已全部设为 0，点击「保存并刷新」应用';
  });

  backup.addEventListener('click', () => {
    try {
      loadDraft(parseSave(localStorage.getItem(backupKey)));
      feedback.textContent = '已载入备份，点击「保存并刷新」应用';
    } catch (error) {
      feedback.textContent = `读取备份失败：${error.message}`;
    }
  });

  function writeSave(data) {
    const updated = JSON.stringify(data);
    const enablingWork = editedWorkId !== null && !window.ANIME.isWorkCandidate(editedWorkId) &&
      workPackKeys(editedWorkId).some(key => data.packs[key] > 0);
    if (!enablingWork) {
      localStorage.setItem(saveKey, updated);
      return;
    }

    const previous = localStorage.getItem(allowedWorksKey);
    const allowed = readAllowedWorks(previous);
    allowed.add(Number(editedWorkId));
    const changed = JSON.stringify([...allowed]);
    localStorage.setItem(allowedWorksKey, changed);
    try {
      localStorage.setItem(saveKey, updated);
    } catch (error) {
      if (localStorage.getItem(allowedWorksKey) === changed) {
        if (previous === null) localStorage.removeItem(allowedWorksKey);
        else localStorage.setItem(allowedWorksKey, previous);
      }
      throw error;
    }
  }

  form.querySelector('[data-close]').addEventListener('click', () => editor.close());
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!canEditSave(editedWorkId === null ? 'home' : 'binder')) {
      feedback.textContent = '请等游戏回到空闲状态后再保存';
      return;
    }
    try {
      const data = draft ?? parseSave(json.value);
      if (localStorage.getItem(saveKey) !== originalSave) {
        feedback.textContent = '游戏存档已变化，请点击「重新读取存档」';
        return;
      }
      localStorage.setItem(backupKey, originalSave);
      writeSave(data);
      scanCurrentPacks(data.packs);
      location.reload();
    } catch (error) {
      feedback.textContent = `保存失败：${error.message}`;
    }
  });

  const binder = byId('binderView');
  const worksList = byId('worksList');
  const workHead = byId('workHead');
  const binderList = byId('binderList');
  let viewedWorkId = null;

  function workEditButton(id, title) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ag-work-action';
    button.dataset.agWork = id;
    const action = window.ANIME.isWorkCandidate(id) ? '编辑' : '启用';
    button.textContent = `${action}卡包`;
    button.setAttribute('aria-label', `${action} ${title} 的卡包`);
    return button;
  }

  function addWorkEditButtons() {
    const pool = window.ANIME;
    if (!pool?.isWorkCandidate) return;
    for (const row of worksList.querySelectorAll(':scope > button[data-work]')) {
      const id = row.dataset.work;
      const work = pool.workInfo(Number(id));
      if (!work?.size) continue;
      // 图鉴作品行本身是按钮，编辑入口需要和它并列。
      const group = document.createElement('div');
      group.className = 'ag-work-row';
      row.replaceWith(group);
      group.append(row, workEditButton(id, work.title));
    }

    const title = workHead.querySelector('.wh-title')?.textContent;
    if (!title || workHead.querySelector('[data-ag-work]')) return;
    let id = viewedWorkId;
    if (id === null || pool.workInfo(Number(id))?.title !== title) {
      const cardId = binderList.querySelector('[data-person]')?.dataset.person;
      id = pool.card?.(cardId)?.workIndex;
    }
    if (id != null && pool.workInfo(Number(id))?.title === title) {
      workHead.prepend(workEditButton(String(id), title));
    }
  }

  if (binder && worksList && workHead && binderList) {
    binder.addEventListener('click', event => {
      const button = event.target.closest('[data-ag-work]');
      if (button) {
        event.stopPropagation();
        openSaveEditor(button.dataset.agWork);
        return;
      }
      const row = event.target.closest('#worksList button[data-work]');
      if (row) viewedWorkId = row.dataset.work;
    }, { capture: true });
    const binderObserver = new MutationObserver(addWorkEditButtons);
    for (const container of [worksList, workHead, binderList]) binderObserver.observe(container, { childList: true });
    addWorkEditButtons();
  }

  const tray = byId('tray');
  const pile = byId('pileCount');
  const inventoryObserver = new MutationObserver(records => {
    const changed = records.some(record => record.target === tray || record.type === 'attributes' ||
      (record.target === pile && !pile.hidden && [...record.removedNodes].every(node => /^×?0?$/.test(node.textContent))));
    if (changed) scanCurrentPacks();
  });
  if (tray) inventoryObserver.observe(tray, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-pack', 'aria-label'] });
  if (pile) inventoryObserver.observe(pile, { childList: true });
  window.addEventListener('storage', event => {
    if (event.key === saveKey) scanCurrentPacks();
  });
  scanCurrentPacks();
})();
