/* 拾忆 · 每日背诵提醒
 * 通过 Capacitor LocalNotifications 在安卓上发本地通知；
 * 浏览器里没有该插件时优雅降级（仅保存设置，不调度）。
 * 设置保存在独立 localStorage key，不进背诵数据文件。
 */
(function (global) {
  'use strict';

  var KEY = 'shiyi_mobile_reminder';
  var NOTICE_ID = 1001;
  var DEFAULT = { enabled: false, time: '08:00', message: '' };

  function str(v) { return v === null || v === undefined ? '' : String(v); }

  function load() {
    try {
      var raw = JSON.parse(global.localStorage.getItem(KEY) || '{}');
      var time = /^([01]?\d|2[0-3]):[0-5]\d$/.test(str(raw.time)) ? str(raw.time) : DEFAULT.time;
      return {
        enabled: !!raw.enabled,
        time: time,
        message: str(raw.message).slice(0, 100)
      };
    } catch (e) {
      return { enabled: false, time: DEFAULT.time, message: '' };
    }
  }

  function save(settings) {
    var value = {
      enabled: !!settings.enabled,
      time: /^([01]?\d|2[0-3]):[0-5]\d$/.test(str(settings.time)) ? str(settings.time) : DEFAULT.time,
      message: str(settings.message).slice(0, 100)
    };
    global.localStorage.setItem(KEY, JSON.stringify(value));
    return value;
  }

  function plugin() {
    var C = global.Capacitor;
    return C && C.Plugins && C.Plugins.LocalNotifications ? C.Plugins.LocalNotifications : null;
  }

  function available() { return !!plugin(); }

  function nextDate(time) {
    var parts = time.split(':');
    var d = new Date();
    d.setHours(parseInt(parts[0], 10), parseInt(parts[1], 10), 0, 0);
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    return d;
  }

  function buildText(pendingCount) {
    var cfg = load();
    var title = '该背诵啦';
    var body;
    if (cfg.message) {
      body = cfg.message;
    } else if (pendingCount > 0) {
      body = '今天还有 ' + pendingCount + ' 项待复习，打开拾忆开始吧';
    } else {
      body = '打开拾忆看看今天的背诵计划';
    }
    return { title: title, body: body };
  }

  // 根据当前设置与待复习数量，重新调度每天重复通知
  function reschedule(pendingCount) {
    var p = plugin();
    var cfg = load();
    if (!p) return Promise.resolve({ ok: false, message: '当前环境不支持本地通知（仅安装包内可用）' });

    return p.cancel({ notifications: [{ id: NOTICE_ID }] }).catch(function () {}).then(function () {
      if (!cfg.enabled) return { ok: true, message: '已关闭每日提醒' };
      return p.checkPermissions().then(function (status) {
        if (status && status.display === 'granted') return status;
        return p.requestPermissions();
      }).then(function (status) {
        if (status && status.display && status.display !== 'granted') {
          return { ok: false, message: '通知权限未授予，无法开启提醒' };
        }
        var text = buildText(typeof pendingCount === 'number' ? pendingCount : 0);
        return p.schedule({
          notifications: [{
            id: NOTICE_ID,
            title: text.title,
            body: text.body,
            schedule: { at: nextDate(cfg.time), every: 'day' }
          }]
        }).then(function () {
          return { ok: true, message: '已设置每天 ' + cfg.time + ' 提醒' };
        });
      });
    }).catch(function (err) {
      return { ok: false, message: '提醒设置失败：' + str(err && err.message || err) };
    });
  }

  function sendTest() {
    var p = plugin();
    if (!p) return Promise.resolve({ ok: false, message: '当前环境不支持本地通知（仅安装包内可用）' });
    return p.checkPermissions().then(function (status) {
      if (status && status.display === 'granted') return status;
      return p.requestPermissions();
    }).then(function (status) {
      if (status && status.display && status.display !== 'granted') {
        return { ok: false, message: '通知权限未授予' };
      }
      return p.schedule({
        notifications: [{
          id: NOTICE_ID + 1,
          title: '拾忆 · 提醒测试',
          body: '这是一条测试提醒，说明通知功能正常',
          schedule: { at: new Date(Date.now() + 3000) }
        }]
      }).then(function () { return { ok: true, message: '测试通知已发出，约 3 秒后显示' }; });
    }).catch(function (err) {
      return { ok: false, message: '测试失败：' + str(err && err.message || err) };
    });
  }

  global.Reminder = {
    KEY: KEY,
    DEFAULT: DEFAULT,
    load: load,
    save: save,
    available: available,
    reschedule: reschedule,
    sendTest: sendTest,
    buildText: buildText,
    nextDate: nextDate
  };
})(window);
