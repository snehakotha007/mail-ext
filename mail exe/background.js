'use strict';

const ALARM_NAME = 'mailpulse_check_deadlines';

const DEFAULT_SETTINGS = {
  enabled: true,
  notify48h: true,
  notify24h: true,
  notify3h: true
};

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(['settings', 'deadlines', 'customRules', 'categoryStats']);
  if (!existing.settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  }
  if (!existing.deadlines) {
    await chrome.storage.local.set({ deadlines: [] });
  }
  if (!existing.customRules) {
    await chrome.storage.local.set({ customRules: {} });
  }
  if (!existing.categoryStats) {
    await chrome.storage.local.set({ categoryStats: {} });
  }

  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 15 });
  await checkDeadlinesAndNotify();
});

chrome.runtime.onStartup.addListener(async () => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 15 });
  await checkDeadlinesAndNotify();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_NAME) {
    await checkDeadlinesAndNotify();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'UPSERT_DEADLINE') {
    upsertDeadline(message.payload)
      .then(() => checkDeadlinesAndNotify())
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'UPDATE_STATS') {
    chrome.storage.local
      .set({ categoryStats: message.payload || {}, lastScanAt: new Date().toISOString() })
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'CHECK_NOW') {
    checkDeadlinesAndNotify()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'TEST_NOTIFICATION') {
    chrome.notifications.create(`mailpulse_test_${Date.now()}`, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: '⏰ MailPulse Deadline Alert (Test)',
      message: '📚 NPTEL Week 4 Exam / Assignment is due in 3 hours! Don’t forget to submit.',
      priority: 2
    });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

chrome.notifications.onButtonClicked.addListener(async (notificationId, buttonIndex) => {
  if (!notificationId.startsWith('mailpulse::')) return;
  const parts = notificationId.split('::');
  const deadlineId = parts[1];

  if (buttonIndex === 0) {
    const { deadlines = [] } = await chrome.storage.local.get('deadlines');
    const updated = deadlines.map((dl) =>
      dl.id === deadlineId ? { ...dl, completed: true } : dl
    );
    await chrome.storage.local.set({ deadlines: updated });
    chrome.notifications.clear(notificationId);
    await updateBadge(updated);
  } else if (buttonIndex === 1) {
    chrome.tabs.create({ url: 'https://mail.google.com/' });
    chrome.notifications.clear(notificationId);
  }
});

async function upsertDeadline(incoming) {
  if (!incoming || !incoming.id) return;
  const { deadlines = [] } = await chrome.storage.local.get('deadlines');
  const idx = deadlines.findIndex((d) => d.id === incoming.id);
  if (idx === -1) {
    deadlines.push(incoming);
  } else {
    // Preserve completion & notifiedStages if already tracked
    deadlines[idx] = {
      ...incoming,
      completed: deadlines[idx].completed,
      notifiedStages: deadlines[idx].notifiedStages || []
    };
  }
  await chrome.storage.local.set({ deadlines });
}

async function checkDeadlinesAndNotify() {
  const { deadlines = [], settings = DEFAULT_SETTINGS } = await chrome.storage.local.get([
    'deadlines',
    'settings'
  ]);

  await updateBadge(deadlines);

  if (!settings.enabled) return;

  const now = Date.now();
  let changed = false;

  for (const dl of deadlines) {
    if (dl.completed) continue;
    const dueMs = new Date(dl.dueAt).getTime();
    if (isNaN(dueMs)) continue;

    const hoursLeft = (dueMs - now) / 3600000;
    if (hoursLeft < -2) continue; // Already passed

    const stages = Array.isArray(dl.notifiedStages) ? dl.notifiedStages : [];
    let triggerStage = null;

    if (settings.notify3h && hoursLeft <= 3 && !stages.includes('3h')) {
      triggerStage = '3h';
    } else if (settings.notify24h && hoursLeft <= 24 && hoursLeft > 3 && !stages.includes('24h')) {
      triggerStage = '24h';
    } else if (settings.notify48h && hoursLeft <= 48 && hoursLeft > 24 && !stages.includes('48h')) {
      triggerStage = '48h';
    }

    if (triggerStage) {
      const notifId = `mailpulse::${dl.id}::${triggerStage}`;
      const timeLabel = formatTimeLeft(hoursLeft);
      const dueStr = new Date(dl.dueAt).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });

      chrome.notifications.create(notifId, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: `⏰ Almost Deadline! (${timeLabel})`,
        message: `${dl.categoryIcon || '📌'} ${dl.title}\nDue: ${dueStr}`,
        priority: 2,
        requireInteraction: triggerStage === '3h',
        buttons: [{ title: 'Mark Done' }, { title: 'Open Gmail' }]
      });

      dl.notifiedStages = [...stages, triggerStage];
      changed = true;
    }
  }

  if (changed) {
    await chrome.storage.local.set({ deadlines });
  }
}

async function updateBadge(deadlines) {
  const now = Date.now();
  const urgentCount = (deadlines || []).filter((dl) => {
    if (dl.completed) return false;
    const hoursLeft = (new Date(dl.dueAt).getTime() - now) / 3600000;
    return hoursLeft >= -2 && hoursLeft <= 48;
  }).length;

  await chrome.action.setBadgeText({ text: urgentCount > 0 ? String(urgentCount) : '' });
  if (urgentCount > 0) {
    await chrome.action.setBadgeBackgroundColor({ color: '#DC2626' });
  }
}

function formatTimeLeft(hoursLeft) {
  if (hoursLeft <= 0) return 'Due now!';
  if (hoursLeft < 1) return `${Math.max(1, Math.round(hoursLeft * 60))} mins left`;
  if (hoursLeft < 24) return `${Math.round(hoursLeft)} hrs left`;
  const days = Math.round(hoursLeft / 24);
  return `${days} day${days > 1 ? 's' : ''} left`;
}
