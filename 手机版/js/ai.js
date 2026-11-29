/* 拾忆 · 手机版 AI 模块
 * 用浏览器 fetch 直连 DeepSeek Chat Completions（官方允许跨域）。
 * 移植自桌面版 ai_client.py + webview_app.py 的对话归一化逻辑。
 */
(function (global) {
  'use strict';

  var Store = global.Store;

  function AIError(message) {
    this.name = 'AIError';
    this.message = message;
    this.isAIError = true;
  }
  AIError.prototype = Object.create(Error.prototype);
  AIError.prototype.constructor = AIError;

  function friendlyError(status, text) {
    var lowered = str(text).toLowerCase();
    if (status === 401 || lowered.indexOf('authentication') >= 0 || lowered.indexOf('invalid api key') >= 0) {
      return 'API Key 无效或已过期，请在设置里检查。';
    }
    if (status === 402 || lowered.indexOf('insufficient') >= 0 || lowered.indexOf('balance') >= 0) {
      return 'DeepSeek 账户余额不足，请充值后再试。';
    }
    if (status === 429 || lowered.indexOf('rate limit') >= 0) {
      return '请求过于频繁，请稍后再试。';
    }
    if (status === 400) {
      return '请求参数有误：' + text.slice(0, 160);
    }
    if (lowered.indexOf('timeout') >= 0 || lowered.indexOf('timed out') >= 0) {
      return '请求超时，请检查网络后重试。';
    }
    if (lowered.indexOf('failed to fetch') >= 0 || lowered.indexOf('network') >= 0) {
      return '网络连接失败，请检查网络或代理设置。';
    }
    return 'AI 请求失败' + (status ? '（' + status + '）' : '') + '：' + text.slice(0, 200);
  }

  function str(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  function buildAnalysisPrompt(item, settings, typePrompt) {
    var reciteType = str(item.type).trim();
    var template = str(typePrompt).trim();
    var systemPrompt = str(settings.systemPrompt).trim() || '你是一位耐心、简洁的背诵助手。回答准确、条理清晰，尽量简短。';
    var lines = ['背诵内容：' + item.title];
    var note = str(item.note).trim();
    if (note) lines.push('备注：' + note);
    if (reciteType) lines.push('类型：' + reciteType);
    lines.push('');
    if (template) lines.push(template);
    lines.push('只输出解析正文，不要复述题目，不要加标题。');
    return { system: systemPrompt, user: lines.join('\n') };
  }

  function normalizeConversation(messages, systemPrompt) {
    var body = Array.isArray(messages) ? messages.slice() : [];
    var background = '';
    if (body.length && body[0] && body[0].role === 'assistant') {
      background = str(body[0].content).trim();
      body = body.slice(1);
    }
    var normalized = [];
    body.forEach(function (msg) {
      if (!msg || typeof msg !== 'object') return;
      var role = msg.role;
      var content = str(msg.content).trim();
      if (role !== 'user' && role !== 'assistant') return;
      if (!content) return;
      if (normalized.length && normalized[normalized.length - 1].role === role) {
        normalized[normalized.length - 1].content += '\n\n' + content;
      } else {
        normalized.push({ role: role, content: content });
      }
    });
    var finalSystem = systemPrompt;
    if (background) {
      finalSystem = (systemPrompt ? systemPrompt + '\n\n' : '') +
        '以下是这条背诵内容已有的解析，作为对话背景参考：\n' + background.slice(0, 8000);
    }
    return { system: finalSystem, messages: normalized };
  }

  function appendUserMessage(messages, content) {
    if (messages.length && messages[messages.length - 1].role === 'user') {
      messages[messages.length - 1].content += '\n\n' + content;
    } else {
      messages.push({ role: 'user', content: content });
    }
  }

  function buildBody(settings, messages, systemPrompt, quick) {
    var thinking = quick ? false : !!settings.thinking;
    var body = {
      model: str(settings.model).trim() || 'deepseek-flash',
      messages: [],
      stream: false,
      thinking: { type: thinking ? 'enabled' : 'disabled' }
    };
    if (systemPrompt) body.messages.push({ role: 'system', content: systemPrompt });
    messages.forEach(function (msg) {
      var role = str(msg.role);
      var content = str(msg.content);
      if ((role === 'user' || role === 'assistant' || role === 'system') && content) {
        body.messages.push({ role: role, content: content });
      }
    });
    if (quick) {
      body.max_tokens = 64;
    } else {
      var maxTokens = parseInt(settings.maxTokens, 10);
      body.max_tokens = isNaN(maxTokens) ? 2048 : maxTokens;
      if (thinking) {
        var effort = str(settings.reasoningEffort || 'high').toLowerCase();
        if (['low', 'high', 'max'].indexOf(effort) < 0) effort = 'high';
        body.reasoning_effort = effort;
      } else {
        var temp = parseFloat(settings.temperature);
        var topP = parseFloat(settings.topP);
        body.temperature = isNaN(temp) ? 1.0 : temp;
        body.top_p = isNaN(topP) ? 1.0 : topP;
      }
      if (settings.webSearch) body.tools = [{ type: 'deepseek_web_search' }];
    }
    return body;
  }

  function callDeepSeek(settings, options) {
    options = options || {};
    var apiKey = str(settings.apiKey).trim();
    if (!apiKey) return Promise.reject(new AIError('请先在设置里填写 DeepSeek API Key'));
    var baseUrl = str(settings.baseUrl).trim().replace(/\/+$/, '') || 'https://api.deepseek.com';
    var url = baseUrl + '/chat/completions';
    var body = buildBody(settings, options.messages || [], options.system || '', !!options.quick);

    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 90000);

    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + apiKey
      },
      body: JSON.stringify(body),
      signal: controller.signal
    }).then(function (response) {
      clearTimeout(timer);
      return response.text().then(function (text) {
        var data = null;
        try { data = JSON.parse(text); } catch (e) { /* ignore */ }
        if (!response.ok) {
          var detail = data && (data.error && data.error.message || data.message) || text;
          return Promise.reject(new AIError(friendlyError(response.status, str(detail))));
        }
        if (!data) return Promise.reject(new AIError('AI 返回了无法解析的内容'));
        var choice = data.choices && data.choices[0];
        var content = choice && choice.message ? str(choice.message.content).trim() : '';
        if (!content) return Promise.reject(new AIError('AI 没有返回内容，请调整提示词或稍后重试'));
        var usage = data.usage || {};
        return {
          content: content,
          model: body.model,
          usage: {
            promptTokens: usage.prompt_tokens || 0,
            completionTokens: usage.completion_tokens || 0
          }
        };
      });
    }).catch(function (err) {
      clearTimeout(timer);
      if (err && err.isAIError) return Promise.reject(err);
      if (err && err.name === 'AbortError') return Promise.reject(new AIError('请求超时，请检查网络后重试'));
      return Promise.reject(new AIError(friendlyError(0, str(err && err.message || err))));
    });
  }

  function testConnection() {
    var settings = Store.getAISettings();
    return callDeepSeek(settings, {
      messages: [{ role: 'user', content: '请只回复：连接成功' }],
      system: '',
      quick: true
    }).then(function (result) {
      return Store.ok('连接成功（' + result.model + '）');
    }).catch(function (err) {
      return Store.fail(err.message);
    });
  }

  function generateAnalysis(itemId, force) {
    var item = Store.findItem(itemId);
    if (!item) return Promise.resolve(Store.fail('这条内容已经不存在，请刷新后重试'));
    if (item.analysis && !force) {
      return Promise.resolve(Store.ok('', { cached: true, analysis: item.analysis }));
    }
    var settings = Store.getAISettings();
    var typePrompt = Store.typePrompt(item.type);
    var prompt = buildAnalysisPrompt(item, settings, typePrompt);
    return callDeepSeek(settings, {
      messages: [{ role: 'user', content: prompt.user }],
      system: prompt.system
    }).then(function (result) {
      var saved = Store.saveAnalysis(itemId, result.content, result.model);
      if (!saved.ok) return saved;
      return Store.ok('AI 解析已生成', { analysis: Store.findItem(itemId).analysis, usage: result.usage });
    }).catch(function (err) {
      return Store.fail(err.message);
    });
  }

  function chatDirect(itemId, message, quote) {
    var item = Store.findItem(itemId);
    if (!item) return Promise.resolve(Store.fail('这条内容已经不存在，请刷新后重试'));
    var question = str(message).trim();
    if (!question) return Promise.resolve(Store.fail('请输入对话内容'));
    if (question.length > 1000) return Promise.resolve(Store.fail('对话内容请控制在 1000 字以内'));
    var cleanQuote = str(quote).trim().slice(0, 500);

    var ensured = Store.ensureChat(itemId);
    if (!ensured.ok) return Promise.resolve(ensured);
    var chat = Store.findItem(itemId).chat;

    var settings = Store.getAISettings();
    var baseSystem = str(settings.systemPrompt).trim();
    var lines = ['正在背诵的内容：' + item.title];
    var note = str(item.note).trim();
    if (note) lines.push('备注：' + note);
    lines.push('类型：' + Store.typeLabel(item));
    lines.push('请围绕这条内容回答用户的提问，回答准确、简洁。');
    var fullSystem = (baseSystem ? baseSystem + '\n\n' : '') + lines.join('\n');

    var history = [];
    (chat.messages || []).forEach(function (msg) {
      if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) return;
      var content = str(msg.content).trim();
      if (!content) return;
      if (history.length && history[history.length - 1].role === msg.role) {
        history[history.length - 1].content += '\n\n' + content;
      } else {
        history.push({ role: msg.role, content: content });
      }
    });
    if (history.length > 30) {
      history = history.slice(-30);
      if (history[0].role === 'assistant') history = history.slice(1);
    }
    var userContent = cleanQuote ? ('你引用的内容：\n' + cleanQuote + '\n\n你的提问：' + question) : question;
    appendUserMessage(history, userContent);

    return callDeepSeek(settings, { messages: history, system: fullSystem }).then(function (result) {
      var saved = Store.appendDirectChat(itemId, question, result.content, cleanQuote, result.model);
      if (!saved.ok) return saved;
      return Store.ok('已回复', { chat: Store.findItem(itemId).chat, usage: result.usage });
    }).catch(function (err) {
      return Store.fail(err.message);
    });
  }

  function chatAnalysis(itemId, message, quote) {
    var item = Store.findItem(itemId);
    if (!item) return Promise.resolve(Store.fail('这条内容已经不存在，请刷新后重试'));
    if (!item.analysis) return Promise.resolve(Store.fail('请先生成 AI 解析再追问'));
    var question = str(message).trim();
    if (!question) return Promise.resolve(Store.fail('请输入追问内容'));
    if (question.length > 1000) return Promise.resolve(Store.fail('追问内容请控制在 1000 字以内'));
    var cleanQuote = str(quote).trim().slice(0, 500);

    var settings = Store.getAISettings();
    var normalized = normalizeConversation(item.analysis.messages || [], str(settings.systemPrompt).trim());
    var history = normalized.messages;
    if (history.length > 30) {
      history = history.slice(-30);
      if (history[0].role === 'assistant') history = history.slice(1);
    }
    var userContent = cleanQuote ? ('你引用的解析内容：\n' + cleanQuote + '\n\n你的追问：' + question) : question;
    appendUserMessage(history, userContent);

    return callDeepSeek(settings, { messages: history, system: normalized.system }).then(function (result) {
      var saved = Store.appendChat(itemId, question, result.content, cleanQuote);
      if (!saved.ok) return saved;
      return Store.ok('已回复', { analysis: Store.findItem(itemId).analysis, usage: result.usage });
    }).catch(function (err) {
      return Store.fail(err.message);
    });
  }

  function regenerateMessage(itemId, index) {
    var item = Store.findItem(itemId);
    if (!item) return Promise.resolve(Store.fail('这条内容已经不存在，请刷新后重试'));
    if (!item.analysis) return Promise.resolve(Store.fail('请先生成 AI 解析'));
    var messages = item.analysis.messages || [];
    var idx = Number(index);
    if (isNaN(idx) || idx < 0 || idx >= messages.length) return Promise.resolve(Store.fail('这条消息已经不存在'));
    if (messages[idx].role !== 'assistant') return Promise.resolve(Store.fail('只能重新生成 AI 的消息'));

    var settings = Store.getAISettings();
    var systemPrompt = str(settings.systemPrompt).trim();

    if (idx === 0) {
      var prompt = buildAnalysisPrompt(item, settings, Store.typePrompt(item.type));
      return callDeepSeek(settings, { messages: [{ role: 'user', content: prompt.user }], system: prompt.system })
        .then(function (result) {
          var saved = Store.saveChatMessages(itemId, [{ role: 'assistant', content: result.content }], result.content);
          if (!saved.ok) return saved;
          return Store.ok('已重新生成该条回复', { analysis: Store.findItem(itemId).analysis });
        }).catch(function (err) { return Store.fail(err.message); });
    }

    var normalized = normalizeConversation(messages.slice(0, idx), systemPrompt);
    var history = normalized.messages;
    if (history.length && history[history.length - 1].role === 'assistant') history = history.slice(0, -1);
    return callDeepSeek(settings, { messages: history, system: normalized.system }).then(function (result) {
      var initial = messages[0] && messages[0].role === 'assistant' ? [messages[0]] : [];
      var newMessages = initial.concat(history, [{ role: 'assistant', content: result.content }]);
      var saved = Store.saveChatMessages(itemId, newMessages);
      if (!saved.ok) return saved;
      return Store.ok('已重新生成该条回复', { analysis: Store.findItem(itemId).analysis });
    }).catch(function (err) { return Store.fail(err.message); });
  }

  function editChat(itemId, index, text) {
    var item = Store.findItem(itemId);
    if (!item) return Promise.resolve(Store.fail('这条内容已经不存在，请刷新后重试'));
    if (!item.analysis) return Promise.resolve(Store.fail('请先生成 AI 解析'));
    var messages = item.analysis.messages || [];
    var idx = Number(index);
    if (isNaN(idx) || idx < 0 || idx >= messages.length) return Promise.resolve(Store.fail('这条消息已经不存在'));
    if (messages[idx].role !== 'user') return Promise.resolve(Store.fail('只能编辑自己的消息'));
    var question = str(text).trim();
    if (!question) return Promise.resolve(Store.fail('请输入追问内容'));
    if (question.length > 1000) return Promise.resolve(Store.fail('追问内容请控制在 1000 字以内'));

    var settings = Store.getAISettings();
    var normalized = normalizeConversation(messages.slice(0, idx), str(settings.systemPrompt).trim());
    var quote = str(messages[idx].quote).trim().slice(0, 500);
    var edited = quote ? ('你引用的解析内容：\n' + quote + '\n\n' + question) : question;
    appendUserMessage(normalized.messages, edited);

    return callDeepSeek(settings, { messages: normalized.messages, system: normalized.system }).then(function (result) {
      var initial = messages[0] && messages[0].role === 'assistant' ? [messages[0]] : [];
      var newMessages = initial.concat(normalized.messages, [{ role: 'assistant', content: result.content }]);
      var saved = Store.saveChatMessages(itemId, newMessages);
      if (!saved.ok) return saved;
      return Store.ok('已编辑追问并重新生成后续对话', { analysis: Store.findItem(itemId).analysis });
    }).catch(function (err) { return Store.fail(err.message); });
  }

  global.AI = {
    AIError: AIError,
    buildAnalysisPrompt: buildAnalysisPrompt,
    normalizeConversation: normalizeConversation,
    appendUserMessage: appendUserMessage,
    buildBody: buildBody,
    callDeepSeek: callDeepSeek,
    testConnection: testConnection,
    generateAnalysis: generateAnalysis,
    chatDirect: chatDirect,
    chatAnalysis: chatAnalysis,
    regenerateMessage: regenerateMessage,
    editChat: editChat
  };
})(window);
