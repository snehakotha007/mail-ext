/**
 * MailPulse Content Script for Gmail (mail.google.com)
 * - Fast, non-blocking email categorization & deadline extraction
 * - Never interferes with Gmail row clicks/taps or SPA navigation
 */
(function () {
  'use strict';

  const Parser = window.MailPulseParser;
  if (!Parser) return;

  let activeFilter = 'all';
  let customRules = {};
  let scanTimer = null;
  let observer = null;
  let lastCountsSignature = '';
  const seenDeadlines = new Set();

  async function loadCustomRules() {
    try {
      const data = await chrome.storage.local.get('customRules');
      customRules = data.customRules || {};
    } catch (_err) {
      customRules = {};
    }
  }

  function pauseObserver(fn) {
    if (observer) observer.disconnect();
    try {
      fn();
    } finally {
      if (observer) {
        observer.observe(document.body, { childList: true, subtree: true });
      }
    }
  }

  function extractRowData(row) {
    const senderEl = row.querySelector('.yW span[email], .yW .yP, .yW .zF');
    const subjectEl = row.querySelector('.bog, .y6 span');
    const snippetEl = row.querySelector('.y2');

    const sender = senderEl
      ? `${senderEl.getAttribute('email') || ''} ${senderEl.textContent || ''}`.trim()
      : '';
    const subject = subjectEl ? subjectEl.textContent.trim() : '';
    const snippet = snippetEl ? snippetEl.textContent.replace(/^\s*-\s*/, '').trim() : '';

    return { sender, subject, snippet, body: '' };
  }

  function formatShortDate(isoStr) {
    const d = new Date(isoStr);
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  function processRows(forceRetag = false) {
    const rows = document.querySelectorAll('tr.zA');
    const bar = document.getElementById('mailpulse-filter-bar');

    // If user opened an email thread (no visible inbox list), hide bar and skip
    if (!rows.length) {
      if (bar) bar.style.display = 'none';
      return;
    }
    if (bar) bar.style.display = 'flex';

    const counts = {
      all: 0,
      deadlines: 0,
      study: 0,
      shopping: 0,
      finance: 0,
      work: 0,
      social: 0,
      other: 0
    };

    pauseObserver(() => {
      rows.forEach((row) => {
        counts.all += 1;

        if (forceRetag || row.dataset.mpTagged !== '1') {
          const emailData = extractRowData(row);
          const category = Parser.categorizeEmail(emailData, customRules);
          const deadline = Parser.extractDeadline(emailData, category);

          row.dataset.mailpulseCat = category.id;
          row.dataset.mailpulseHasDeadline = deadline ? '1' : '0';
          row.dataset.mpTagged = '1';

          if (deadline && !seenDeadlines.has(deadline.id)) {
            seenDeadlines.add(deadline.id);
            chrome.runtime.sendMessage({ type: 'UPSERT_DEADLINE', payload: deadline }).catch(() => {});
          }

          // Place badge inside .y6 without disturbing Gmail's click targets
          const subjectContainer = row.querySelector('.y6');
          if (subjectContainer) {
            let badge = subjectContainer.querySelector('.mailpulse-badge');
            if (!badge) {
              badge = document.createElement('span');
              badge.className = 'mailpulse-badge';
              subjectContainer.prepend(badge);
            }
            badge.textContent = `${category.icon} ${category.label}`;
            badge.style.backgroundColor = category.bgColor;
            badge.style.color = category.color;

            let dlChip = subjectContainer.querySelector('.mailpulse-deadline-chip');
            if (deadline) {
              if (!dlChip) {
                dlChip = document.createElement('span');
                dlChip.className = 'mailpulse-deadline-chip';
                badge.insertAdjacentElement('afterend', dlChip);
              }
              dlChip.textContent = `⏰ Due ${formatShortDate(deadline.dueAt)}`;
            } else if (dlChip) {
              dlChip.remove();
            }
          }
        }

        const catId = row.dataset.mailpulseCat || 'other';
        counts[catId] = (counts[catId] || 0) + 1;
        if (row.dataset.mailpulseHasDeadline === '1') {
          counts.deadlines += 1;
        }

        applyFilterToRow(row);
      });

      renderFilterBar(counts);
    });

    chrome.runtime.sendMessage({ type: 'UPDATE_STATS', payload: counts }).catch(() => {});
  }

  function applyFilterToRow(row) {
    const cat = row.dataset.mailpulseCat || 'other';
    const hasDl = row.dataset.mailpulseHasDeadline === '1';

    let visible = true;
    if (activeFilter === 'deadlines') {
      visible = hasDl;
    } else if (activeFilter !== 'all') {
      visible = cat === activeFilter;
    }

    row.classList.toggle('mailpulse-hidden-row', !visible);
  }

  function applyFilterToAll() {
    pauseObserver(() => {
      document.querySelectorAll('tr.zA').forEach(applyFilterToRow);
    });
  }

  function renderFilterBar(counts) {
    const mainEl = document.querySelector('div[role="main"]');
    if (!mainEl) return;

    const signature = `${activeFilter}|${JSON.stringify(counts)}`;
    let bar = document.getElementById('mailpulse-filter-bar');

    if (bar && signature === lastCountsSignature) {
      return;
    }
    lastCountsSignature = signature;

    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'mailpulse-filter-bar';
      mainEl.prepend(bar);
    }

    const pills = [
      { id: 'all', label: 'All Mails', icon: '📬', count: counts.all },
      { id: 'study', label: 'Study', icon: '📚', count: counts.study },
      { id: 'shopping', label: 'Shopping', icon: '🛍️', count: counts.shopping },
      { id: 'finance', label: 'Finance', icon: '💳', count: counts.finance },
      { id: 'work', label: 'Work', icon: '💼', count: counts.work },
      { id: 'social', label: 'Social', icon: '🔔', count: counts.social },
      { id: 'other', label: 'Other', icon: '📩', count: counts.other },
      { id: 'deadlines', label: 'Deadlines', icon: '⏰', count: counts.deadlines }
    ];

    bar.innerHTML = '<span class="mailpulse-bar-brand">⚡ MailPulse</span>';

    pills.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mailpulse-pill${activeFilter === p.id ? ' active' : ''}`;
      btn.innerHTML = `<span>${p.icon} ${p.label}</span><span class="mailpulse-pill-count">(${p.count || 0})</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        activeFilter = p.id;
        bar.querySelectorAll('.mailpulse-pill').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        applyFilterToAll();
      });
      bar.appendChild(btn);
    });

    const rescanBtn = document.createElement('button');
    rescanBtn.type = 'button';
    rescanBtn.className = 'mailpulse-rescan-btn';
    rescanBtn.textContent = '↻ Rescan';
    rescanBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      seenDeadlines.clear();
      lastCountsSignature = '';
      processRows(true);
      scanOpenedEmail();
    });
    bar.appendChild(rescanBtn);
  }

  /**
   * Scan opened email view for deadlines hidden inside the email body
   * (e.g., NPTEL exam schedules, assignment details).
   */
  function scanOpenedEmail() {
    const subjectEl = document.querySelector('h2.hP');
    const bodyEls = document.querySelectorAll('.a3s.aiL');
    if (!subjectEl || !bodyEls.length) return;

    const subject = subjectEl.textContent.trim();
    const senderEl = document.querySelector('.gD');
    const sender = senderEl
      ? `${senderEl.getAttribute('email') || ''} ${senderEl.textContent || ''}`.trim()
      : '';
    const bodyText = Array.from(bodyEls)
      .map((el) => el.innerText || el.textContent || '')
      .join('\n')
      .slice(0, 5000);

    const emailData = { subject, sender, snippet: '', body: bodyText };
    const category = Parser.categorizeEmail(emailData, customRules);
    const deadline = Parser.extractDeadline(emailData, category);

    if (deadline && !seenDeadlines.has(deadline.id)) {
      seenDeadlines.add(deadline.id);
      chrome.runtime.sendMessage({ type: 'UPSERT_DEADLINE', payload: deadline }).catch(() => {});
    }
  }

  function scanAll(force = false) {
    processRows(force);
    scanOpenedEmail();
  }

  function scheduleScan() {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => scanAll(false), 600);
  }

  async function init() {
    await loadCustomRules();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.customRules) {
        customRules = changes.customRules.newValue || {};
        lastCountsSignature = '';
        scanAll(true);
      }
    });

    observer = new MutationObserver(() => {
      scheduleScan();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    window.addEventListener('hashchange', () => {
      setTimeout(() => scanAll(false), 350);
    });

    setTimeout(() => scanAll(false), 1200);
  }

  init();
})();
