/* 拾忆 · 手机版界面与交互 */
(function () {
  'use strict';

  var S = window.Store;
  var AI = window.AI;
  var state = null;
  var currentView = 'today';
  var planSearch = '';
  var typeFilter = '全部';
  var theme = 'system';
  var chat = { id: null, quote: '', editIndex: undefined, busy: false };
  var sheetState = null;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(value) {
    return S.str(value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function inlineMarkdown(text) {
    return text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>');
  }

  function renderMarkdown(text) {
    var lines = esc(text).split(/\r?\n/);
    var html = [];
    var inList = false;
    function closeList() { if (inList) { html.push('</ul>'); inList = false; } }
    lines.forEach(function (rawLine) {
      var line = rawLine.replace(/\s+$/, '');
      if (!line.trim()) { closeList(); return; }
      var heading = line.match(/^\s*#{1,6}\s+(.+)$/);
      if (heading) { closeList(); html.push('<h4 class="md-heading">' + inlineMarkdown(heading[1]) + '</h4>'); return; }
      var boldOnly = line.match(/^\s*\*\*(.+?)\*\*\s*[:：]?\s*$/);
      if (boldOnly) { closeList(); html.push('<h4 class="md-heading">' + inlineMarkdown(boldOnly[1]) + '</h4>'); return; }
      var bullet = line.match(/^\s*[-*+]\s+(.+)$/);
      if (bullet) {
        if (!inList) { html.push('<ul class="md-list">'); inList = true; }
        html.push('<li>' + inlineMarkdown(bullet[1]) + '</li>');
        return;
      }
      var ordered = line.match(/^\s*\d+[.、)）]\s+(.+)$/);
      if (ordered) {
        if (!inList) { html.push('<ul class="md-list">'); inList = true; }
        html.push('<li>' + inlineMarkdown(ordered[1]) + '</li>');
        return;
      }
      closeList();
      html.push('<p class="md-p">' + inlineMarkdown(line) + '</p>');
    });
    closeList();
    return html.join('');
  }

  function toast(message, kind) {
    var host = $('#toast-host');
    var el = document.createElement('div');
    el.className = 'toast' + (kind && kind !== 'success' ? ' ' + kind : '');
    el.textContent = message;
    host.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .25s';
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 260);
    }, 2300);
  }

  function handleResult(result, opts) {
    opts = opts || {};
    if (!result) return;
    if (result.message) toast(result.message, result.kind);
    if (result.ok) {
      if (opts.closeSheet) closeSheet();
      refresh();
    }
  }

  function applyTheme() {
    var mode = theme;
    if (mode === 'system') {
      mode = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', mode);
    var meta = $('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', mode === 'dark' ? '#0F1117' : '#5E54E8');
  }

  function loadTheme() {
    try {
      var raw = localStorage.getItem('shiyi_mobile_theme');
      theme = raw || 'system';
    } catch (e) { theme = 'system'; }
    applyTheme();
  }

  // ---------- 渲染各视图 ----------
  function renderHero() {
    var st = state.stats;
    var today = state.today;
    return '<div class="hero-card">' +
      '<div class="hero-top">' +
        '<div>' +
          '<div class="hero-date">' + esc(today.cn) + ' · ' + esc(today.weekday) + '</div>' +
          '<div class="hero-title">' + esc(st.detail) + '</div>' +
        '</div>' +
        '<div class="hero-count">' + st.completed + '<small>/ ' + st.total + ' 已完成</small></div>' +
      '</div>' +
      '<div class="hero-bar"><div class="hero-bar-inner" style="width:' + st.percent + '%"></div></div>' +
      '<div class="hero-foot"><span>待复习 ' + st.pending + ' 项</span><span>完成度 ' + st.percent + '%</span></div>' +
    '</div>';
  }

  function renderToday() {
    var pending = state.pending;
    var seen = {};
    var cards = pending.map(function (task) {
      var first = !seen[task.itemId];
      seen[task.itemId] = true;
      return '<article class="card">' +
        '<div class="card-head"><h3 class="card-title">' + esc(task.title) + '</h3>' +
        (first && !task.analysis ? '<button class="btn sm" data-action="analyze" data-id="' + esc(task.itemId) + '">AI 解析</button>' : '') +
        (first ? '<button class="btn sm" data-action="start-chat" data-id="' + esc(task.itemId) + '">对话</button>' : '') +
        '</div>' +
        '<div class="badges"><span class="badge">' + esc(task.type) + '</span>' +
        '<span class="badge accent">第 ' + task.day + ' 天</span>' +
        '<span class="badge ' + (task.overdueDays > 0 ? 'orange' : 'green') + '">' + esc(task.dueText) + '</span>' +
        '<button class="btn sm ghost" data-action="edit" data-id="' + esc(task.itemId) + '" style="min-height:0;padding:3px 4px">编辑</button>' +
        '</div>' +
        (task.note ? '<p class="card-note">' + esc(task.note) + '</p>' : '') +
        '<div class="task-actions">' +
          '<button class="btn green block" data-action="complete" data-id="' + esc(task.itemId) + '" data-date="' + esc(task.date) + '">✓ 完成复习</button>' +
        '</div>' +
        (first && task.analysis ? '<div class="task-actions"><button class="btn block" data-action="open-chat" data-id="' + esc(task.itemId) + '">查看 AI 解析 · 追问</button></div>' : '') +
      '</article>';
    }).join('');

    var empty;
    if (!cards) {
      empty = state.stats.total > 0
        ? '<div class="empty"><div class="ico green">✓</div><h3>今天全部完成，做得漂亮</h3><p>已完成的复习会自动从今日待办移除，可在「计划」查看进度。</p>' +
          '<div class="btn-row"><button class="btn primary" data-action="add">＋ 添加背诵</button><button class="btn" data-view="all">查看全部计划</button></div></div>'
        : '<div class="empty"><div class="ico">＋</div><h3>今天还没有复习内容</h3><p>添加一项背诵内容，系统会自动排好复习时间轴。</p>' +
          '<div class="btn-row"><button class="btn primary" data-action="add">＋ 添加背诵</button></div></div>';
    }

    return '<div class="section-head"><h2>待复习内容</h2><span class="count">' + pending.length + ' 项 · 按到期排序</span></div>' +
      (cards || empty);
  }

  function filteredPlans() {
    var keyword = planSearch.trim().toLowerCase();
    return state.plans.filter(function (plan) {
      if (typeFilter !== '全部' && plan.type !== typeFilter) return false;
      if (!keyword) return true;
      return [plan.title, plan.note || '', plan.type].some(function (f) { return S.str(f).toLowerCase().indexOf(keyword) >= 0; });
    });
  }

  function planCardHtml(plan) {
    var nodes = plan.nodes.map(function (n) {
      return '<div class="tnode ' + n.status + '"><div class="d">第 ' + n.day + ' 天</div><div class="dt">' + esc(n.dateText) + '</div><div class="st">' + esc(n.statusText) + '</div></div>';
    }).join('');
    var percent = plan.total ? Math.round(plan.done / plan.total * 100) : 0;
    return '<article class="card">' +
      '<div class="card-head"><h3 class="card-title">' + esc(plan.title) + '</h3>' +
      '<span class="badge ' + (plan.allDone ? 'green' : 'accent') + '">' + (plan.allDone ? '✓ 已完成' : plan.done + ' / ' + plan.total) + '</span></div>' +
      '<div class="badges"><span class="badge">' + esc(plan.type) + '</span><span class="meta-text">' + esc(plan.createdText) + '</span></div>' +
      (plan.note ? '<p class="card-note">' + esc(plan.note) + '</p>' : '') +
      '<div class="timeline">' + nodes + '</div>' +
      '<div class="progress-line"><span>进度</span><span class="track"><i style="width:' + percent + '%"></i></span><span>' + plan.done + '/' + plan.total + '</span></div>' +
      '<div class="task-actions">' +
        (plan.analysis ? '<button class="btn sm" data-action="open-chat" data-id="' + esc(plan.id) + '">AI 解析</button>'
          : '<button class="btn sm" data-action="analyze" data-id="' + esc(plan.id) + '">AI 解析</button>') +
        '<button class="btn sm" data-action="start-chat" data-id="' + esc(plan.id) + '">对话</button>' +
        '<button class="btn sm" data-action="edit" data-id="' + esc(plan.id) + '">编辑</button>' +
        '<button class="btn sm" data-action="timeline" data-id="' + esc(plan.id) + '">时间轴</button>' +
        '<button class="btn sm danger" data-action="delete" data-id="' + esc(plan.id) + '">删除</button>' +
      '</div>' +
    '</article>';
  }

  function renderAll() {
    var types = ['全部'].concat(state.types);
    var chips = types.map(function (t) {
      return '<button class="chip ' + (typeFilter === t ? 'active' : '') + '" data-action="type-filter" data-value="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');
    var plans = filteredPlans();
    var list = plans.length
      ? plans.map(planCardHtml).join('')
      : '<div class="empty"><div class="ico">▤</div><h3>' + (planSearch || typeFilter !== '全部' ? '没有匹配的内容' : '还没有背诵计划') + '</h3>' +
        '<p>' + (planSearch || typeFilter !== '全部' ? '试试别的关键词或清除筛选。' : '添加第一项内容后，这里会展示每一条复习时间轴。') + '</p>' +
        '<div class="btn-row">' + (planSearch || typeFilter !== '全部' ? '<button class="btn" data-action="reset-filters">清除筛选</button>' : '<button class="btn primary" data-action="add">＋ 添加背诵</button>') + '</div></div>';

    return '<div class="section-head"><h2>全部计划</h2><span class="count">共 ' + plans.length + ' 项</span></div>' +
      '<div class="search-row"><input class="search-input" id="plan-search" type="search" placeholder="搜索标题 / 备注 / 类型" value="' + esc(planSearch) + '"></div>' +
      '<div class="type-chips">' + chips + '</div>' +
      list;
  }

  function renderStats() {
    var ps = state.planStats;
    var st = state.stats;
    var totalReviews = state.plans.reduce(function (sum, p) { return sum + p.total; }, 0);
    var doneReviews = state.plans.reduce(function (sum, p) { return sum + p.done; }, 0);
    var overall = totalReviews ? Math.round(doneReviews / totalReviews * 100) : 0;
    var itemPercent = ps.total ? Math.round(ps.finished / ps.total * 100) : 0;
    return '<div class="section-head"><h2>学习统计</h2><span class="count">坚持就是胜利</span></div>' +
      '<div class="stat-grid">' +
        '<div class="stat-box"><div class="k">背诵计划</div><div class="v">' + ps.total + '<small> 项</small></div></div>' +
        '<div class="stat-box"><div class="k">全部完成</div><div class="v">' + ps.finished + '<small> 项</small></div></div>' +
        '<div class="stat-box"><div class="k">今日待复习</div><div class="v">' + st.pending + '<small> 项</small></div></div>' +
        '<div class="stat-box"><div class="k">今日已完成</div><div class="v">' + st.completed + '<small> 项</small></div></div>' +
      '</div>' +
      '<div class="card"><h3 class="card-title" style="font-size:14px;margin-bottom:14px">复习节点完成度</h3>' +
        '<div class="bar-list">' +
          '<div class="bar-item"><div class="lbl"><span>全部节点</span><span>' + doneReviews + ' / ' + totalReviews + '（' + overall + '%）</span></div><div class="track"><i style="width:' + overall + '%"></i></div></div>' +
          '<div class="bar-item"><div class="lbl"><span>完成全部复习的内容</span><span>' + ps.finished + ' / ' + ps.total + '（' + itemPercent + '%）</span></div><div class="track"><i style="width:' + itemPercent + '%"></i></div></div>' +
        '</div>' +
      '</div>' +
      '<div class="card"><h3 class="card-title" style="font-size:14px;margin-bottom:8px">复习规则</h3>' +
        '<p class="card-note">每条内容按「第 1 / 2 / 4 / 7 / 15 天」自动生成复习节点，漏掉的节点不会消失，会以「逾期」状态继续出现在今日待办。</p>' +
      '</div>';
  }

  function renderSettings() {
    var ai = S.getAISettings();
    var reminderCfg = window.Reminder ? window.Reminder.load() : { enabled: false, time: '08:00', message: '' };
    return '<div class="section-head"><h2>设置</h2><span class="count">数据仅存于本机</span></div>' +
      '<div class="card">' +
        '<h3 class="card-title" style="font-size:14px;margin-bottom:8px">AI 解析</h3>' +
        '<p class="card-note">' + (state.aiConfigured ? '✓ 已配置 DeepSeek API Key' : '尚未配置 API Key，配置后可使用 AI 解析与追问。') + '</p>' +
        '<div class="task-actions"><button class="btn primary block" data-action="ai-settings">配置 AI 与解析提示词</button></div>' +
      '</div>' +
      '<div class="card">' +
        '<h3 class="card-title" style="font-size:14px;margin-bottom:8px">背诵类型</h3>' +
        '<p class="card-note">当前 ' + state.types.length + ' 种：' + esc(state.types.join('、')) + '</p>' +
        '<div class="task-actions"><button class="btn block" data-action="types-settings">管理背诵类型（添加 / 删除 / 改名）</button></div>' +
      '</div>' +
      '<div class="card">' +
        '<h3 class="card-title" style="font-size:14px;margin-bottom:8px">背诵提醒</h3>' +
        '<p class="card-note">' + (reminderCfg.enabled ? '已开启 · 每天 ' + reminderCfg.time : '未开启，可设置每天定时提醒背诵') + '</p>' +
        '<div class="task-actions"><button class="btn block" data-action="reminder-settings">设置提醒时间</button></div>' +
      '</div>' +
      '<div class="card">' +
        '<h3 class="card-title" style="font-size:14px;margin-bottom:8px">外观</h3>' +
        '<div class="type-picker">' +
          ['light', 'dark', 'system'].map(function (m) {
            return '<button class="type-opt ' + (theme === m ? 'active' : '') + '" data-action="set-theme" data-value="' + m + '">' + ({ light: '浅色', dark: '深色', system: '跟随系统' })[m] + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<h3 class="card-title" style="font-size:14px;margin-bottom:8px">数据管理</h3>' +
        '<p class="card-note">手机版数据保存在本浏览器中，与电脑版结构兼容，可导出后导入电脑版使用。</p>' +
        '<div class="btn-row" style="margin-top:12px">' +
          '<button class="btn sm" data-action="export-data">导出备份</button>' +
          '<button class="btn sm" data-action="import-data">导入数据</button>' +
          '<button class="btn sm danger" data-action="reset-data">清空数据</button>' +
        '</div>' +
      '</div>' +
      '<div class="card about-block">' +
        '<div class="about-logo">忆</div>' +
        '<h3>拾忆</h3>' +
        '<p>艾宾浩斯背诵助手 · 手机版<br>版本 ' + esc(S.APP_VERSION) + '<br>把遗忘曲线装进口袋</p>' +
      '</div>';
  }

  function render() {
    var content = $('#content');
    var html = currentView === 'today' ? renderToday()
      : currentView === 'all' ? renderAll()
      : currentView === 'stats' ? renderStats()
      : renderSettings();
    content.innerHTML = html;

    var heroHost = $('#hero');
    if (heroHost) heroHost.innerHTML = currentView === 'today' ? renderHero() : '';

    $$('.tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-view') === currentView);
    });
    var dot = $('#tab-dot');
    if (dot) dot.hidden = !(state && state.stats.pending > 0);
    var sub = $('#topbar-sub');
    if (sub) sub.textContent = currentView === 'today' ? state.today.monthDay + ' · ' + state.today.weekday : '艾宾浩斯背诵助手';
    if (currentView === 'all') {
      var input = $('#plan-search');
      if (input) {
        input.addEventListener('input', function (e) {
          planSearch = e.target.value;
          var caret = e.target.selectionStart;
          var list = renderAll();
          content.innerHTML = list;
          var newInput = $('#plan-search');
          if (newInput) { newInput.focus(); newInput.setSelectionRange(caret, caret); }
        });
      }
    }
  }

  function refresh() {
    state = S.state();
    render();
  }

  // ---------- 抽屉 ----------
  function showSheet(title, bodyHtml, footHtml, opts) {
    opts = opts || {};
    var layer = $('#sheet-layer');
    layer.innerHTML = '<div class="sheet">' +
      '<div class="sheet-head"><h3>' + esc(title) + '</h3><button class="sheet-close" data-action="close-sheet" aria-label="关闭">×</button></div>' +
      '<div class="sheet-body">' + bodyHtml + '</div>' +
      (footHtml ? '<div class="sheet-foot">' + footHtml + '</div>' : '') +
      '</div>';
    layer.hidden = false;
    sheetState = opts || {};
    document.body.style.overflow = 'hidden';
  }

  function closeSheet() {
    var layer = $('#sheet-layer');
    layer.hidden = true;
    layer.innerHTML = '';
    sheetState = null;
    document.body.style.overflow = '';
  }

  function readIntervalInputs() {
    return $$('.interval-row input').map(function (i) { return i.value.trim(); });
  }

  function renderIntervalPreview() {
    var values = readIntervalInputs();
    var result = S.validateIntervals(values);
    var preview = $('.interval-preview');
    if (!preview) return;
    if (result[0]) {
      var base = S.today();
      var text = result[0].map(function (d) { return '第' + d + '天 ' + S.formatMonthDay(S.addDays(base, d - 1)); }).join('　');
      preview.textContent = '对应日期：' + text;
      preview.style.color = 'var(--muted)';
    } else {
      preview.textContent = result[1];
      preview.style.color = 'var(--red)';
    }
  }

  function intervalRows(values) {
    return values.map(function (v) {
      return '<div class="interval-row"><input type="text" inputmode="numeric" value="' + esc(v) + '" aria-label="复习天数"><button class="rm" data-action="remove-interval" aria-label="删除节点">×</button></div>';
    }).join('');
  }

  function openAddSheet() {
    var defaults = state.defaults;
    var body = '<div class="field"><label>背诵内容标题（必填）</label><input type="text" id="f-title" maxlength="60" placeholder="例如：静夜思 / abandon"></div>' +
      '<div class="field"><label>备注（可选）</label><textarea id="f-note" maxlength="1000" placeholder="可写下出处、释义或想记住的要点"></textarea></div>' +
      '<div class="field"><label>背诵类型</label><div class="type-picker" id="f-types">' +
        state.types.map(function (t, i) { return '<button class="type-opt ' + (i === 0 ? 'active' : '') + '" data-action="pick-type" data-value="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="field"><label>复习时间轴（天）</label><div id="f-intervals">' + intervalRows(defaults.intervals) + '</div>' +
        '<div class="btn-row" style="margin-top:8px"><button class="btn sm" data-action="add-interval">＋ 增加节点</button></div>' +
        '<div class="interval-preview"></div>' +
        '<p class="field-help">第 1 天 = 添加当天。节点须为递增正整数，最多 ' + defaults.maxNodes + ' 个。</p>' +
      '</div>';
    var foot = '<button class="btn" data-action="close-sheet">取消</button><button class="btn primary" data-action="submit-add">添加并生成计划</button>';
    showSheet('添加背诵', body, foot);
    renderIntervalPreview();
    setTimeout(function () { var t = $('#f-title'); if (t) t.focus(); }, 100);
  }

  function openEditSheet(id) {
    var item = S.findItem(id);
    if (!item) { toast('这条内容已经不存在', 'error'); return; }
    var body = '<div class="field"><label>背诵内容标题</label><input type="text" id="f-title" maxlength="60" value="' + esc(item.title) + '"></div>' +
      '<div class="field"><label>备注</label><textarea id="f-note" maxlength="1000">' + esc(item.note) + '</textarea></div>' +
      '<div class="field"><label>背诵类型</label><div class="type-picker" id="f-types">' +
        state.types.map(function (t) { return '<button class="type-opt ' + (item.type === t ? 'active' : '') + '" data-action="pick-type" data-value="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') +
      '</div></div>' +
      '<p class="field-help">标题、备注和类型的修改不会影响已有的复习进度与时间轴。</p>';
    var foot = '<button class="btn" data-action="close-sheet">取消</button><button class="btn primary" data-action="submit-edit" data-id="' + esc(id) + '">保存修改</button>';
    showSheet('编辑内容', body, foot);
  }

  function openTimelineSheet(id) {
    var item = S.findItem(id);
    if (!item) { toast('这条内容已经不存在', 'error'); return; }
    var intervals = S.itemIntervalDays(item);
    var base = S.itemBaseDay(item);
    var dates = intervals.map(function (d) { return S.formatMonthDay(S.addDays(base, d - 1)); }).join('　');
    var body = '<p class="field-help" style="margin-bottom:12px">以最初添加日期（' + esc(S.formatTimelineDate(base)) + '）为基准重算，当前日期：' + esc(dates) + '。保留的节点会继承完成状态。</p>' +
      '<div class="field"><label>复习时间轴（天）</label><div id="f-intervals">' + intervalRows(intervals) + '</div>' +
        '<div class="btn-row" style="margin-top:8px"><button class="btn sm" data-action="add-interval">＋ 增加节点</button></div>' +
        '<div class="interval-preview"></div></div>';
    var foot = '<button class="btn" data-action="close-sheet">取消</button><button class="btn primary" data-action="submit-timeline" data-id="' + esc(id) + '">保存时间轴</button>';
    showSheet('编辑时间轴', body, foot);
    renderIntervalPreview();
  }

  function openAISettingsSheet() {
    var ai = S.getAISettings();
    var types = S.getReciteTypes();
    var body = '<div class="setting-group"><h4>接口配置</h4>' +
      '<div class="field"><label>DeepSeek API Key</label><input type="password" id="ai-key" value="' + esc(ai.apiKey) + '" placeholder="sk-..."><p class="field-help">Key 只保存在本机浏览器，不会上传。请勿在公共设备上填写。</p></div>' +
      '<div class="field"><label>API 地址</label><input type="text" id="ai-base" value="' + esc(ai.baseUrl) + '"></div>' +
      '<div class="field"><label>模型</label><input type="text" id="ai-model" value="' + esc(ai.model) + '"></div>' +
      '</div>' +
      '<div class="setting-group"><h4>生成参数</h4>' +
      '<div class="switch-row"><div class="switch-label">深度思考<small>启用 reasoning 模型思考过程</small></div><label class="switch"><input type="checkbox" id="ai-thinking" ' + (ai.thinking ? 'checked' : '') + '><span class="slider"></span></label></div>' +
      '<div class="field"><label>思考强度（low / high / max）</label><input type="text" id="ai-effort" value="' + esc(ai.reasoningEffort) + '"></div>' +
      '<div class="switch-row"><div class="switch-label">联网搜索<small>思考模式下可进行多步搜索</small></div><label class="switch"><input type="checkbox" id="ai-web" ' + (ai.webSearch ? 'checked' : '') + '><span class="slider"></span></label></div>' +
      '<div class="field"><label>max_tokens</label><input type="text" inputmode="numeric" id="ai-maxtokens" value="' + esc(ai.maxTokens) + '"></div>' +
      '<div class="field"><label>temperature（非思考模式）</label><input type="text" id="ai-temp" value="' + esc(ai.temperature) + '"></div>' +
      '<div class="field"><label>top_p（非思考模式）</label><input type="text" id="ai-topp" value="' + esc(ai.topP) + '"></div>' +
      '</div>' +
      '<div class="setting-group"><h4>系统提示词</h4>' +
      '<div class="field"><textarea id="ai-system" style="min-height:76px">' + esc(ai.systemPrompt) + '</textarea></div>' +
      '</div>' +
      '<div class="setting-group"><h4>解析提示词</h4><div id="prompt-editors">' +
      types.map(function (t) { return promptEditorHtml(t); }).join('') +
      '</div>' +
      '<p class="field-help" style="margin-top:8px">这里只编辑每种类型的解析提示词，类型本身请在「设置 → 背诵类型」中添加、删除或改名。类型提示词只在首次生成解析时生效，后续追问统一使用系统提示词。</p>' +
      '</div>';
    var foot = '<button class="btn" data-action="test-ai">测试连接</button><button class="btn primary" data-action="save-ai">保存设置</button>';
    showSheet('AI 设置', body, foot);
  }

  // 提示词编辑（AI 设置内）：只读类型名，只改提示词
  function promptEditorHtml(t) {
    return '<div class="type-editor-item" data-type-id="' + esc(t.id) + '">' +
      '<div class="te-name-static">' + esc(t.name) + '</div>' +
      '<textarea class="te-prompt" placeholder="该类型的解析提示词">' + esc(t.prompt) + '</textarea>' +
      '</div>';
  }

  // 类型管理（独立入口）：只管名称的增删改，提示词在 AI 设置里编辑
  function typeEditorHtml(t) {
    return '<div class="type-editor-item" data-type-id="' + esc(t.id) + '" data-prompt="' + esc(t.prompt || '') + '">' +
      '<div class="row"><input type="text" class="te-name" maxlength="20" value="' + esc(t.name) + '" placeholder="类型名称"><button class="del" data-action="del-type" aria-label="删除类型">×</button></div>' +
      '</div>';
  }

  function openReminderSheet() {
    var cfg = window.Reminder ? window.Reminder.load() : { enabled: false, time: '08:00', message: '' };
    var supported = window.Reminder ? window.Reminder.available() : false;
    var body = (supported ? '' : '<div class="field-help" style="margin-bottom:14px;color:var(--orange)">当前是浏览器预览，本地通知仅在安装的 APK 内可用；这里仍可保存设置。</div>') +
      '<div class="switch-row"><div class="switch-label">每天提醒背诵<small>到点后手机弹通知，即使没打开应用也会提醒</small></div>' +
      '<label class="switch"><input type="checkbox" id="rem-enabled" ' + (cfg.enabled ? 'checked' : '') + '><span class="slider"></span></label></div>' +
      '<div class="field" style="margin-top:16px"><label>提醒时间</label><input type="time" id="rem-time" value="' + esc(cfg.time) + '"></div>' +
      '<div class="field"><label>提醒文案（可选，留空则自动按待复习数生成）</label><input type="text" id="rem-msg" maxlength="100" value="' + esc(cfg.message) + '" placeholder="例如：该背古诗啦～"></div>' +
      '<p class="field-help">首次开启时系统会询问通知权限，请允许。首次开启后从第二天起按设定时间重复提醒；修改设置后会立即按新时间重新排期。</p>' +
      '<div class="btn-row" style="margin-top:12px"><button class="btn sm" data-action="reminder-test">发送测试通知</button></div>';
    var foot = '<button class="btn" data-action="close-sheet">取消</button><button class="btn primary" data-action="save-reminder">保存设置</button>';
    showSheet('背诵提醒', body, foot);
  }

  function openTypesSheet() {
    var types = S.getReciteTypes();
    var body = '<div id="type-editors">' +
      types.map(function (t) { return typeEditorHtml(t); }).join('') +
      '</div><button class="btn sm" data-action="add-type" style="margin-top:4px">＋ 添加类型</button>' +
      '<p class="field-help" style="margin-top:8px">改名会同步更新已用这条类型的内容；正在使用中的类型不能直接删除，需先改掉那些内容的类型。</p>';
    var foot = '<button class="btn" data-action="close-sheet">取消</button><button class="btn primary" data-action="save-types">保存类型</button>';
    showSheet('管理背诵类型', body, foot);
  }

  function collectPromptEditors() {
    return $$('#prompt-editors .type-editor-item').map(function (el) {
      var original = S.getReciteTypes().filter(function (t) { return t.id === el.getAttribute('data-type-id'); })[0] || {};
      return {
        id: el.getAttribute('data-type-id'),
        name: original.name || '',
        prompt: $('.te-prompt', el).value.trim()
      };
    });
  }

  function collectTypeEditors() {
    var existing = S.getReciteTypes();
    return $$('#type-editors .type-editor-item').map(function (el) {
      var id = el.getAttribute('data-type-id');
      var old = existing.filter(function (t) { return t.id === id; })[0] || {};
      return {
        id: id,
        name: $('.te-name', el).value.trim(),
        prompt: old.prompt || el.getAttribute('data-prompt') || ''
      };
    });
  }

  function openConfirm(title, message, actionLabel, callback) {
    var body = '<p class="card-note" style="font-size:14px;line-height:1.7">' + esc(message) + '</p>';
    var foot = '<button class="btn" data-action="close-sheet">取消</button><button class="btn danger" data-action="confirm-yes">' + esc(actionLabel) + '</button>';
    showSheet(title, body, foot);
    sheetState = { confirm: callback };
  }

  // ---------- AI 对话 ----------
  function openChat(id, container) {
    var item = S.findItem(id);
    if (!item) { toast('这条内容已经不存在', 'error'); return; }
    container = container || 'analysis';
    if (container === 'analysis' && !item.analysis) { toast('请先生成 AI 解析', 'error'); return; }
    if (container === 'chat') {
      var ensured = S.ensureChat(id);
      if (!ensured.ok) { toast(ensured.message, 'error'); return; }
    }
    chat = { id: id, container: container, quote: '', editIndex: undefined, busy: false };
    var layer = $('#chat-layer');
    layer.hidden = false;
    document.body.style.overflow = 'hidden';
    renderChat(true);
  }

  function closeChat() {
    $('#chat-layer').hidden = true;
    document.body.style.overflow = '';
    chat.id = null;
    refresh();
  }

  function renderChat(scrollToBottom) {
    var item = S.findItem(chat.id);
    if (!item) return closeChat();
    var isChat = chat.container === 'chat';
    var holder = isChat ? item.chat : item.analysis;
    if (!holder) return closeChat();
    var messages = (holder.messages && holder.messages.length)
      ? holder.messages.filter(function (m) { return m && S.str(m.content).trim(); })
      : (isChat ? [] : [{ role: 'assistant', content: holder.text }]);
    var html = messages.map(function (msg, index) {
      var isUser = msg.role === 'user';
      return '<div class="msg-row ' + msg.role + '">' +
        '<div class="msg-bubble">' +
          (msg.quote ? '<div class="msg-quote">' + esc(msg.quote) + '</div>' : '') +
          '<div class="chat-content">' + renderMarkdown(msg.content) + '</div>' +
          '<div class="msg-actions">' +
            (isUser
              ? '<button class="msg-action" data-action="msg-edit" data-index="' + index + '">编辑</button><button class="msg-action danger" data-action="msg-delete" data-index="' + index + '">删除</button>'
              : (isChat ? '' : '<button class="msg-action" data-action="msg-regenerate" data-index="' + index + '">重新生成</button>') +
                '<button class="msg-action danger" data-action="msg-clear" data-index="' + index + '">清除缓存</button>') +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('');
    if (!messages.length) {
      html = '<div class="chat-empty">还没有对话，直接输入问题开始吧。</div>';
    }

    var head = '<div class="chat-head">' +
      '<button class="chat-back" data-action="close-chat" aria-label="返回">‹</button>' +
      '<div class="chat-head-title"><strong>' + esc(item.title) + '</strong><span>' + esc(item.type) + ' · ' + esc(holder.model || 'DeepSeek') + '</span></div>' +
      (isChat ? '<button class="chat-clear-all" data-action="msg-clear-all">清除</button>' : '') +
      '</div>';
    var compose = '<div class="chat-compose">' +
      (chat.editIndex !== undefined ? '<div class="edit-notice"><span>正在编辑第 ' + (chat.editIndex + 1) + ' 条消息</span><button data-action="cancel-edit">取消</button></div>' : '') +
      (chat.quote ? '<div class="quote-preview"><span>引用</span><span class="qt">' + esc(chat.quote) + '</span><button data-action="clear-quote">取消</button></div>' : '') +
      '<div class="chat-input-row"><textarea class="chat-input" id="chat-input" rows="1" placeholder="' + (isChat ? '就这条背诵内容提问…' : '就这段解析追问…') + '"></textarea>' +
      '<button class="chat-send" data-action="chat-send" ' + (chat.busy ? 'disabled' : '') + '>发送</button></div>' +
      '<div class="chat-hint">' + (isChat ? '对话会带上这条内容的标题和备注作为背景。' : '追问会调用 DeepSeek 接口') + '，按用量计费</div>' +
      '</div>';
    var layer = $('#chat-layer');
    layer.innerHTML = head + '<div class="chat-messages" id="chat-messages">' + html + '</div>' + compose;
    if (scrollToBottom !== false) {
      var box = $('#chat-messages');
      if (box) box.scrollTop = box.scrollHeight;
    }
  }

  function setBusy(busy) {
    chat.busy = busy;
    var btn = $('.chat-send');
    if (btn) btn.disabled = busy;
    var box = $('#chat-messages');
    if (box) {
      var typing = $('.typing', box);
      if (busy && !typing) {
        var row = document.createElement('div');
        row.className = 'msg-row assistant';
        row.innerHTML = '<div class="msg-bubble"><div class="typing"><i></i><i></i><i></i></div></div>';
        row.setAttribute('data-typing', '1');
        box.appendChild(row);
        box.scrollTop = box.scrollHeight;
      } else if (!busy && typing) {
        typing.parentNode.remove();
      }
    }
  }

  function chatAction(action, index) {
    if (chat.busy) return;
    var input = $('#chat-input');
    var text = input ? input.value.trim() : '';
    var promise;
    var isChat = chat.container === 'chat';
    if (action === 'chat-send') {
      if (!text) { toast('请输入内容', 'error'); return; }
      if (!isChat && chat.editIndex !== undefined) {
        promise = AI.editChat(chat.id, chat.editIndex, text);
      } else if (isChat) {
        promise = AI.chatDirect(chat.id, text, chat.quote);
      } else {
        promise = AI.chatAnalysis(chat.id, text, chat.quote);
      }
    } else if (action === 'msg-regenerate') {
      promise = AI.regenerateMessage(chat.id, index);
    } else if (action === 'msg-edit') {
      var item = S.findItem(chat.id);
      var holder = item && (isChat ? item.chat : item.analysis);
      var msg = holder && holder.messages[index];
      if (!msg) return;
      chat.editIndex = index;
      renderChat(false);
      var box = $('#chat-input');
      if (box) { box.value = msg.content; box.focus(); }
      return;
    } else if (action === 'msg-delete') {
      var result = isChat
        ? S.deleteSingleMessage(chat.id, index, 'chat')
        : S.deleteChatMessage(chat.id, index);
      toast(result.message, result.ok ? 'success' : 'error');
      renderChat(false);
      return;
    } else if (action === 'msg-clear') {
      var r = S.deleteSingleMessage(chat.id, index, isChat ? 'chat' : 'analysis');
      toast(r.message, r.ok ? 'success' : 'error');
      renderChat(false);
      return;
    } else if (action === 'msg-clear-all') {
      openConfirm('清除整段对话', '这会清空这条内容的所有对话记录，确定吗？', '确定清除', function () {
        var r = S.clearChat(chat.id);
        toast(r.message, r.ok ? 'success' : 'error');
        renderChat(false);
      });
      return;
    } else if (action === 'cancel-edit') {
      chat.editIndex = undefined;
      renderChat(false);
      return;
    } else if (action === 'clear-quote') {
      chat.quote = '';
      renderChat(false);
      return;
    }
    if (!promise) return;
    setBusy(true);
    promise.then(function (result) {
      setBusy(false);
      if (result.ok) {
        chat.quote = '';
        chat.editIndex = undefined;
        renderChat(true);
        if (result.message) toast(result.message);
      } else {
        toast(result.message || '操作失败', 'error');
        renderChat(false);
      }
      refresh();
    }).catch(function (err) {
      setBusy(false);
      toast(err && err.message || '操作失败', 'error');
      renderChat(false);
    });
  }

  // ---------- 划词引用 ----------
  function setupSelection() {
    document.addEventListener('selectionchange', function () {
      var sel = window.getSelection && window.getSelection();
      if (!sel || sel.isCollapsed || !chat.id) { hideQuoteToolbar(); return; }
      var range = sel.getRangeAt(0);
      var container = range.commonAncestorContainer;
      var node = container.nodeType === 1 ? container : container.parentElement;
      var content = node && node.closest ? node.closest('.chat-content') : null;
      if (!content || !content.closest('.msg-row.assistant')) { hideQuoteToolbar(); return; }
      var text = range.toString().trim() || (range.cloneContents().textContent || '').trim();
      if (!text || text.length < 2) { hideQuoteToolbar(); return; }
      var rect = range.getBoundingClientRect();
      var bar = $('#quote-toolbar');
      bar.hidden = false;
      bar.style.left = Math.min(window.innerWidth - 45, Math.max(45, rect.left + rect.width / 2)) + 'px';
      bar.style.top = Math.max(46, rect.top - 4) + 'px';
      bar.setAttribute('data-quote', text.slice(0, 500));
    });
  }

  function hideQuoteToolbar() {
    var bar = $('#quote-toolbar');
    if (bar) bar.hidden = true;
  }

  // ---------- 事件委托 ----------
  function onClick(e) {
    var target = e.target.closest('[data-action],[data-view]');
    if (!target) {
      if (!e.target.closest('#quote-toolbar')) hideQuoteToolbar();
      return;
    }
    var action = target.getAttribute('data-action');
    var view = target.getAttribute('data-view');
    var id = target.getAttribute('data-id');

    if (view) {
      currentView = view;
      try { history.replaceState(null, '', '#' + view); } catch (e) {}
      render();
      $('#content').scrollTop = 0;
      return;
    }

    switch (action) {
      case 'add': openAddSheet(); break;
      case 'edit': openEditSheet(id); break;
      case 'timeline': openTimelineSheet(id); break;
      case 'close-sheet': closeSheet(); break;
      case 'open-settings': currentView = 'settings'; render(); break;
      case 'toggle-theme':
        theme = theme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('shiyi_mobile_theme', theme); } catch (err) {}
        applyTheme();
        toast('已切换为' + (theme === 'dark' ? '深色' : '浅色') + '主题');
        break;
      case 'set-theme':
        theme = target.getAttribute('data-value');
        try { localStorage.setItem('shiyi_mobile_theme', theme); } catch (err) {}
        applyTheme();
        render();
        break;
      case 'complete':
        handleResult(S.completeReview(id, target.getAttribute('data-date')));
        break;
      case 'delete': {
        var item = S.findItem(id);
        if (!item) return;
        openConfirm('删除内容', '确定删除「' + item.title + '」吗？该内容的全部复习进度和 AI 解析也会被删除，此操作不可撤销。', '确认删除', function () {
          handleResult(S.deleteItem(id));
        });
        break;
      }
      case 'pick-type':
        $$('#f-types .type-opt').forEach(function (b) { b.classList.remove('active'); });
        target.classList.add('active');
        break;
      case 'add-interval': {
        var box = $('#f-intervals');
        if (!box) return;
        var current = readIntervalInputs().map(Number).filter(function (n) { return !isNaN(n); });
        var next = current.length ? S.nextEbbinghausDay(current) : S.state().defaults.intervals[0];
        box.insertAdjacentHTML('beforeend', intervalRows([next]));
        renderIntervalPreview();
        break;
      }
      case 'remove-interval': {
        var row = target.closest('.interval-row');
        if (row && $$('.interval-row').length > 1) { row.remove(); renderIntervalPreview(); }
        else toast('至少保留一个复习节点', 'error');
        break;
      }
      case 'submit-add': {
        var title = ($('#f-title') || {}).value || '';
        var note = ($('#f-note') || {}).value || '';
        var active = $('#f-types .type-opt.active');
        var type = active ? active.getAttribute('data-value') : null;
        handleResult(S.addItem(title, note, readIntervalInputs(), type), { closeSheet: true });
        break;
      }
      case 'submit-edit': {
        var title = ($('#f-title') || {}).value || '';
        var note = ($('#f-note') || {}).value || '';
        var active = $('#f-types .type-opt.active');
        handleResult(S.updateItem(id, title, note, active ? active.getAttribute('data-value') : null), { closeSheet: true });
        break;
      }
      case 'submit-timeline':
        handleResult(S.saveIntervals(id, readIntervalInputs()), { closeSheet: true });
        break;
      case 'type-filter':
        typeFilter = target.getAttribute('data-value');
        render();
        break;
      case 'reset-filters':
        typeFilter = '全部';
        planSearch = '';
        render();
        break;
      case 'analyze': {
        var btn = target;
        btn.disabled = true;
        btn.textContent = '生成中…';
        AI.generateAnalysis(id).then(function (result) {
          btn.disabled = false;
          btn.textContent = 'AI 解析';
          if (result.ok) {
            toast(result.cached ? '已有解析缓存' : (result.message || '解析已生成'));
            refresh();
            if (!result.cached) openChat(id);
          } else toast(result.message || '生成失败', 'error');
        });
        break;
      }
      case 'open-chat': openChat(id, 'analysis'); break;
      case 'start-chat': openChat(id, 'chat'); break;
      case 'close-chat': closeChat(); break;
      case 'chat-send':
      case 'msg-regenerate':
      case 'msg-edit':
      case 'msg-delete':
      case 'msg-clear':
      case 'msg-clear-all':
      case 'cancel-edit':
      case 'clear-quote':
        chatAction(action, target.getAttribute('data-index'));
        break;
      case 'quote-ask': {
        var text = $('#quote-toolbar').getAttribute('data-quote') || '';
        hideQuoteToolbar();
        chat.quote = text;
        renderChat(false);
        var input = $('#chat-input');
        if (input) input.focus();
        break;
      }
      case 'ai-settings': openAISettingsSheet(); break;
      case 'types-settings': openTypesSheet(); break;
      case 'reminder-settings': openReminderSheet(); break;
      case 'save-reminder': {
        var cfg = window.Reminder.save({
          enabled: !!($('#rem-enabled') || {}).checked,
          time: ($('#rem-time') || {}).value || '08:00',
          message: ($('#rem-msg') || {}).value || ''
        });
        var btn = target;
        btn.disabled = true;
        window.Reminder.reschedule(state.stats.pending).then(function (result) {
          btn.disabled = false;
          toast(result.message, result.ok ? 'success' : 'error');
          if (result.ok) closeSheet();
          refresh();
        });
        break;
      }
      case 'reminder-test': {
        var testBtn = target;
        testBtn.disabled = true;
        window.Reminder.sendTest().then(function (result) {
          testBtn.disabled = false;
          toast(result.message, result.ok ? 'success' : 'error');
        });
        break;
      }
      case 'save-types':
        handleResult(S.saveReciteTypes(collectTypeEditors()), { closeSheet: true });
        break;
      case 'save-ai': {
        var settings = {
          apiKey: ($('#ai-key') || {}).value || '',
          baseUrl: ($('#ai-base') || {}).value || '',
          model: ($('#ai-model') || {}).value || '',
          thinking: !!($('#ai-thinking') || {}).checked,
          reasoningEffort: ($('#ai-effort') || {}).value || 'high',
          webSearch: !!($('#ai-web') || {}).checked,
          maxTokens: ($('#ai-maxtokens') || {}).value || 2048,
          temperature: ($('#ai-temp') || {}).value || 1,
          topP: ($('#ai-topp') || {}).value || 1,
          systemPrompt: ($('#ai-system') || {}).value || '',
          autoAnalyze: (S.getAISettings()).autoAnalyze
        };
        var typeResult = S.saveReciteTypes(collectPromptEditors());
        if (!typeResult.ok) { toast(typeResult.message, 'error'); return; }
        handleResult(S.saveAISettings(settings), { closeSheet: true });
        break;
      }
      case 'test-ai': {
        var btn = target;
        btn.disabled = true;
        btn.textContent = '测试中…';
        AI.testConnection().then(function (result) {
          btn.disabled = false;
          btn.textContent = '测试连接';
          toast(result.message, result.ok ? 'success' : 'error');
        });
        break;
      }
      case 'add-type': {
        var editors = $('#type-editors');
        if (editors) editors.insertAdjacentHTML('beforeend', typeEditorHtml({ id: S.uid(), name: '', prompt: '请简洁解析这条背诵内容的关键知识点，分点输出，不要长篇大论。' }));
        break;
      }
      case 'del-type': {
        var el = target.closest('.type-editor-item');
        if (el && $$('#type-editors .type-editor-item').length > 1) el.remove();
        else toast('至少保留一个背诵类型', 'error');
        break;
      }
      case 'confirm-yes': {
        var cb = sheetState && sheetState.confirm;
        if (cb) { closeSheet(); cb(); }
        break;
      }
      case 'export-data': {
        var text = S.exportData();
        var blob = new Blob([text], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = '拾忆备份-' + S.toISO(S.today()) + '.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        toast('备份文件已导出');
        break;
      }
      case 'import-data': {
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.addEventListener('change', function () {
          var file = input.files && input.files[0];
          if (!file) return;
          var reader = new FileReader();
          reader.onload = function () {
            var result = S.importData(String(reader.result));
            toast(result.message, result.ok ? 'success' : 'error');
            if (result.ok) refresh();
          };
          reader.readAsText(file);
        });
        input.click();
        break;
      }
      case 'reset-data':
        openConfirm('清空数据', '将删除本机浏览器中的全部背诵计划和 AI 设置，此操作不可撤销。建议先导出备份。确定清空吗？', '确认清空', function () {
          var r = S.resetData();
          toast(r.message, r.ok ? 'success' : 'error');
          if (r.ok) refresh();
        });
        break;
    }
  }

  function onInput(e) {
    if (e.target.classList && e.target.classList.contains('interval-row')) return;
    var el = e.target;
    if (el.matches && el.matches('.interval-row input')) renderIntervalPreview();
    if (el.id === 'chat-input' && el.style) {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 110) + 'px';
    }
  }

  function onKeydown(e) {
    if (e.target.id === 'chat-input' && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      chatAction('chat-send');
    }
    if (e.key === 'Escape') {
      if (!$('#chat-layer').hidden) closeChat();
      else if (!$('#sheet-layer').hidden) closeSheet();
    }
  }

  function init() {
    loadTheme();
    state = S.state();
    var hash = (location.hash || '').replace('#', '');
    if (hash.indexOf('chat:') === 0) {
      var chatId = hash.slice(5);
      var chatItem = S.findItem(chatId);
      if (chatItem && chatItem.analysis) {
        currentView = 'today';
        render();
        openChat(chatId);
        return;
      }
    }
    if (['today', 'all', 'stats', 'settings'].indexOf(hash) >= 0) currentView = hash;
    render();
    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKeydown);
    setupSelection();
    $('#sheet-layer').addEventListener('click', function (e) {
      if (e.target.id === 'sheet-layer') closeSheet();
    });
    // 跨天自动刷新今日任务
    var lastDay = state.today.iso;
    setInterval(function () {
      if (S.toISO(S.today()) !== lastDay) {
        lastDay = S.toISO(S.today());
        refresh();
      }
    }, 60000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refresh();
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', function () {});
    }
    // App 启动时按当前待复习数重新排期每天提醒（仅 APK 内、已开启时）
    if (window.Reminder && window.Reminder.available() && window.Reminder.load().enabled) {
      setTimeout(function () {
        window.Reminder.reschedule(S.state().stats.pending);
      }, 1500);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
