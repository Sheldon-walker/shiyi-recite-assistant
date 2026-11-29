/* 拾忆 · 手机版数据层
 * 移植自桌面版 core.py，业务规则保持一致。
 * 数据保存在浏览器 localStorage，结构与桌面版 review_data.json 兼容，
 * 可通过设置里的导出/导入互通。
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'shiyi_mobile_data_v1';

  var APP_VERSION = '0.1.0-mobile';
  var DEFAULT_REVIEW_INTERVALS = [1, 2, 4, 7, 15];
  var EBBINGHAUS_INTERVALS = [1, 2, 4, 7, 15, 30, 60, 120, 240, 365, 730, 1095, 1825, 3650];
  var MAX_INTERVAL_NODE_COUNT = 10;
  var MAX_INTERVAL_DAY = 3650;
  var MAX_TITLE_LENGTH = 60;
  var MAX_NOTE_LENGTH = 1000;
  var MAX_RECITE_TYPE_NAME = 20;
  var MAX_TYPE_PROMPT_LENGTH = 2000;
  var MAX_CHAT_MESSAGES = 40;
  var WEEKDAYS_CN = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];

  var DEFAULT_TYPE_PROMPTS = {
    '诗词': '请简洁解析这首诗词：1）白话翻译；2）核心意象与情感；3）重点字词。分点输出，不要长篇大论。',
    '古文': '请简洁解析这段古文：1）重点实词和虚词；2）白话翻译；3）主旨。分点输出，不要长篇大论。',
    '英语单词': '请简洁解析这个英语单词：1）词根词缀拆解，说明每个部分的含义；2）同源词，每个附简短中文释义。总量控制在 15 行以内。'
  };
  var GENERIC_TYPE_PROMPT = '请简洁解析这条背诵内容的关键知识点，分点输出，不要长篇大论。';

  var DEFAULT_AI_SETTINGS = {
    apiKey: '',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    temperature: 1.0,
    topP: 1.0,
    maxTokens: 2048,
    thinking: true,
    reasoningEffort: 'high',
    webSearch: false,
    systemPrompt: '你是一位耐心、简洁的背诵助手。回答准确、条理清晰，尽量简短。',
    autoAnalyze: false
  };

  // ---------- 通用工具 ----------
  function uid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID().replace(/-/g, '');
    }
    return 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function str(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function toISO(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function today() {
    var now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function parseISO(value) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(value));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (isNaN(d.getTime())) return null;
    return d;
  }

  function addDays(date, days) {
    var d = new Date(date.getTime());
    d.setDate(d.getDate() + days);
    return d;
  }

  function diffDays(a, b) {
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  }

  function formatCNDate(date) {
    return date.getFullYear() + '年' + (date.getMonth() + 1) + '月' + date.getDate() + '日';
  }

  function formatMonthDay(date) {
    return (date.getMonth() + 1) + '月' + date.getDate() + '日';
  }

  function formatTimelineDate(date) {
    if (!date) return '日期未知';
    return date.getFullYear() + '.' + pad2(date.getMonth() + 1) + '.' + pad2(date.getDate());
  }

  function formatCreatedAt(value) {
    if (!value) return '创建时间未知';
    var d = new Date(value);
    if (isNaN(d.getTime())) return '创建时间未知';
    return '创建于 ' + d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function formatIntervalSummary(intervals) {
    return intervals.join(' / ');
  }

  // ---------- 校验与规范化 ----------
  function defaultReciteTypes() {
    return ['诗词', '古文', '英语单词'].map(function (name) {
      return { id: uid(), name: name, prompt: DEFAULT_TYPE_PROMPTS[name] };
    });
  }

  function validateIntervals(values) {
    if (!Array.isArray(values)) return [null, '复习节点必须是数字列表'];
    if (values.length < 1) return [null, '至少需要 1 个复习节点'];
    if (values.length > MAX_INTERVAL_NODE_COUNT) return [null, '最多支持 ' + MAX_INTERVAL_NODE_COUNT + ' 个复习节点'];
    var numbers = [];
    for (var i = 0; i < values.length; i++) {
      var raw = values[i];
      var number;
      if (typeof raw === 'number') {
        number = raw;
      } else if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
        number = parseInt(raw.trim(), 10);
      } else {
        return [null, '复习节点必须是正整数'];
      }
      if (!isFinite(number) || number < 1 || number > MAX_INTERVAL_DAY) {
        return [null, '复习节点应在 1 ~ ' + MAX_INTERVAL_DAY + ' 天之间'];
      }
      numbers.push(number);
    }
    if (new Set(numbers).size !== numbers.length) return [null, '复习节点不能重复'];
    for (var j = 1; j < numbers.length; j++) {
      if (numbers[j] <= numbers[j - 1]) return [null, '复习节点必须从小到大排列'];
    }
    return [numbers, ''];
  }

  function nextEbbinghausDay(days) {
    var last = 0;
    days.forEach(function (d) { if (typeof d === 'number' && d > last) last = d; });
    for (var i = 0; i < EBBINGHAUS_INTERVALS.length; i++) {
      if (EBBINGHAUS_INTERVALS[i] > last) return EBBINGHAUS_INTERVALS[i];
    }
    return Math.min(Math.max(last * 2, last + 1), MAX_INTERVAL_DAY);
  }

  function trimChatMessages(messages) {
    if (!Array.isArray(messages) || messages.length <= MAX_CHAT_MESSAGES) return messages;
    var head = messages[0] && messages[0].role === 'assistant' ? [messages[0]] : [];
    var body = messages.slice(head.length);
    var limit = MAX_CHAT_MESSAGES - head.length;
    if (body.length > limit) {
      body = body.slice(-limit);
      if (body[0] && body[0].role !== 'user') body = body.slice(1);
    }
    return head.concat(body);
  }

  function sanitizeChatMessages(raw, fallbackText) {
    var messages = [];
    if (Array.isArray(raw)) {
      raw.forEach(function (msg) {
        if (!msg || typeof msg !== 'object') return;
        var role = str(msg.role);
        var content = str(msg.content).trim();
        if (role !== 'user' && role !== 'assistant') return;
        if (!content) return;
        var entry = { role: role, content: content.slice(0, 8000) };
        var quote = str(msg.quote).trim();
        if (quote) entry.quote = quote.slice(0, 500);
        messages.push(entry);
      });
    }
    if (!messages.length) {
      var text = str(fallbackText).trim();
      if (text) messages = [{ role: 'assistant', content: text.slice(0, 8000) }];
    }
    return trimChatMessages(messages);
  }

  function normalizeAISettings(raw) {
    var settings = clone(DEFAULT_AI_SETTINGS);
    if (!raw || typeof raw !== 'object') return settings;
    ['apiKey', 'baseUrl', 'model', 'systemPrompt'].forEach(function (key) {
      if (key in raw) settings[key] = str(raw[key] || '');
    });
    if (!settings.baseUrl.trim()) settings.baseUrl = DEFAULT_AI_SETTINGS.baseUrl;
    if (!settings.model.trim()) settings.model = DEFAULT_AI_SETTINGS.model;
    settings.systemPrompt = settings.systemPrompt.slice(0, 2000);

    function num(key, low, high, asInt) {
      var value = parseFloat(raw[key]);
      if (isNaN(value)) return;
      value = Math.max(low, Math.min(high, value));
      settings[key] = asInt ? Math.round(value) : Math.round(value * 100) / 100;
    }
    num('temperature', 0, 2, false);
    num('topP', 0, 1, false);
    num('maxTokens', 256, 32768, true);
    ['thinking', 'webSearch', 'autoAnalyze'].forEach(function (key) {
      if (key in raw) settings[key] = !!raw[key];
    });
    var effort = str(raw.reasoningEffort || '').trim().toLowerCase();
    if (['low', 'high', 'max'].indexOf(effort) >= 0) settings.reasoningEffort = effort;
    return settings;
  }

  function validateReciteTypes(raw) {
    if (!Array.isArray(raw)) return [null, '背诵类型格式不正确'];
    var result = [];
    var seenIds = {};
    var seenNames = {};
    raw.forEach(function (entry) {
      if (!entry || typeof entry !== 'object') return;
      var name = str(entry.name).trim().slice(0, MAX_RECITE_TYPE_NAME);
      if (!name) { result = null; return; }
      if (seenNames[name]) { result = null; return; }
      seenNames[name] = true;
      var id = str(entry.id).trim();
      if (!id || seenIds[id]) id = uid();
      seenIds[id] = true;
      result.push({ id: id, name: name, prompt: str(entry.prompt).trim().slice(0, MAX_TYPE_PROMPT_LENGTH) });
    });
    if (!result) return [null, '类型名称不能为空或重复'];
    if (!result.length) return [null, '至少保留一个背诵类型'];
    if (result.length > 30) return [null, '背诵类型最多 30 个'];
    return [result, ''];
  }

  function normalizeType(rawType, rawCustom) {
    var value = str(rawType).trim();
    var custom = str(rawCustom).trim();
    if (value === '其他' && custom) value = custom;
    return value.slice(0, MAX_RECITE_TYPE_NAME) || null;
  }

  function typeLabel(item) {
    return normalizeType(item && item.type, item && item.customType) || '诗词';
  }

  function defaultData() {
    return {
      version: 1,
      settings: {
        appearance: 'system',
        review_intervals: DEFAULT_REVIEW_INTERVALS.slice(),
        ai: clone(DEFAULT_AI_SETTINGS),
        recite_types: defaultReciteTypes()
      },
      items: []
    };
  }

  function normalizeData(raw) {
    if (!raw || typeof raw !== 'object') return defaultData();
    var data = defaultData();
    var settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};

    if (['system', 'light', 'dark'].indexOf(settings.appearance) >= 0) {
      data.settings.appearance = settings.appearance;
    }
    var intervalsResult = validateIntervals(settings.review_intervals);
    if (intervalsResult[0]) data.settings.review_intervals = intervalsResult[0];
    data.settings.ai = normalizeAISettings(settings.ai);

    var rawItems = Array.isArray(raw.items) ? raw.items : [];
    rawItems.forEach(function (rawItem) {
      if (!rawItem || typeof rawItem !== 'object') return;
      var title = str(rawItem.title).trim();
      if (!title) return;

      var reviews = [];
      var seenDays = {};
      if (Array.isArray(rawItem.reviews)) {
        rawItem.reviews.forEach(function (rawReview) {
          if (!rawReview || typeof rawReview !== 'object') return;
          var day = rawReview.day;
          if (typeof day === 'string' && /^\d+$/.test(day.trim())) day = parseInt(day.trim(), 10);
          if (typeof day !== 'number' || day < 1 || day > MAX_INTERVAL_DAY || seenDays[day]) return;
          var due = parseISO(rawReview.date);
          if (!due) return;
          var done = !!rawReview.done;
          reviews.push({
            day: day,
            date: toISO(due),
            done: done,
            completed_at: done ? (rawReview.completed_at || null) : null
          });
          seenDays[day] = true;
        });
      }
      if (!reviews.length) return;
      reviews.sort(function (a, b) { return a.day - b.day; });

      var reviewDays = reviews.map(function (r) { return r.day; });
      var stored = validateIntervals(rawItem.interval_days)[0];
      var recordIntervals = (stored && stored.length === reviewDays.length && stored.every(function (d, i) { return d === reviewDays[i]; }))
        ? stored : reviewDays;

      var analysis = null;
      var rawAnalysis = rawItem.analysis;
      if (rawAnalysis && typeof rawAnalysis === 'object') {
        var text = str(rawAnalysis.text).trim();
        if (text) {
          analysis = {
            text: text.slice(0, 8000),
            model: str(rawAnalysis.model),
            createdAt: str(rawAnalysis.createdAt),
            messages: sanitizeChatMessages(rawAnalysis.messages, text)
          };
        }
      }

      var chat = null;
      var rawChat = rawItem.chat;
      if (rawChat && typeof rawChat === 'object') {
        var chatMessages = sanitizeChatMessages(rawChat.messages);
        if (chatMessages.length) {
          chat = {
            messages: chatMessages,
            model: str(rawChat.model),
            createdAt: str(rawChat.createdAt)
          };
        }
      }

      data.items.push({
        id: str(rawItem.id).trim() || uid(),
        title: title,
        note: str(rawItem.note || ''),
        type: normalizeType(rawItem.type, rawItem.customType) || '诗词',
        created_at: str(rawItem.created_at || ''),
        interval_days: recordIntervals,
        reviews: reviews,
        analysis: analysis,
        chat: chat
      });
    });

    // 类型列表：新格式直接校验；旧格式从 typePrompts 迁移并补齐已用类型。
    var typesResult = validateReciteTypes(settings.recite_types);
    if (typesResult[0]) {
      data.settings.recite_types = typesResult[0];
    } else {
      var types = defaultReciteTypes();
      var oldPrompts = {};
      if (settings.ai && typeof settings.ai === 'object' && settings.ai.typePrompts && typeof settings.ai.typePrompts === 'object') {
        Object.keys(settings.ai.typePrompts).forEach(function (key) {
          if (typeof settings.ai.typePrompts[key] === 'string') oldPrompts[key] = settings.ai.typePrompts[key];
        });
      }
      types.forEach(function (entry) {
        var saved = str(oldPrompts[entry.name]).trim();
        if (saved) entry.prompt = saved.slice(0, MAX_TYPE_PROMPT_LENGTH);
      });
      var known = {};
      types.forEach(function (t) { known[t.name] = true; });
      data.items.forEach(function (item) {
        if (!known[item.type]) {
          types.push({ id: uid(), name: item.type, prompt: (oldPrompts['其他'] || GENERIC_TYPE_PROMPT).slice(0, MAX_TYPE_PROMPT_LENGTH) });
          known[item.type] = true;
        }
      });
      data.settings.recite_types = types;
    }
    return data;
  }

  // ---------- Store ----------
  function load() {
    try {
      var text = global.localStorage.getItem(STORAGE_KEY);
      if (!text) return defaultData();
      return normalizeData(JSON.parse(text));
    } catch (e) {
      return defaultData();
    }
  }

  var db = load();
  var lastError = '';

  function save() {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      lastError = '';
      return true;
    } catch (e) {
      lastError = (e && e.name === 'QuotaExceededError')
        ? '存储空间已满，请删除部分内容或清理浏览器数据'
        : '保存失败：' + str(e && e.message || e);
      return false;
    }
  }

  function ok(message, extra) {
    var result = { ok: true, message: message || '', kind: 'success' };
    if (extra) Object.keys(extra).forEach(function (k) { result[k] = extra[k]; });
    return result;
  }
  function fail(message, extra) {
    var result = { ok: false, message: message, kind: 'error' };
    if (extra) Object.keys(extra).forEach(function (k) { result[k] = extra[k]; });
    return result;
  }

  function findItem(id) {
    for (var i = 0; i < db.items.length; i++) {
      if (db.items[i].id === id) return db.items[i];
    }
    return null;
  }

  function itemIntervalDays(item) {
    var reviewDays = item.reviews.map(function (r) { return r.day; }).filter(function (d) { return d >= 1 && d <= MAX_INTERVAL_DAY; });
    var unique = Array.from(new Set(reviewDays)).sort(function (a, b) { return a - b; });
    var stored = validateIntervals(item.interval_days)[0];
    return (stored && stored.length === unique.length && stored.every(function (d, i) { return d === unique[i]; }))
      ? stored : (unique.length ? unique : DEFAULT_REVIEW_INTERVALS.slice());
  }

  function itemBaseDay(item) {
    if (item.created_at) {
      var d = new Date(item.created_at);
      if (!isNaN(d.getTime())) return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
    if (item.reviews.length) {
      var first = item.reviews.slice().sort(function (a, b) { return a.day - b.day; })[0];
      var due = parseISO(first.date);
      if (due) return addDays(due, -(first.day - 1));
    }
    return today();
  }

  function pendingTasks() {
    var now = today();
    var tasks = [];
    db.items.forEach(function (item) {
      item.reviews.forEach(function (review, index) {
        if (review.done) return;
        var due = parseISO(review.date);
        if (!due || diffDays(due, now) > 0) return;
        tasks.push({ item: item, review: review, index: index, due: due });
      });
    });
    tasks.sort(function (a, b) {
      return diffDays(a.due, b.due) || str(a.item.created_at).localeCompare(str(b.item.created_at)) || a.item.title.localeCompare(b.item.title);
    });
    return tasks;
  }

  function completedTodayCount() {
    var iso = toISO(today());
    var count = 0;
    db.items.forEach(function (item) {
      item.reviews.forEach(function (review) {
        if (review.done && str(review.completed_at).indexOf(iso) === 0) count++;
      });
    });
    return count;
  }

  function itemDoneCount(item) {
    return item.reviews.filter(function (r) { return r.done; }).length;
  }

  function itemAllDone(item) {
    var total = itemIntervalDays(item).length;
    return total > 0 && itemDoneCount(item) >= total;
  }

  function typeNames() {
    return (db.settings.recite_types || defaultReciteTypes()).map(function (t) { return t.name; });
  }

  function typePrompt(name) {
    var entries = db.settings.recite_types || [];
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].name === name) return str(entries[i].prompt).trim() || GENERIC_TYPE_PROMPT;
    }
    return GENERIC_TYPE_PROMPT;
  }

  function resolveType(rawType) {
    var names = typeNames();
    var value = normalizeType(rawType);
    return names.indexOf(value) >= 0 ? value : (names[0] || '诗词');
  }

  function state() {
    var now = today();
    var pending = pendingTasks();
    var completed = completedTodayCount();
    var total = pending.length + completed;
    var percent = total ? Math.round(completed / total * 100) : 0;
    var detail = total === 0 ? '今天暂无复习安排' : (!pending.length ? '今日任务全部完成' : '还有 ' + pending.length + ' 项待完成');

    var pendingView = pending.map(function (row) {
      var overdue = diffDays(now, row.due);
      return {
        itemId: row.item.id,
        reviewIndex: row.index,
        day: row.review.day,
        date: row.review.date,
        title: row.item.title,
        note: str(row.item.note),
        type: typeLabel(row.item),
        createdText: formatCreatedAt(row.item.created_at),
        overdueDays: overdue,
        dueText: overdue === 0 ? '今天到期' : '已逾期 ' + overdue + ' 天',
        analysis: row.item.analysis,
        chat: row.item.chat
      };
    });

    var plansView = [];
    var finishedCount = 0;
    db.items.slice().sort(function (a, b) { return str(b.created_at).localeCompare(str(a.created_at)); }).forEach(function (item) {
      var intervals = itemIntervalDays(item);
      var done = itemDoneCount(item);
      var allDone = itemAllDone(item);
      if (allDone) finishedCount++;
      var nodes = item.reviews.map(function (review) {
        var due = parseISO(review.date);
        var status = 'future';
        var statusText = '待复习';
        if (review.done) { status = 'done'; statusText = '✓ 已完成'; }
        else if (due && diffDays(due, now) < 0) { status = 'overdue'; statusText = '逾期 ' + diffDays(now, due) + ' 天'; }
        else if (due && diffDays(due, now) === 0) { status = 'today'; statusText = '今天'; }
        return { day: review.day, date: review.date, dateText: formatTimelineDate(due), status: status, statusText: statusText };
      });
      plansView.push({
        id: item.id,
        title: item.title,
        note: str(item.note),
        type: typeLabel(item),
        analysis: item.analysis,
        chat: item.chat,
        createdText: formatCreatedAt(item.created_at),
        intervals: intervals,
        intervalText: formatIntervalSummary(intervals),
        baseDay: toISO(itemBaseDay(item)),
        total: intervals.length,
        done: done,
        allDone: allDone,
        nodes: nodes,
        meta: formatCreatedAt(item.created_at) + '  ·  共 ' + intervals.length + ' 个复习节点'
      });
    });

    return {
      appName: '拾忆 · 艾宾浩斯背诵助手',
      version: APP_VERSION,
      appearance: db.settings.appearance,
      today: {
        iso: toISO(now),
        cn: formatCNDate(now),
        monthDay: formatMonthDay(now),
        weekday: WEEKDAYS_CN[(now.getDay() + 6) % 7]
      },
      stats: { pending: pending.length, completed: completed, total: total, percent: percent, detail: detail },
      pending: pendingView,
      plans: plansView,
      planStats: { total: plansView.length, ongoing: plansView.length - finishedCount, finished: finishedCount },
      defaults: { intervals: DEFAULT_REVIEW_INTERVALS.slice(), maxNodes: MAX_INTERVAL_NODE_COUNT, minNodes: 1, nextDay: nextEbbinghausDay(DEFAULT_REVIEW_INTERVALS) },
      types: typeNames(),
      aiConfigured: !!str(db.settings.ai && db.settings.ai.apiKey).trim(),
      autoAnalyze: !!(db.settings.ai && db.settings.ai.autoAnalyze)
    };
  }

  // ---------- 业务操作 ----------
  function addItem(title, note, intervals, reciteType) {
    var cleanTitle = str(title).trim();
    if (!cleanTitle) return fail('请先填写背诵内容标题');
    if (cleanTitle.length > MAX_TITLE_LENGTH) return fail('标题过长，请控制在 ' + MAX_TITLE_LENGTH + ' 个字符以内');
    var cleanNote = str(note);
    if (cleanNote.length > MAX_NOTE_LENGTH) return fail('备注过长，请控制在 ' + MAX_NOTE_LENGTH + ' 个字符以内');
    var validated = validateIntervals(intervals)[0];
    if (!validated) return fail(validateIntervals(intervals)[1]);

    var baseDay = today();
    var reviews = validated.map(function (day) {
      return { day: day, date: toISO(addDays(baseDay, day - 1)), done: false, completed_at: null };
    });
    var item = {
      id: uid(),
      title: cleanTitle,
      note: cleanNote,
      type: resolveType(reciteType),
      created_at: new Date().toISOString(),
      interval_days: validated,
      reviews: reviews,
      analysis: null,
      chat: null
    };
    db.items.unshift(item);
    if (!save()) { db.items.shift(); return fail(lastError); }
    return ok('已为「' + cleanTitle + '」生成 ' + validated.length + ' 个复习节点', { view: 'today', itemId: item.id });
  }

  function updateItem(id, title, note, reciteType) {
    var item = findItem(id);
    if (!item) return fail('这条内容已经不存在，请刷新后重试');
    var cleanTitle = str(title).trim();
    if (!cleanTitle) return fail('请先填写背诵内容标题');
    if (cleanTitle.length > MAX_TITLE_LENGTH) return fail('标题过长，请控制在 ' + MAX_TITLE_LENGTH + ' 个字符以内');
    var cleanNote = str(note);
    if (cleanNote.length > MAX_NOTE_LENGTH) return fail('备注过长，请控制在 ' + MAX_NOTE_LENGTH + ' 个字符以内');
    var old = { title: item.title, note: item.note, type: item.type };
    item.title = cleanTitle;
    item.note = cleanNote;
    if (reciteType !== undefined && reciteType !== null) item.type = resolveType(reciteType);
    if (!save()) { item.title = old.title; item.note = old.note; item.type = old.type; return fail(lastError); }
    return ok('「' + cleanTitle + '」的内容已更新');
  }

  function saveIntervals(id, intervals) {
    var validated = validateIntervals(intervals)[0];
    if (!validated) return fail(validateIntervals(intervals)[1]);
    var item = findItem(id);
    if (!item) return fail('这条内容已经不存在，请刷新后重试');
    var baseDay = itemBaseDay(item);
    var oldReviews = item.reviews;
    var oldIntervals = item.interval_days;
    var oldByDay = {};
    item.reviews.forEach(function (r) { oldByDay[r.day] = r; });
    item.reviews = validated.map(function (day) {
      var old = oldByDay[day];
      var done = !!(old && old.done);
      return { day: day, date: toISO(addDays(baseDay, day - 1)), done: done, completed_at: done ? (old.completed_at || null) : null };
    });
    item.interval_days = validated.slice();
    if (!save()) { item.reviews = oldReviews; item.interval_days = oldIntervals; return fail(lastError); }
    return ok('「' + item.title + '」的时间轴已更新为 第 ' + formatIntervalSummary(validated) + ' 天');
  }

  function completeReview(id, dueISO) {
    var target = null;
    var review = null;
    var item = findItem(id);
    if (!item) return ok();
    for (var i = 0; i < item.reviews.length; i++) {
      if (item.reviews[i].date === dueISO) { review = item.reviews[i]; target = item; break; }
    }
    if (!review || review.done) return ok();
    review.done = true;
    review.completed_at = new Date().toISOString();
    if (!save()) { review.done = false; review.completed_at = null; return fail(lastError); }
    var done = itemDoneCount(target);
    var total = itemIntervalDays(target).length;
    if (done >= total) return ok('「' + target.title + '」的 ' + total + ' 次复习全部完成！');
    var next = item.reviews.slice().sort(function (a, b) { return a.day - b.day; }).filter(function (r) { return !r.done; })[0];
    if (!next) return ok('已完成「' + target.title + '」的复习');
    var nextDate = parseISO(next.date);
    if (nextDate && diffDays(nextDate, today()) < 0) return ok('已完成「' + target.title + '」第 ' + review.day + ' 天复习，还有逾期节点待补');
    if (nextDate && diffDays(nextDate, today()) === 0) return ok('已完成「' + target.title + '」第 ' + review.day + ' 天复习，今天还有节点待完成');
    return ok('已完成「' + target.title + '」第 ' + review.day + ' 天复习，下次 ' + (nextDate ? formatMonthDay(nextDate) : '稍后'));
  }

  function deleteItem(id) {
    var index = -1;
    for (var i = 0; i < db.items.length; i++) { if (db.items[i].id === id) { index = i; break; } }
    if (index < 0) return ok();
    var removed = db.items.splice(index, 1)[0];
    if (!save()) { db.items.splice(index, 0, removed); return fail(lastError); }
    return ok('已删除「' + removed.title + '」', { kind: 'warning' });
  }

  function setAppearance(mode) {
    db.settings.appearance = ['system', 'light', 'dark'].indexOf(mode) >= 0 ? mode : 'system';
    if (!save()) return fail(lastError);
    return ok();
  }

  function getAISettings() { return clone(db.settings.ai); }
  function saveAISettings(raw) {
    var settings = normalizeAISettings(raw);
    var old = db.settings.ai;
    db.settings.ai = settings;
    if (!save()) { db.settings.ai = old; return fail(lastError); }
    return ok('AI 设置已保存');
  }

  function getReciteTypes() { return clone(db.settings.recite_types); }
  function saveReciteTypes(raw) {
    var result = validateReciteTypes(raw);
    if (!result[0]) return fail(result[1]);
    var types = result[0];
    var old = db.settings.recite_types;
    var oldById = {};
    old.forEach(function (t) { oldById[t.id] = t.name; });
    var newById = {};
    types.forEach(function (t) { newById[t.id] = t.name; });
    var removedNames = {};
    Object.keys(oldById).forEach(function (id) {
      if (!newById[id]) {
        var used = db.items.filter(function (item) { return item.type === oldById[id]; }).length;
        if (used) removedNames[oldById[id]] = used;
      }
    });
    var removed = Object.keys(removedNames);
    if (removed.length) {
      return fail('类型「' + removed[0] + '」仍被 ' + removedNames[removed[0]] + ' 条内容使用，请先修改这些内容');
    }
    db.settings.recite_types = types;
    Object.keys(newById).forEach(function (id) {
      if (oldById[id] && oldById[id] !== newById[id]) {
        db.items.forEach(function (item) { if (item.type === oldById[id]) item.type = newById[id]; });
      }
    });
    if (!save()) { db.settings.recite_types = old; return fail(lastError); }
    return ok('背诵类型已保存');
  }

  function saveAnalysis(id, text, model) {
    var item = findItem(id);
    if (!item) return fail('这条内容已经不存在');
    item.analysis = {
      text: str(text),
      model: str(model),
      createdAt: new Date().toISOString(),
      messages: [{ role: 'assistant', content: str(text) }]
    };
    if (!save()) return fail(lastError);
    return ok();
  }

  function appendChat(id, question, answer, quote) {
    var item = findItem(id);
    if (!item || !item.analysis) return fail('解析不存在');
    var messages = item.analysis.messages || [];
    messages.push({ role: 'user', content: question, quote: quote || undefined });
    messages.push({ role: 'assistant', content: answer });
    item.analysis.messages = trimChatMessages(messages);
    if (!save()) return fail(lastError);
    return ok();
  }

  function saveChatMessages(id, messages, text) {
    var item = findItem(id);
    if (!item || !item.analysis) return fail('解析不存在');
    var oldMessages = item.analysis.messages;
    var oldText = item.analysis.text;
    item.analysis.messages = trimChatMessages(messages);
    if (text !== undefined) item.analysis.text = text;
    if (!save()) { item.analysis.messages = oldMessages; item.analysis.text = oldText; return fail(lastError); }
    return ok();
  }

  function deleteChatMessage(id, index) {
    var item = findItem(id);
    if (!item || !item.analysis) return fail('解析不存在');
    var messages = item.analysis.messages || [];
    var idx = Number(index);
    if (isNaN(idx) || idx < 0 || idx >= messages.length) return fail('消息序号无效');
    var msg = messages[idx];
    if (!msg || msg.role !== 'user') return fail('只能删除自己的追问');
    var removeCount = 1;
    if (messages[idx + 1] && messages[idx + 1].role === 'assistant') removeCount = 2;
    var old = messages.slice();
    messages.splice(idx, removeCount);
    item.analysis.messages = messages;
    if (!save()) { item.analysis.messages = old; return fail(lastError); }
    return ok('已删除这条消息');
  }

  // ---------- 独立对话容器（不依赖 AI 解析） ----------
  function ensureChat(id) {
    var item = findItem(id);
    if (!item) return fail('这条内容已经不存在');
    if (item.chat && typeof item.chat === 'object') return ok();
    var old = item.chat;
    item.chat = { messages: [], model: '', createdAt: new Date().toISOString() };
    if (!save()) { item.chat = old; return fail(lastError); }
    return ok();
  }

  function appendDirectChat(id, question, answer, quote, model) {
    var item = findItem(id);
    if (!item) return fail('这条内容已经不存在');
    if (!item.chat || typeof item.chat !== 'object') {
      item.chat = { messages: [], model: '', createdAt: new Date().toISOString() };
    }
    var messages = sanitizeChatMessages(item.chat.messages);
    var userMsg = { role: 'user', content: str(question).slice(0, 2000) };
    if (str(quote).trim()) userMsg.quote = str(quote).trim().slice(0, 500);
    messages.push(userMsg);
    messages.push({ role: 'assistant', content: str(answer).slice(0, 8000) });
    var old = JSON.parse(JSON.stringify(item.chat));
    item.chat.messages = trimChatMessages(messages);
    if (model) item.chat.model = str(model);
    if (!save()) { item.chat = old; return fail(lastError); }
    return ok();
  }

  function deleteSingleMessage(id, index, container) {
    var item = findItem(id);
    if (!item) return fail('这条内容已经不存在');
    container = container || 'chat';
    var holder = container === 'analysis' ? item.analysis : item.chat;
    if (!holder || typeof holder !== 'object') return fail('对话不存在');
    var messages = holder.messages || [];
    var idx = Number(index);
    if (isNaN(idx) || idx < 0 || idx >= messages.length) return fail('消息序号无效');
    var old = JSON.parse(JSON.stringify(holder));
    messages.splice(idx, 1);
    holder.messages = container === 'analysis'
      ? sanitizeChatMessages(messages, holder.text)
      : trimChatMessages(messages);
    if (!save()) {
      if (container === 'analysis') item.analysis = old; else item.chat = old;
      return fail(lastError);
    }
    return ok('已清除这条消息');
  }

  function clearChat(id) {
    var item = findItem(id);
    if (!item) return fail('这条内容已经不存在');
    var old = item.chat;
    item.chat = null;
    if (!save()) { item.chat = old; return fail(lastError); }
    return ok('已清除对话');
  }

  function clearAnalysis(id) {
    var item = findItem(id);
    if (!item) return fail('这条内容已经不存在');
    var old = item.analysis;
    item.analysis = null;
    if (!save()) { item.analysis = old; return fail(lastError); }
    return ok('已清除解析缓存');
  }

  function exportData() {
    return JSON.stringify(db, null, 2);
  }

  function importData(text) {
    var raw;
    try { raw = JSON.parse(text); } catch (e) { return fail('文件不是有效的 JSON'); }
    var normalized = normalizeData(raw);
    var old = db;
    db = normalized;
    if (!save()) { db = old; return fail(lastError); }
    return ok('数据导入成功', { count: db.items.length });
  }

  function resetData() {
    var old = db;
    db = defaultData();
    if (!save()) { db = old; return fail(lastError); }
    return ok('数据已清空');
  }

  global.Store = {
    STORAGE_KEY: STORAGE_KEY,
    APP_VERSION: APP_VERSION,
    uid: uid,
    clone: clone,
    str: str,
    toISO: toISO,
    today: today,
    addDays: addDays,
    parseISO: parseISO,
    diffDays: diffDays,
    formatCNDate: formatCNDate,
    formatMonthDay: formatMonthDay,
    formatTimelineDate: formatTimelineDate,
    formatCreatedAt: formatCreatedAt,
    validateIntervals: validateIntervals,
    nextEbbinghausDay: nextEbbinghausDay,
    sanitizeChatMessages: sanitizeChatMessages,
    defaultData: defaultData,
    normalizeData: normalizeData,
    normalizeAISettings: normalizeAISettings,
    typeLabel: typeLabel,
    typePrompt: typePrompt,
    state: state,
    findItem: findItem,
    itemBaseDay: itemBaseDay,
    itemIntervalDays: itemIntervalDays,
    ok: ok,
    fail: fail,
    addItem: addItem,
    updateItem: updateItem,
    saveIntervals: saveIntervals,
    completeReview: completeReview,
    deleteItem: deleteItem,
    setAppearance: setAppearance,
    getAISettings: getAISettings,
    saveAISettings: saveAISettings,
    getReciteTypes: getReciteTypes,
    saveReciteTypes: saveReciteTypes,
    saveAnalysis: saveAnalysis,
    appendChat: appendChat,
    saveChatMessages: saveChatMessages,
    deleteChatMessage: deleteChatMessage,
    clearAnalysis: clearAnalysis,
    ensureChat: ensureChat,
    appendDirectChat: appendDirectChat,
    deleteSingleMessage: deleteSingleMessage,
    clearChat: clearChat,
    exportData: exportData,
    importData: importData,
    resetData: resetData
  };
})(window);
