// ==UserScript==
// @name         四万分之一 · 自动抽卡
// @namespace    https://ani.linxy.dev/
// @version      1.1.1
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

  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;top:calc(env(safe-area-inset-top) + 8px);right:8px;z-index:2147483647;max-width:calc(100vw - 16px);padding:8px 10px;border:1px solid #b7b9da;border-radius:8px;background:#f5f5ff;color:#242041;box-shadow:0 2px 8px #241c4730;font:14px/1.4 system-ui,sans-serif';
  panel.innerHTML = `
    <label>开包数 <input type="number" min="1" max="99999" step="1" value="10" required style="width:5em"></label>
    <button type="button">开始自动抽卡</button>
    <button type="button">编辑存档</button>
    <div role="status" aria-live="polite"></div>`;
  document.body.append(panel);

  const input = panel.querySelector('input');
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
    edit.disabled = false;
    toggle.textContent = '开始自动抽卡';
    status.textContent = message;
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

      const batch = byId('baseTen');
      const size = Number(batch?.getAttribute('aria-label')?.match(/一次开\s+(\d+)\s+包/)?.[1]);
      const next = available(batch) && size >= 10 && size <= run.limit - opened ? batch : pouch;
      // 等本次开包离开主页后再发起下一次，避免动画或弹窗导致重复点击。
      if (!run.opening && available(next)) {
        run.opening = true;
        next.click();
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

    run = { start, count: start, limit: input.valueAsNumber, screen: 'home', progressAt: Date.now(), opening: false };
    input.disabled = true;
    edit.disabled = true;
    toggle.textContent = '停止';
    tick();
  });

  const editor = document.createElement('dialog');
  editor.setAttribute('aria-label', '编辑本地存档');
  editor.style.cssText = 'box-sizing:border-box;width:min(38rem,calc(100vw - 24px));max-height:85vh;overflow:auto;padding:20px;border:1px solid #b7b9da;border-radius:12px;background:#f5f5ff;color:#242041;font:14px/1.5 system-ui,sans-serif';
  editor.innerHTML = `
    <h2 style="margin-top:0">编辑本地存档</h2>
    <p>保存前会备份当前存档，保存后页面会刷新。</p>
    <form>
      <fieldset style="display:grid;grid-template-columns:repeat(auto-fit,minmax(9em,1fr));gap:8px">
        <legend>常用字段</legend>
        <label>星辰 <input type="number" name="stardust" min="0" step="1" style="width:7em"></label>
        <label>基础卡包 <input type="number" name="basePacks" min="0" step="1" style="width:7em"></label>
        <label>黄金名人包 <input type="number" name="goldFamousPacks" min="0" step="1" style="width:7em"></label>
        <label>已开包数 <input type="number" name="draws" min="0" step="1" style="width:7em"></label>
        <label title="修改等级会清空当前等级的经验">等级 <input type="number" name="level" min="1" step="1" style="width:7em"></label>
      </fieldset>
      <details style="margin:12px 0">
        <summary>完整 JSON</summary>
        <textarea aria-label="完整存档 JSON" rows="12" spellcheck="false" style="box-sizing:border-box;width:100%;font-family:monospace"></textarea>
      </details>
      <p data-save-status role="status"></p>
      <button type="submit">保存并刷新</button>
      <button type="button" data-backup>载入上次备份</button>
      <button type="button" data-close>取消</button>
    </form>`;
  document.body.append(editor);

  const form = editor.querySelector('form');
  const fields = form.querySelector('fieldset');
  const json = form.querySelector('textarea');
  const feedback = form.querySelector('[data-save-status]');
  const backup = form.querySelector('[data-backup]');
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
    form.elements.basePacks.value = data?.packs['base:1'] ?? 0;
    form.elements.goldFamousPacks.value = data?.packs['goldFamous:1'] ?? 0;
    form.elements.draws.value = data?.draws ?? 0;
    form.elements.level.value = data?.level.lv ?? 1;
  }

  function loadDraft(raw) {
    const data = parseSave(raw);
    json.value = JSON.stringify(data, null, 2);
    fillFields(data);
  }

  edit.addEventListener('click', () => {
    if (!idle()) {
      status.textContent = '请在开包主页空闲时编辑存档';
      return;
    }
    try {
      originalSave = localStorage.getItem(saveKey);
      if (originalSave === null) {
        status.textContent = '当前没有存档，请先开一包让游戏创建存档';
        return;
      }
      loadDraft(originalSave);
      backup.disabled = localStorage.getItem(backupKey) === null;
      feedback.textContent = '';
      editor.showModal();
    } catch (error) {
      status.textContent = `读取存档失败：${error.message}`;
    }
  });

  json.addEventListener('input', () => {
    try {
      fillFields(parseSave(json.value));
      feedback.textContent = '';
    } catch {
      fillFields(null);
      feedback.textContent = '请检查 JSON 格式和存档字段';
    }
  });

  fields.addEventListener('change', ({ target }) => {
    const value = target.valueAsNumber;
    const data = parseSave(json.value);
    if (!Number.isSafeInteger(value) || value < Number(target.min)) {
      fillFields(data);
      feedback.textContent = '请输入有效的整数';
      return;
    }
    if (target.name === 'basePacks') {
      data.packs['base:1'] = value;
      data.baseLimited = true;
    } else if (target.name === 'goldFamousPacks') {
      data.packs['goldFamous:1'] = value;
    } else if (target.name === 'level') {
      if (data.level.lv !== value) Object.assign(data.level, { lv: value, charge: 0, tints: [] });
    } else {
      data[target.name] = value;
    }
    json.value = JSON.stringify(data, null, 2);
    feedback.textContent = '';
  });

  backup.addEventListener('click', () => {
    try {
      loadDraft(localStorage.getItem(backupKey));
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
        feedback.textContent = '游戏存档已变化，请关闭编辑器后重新打开';
        return;
      }
      localStorage.setItem(backupKey, originalSave);
      localStorage.setItem(saveKey, updated);
      location.reload();
    } catch (error) {
      feedback.textContent = `保存失败：${error.message}`;
    }
  });
})();
