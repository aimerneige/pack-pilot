// ==UserScript==
// @name         四万分之一 · 自动抽卡
// @namespace    https://ani.linxy.dev/
// @version      1.4.0
// @description  自动打开已有卡包，编辑和备份本地游戏存档
// @match        https://ani.linxy.dev/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const pollInterval = 250;
  const stallTimeout = 20_000;
  const saveKey = 'anime-archive-1';
  const backupKey = `${saveKey}:editor-backup`;
  const catalogKey = `${saveKey}:pack-catalog`;

  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;top:calc(env(safe-area-inset-top) + 8px);right:8px;z-index:2147483647;max-width:calc(100vw - 16px);padding:8px 10px;border:1px solid #b7b9da;border-radius:8px;background:#f5f5ff;color:#242041;box-shadow:0 2px 8px #241c4730;font:14px/1.4 system-ui,sans-serif';
  panel.innerHTML = `
    <label>开包数 <input type="number" min="1" max="99999" step="1" value="10" required style="width:5em"></label>
    <button type="button">开始自动抽卡</button>
    <button type="button">编辑存档</button>
    <label style="display:block"><input type="checkbox"> 全开加速（每轮最多花 20 星辰）</label>
    <div role="status" aria-live="polite"></div>`;
  document.body.append(panel);

  const input = panel.querySelector('input');
  const allowAll = panel.querySelector('input[type="checkbox"]');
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

  const editor = document.createElement('dialog');
  editor.className = 'ag-editor';
  editor.setAttribute('aria-label', '编辑本地存档');
  editor.innerHTML = `
    <style>
      .ag-editor{box-sizing:border-box;width:min(41rem,calc(100vw - 24px));max-height:88dvh;margin:auto;padding:0;overflow:hidden;border:1px solid #d9d8e8;border-radius:16px;background:#fff;color:#242041;font:14px/1.45 system-ui,sans-serif}
      .ag-editor form{display:flex;flex-direction:column;max-height:88dvh;margin:0}
      .ag-editor header,.ag-footer{padding:14px 20px;background:#f9f8ff}
      .ag-editor header{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #e6e4f1}
      .ag-editor h2,.ag-editor h3{margin:0;color:#242041;font:650 18px/1.3 system-ui,sans-serif}
      .ag-editor h3{font-size:15px}
      .ag-body{overflow:auto;padding:16px 20px;min-height:0}
      .ag-editor fieldset{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:0 0 18px;padding:0;border:0;min-width:0}
      .ag-editor label{display:block;color:#494367;font-size:13px}
      .ag-editor input,.ag-editor textarea{box-sizing:border-box;width:100%;margin:4px 0 0;padding:6px 8px;border:1px solid #c9c6df;border-radius:7px;background:#fff;color:#242041;font:inherit}
      .ag-editor input:focus-visible,.ag-editor button:focus-visible,.ag-editor summary:focus-visible,.ag-editor textarea:focus-visible{outline:2px solid #5942ac;outline-offset:2px}
      .ag-stock-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}
      .ag-editor [data-stock-status]{margin:6px 0;color:#5b5575;font-size:12px}
      .ag-editor ul{list-style:none;margin:0;padding:0;border-top:1px solid #e6e4f1}
      .ag-editor li{display:grid;grid-template-columns:minmax(0,1fr) 7em;align-items:center;gap:12px;padding:7px 0;border-bottom:1px solid #e6e4f1}
      .ag-editor li label{color:#242041;font-weight:600;overflow-wrap:anywhere}
      .ag-editor li small{display:block;color:#655f7e;font:12px/1.5 ui-monospace,monospace}
      .ag-editor li input{margin:0;text-align:right;font-variant-numeric:tabular-nums}
      .ag-editor details{margin-top:14px}
      .ag-editor summary{cursor:pointer;color:#494367}
      .ag-editor textarea{font:13px/1.5 ui-monospace,monospace;resize:vertical}
      .ag-footer{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;border-top:1px solid #e6e4f1}
      .ag-footer [data-save-status]{margin:0;flex-basis:100%;color:#494367;font-size:13px}
      .ag-editor button{padding:6px 10px;border:1px solid #d9d5ea;border-radius:7px;background:#fff;color:#352b5b;font:inherit;cursor:pointer}
      .ag-editor button:disabled{opacity:.55;cursor:default}
      .ag-editor button[type=submit]{background:#5942ac;border-color:#5942ac;color:white;font-weight:600}
      @media(max-width:480px){.ag-editor header,.ag-body,.ag-footer{padding-left:12px;padding-right:12px}.ag-editor li{grid-template-columns:minmax(0,1fr) 6em}}
    </style>
    <form>
      <header><h2>编辑本地存档</h2><button type="button" data-close>关闭</button></header>
      <div class="ag-body">
        <fieldset aria-label="常用字段">
          <label>星辰 <input type="number" name="stardust" min="0" step="1"></label>
          <label>已开包数 <input type="number" name="draws" min="0" step="1"></label>
          <label title="修改等级会清空当前等级的经验">等级 <input type="number" name="level" min="1" step="1"></label>
        </fieldset>
        <section aria-labelledby="ag-stock-title">
          <div class="ag-stock-head"><h3 id="ag-stock-title">卡包库存</h3><button type="button" data-refresh title="放弃未保存的修改并读取当前存档">重新读取存档</button></div>
          <input type="search" aria-label="搜索卡包" placeholder="搜索卡包名称、作品或编号" autocomplete="off">
          <p data-stock-status role="status"></p>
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
        <button type="submit">保存并刷新</button>
      </footer>
    </form>`;
  document.body.append(editor);

  const form = editor.querySelector('form');
  const fields = form.querySelector('fieldset');
  const json = form.querySelector('textarea');
  const feedback = form.querySelector('[data-save-status]');
  const backup = form.querySelector('[data-backup]');
  const search = form.querySelector('input[type="search"]');
  const stock = form.querySelector('[data-stock]');
  const stockStatus = form.querySelector('[data-stock-status]');
  let packLabels = new Map();
  let originalSave;

  function idle() {
    const screen = document.body.dataset.screen;
    return !run && screen === 'home' && !document.documentElement.classList.contains('anime-loading') &&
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

  function scanPackCatalog(packs) {
    const stored = localStorage.getItem(catalogKey);
    let previous;
    try {
      previous = JSON.parse(stored);
    } catch {
      previous = null;
    }
    const labels = new Map([...packLabels, ...Object.entries(previous ?? {})]);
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
      // 作品十连来自星辰商店，只推断普通货架包和稀有货架包。
      for (const variant of [`work:3:${id}`, `work:5:${id}`, `workRare:3:${id}`]) {
        if (!labels.has(variant)) labels.set(variant, '');
      }
    }
    packLabels = labels;
    const updated = JSON.stringify(Object.fromEntries(labels));
    if (updated !== stored) localStorage.setItem(catalogKey, updated);
  }

  function scanCurrentPacks() {
    try {
      const data = JSON.parse(localStorage.getItem(saveKey));
      scanPackCatalog(data?.packs);
    } catch (error) {
      console.warn('Could not update the pack catalog', error);
    }
  }

  function renderStock(packs) {
    stock.replaceChildren();
    if (!packs) {
      stockStatus.textContent = '请先修正存档 JSON';
      return;
    }

    const terms = search.value.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean);
    const entries = Object.entries(packs).filter(([, count]) => Number.isSafeInteger(count) && count >= 0);
    const pool = window.ANIME;
    const inventory = new Map(entries);
    for (const key of packLabels.keys()) {
      if (!Object.hasOwn(packs, key)) inventory.set(key, 0);
    }
    const rows = document.createDocumentFragment();
    let matches = 0;
    for (const [key, count] of inventory) {
      const [kind, size, workId] = key.split(':');
      const isWork = kind === 'work' || kind === 'workRare';
      const work = isWork ? pool?.workInfo?.(Number(workId)) : null;
      const siteName = work ? `${kind === 'workRare' ? '稀有' : ''}${work.title}包` : pool?.packNames?.[kind];
      const scannedName = packLabels.get(key);
      const title = typeof scannedName === 'string' && scannedName ? scannedName : typeof siteName === 'string' ? siteName : kind === 'base' ? '基础包' : key;
      const searchable = `${title} ${key} ${work?.title ?? ''}`.normalize('NFKC').toLowerCase();
      if (!terms.every(term => searchable.includes(term))) continue;

      const row = document.createElement('li');
      const label = document.createElement('label');
      const meta = document.createElement('small');
      const quantity = document.createElement('input');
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
    if (!terms.length && matches) stockStatus.textContent = `库存 ${entries.filter(([, count]) => count > 0).length} 种 · 已记录 ${matches} 种`;
    else stockStatus.textContent = matches ? `找到 ${matches} 种卡包` : inventory.size ? '没有匹配的卡包' : '库存里没有卡包';
  }

  function loadDraft(data) {
    json.value = JSON.stringify(data, null, 2);
    fillFields(data);
    renderStock(data.packs);
  }

  function readCurrentSave() {
    const raw = localStorage.getItem(saveKey);
    if (raw === null) throw new Error('当前没有存档，请先开一包让游戏创建存档');
    const data = parseSave(raw);
    scanCurrentPacks();
    loadDraft(data);
    originalSave = raw;
    backup.disabled = localStorage.getItem(backupKey) === null;
  }

  edit.addEventListener('click', () => {
    if (!idle()) {
      status.textContent = '请在开包主页空闲时编辑存档';
      return;
    }
    try {
      search.value = '';
      readCurrentSave();
      feedback.textContent = '保存前会备份当前存档。';
      editor.showModal();
    } catch (error) {
      status.textContent = `读取存档失败：${error.message}`;
    }
  });

  json.addEventListener('input', () => {
    try {
      const data = parseSave(json.value);
      fillFields(data);
      renderStock(data.packs);
      feedback.textContent = '';
    } catch {
      fillFields(null);
      renderStock(null);
      feedback.textContent = '请检查 JSON 格式和存档字段';
    }
  });

  search.addEventListener('input', () => {
    if (!fields.disabled) renderStock(parseSave(json.value).packs);
  });

  stock.addEventListener('change', ({ target }) => {
    const key = target.dataset.stockKey;
    if (!key) return;
    const data = parseSave(json.value);
    const quantity = target.valueAsNumber;
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      target.value = String(data.packs[key] ?? 0);
      feedback.textContent = '卡包数量必须是非负整数';
      return;
    }
    if (quantity === 0 && !Object.hasOwn(data.packs, key)) return;
    data.packs[key] = quantity;
    if (key === 'base:1') data.baseLimited = true;
    json.value = JSON.stringify(data, null, 2);
    feedback.textContent = '';
  });

  fields.addEventListener('change', ({ target }) => {
    const value = target.valueAsNumber;
    const data = parseSave(json.value);
    if (!Number.isSafeInteger(value) || value < Number(target.min)) {
      fillFields(data);
      feedback.textContent = '请输入有效的整数';
      return;
    }
    if (target.name === 'level') {
      if (data.level.lv !== value) Object.assign(data.level, { lv: value, charge: 0, tints: [] });
    } else {
      data[target.name] = value;
    }
    json.value = JSON.stringify(data, null, 2);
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

  backup.addEventListener('click', () => {
    try {
      loadDraft(parseSave(localStorage.getItem(backupKey)));
      feedback.textContent = '已载入备份，点击「保存并刷新」应用';
    } catch (error) {
      feedback.textContent = `读取备份失败：${error.message}`;
    }
  });

  form.querySelector('[data-close]').addEventListener('click', () => editor.close());
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!idle()) {
      feedback.textContent = '请等游戏回到空闲状态后再保存';
      return;
    }
    try {
      const updated = JSON.stringify(parseSave(json.value));
      if (localStorage.getItem(saveKey) !== originalSave) {
        feedback.textContent = '游戏存档已变化，请点击「重新读取存档」';
        return;
      }
      localStorage.setItem(backupKey, originalSave);
      localStorage.setItem(saveKey, updated);
      scanCurrentPacks();
      location.reload();
    } catch (error) {
      feedback.textContent = `保存失败：${error.message}`;
    }
  });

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
