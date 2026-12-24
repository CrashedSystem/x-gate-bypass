(function () {
  'use strict';
  const XG = globalThis.XGate;
  function byId(id) { return document.getElementById(id); }

  const addForm = byId('addForm');
  const domainInput = byId('domain');
  const targetInput = byId('target');
  const addError = byId('addError');
  const rows = byId('ruleRows');
  const empty = byId('empty');

  let rules = [];

  async function save() {
    await chrome.storage.local.set({ rules: rules });
    render();
  }

  function render() {
    rows.textContent = '';
    empty.style.display = rules.length ? 'none' : 'block';
    rules.forEach((rule, idx) => {
      const tr = document.createElement('tr');

      const tdUse = document.createElement('td');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = rule.enabled;
      cb.setAttribute('aria-label', '규칙 사용');
      cb.addEventListener('change', () => {
        rules[idx] = Object.assign({}, rule, { enabled: cb.checked });
        save();
      });
      tdUse.appendChild(cb);

      const tdDomain = document.createElement('td');
      tdDomain.textContent = rule.domain;

      const tdTarget = document.createElement('td');
      const a = document.createElement('a');
      a.href = rule.target;
      a.textContent = rule.target;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      tdTarget.appendChild(a);

      const tdDel = document.createElement('td');
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = '삭제';
      del.addEventListener('click', () => {
        rules.splice(idx, 1);
        save();
      });
      tdDel.appendChild(del);

      tr.appendChild(tdUse);
      tr.appendChild(tdDomain);
      tr.appendChild(tdTarget);
      tr.appendChild(tdDel);
      rows.appendChild(tr);
    });
  }

  addForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    addError.textContent = '';
    const rule = XG.normalizeRule({ domain: domainInput.value, target: targetInput.value, enabled: true });
    if (!rule) {
      addError.textContent = '도메인(예: whatshouldipost.net)과 http(s) 주소를 올바르게 입력해 주세요.';
      return;
    }
    const existing = rules.findIndex((r) => r.domain === rule.domain && r.target === rule.target);
    if (existing >= 0) rules[existing] = rule;
    else rules.push(rule);
    domainInput.value = '';
    targetInput.value = '';
    save();
  });

  chrome.storage.local.get({ rules: [] }).then((stored) => {
    rules = XG.normalizeRules(stored.rules);
    render();
  }).catch(() => { render(); });
})();
