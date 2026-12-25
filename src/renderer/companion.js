(() => {
  'use strict';
  const hub = document.getElementById('companion');
  const status = document.getElementById('companion-status');
  const { zh, t, locale, eventText, sourceName } = activityLocale;
  const messages = {
    'Connection': '连接状态',
    'Connect an integration': '接入助手',
    'Sessions & prompts': '会话与确认请求',
    'Quiet & presentation': '免打扰与演示',
    'Focus recaps': '专注回顾',
    'Perch & profiles': '位置与预设',
    'Backup & export': '备份与导出',
    'Work': '工作', 'Play': '休闲', 'Minimal': '极简',
    'top-left': '左上角', 'top-right': '右上角',
    'bottom-left': '左下角', 'bottom-right': '右下角',
    'start': '开始任务', 'busy': '工作中', 'confirm': '等待确认',
    'idle': '空闲', 'done': '已完成', 'error': '出错',
    'session-start': '会话已开始', 'session-end': '会话已结束',
    'expired': '已超时', 'dismissed': '已在本机忽略',
    'Computer suspended': '电脑已休眠',
    'No event or heartbeat arrived before the lease ended': '超时前没有收到新事件或心跳信号',
    'Saved': '已保存',
    'Temporary quiet ended': '已结束临时免打扰',
    'Connection and authentication passed. Waiting for events from your integrations.': '连接和身份验证通过，正在等待助手发送事件。',
    'Connection failed: check the tray server status.': '连接失败，请在托盘菜单中检查服务状态。',
    'Command copied. It contains your local control token.': '已复制命令。命令中含有本机控制令牌，请勿分享。',
    'Run this in your terminal, then check the last received event above for setup-check.': '请在终端运行此命令，然后查看上方最近事件是否显示“连接测试”。',
    'Sample event authenticated and received by the app. For a full integration check, run the terminal command below.': '已验证并收到示例事件。请在终端运行下方命令，检查完整的连接流程。',
    'Sample event failed. Check the local port and token.': '示例事件发送失败，请检查本机端口和令牌。',
    'Settings restored. Authentication and task history were kept.': '设置已恢复，身份验证信息和任务历史已保留。',
    'Dismissed locally. No command was approved or cancelled in your assistant.': '已在本机忽略。助手中的命令未被批准或取消。',
    'This prompt is no longer pending': '此请求已不再等待确认。',
    'This integration did not provide an openable link': '助手没有提供可打开的链接。',
    'Start a focus session first': '请先在小花园里开始专注。',
    'Unknown profile': '找不到该预设。',
    'Invalid settings': '设置数据无效。',
    'Invalid action': '操作无效。',
    'Unknown action': '无法识别此操作。',
    'Sprite is too large': '动画图集大小超过限制。',
    'Backup is too large': '备份文件过大。',
    'Unsupported backup version': '此版本的备份无法恢复。',
    'Invalid sprite': '动画图集格式无效。',
    'Invalid sprite image': '无法读取动画图集。',
    'Invalid sprite geometry': '动画图集的行列数或帧率无效。',
    'Invalid sprite mood': '动画图集的表情设置无效。',
    'Invalid sprite FPS': '动画图集的帧率无效。'
  };
  function local(key) {
    return zh && Object.hasOwn(messages, key) ? messages[key] : key;
  }
  function actionResult(r, action) {
    if (r.cancelled) return t('Cancelled', '已取消');
    const text = r.ok ? r.message || 'Saved' : r.error || 'Could not complete action';
    if (!zh || Object.hasOwn(messages, text)) return local(text);
    if (r.ok) return text.startsWith('Saved ') ? '已保存文件 ' + text.slice(6) : '操作已完成';
    if (/^(EACCES|EPERM)\b/.test(text)) return '没有权限访问文件，请检查文件权限。';
    if (/^ENOSPC\b/.test(text)) return '磁盘空间不足，请清理空间后重试。';
    if (action.type === 'restore') return '无法恢复设置，请检查备份文件是否完整。';
    return '操作失败，请稍后重试。';
  }
  function sessionName({ source, session }) {
    if (zh && source === 'setup-check') {
      if (session === 'sample') return '示例';
      if (session === 'manual') return '手动测试';
    }
    return session || t('default session', '默认会话');
  }
  function displayLabel(display) {
    if (!zh) return display.label;
    if (/^Built-in (Retina )?Display$/i.test(display.label)) return '内置显示器';
    return display.label.replace(/^Display (\d+)$/, '显示器 $1');
  }
  let current;
  let setupCommand = '';
  window.addEventListener('forget-command', () => {
    if (!setupCommand) return;
    setupCommand = '';
    const setup = sections.get('Connect an integration');
    setup?.querySelector('textarea')?.remove();
    setup?.querySelector('button[data-action*=copySetupCommand]')?.remove();
  });
  let resetPosition = false;
  const sections = new Map();
  let displaySignature = '';
  function button(label, action) {
    const b = document.createElement('button');
    b.textContent = label;
    b.type = 'button';
    const initial = action();
    b.dataset.action = JSON.stringify(initial);
    b.dataset.type = initial.type;
    if (initial.minutes) b.dataset.minutes = initial.minutes;
    b.onclick = async () => {
      b.disabled = true;
      try {
        const request = action();
        const r = await window.statsAPI.action(request);
        if (r.command) setupCommand = r.command;
        status.textContent = actionResult(r, request);
        if (r.ok && ['position','loadProfile','restore'].includes(request.type)) resetPosition = true;
        await refresh();
      } catch (e) {
        status.textContent = t(e.message, '操作失败，请稍后重试。');
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function section(title) {
    const s = sections.get(title) || document.createElement('section'),
      h = document.createElement('h2');
    s.dataset.page = title === 'Sessions & prompts' || title === 'Quiet & presentation'
      ? 'inbox' : title === 'Focus recaps' ? 'activity' : 'setup';
    if (!sections.has(title)) { sections.set(title, s); hub.append(s); }
    if (title === 'Perch & profiles' && s.children.length && !resetPosition) return s;
    s.replaceChildren();
    h.textContent = local(title);
    s.append(h);
    return s;
  }
  function line(parent, text) {
    const p = document.createElement('p');
    p.textContent = text;
    parent.append(p);
    return p;
  }
  function select(label, options, value) {
    const l = document.createElement('label');
    l.textContent = label + ' ';
    const s = document.createElement('select');
    for (const [v, t] of options) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      s.append(o);
    }
    s.value = value;
    l.append(s);
    return { label: l, input: s };
  }
  function time(at) {
    return at ? new Date(at).toLocaleTimeString(locale) : t('Never', '暂无');
  }
  function duration(ms) {
    const s = Math.floor(ms / 1000);
    if (s < 60) return t(`${s}s`, `${s}秒`);
    return t(`${Math.floor(s / 60)}m ${s % 60}s`, `${Math.floor(s / 60)}分${s % 60}秒`);
  }
  function render(data) {
    current = data;
    const nextDisplays = JSON.stringify(data.displays);
    if (displaySignature && displaySignature !== nextDisplays) resetPosition = true;
    displaySignature = nextDisplays;
    const focusedAction = hub.contains(document.activeElement)
      ? document.activeElement.dataset.action
      : null;
    const d = section('Connection');
    const last = data.diagnostics.lastEvent;
    line(
      d,
      t(`Local port ${data.diagnostics.port || 'starting'} · token ${data.diagnostics.tokenOverride ? 'set by environment' : 'managed by app'}`,
        `本机端口 ${data.diagnostics.port || '启动中'} · 令牌${data.diagnostics.tokenOverride ? '由环境变量指定' : '由桌宠管理'}`)
    );
    if (data.diagnostics.lastTest)
      line(
        d,
        t(`Connection test ${data.diagnostics.lastTest.ok ? 'passed' : 'failed'} at ${time(data.diagnostics.lastTest.at)}`,
          `连接测试${data.diagnostics.lastTest.ok ? '通过' : '失败'} · ${time(data.diagnostics.lastTest.at)}`)
      );
    line(
      d,
      last
        ? `${t('Last event', '最近事件')} · ${sourceName(last.source)} · ${sessionName(last)} · ${local(last.event)} · ${time(last.at)}`
        : t('No integration events received yet.', '尚未收到助手发来的事件。')
    );
    d.append(
      button(t('Test connection', '测试连接'), () => ({ type: 'test' })),
      button(t('Export diagnostics', '导出诊断信息'), () => ({ type: 'diagnostics' }))
    );
    const setup = section('Connect an integration');
    line(setup, t('1. Send a sample to check this app. 2. Generate and run a command in your terminal. 3. Verify that setup-check appears as the last received event. For Claude Code, install hooks in Settings and start a new session.', '① 发送示例事件，检查桌宠是否能收到。② 生成命令并在终端运行。③ 确认上方最近事件显示“连接测试”。使用 Claude Code 时，请在设置中安装钩子，再开启新会话。'));
    setup.append(button(t('Send sample event', '发送示例事件'), () => ({type:'sampleEvent'})), button(t('Show terminal command', '显示终端命令'), () => ({type:'setupCommand'})));
    const sample = data.diagnostics.lastSample;
    if (sample) line(setup, t(`Sample ${sample.ok ? 'received' : 'failed'} at ${time(sample.at)}`,
      `示例事件${sample.ok ? '已收到' : '发送失败'} · ${time(sample.at)}`));
    if (setupCommand) {
      line(setup, t('This command contains your local token. Keep it private; regenerate it after changing the token or port.', '命令含有本机令牌，请勿分享。更改令牌或端口后，请重新生成命令。'));
      const command = document.createElement('textarea'); command.readOnly = true; command.value = setupCommand; command.rows = 5; command.setAttribute('aria-label', t('Authenticated setup command', '含令牌的接入命令'));
      setup.append(command, button(t('Copy terminal command', '复制终端命令'), () => ({type:'copySetupCommand'})));
    }
    const inbox = section('Sessions & prompts');
    if (!data.sessions.length && !data.prompts.length)
      line(inbox, t('No active sessions or waiting prompts.', '目前没有活跃会话或待确认请求。'));
    line(inbox, t('Dismiss removes a stale prompt from this pet. It does not approve or cancel anything in your assistant.', '在本机忽略只会移除桌宠上的请求，不会批准或取消助手中的操作。'));
    const prompts = new Map(data.prompts.map((p) => [p.key, p]));
    for (const session of data.sessions) {
      const row = document.createElement('article');
      line(
        row,
        `${session.project || sourceName(session.source)} · ${sessionName(session)} · ${local(session.status)} · ` +
          t(`${duration(session.activeMs)} working · ${duration(session.waitingMs)} waiting`,
            `工作 ${duration(session.activeMs)} · 等待 ${duration(session.waitingMs)}`)
      );

      const reason = session.status === 'expired' && session.expiryReason ? ' · ' + local(session.expiryReason) : '';
      line(row, `${t('Last event', '最近事件')} ${time(session.updatedAt)}${reason}`);
      const p = prompts.get(session.key);
      if (p) {
        renderPrompt(row, p);
        prompts.delete(session.key);
      }
      inbox.append(row);
    }
    for (const p of prompts.values()) {
      const row = document.createElement('article');
      renderPrompt(row, p);
      inbox.append(row);
    }
    const recaps = section('Focus recaps');
    if (!data.focusRecaps?.length) line(recaps, t('Finish a focus work block to see completed tasks, active time, and outstanding prompts here.', '完成一段专注后，可在这里查看完成的任务数、工作时长和待确认请求。'));
    for (const recap of [...(data.focusRecaps || [])].reverse()) {
      const ended = new Date(recap.endedAt).toLocaleString(locale);
      line(recaps, t(
        `${ended} · ${recap.completed ? 'Completed' : 'Stopped early'} · ${recap.tasks} done · ${duration(recap.activeMs)} active · ${recap.pending} waiting at the end`,
        `${ended} · ${recap.completed ? '专注完成' : '提前结束'} · 完成 ${recap.tasks} 项任务 · 工作 ${duration(recap.activeMs)} · 结束时还有 ${recap.pending} 项待确认`
      ));
    }
    line(recaps, t('Active time sums working sessions; parallel sessions can exceed the block’s elapsed time.', '工作时长按会话累加，多个会话并行时可能超过专注时长。'));
    const quiet = section('Quiet & presentation');
    line(
      quiet,
      data.presentation
        ? t('Presentation mode: pet hidden; events are still tracked.', '演示模式已开启，桌宠已隐藏，仍会记录事件。')
        : data.quietFocus
          ? t('Quiet until this focus block ends.', '免打扰将持续到本次专注结束。')
          : data.snoozeUntil > Date.now()
            ? t(`Quiet until ${time(data.snoozeUntil)}`, `免打扰至 ${time(data.snoozeUntil)}`)
            : data.diagnostics.quiet
              ? t('Scheduled quiet hours are active.', '当前处于定时免打扰时段。')
              : t('Notifications are available.', '通知已开启。')
    );
    for (const minutes of [15, 30, 60])
      quiet.append(
        button(t(`${minutes}m quiet`, `免打扰 ${minutes} 分钟`), () => ({ type: 'snooze', minutes }))
      );
    quiet.append(
      button(t('End temporary quiet', '结束临时免打扰'), () => ({ type: 'endQuiet' })),
      button(t('Quiet for focus block', '本次专注期间免打扰'), () => ({ type: 'quietFocus' })),
      button(
        data.presentation ? t('End presentation', '结束演示') : t('Start presentation', '开始演示'),
        () => ({ type: 'presentation', enabled: !current.presentation })
      )
    );
    const positions = section('Perch & profiles');
    if (positions.children.length === 1 || resetPosition) {
      resetPosition = false;
      const displays = select(
        t('Display', '显示器'),
        data.displays.map((d) => [d.id, displayLabel(d)]),
        data.preferredDisplay || data.displays[0]?.id
      );
      const corner = select(
        t('Corner', '屏幕角落'),
        ['top-left', 'top-right', 'bottom-left', 'bottom-right'].map((v) => [
          v,
          zh ? local(v) : v.replace('-', ' ')
        ]),
        data.preferredCorner
      );
      const perch = select(
        t('Movement', '移动方式'),
        [
          ['false', t('Wandering allowed', '自由走动')],
          ['true', t('Stationary perch', '固定位置')]
        ],
        String(!!data.perch)
      );
      positions.append(
        displays.label,
        corner.label,
        perch.label,
        button(t('Set position', '应用位置'), () => ({
          type: 'position',
          display: displays.input.value,
          corner: corner.input.value,
          perch: perch.input.value === 'true'
        }))
      );
      for (const name of data.profiles) {
        const row = document.createElement('p');
        row.append(
          button(t(`Use ${name}`, `使用“${local(name)}”`), () => ({ type: 'loadProfile', name })),
          button(t(`Save current as ${name}`, `将当前设置保存为“${local(name)}”`), () => ({ type: 'saveProfile', name }))
        );
        positions.append(row);
      }
    }
    const backup = section('Backup & export');
    line(
      backup,
      t('Backups include preferences, affection, profiles, and sprite art. Tokens and task history stay on this computer.', '备份包含偏好设置、亲密度、花园进度、预设和动画图集。令牌和任务历史仅保留在本机。')
    );
    backup.append(
      button(t('Export settings', '导出设置'), () => ({ type: 'backup' })),
      button(t('Restore settings', '恢复设置'), () => ({ type: 'restore' })),
      button(t('Export today as CSV', '导出今日记录（CSV）'), () => ({ type: 'csv' })),
      button(t('Export sessions as CSV', '导出会话（CSV）'), () => ({ type: 'sessionCsv' }))
    );
    pocket.render(data);
    if (focusedAction)
      [...hub.querySelectorAll('button')]
        .find((b) => b.dataset.action === focusedAction)
        ?.focus();
  }
  function renderPrompt(row, p) {
    line(
      row,
      `${sourceName(p.source)} · ${eventText('confirm', p.text)}` +
        (p.acked ? t(' · acknowledged', ' · 已读') : p.snoozedUntil > Date.now() ? t(' · snoozed', ' · 已推迟提醒') : '')
    );
    if (p.link)
      row.append(button(t('Open', '打开链接'), () => ({ type: 'open', key: p.key })));
    row.append(
      button(t('Acknowledge', '标为已读'), () => ({ type: 'ack', key: p.key })),
      button(t('Snooze 5m', '5 分钟后提醒'), () => ({ type: 'snoozePrompt', key: p.key })),
      button(t('Dismiss locally', '在本机忽略'), () => ({ type: 'dismiss', key: p.key }))
    );
  }
  let refreshing = false;
  let pending = false;
  async function refresh() {
    if (refreshing) { pending = true; return; }
    refreshing = true;
    try {
      render(await window.statsAPI.companion());
      const activity = await window.statsAPI.get();
      window.dispatchEvent(
        new CustomEvent('activity-refresh', { detail: activity })
      );
    } catch (e) {
      status.textContent = t(e.message, '暂时无法加载伙伴信息，正在重试…');
    } finally {
      refreshing = false;
      if (pending) { pending = false; refresh(); }
    }
  }
  window.statsAPI.onGardenChange(refresh);
  window.addEventListener('care-refresh', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 3000);
})();
