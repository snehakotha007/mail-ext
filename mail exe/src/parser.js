/**
 * MailPulse Parser: Categorizes emails and extracts deadline dates/times
 * (including NPTEL, exam, assignment, and bill due dates).
 */
(function (root) {
  'use strict';

  const DEFAULT_CATEGORIES = [
    {
      id: 'study',
      label: 'Study',
      icon: '📚',
      color: '#4F46E5',
      bgColor: '#EEF2FF',
      keywords: [
        'nptel', 'swayam', 'iit', 'coursera', 'udemy', 'edx', 'khan academy',
        'leetcode', 'hackerrank', 'assignment', 'exam', 'quiz', 'syllabus',
        'lecture', 'semester', 'university', 'college', 'course', 'submission',
        'viva', 'grade', 'certificate', 'proctored', 'hall ticket', 'admit card',
        'scholarship', 'google classroom', 'moodle', 'canvas', 'blackboard',
        'midterm', 'final exam', 'webinar', 'workshop', 'tuition', 'homework'
      ]
    },
    {
      id: 'shopping',
      label: 'Shopping',
      icon: '🛍️',
      color: '#059669',
      bgColor: '#ECFDF5',
      keywords: [
        'amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'swiggy',
        'zomato', 'blinkit', 'zepto', 'order confirmed', 'your order', 'shipped',
        'delivered', 'out for delivery', 'tracking', 'dispatched', 'invoice',
        'cart', 'wishlist', 'refund', 'return', 'ekart', 'delhivery', 'bluedart',
        'dtdc', 'cashback', 'mega sale', 'coupon', 'promo code', 'receipt'
      ]
    },
    {
      id: 'finance',
      label: 'Finance & Bills',
      icon: '💳',
      color: '#D97706',
      bgColor: '#FFFBEB',
      keywords: [
        'bank', 'hdfc', 'icici', 'sbi', 'axis', 'kotak', 'upi', 'paytm',
        'phonepe', 'gpay', 'statement', 'emi', 'credit card', 'debit card',
        'electricity', 'broadband', 'jio', 'airtel', 'recharge', 'income tax',
        'gst', 'insurance', 'premium', 'bill due', 'payment due', 'overdue',
        'minimum due', 'auto-debit', 'transaction alert'
      ]
    },
    {
      id: 'work',
      label: 'Work & Jobs',
      icon: '💼',
      color: '#0284C7',
      bgColor: '#F0F9FF',
      keywords: [
        'linkedin', 'naukri', 'indeed', 'internshala', 'interview', 'offer letter',
        'job application', 'recruiter', 'shortlisted', 'assessment', 'github',
        'jira', 'slack', 'zoom meeting', 'microsoft teams', 'google meet',
        'resume', 'onboarding', 'payroll', 'timesheet'
      ]
    },
    {
      id: 'social',
      label: 'Social & Updates',
      icon: '🔔',
      color: '#9333EA',
      bgColor: '#FAF5FF',
      keywords: [
        'youtube', 'instagram', 'twitter', 'reddit', 'newsletter', 'digest',
        'subscription', 'spotify', 'netflix', 'prime video', 'hotstar', 'discord'
      ]
    }
  ];

  const OTHER_CATEGORY = {
    id: 'other',
    label: 'Other',
    icon: '📩',
    color: '#6B7280',
    bgColor: '#F3F4F6'
  };

  const MONTHS = {
    jan: 0, january: 0,
    feb: 1, february: 1,
    mar: 2, march: 2,
    apr: 3, april: 3,
    may: 4,
    jun: 5, june: 5,
    jul: 6, july: 6,
    aug: 7, august: 7,
    sep: 8, sept: 8, september: 8,
    oct: 9, october: 9,
    nov: 10, november: 10,
    dec: 11, december: 11
  };

  const WEEKDAYS = {
    sunday: 0, sun: 0,
    monday: 1, mon: 1,
    tuesday: 2, tue: 2, tues: 2,
    wednesday: 3, wed: 3,
    thursday: 4, thu: 4, thurs: 4,
    friday: 5, fri: 5,
    saturday: 6, sat: 6
  };

  const DEADLINE_TRIGGERS = [
    'deadline',
    'due date',
    'due by',
    'due on',
    'is due',
    'last date',
    'submit by',
    'submit before',
    'submission closes',
    'ends on',
    'closing date',
    'expires on',
    'exam date',
    'exam on',
    'exam will be',
    'exam is on',
    'test on',
    'quiz on',
    'assignment',
    'registration closes',
    'register by',
    'pay by',
    'bill due',
    'payment due',
    'valid till',
    'valid until'
  ];

  /**
   * Categorize an email based on subject, sender, and body/snippet.
   * Supports custom user rules merged with defaults.
   */
  function categorizeEmail(email, customRules) {
    const text = `${email.subject || ''} ${email.sender || ''} ${email.snippet || ''} ${email.body || ''}`.toLowerCase();
    const categories = mergeCategories(customRules);

    let bestMatch = null;
    let bestScore = 0;

    for (const cat of categories) {
      let score = 0;
      for (const kw of cat.keywords) {
        const keyword = kw.toLowerCase().trim();
        if (!keyword) continue;
        if (text.includes(keyword)) {
          // Subject or sender matches carry higher weight
          const inSubject = (email.subject || '').toLowerCase().includes(keyword);
          const inSender = (email.sender || '').toLowerCase().includes(keyword);
          score += inSubject ? 3 : inSender ? 2 : 1;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestMatch = cat;
      }
    }

    return bestMatch || OTHER_CATEGORY;
  }

  function mergeCategories(customRules) {
    if (!customRules || typeof customRules !== 'object') {
      return DEFAULT_CATEGORIES;
    }
    return DEFAULT_CATEGORIES.map((cat) => {
      const extra = Array.isArray(customRules[cat.id]) ? customRules[cat.id] : [];
      return {
        ...cat,
        keywords: [...cat.keywords, ...extra]
      };
    });
  }

  /**
   * Parse time like "23:59", "11:59 PM", "5 PM" from a string snippet.
   */
  function parseTime(str) {
    const m24 = str.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    const m12 = str.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i);

    if (m12) {
      let hours = parseInt(m12[1], 10);
      const mins = m12[2] ? parseInt(m12[2], 10) : 0;
      const period = m12[3].toLowerCase();
      if (period === 'pm' && hours !== 12) hours += 12;
      if (period === 'am' && hours === 12) hours = 0;
      return { hours, mins };
    }
    if (m24) {
      return {
        hours: parseInt(m24[1], 10),
        mins: parseInt(m24[2], 10)
      };
    }
    return { hours: 23, mins: 59 };
  }

  /**
   * Extract an explicit or relative deadline Date from text.
   */
  function parseDateFromText(text, refDate) {
    const now = refDate ? new Date(refDate) : new Date();
    const lower = text.toLowerCase();

    // 1. YYYY-MM-DD
    let match = lower.match(/\b(202\d)-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/);
    if (match) {
      const time = parseTime(lower);
      return new Date(
        parseInt(match[1], 10),
        parseInt(match[2], 10) - 1,
        parseInt(match[3], 10),
        time.hours,
        time.mins
      );
    }

    // 2. DD Mon YYYY or DDth Month YYYY (e.g., "14 Jan 2026", "14th January, 2026")
    match = lower.match(
      /\b(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[,\s]+(202\d)\b/
    );
    if (match) {
      const time = parseTime(lower);
      return new Date(
        parseInt(match[3], 10),
        MONTHS[match[2]],
        parseInt(match[1], 10),
        time.hours,
        time.mins
      );
    }

    // 3. Mon DD, YYYY (e.g., "Jan 14, 2026")
    match = lower.match(
      /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[,\s]+(202\d)\b/
    );
    if (match) {
      const time = parseTime(lower);
      return new Date(
        parseInt(match[3], 10),
        MONTHS[match[1]],
        parseInt(match[2], 10),
        time.hours,
        time.mins
      );
    }

    // 4. DD/MM/YYYY or DD-MM-YYYY
    match = lower.match(/\b(0?[1-9]|[12]\d|3[01])[\/\-](0?[1-9]|1[0-2])[\/\-](202\d)\b/);
    if (match) {
      const time = parseTime(lower);
      return new Date(
        parseInt(match[3], 10),
        parseInt(match[2], 10) - 1,
        parseInt(match[1], 10),
        time.hours,
        time.mins
      );
    }

    // 5. DD Mon or Mon DD without year (e.g., "14 Jan", "Jan 14")
    match = lower.match(
      /\b(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/
    );
    if (match) {
      const time = parseTime(lower);
      const day = parseInt(match[1], 10);
      const month = MONTHS[match[2]];
      let year = now.getFullYear();
      const candidate = new Date(year, month, day, time.hours, time.mins);
      if (candidate.getTime() < now.getTime() - 30 * 86400000) {
        candidate.setFullYear(year + 1);
      }
      return candidate;
    }

    match = lower.match(
      /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?\b/
    );
    if (match) {
      const time = parseTime(lower);
      const month = MONTHS[match[1]];
      const day = parseInt(match[2], 10);
      let year = now.getFullYear();
      const candidate = new Date(year, month, day, time.hours, time.mins);
      if (candidate.getTime() < now.getTime() - 30 * 86400000) {
        candidate.setFullYear(year + 1);
      }
      return candidate;
    }

    // 6. Relative dates: today, tomorrow, this <weekday>, next <weekday>, this week
    if (/\btoday\b/.test(lower)) {
      const time = parseTime(lower);
      return new Date(now.getFullYear(), now.getMonth(), now.getDate(), time.hours, time.mins);
    }

    if (/\btomorrow\b/.test(lower)) {
      const time = parseTime(lower);
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, time.hours, time.mins);
      return d;
    }

    const weekdayMatch = lower.match(
      /\b(?:this|next|on)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/
    );
    if (weekdayMatch) {
      const targetDay = WEEKDAYS[weekdayMatch[1]];
      const currentDay = now.getDay();
      let diff = (targetDay - currentDay + 7) % 7;
      if (diff === 0 && lower.includes('next')) diff = 7;
      const time = parseTime(lower);
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff, time.hours, time.mins);
    }

    if (/\bthis week\b/.test(lower)) {
      // Default to upcoming Sunday 23:59 for "this week" exam/assignment reminders
      const currentDay = now.getDay();
      const diff = (7 - currentDay) % 7;
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff, 23, 59);
    }

    return null;
  }

  /**
   * Check if an email contains a deadline and extract structured info.
   */
  function extractDeadline(email, category, refDate) {
    const fullText = `${email.subject || ''}\n${email.snippet || ''}\n${email.body || ''}`;
    const lower = fullText.toLowerCase();

    const hasTrigger = DEADLINE_TRIGGERS.some((t) => lower.includes(t));
    if (!hasTrigger) {
      return null;
    }

    // Try extracting date from sentences containing a trigger first
    const sentences = fullText.split(/[\n.!?]+/);
    let dueDate = null;
    let matchedContext = '';

    for (const sentence of sentences) {
      const sLower = sentence.toLowerCase();
      if (DEADLINE_TRIGGERS.some((t) => sLower.includes(t))) {
        const parsed = parseDateFromText(sentence, refDate);
        if (parsed && !isNaN(parsed.getTime())) {
          dueDate = parsed;
          matchedContext = sentence.trim();
          break;
        }
      }
    }

    // Fallback: search whole text
    if (!dueDate) {
      dueDate = parseDateFromText(fullText, refDate);
      matchedContext = email.subject || '';
    }

    if (!dueDate || isNaN(dueDate.getTime())) {
      return null;
    }

    // Ignore deadlines more than 7 days in the past (old archived emails)
    const now = refDate ? new Date(refDate) : new Date();
    if (dueDate.getTime() < now.getTime() - 7 * 86400000) {
      return null;
    }

    const cleanId = createDeadlineId(email.subject || '', dueDate.toISOString());

    return {
      id: cleanId,
      title: buildDeadlineTitle(email.subject || '', matchedContext),
      categoryId: category ? category.id : 'other',
      categoryLabel: category ? category.label : 'Other',
      categoryIcon: category ? category.icon : '📩',
      dueAt: dueDate.toISOString(),
      sourceSubject: email.subject || '(No Subject)',
      sourceSender: email.sender || 'Unknown',
      context: matchedContext.slice(0, 180),
      completed: false,
      notifiedStages: [],
      createdAt: new Date().toISOString()
    };
  }

  function buildDeadlineTitle(subject, context) {
    const cleanSubject = subject.replace(/^(re|fwd|fw):\s*/i, '').trim();
    if (cleanSubject.length > 0 && cleanSubject.length <= 75) {
      return cleanSubject;
    }
    return (cleanSubject || context || 'Upcoming Deadline').slice(0, 75);
  }

  function createDeadlineId(subject, isoDate) {
    const key = `${subject.toLowerCase().trim()}|${isoDate.slice(0, 10)}`;
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = (hash << 5) - hash + key.charCodeAt(i);
      hash |= 0;
    }
    return `dl_${Math.abs(hash)}`;
  }

  const MailPulseParser = {
    DEFAULT_CATEGORIES,
    OTHER_CATEGORY,
    categorizeEmail,
    extractDeadline,
    parseDateFromText,
    mergeCategories
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MailPulseParser;
  } else {
    root.MailPulseParser = MailPulseParser;
  }
})(typeof window !== 'undefined' ? window : globalThis);
