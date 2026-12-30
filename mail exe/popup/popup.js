'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  const tabs = document.querySelectorAll('.tab');
  const panels = document.querySelectorAll('.tab-panel');

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('active'));
      panels.forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });

  document.getElementById('open-gmail-btn').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://mail.google.com/' });
  });

  await renderDeadlines();
  await renderCategories();
  await renderSettings();
  setupAddDeadlineForm();
  setupCustomRuleForm();
  setupSettingsHandlers();
});

function formatCountdown(dueAt) {
  const hours = (new Date(dueAt).getTime() - Date.now()) / 3600000;
  if (hours < 0) return { text: 'Passed', level: 'done' };
  if (hours <= 24) {
    const h = Math.max(1, Math.round(hours));
    return { text: hours < 1 ? 'Due < 1 hr' : `${h} hr${h > 1 ? 's' : ''} left`, level: 'urgent' };
  }
  if (hours <= 48) {
    return { text: `${Math.round(hours)} hrs left`, level: 'soon' };
  }
  const days = Math.round(hours / 24);
  return { text: `${days} day${days > 1 ? 's' : ''} left`, level: 'normal' };
}

async function renderDeadlines() {
  const { deadlines = [] } = await chrome.storage.local.get('deadlines');
  const listEl = document.getElementById('deadlines-list');
  const summaryEl = document.getElementById('deadline-summary');

  const sorted = [...deadlines].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
  });

  const activeCount = sorted.filter((d) => !d.completed).length;
  summaryEl.textContent = `${activeCount} active deadline${activeCount === 1 ? '' : 's'}`;

  if (!sorted.length) {
    listEl.innerHTML = `
      <div class="empty-state">
        No deadlines detected yet.<br/>
        Open <strong>Gmail</strong> so MailPulse can scan your Study, NPTEL, Exam, and Bill emails — or click <strong>+ Add Deadline</strong> above!
      </div>
    `;
    return;
  }

  listEl.innerHTML = '';
  sorted.forEach((dl) => {
    const { text, level } = dl.completed ? { text: 'Done', level: 'done' } : formatCountdown(dl.dueAt);
    const card = document.createElement('div');
    card.className = `dl-card ${level}`;
    const dueStr = new Date(dl.dueAt).toLocaleString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });

    card.innerHTML = `
      <div class="dl-top">
        <div class="dl-title">${dl.categoryIcon || '📌'} ${escapeHtml(dl.title)}</div>
        <span class="dl-badge">${text}</span>
      </div>
      <div class="dl-meta">Due: ${dueStr}</div>
      <div class="dl-actions">
        <button class="dl-btn toggle-done">${dl.completed ? '↩ Reopen' : '✓ Mark Done'}</button>
        <button class="dl-btn delete-dl">🗑 Delete</button>
      </div>
    `;

    card.querySelector('.toggle-done').addEventListener('click', async () => {
      const updated = deadlines.map((item) =>
        item.id === dl.id ? { ...item, completed: !item.completed } : item
      );
      await chrome.storage.local.set({ deadlines: updated });
      chrome.runtime.sendMessage({ type: 'CHECK_NOW' }).catch(() => {});
      await renderDeadlines();
    });

    card.querySelector('.delete-dl').addEventListener('click', async () => {
      const updated = deadlines.filter((item) => item.id !== dl.id);
      await chrome.storage.local.set({ deadlines: updated });
      chrome.runtime.sendMessage({ type: 'CHECK_NOW' }).catch(() => {});
      await renderDeadlines();
    });

    listEl.appendChild(card);
  });
}

function setupAddDeadlineForm() {
  const form = document.getElementById('add-deadline-form');
  const toggleBtn = document.getElementById('toggle-add-btn');
  const cancelBtn = document.getElementById('cancel-add-btn');

  toggleBtn.addEventListener('click', () => form.classList.toggle('hidden'));
  cancelBtn.addEventListener('click', () => form.classList.add('hidden'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('dl-title').value.trim();
    const catId = document.getElementById('dl-category').value;
    const dueVal = document.getElementById('dl-due').value;
    if (!title || !dueVal) return;

    const icons = { study: '📚', shopping: '🛍️', finance: '💳', work: '💼', other: '📩' };
    const newDl = {
      id: `dl_manual_${Date.now()}`,
      title,
      categoryId: catId,
      categoryLabel: catId,
      categoryIcon: icons[catId] || '📌',
      dueAt: new Date(dueVal).toISOString(),
      sourceSubject: title,
      sourceSender: 'Manual Entry',
      context: title,
      completed: false,
      notifiedStages: [],
      createdAt: new Date().toISOString()
    };

    await chrome.runtime.sendMessage({ type: 'UPSERT_DEADLINE', payload: newDl });
    form.reset();
    form.classList.add('hidden');
    await renderDeadlines();
  });
}

async function renderCategories() {
  const { categoryStats = {}, customRules = {} } = await chrome.storage.local.get([
    'categoryStats',
    'customRules'
  ]);

  const cats = [
    { id: 'study', label: '📚 Study' },
    { id: 'shopping', label: '🛍️ Shopping' },
    { id: 'finance', label: '💳 Finance' },
    { id: 'work', label: '💼 Work' },
    { id: 'social', label: '🔔 Social' },
    { id: 'other', label: '📩 Other' }
  ];

  const statsEl = document.getElementById('category-stats');
  statsEl.innerHTML = cats
    .map(
      (c) => `
      <div class="stat-item">
        <span>${c.label}</span>
        <span class="stat-count">${categoryStats[c.id] || 0}</span>
      </div>
    `
    )
    .join('');

  const rulesEl = document.getElementById('custom-rules-list');
  rulesEl.innerHTML = '';
  Object.entries(customRules).forEach(([catId, keywords]) => {
    (keywords || []).forEach((kw) => {
      const tag = document.createElement('span');
      tag.className = 'rule-tag';
      tag.innerHTML = `${escapeHtml(catId)}: ${escapeHtml(kw)} <button title="Remove">×</button>`;
      tag.querySelector('button').addEventListener('click', async () => {
        const updated = { ...customRules };
        updated[catId] = (updated[catId] || []).filter((k) => k !== kw);
        await chrome.storage.local.set({ customRules: updated });
        await renderCategories();
      });
      rulesEl.appendChild(tag);
    });
  });
}

function setupCustomRuleForm() {
  const form = document.getElementById('add-rule-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cat = document.getElementById('rule-cat').value;
    const kw = document.getElementById('rule-keyword').value.trim().toLowerCase();
    if (!kw) return;

    const { customRules = {} } = await chrome.storage.local.get('customRules');
    const existing = Array.isArray(customRules[cat]) ? customRules[cat] : [];
    if (!existing.includes(kw)) {
      customRules[cat] = [...existing, kw];
      await chrome.storage.local.set({ customRules });
    }
    document.getElementById('rule-keyword').value = '';
    await renderCategories();
  });
}

async function renderSettings() {
  const { settings = { enabled: true, notify48h: true, notify24h: true, notify3h: true } } =
    await chrome.storage.local.get('settings');

  document.getElementById('set-enabled').checked = !!settings.enabled;
  document.getElementById('set-48h').checked = !!settings.notify48h;
  document.getElementById('set-24h').checked = !!settings.notify24h;
  document.getElementById('set-3h').checked = !!settings.notify3h;
}

function setupSettingsHandlers() {
  const ids = ['set-enabled', 'set-48h', 'set-24h', 'set-3h'];
  ids.forEach((id) => {
    document.getElementById(id).addEventListener('change', async () => {
      const settings = {
        enabled: document.getElementById('set-enabled').checked,
        notify48h: document.getElementById('set-48h').checked,
        notify24h: document.getElementById('set-24h').checked,
        notify3h: document.getElementById('set-3h').checked
      };
      await chrome.storage.local.set({ settings });
      showStatus('Settings saved!');
    });
  });

  document.getElementById('check-now-btn').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'CHECK_NOW' });
    showStatus('Checked all deadlines!');
  });

  document.getElementById('test-notif-btn').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'TEST_NOTIFICATION' });
    showStatus('Test notification sent!');
  });
}

function showStatus(msg) {
  const el = document.getElementById('settings-status');
  el.textContent = msg;
  setTimeout(() => {
    el.textContent = '';
  }, 2500);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
