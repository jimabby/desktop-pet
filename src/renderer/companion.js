(() => {
  'use strict';
  const hub = document.getElementById('companion');
  const status = document.getElementById('companion-status');
  const { zh, t, locale, eventText, sourceName, safeLabel } = activityLocale;
  const taskBoard = document.getElementById('task-board');
  const taskTab = document.querySelector('nav [data-page=inbox]');
  const discoveryToggle = document.getElementById('discovery-toggle');
  // Keep the original inbox route for tray shortcuts and saved links.
  taskTab.firstChild.nodeValue = t('AI tasks', 'AI 任务');
  let chooseStart = !new URLSearchParams(location.search).get('page');
  document.querySelector('nav').addEventListener('click', () => { chooseStart = false; });
  window.statsAPI.onPage(() => { chooseStart = false; });
  const messages = {
    'Connection': '连接状态',
    'Connect an integration': '接入助手',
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
    if (action.type === 'jumpTask') {
      if (r.ok) return t('Switch requested.', '已请求切换到所选目标。');
      const error = safeLabel(r.error);
      if (zh && /[\u4e00-\u9fff]/.test(error)) return error;
      return t(error || 'Could not switch. Check that the target is still open.',
        /tab/i.test(r.error) ? '未找到对应标签页，请检查它是否仍然打开。' : '无法切换，请检查目标是否仍然打开。');
    }
    if (action.type === 'setDiscovery') return r.ok
      ? (action.enabled ? t('Local discovery is on.', '已开启本机自动发现。') : t('Local discovery is off.', '已关闭本机自动发现。'))
      : t('Could not change discovery settings.', '无法更改自动发现设置。');
    const text = r.ok ? r.message || 'Saved' : r.error || 'Could not complete action';
    if (!zh || Object.hasOwn(messages, text)) return local(text);
    if (r.ok) return text.startsWith('Saved ') ? '已保存文件 ' + text.slice(6) : '操作已完成';
    if (/^(EACCES|EPERM)\b/.test(text)) return '没有权限访问文件，请检查文件权限。';
    if (/^ENOSPC\b/.test(text)) return '磁盘空间不足，请清理空间后重试。';
    if (action.type === 'restore') return '无法恢复设置，请检查备份文件是否完整。';
    return '操作失败，请稍后重试。';
  }
  function sessionName({ source, session, hint }) {
    if (typeof session === 'string' && (session.startsWith('web:') || (!session && hint))) return hint || t('Browser chat','网页会话');
    if (zh && source === 'setup-check') {
      if (session === 'sample') return '示例';
      if (session === 'manual') return '手动测试';
    }
    const short = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(session)
      ? session.slice(0, 8) : safeLabel(session);
    return short ? t('Session ', '会话 ') + short : t('Default session', '默认会话');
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
    setup?.querySelector('button[data-type=copySetupCommand]')?.remove();
  });
  let resetPosition = false;
  const sections = new Map();
  // Session keys belong to the IPC request, never to an HTML attribute.
  const actions = new WeakMap();
  const inFlight = new Set();
  let displaySignature = '';
  function button(label, action, b = document.createElement('button')) {
    b.textContent = label;
    b.type = 'button';
    const initial = action();
    const identity = JSON.stringify(initial);
    actions.set(b, identity);
    b.dataset.type = initial.type;
    if (initial.minutes) b.dataset.minutes = initial.minutes;
    const task = Object.hasOwn(initial, 'key') || initial.type === 'setDiscovery';
    if (task) b.setAttribute('aria-disabled', String(inFlight.has(identity)));
    b.onclick = async () => {
      if (b.disabled || (task && (document.hidden || b.closest('[hidden]') || !b.isConnected || inFlight.has(identity)))) return;
      inFlight.add(identity);
      if (task) b.setAttribute('aria-disabled', 'true');
      else b.disabled = true;
      try {
        const request = action();
        const r = await window.statsAPI.action(request);
        if (r.command) setupCommand = r.command;
        if (!task || !taskBoard.hidden) status.textContent = actionResult(r, request);
        if (r.ok && ['position','loadProfile','restore'].includes(request.type)) resetPosition = true;
      } catch (e) {
        if (!task || !taskBoard.hidden) status.textContent = t('Could not complete that action. Please try again.', '操作失败，请稍后重试。');
      } finally {
        inFlight.delete(identity);
        if (task) b.setAttribute('aria-disabled', 'false');
        if (task && !b.isConnected) lastTasks = undefined;
        b.disabled = false;
      }
      await refresh();
    };
    return b;
  }
  function section(title) {
    const s = sections.get(title) || document.createElement('section'),
      h = document.createElement('h2');
    s.dataset.page = title === 'Quiet & presentation'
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
    if (ms >= 3600000) return fmtDur(ms);
    const s = Math.floor(ms / 1000);
    if (s < 60) return t(`${s}s`, `${s}秒`);
    return t(`${Math.floor(s / 60)}m ${s % 60}s`, `${Math.floor(s / 60)}分${s % 60}秒`);
  }

  // A pending prompt can outlive its session lease. Keep it actionable and
  // combine it with the matching session when both arrive in one snapshot.
  function taskRows({sessions, prompts}) {
    const rows = new Map();
    for (const s of sessions) rows.set(s.key, { ...s });
    for (const p of prompts) {
      const row = rows.get(p.key) || { ...p, updatedAt: p.at };
      row.prompt = p;
      rows.set(p.key, row);
    }
    for (const row of rows.values()) {
      if (row.prompt) row.status = 'confirm';
      else if (row.detected) row.status = 'detected';
      row.group = row.status === 'confirm' ? 0 : ['busy','start'].includes(row.status) ? 1 :
        row.status === 'detected' ? 2 : 3;
    }
    return [...rows.values()].sort((a,b) => a.group - b.group || (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  const tools = new Map(Object.entries({
    claude: 'Claude', codex: 'Codex', chatgpt: 'ChatGPT', gemini: 'Gemini', grok: 'Grok',
    cursor: 'Cursor', vscode: 'VS Code', deepseek: 'DeepSeek', aider: 'Aider'
  }));
  const states = new Map(Object.entries({
    confirm: t('Waiting', '待确认'), busy: t('Running', '运行中'), start: t('Running', '运行中'),
    detected: t('Window found', '发现窗口'), done: t('Done', '已完成'), error: t('Error', '出错'),
    expired: t('Timed out', '已超时'), dismissed: t('Dismissed', '已忽略'), idle: t('Idle', '空闲'),
    'session-start': t('Connected', '已接入'), 'session-end': t('Ended', '已结束')
  }));
  function element(tag, className, text) {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
  }
  function taskDetails(row) {
    const { prompt, group } = row;
    const detail = [];
    if (safeLabel(row.project || prompt?.project) && row.session && group !== 2) detail.push(sessionName(row));
    if (row.hint && (group === 2 || row.browser)) detail.push(row.hint);
    if (row.projectSource === 'group') detail.push(t('Tab group', '标签组'));
    if (row.projectSource === 'auto') detail.push(t('Detected project', '自动识别'));
    if (row.projectSource === 'manual') detail.push(t('Nickname', '自定别名'));
    if (row.projectSource === 'guest') detail.push(row.project ? t('Guest · Chrome tab group', '访客 · Chrome 标签组') : t('Guest tab', '访客标签'));
    if (group === 0) {
      const waited = duration(prompt?.at ? Math.max(0, Date.now() - prompt.at) : row.waitingMs || 0);
      detail.push(t('Waiting ' + waited, '已等待 ' + waited));
      if (prompt?.acked) detail.push(t('Read', '已读'));
      else if (prompt?.snoozedUntil > Date.now())
        detail.push(t('Remind at ', '下次提醒 ') + time(prompt.snoozedUntil));
    } else if (group === 2) {
      detail.push(t('Task status unknown', '任务状态未知'));
      if (row.updatedAt) detail.push(t('Seen ', '检测于 ') + time(row.updatedAt));
    }
    if (group === 1 || (group !== 2 && row.activeMs > 0))
      detail.push(t('Active ', '已运行 ') + duration(row.activeMs || 0));
    if (group === 3 && row.updatedAt) detail.push(t('Updated ', '更新于 ') + time(row.updatedAt));
    if (row.status === 'expired' && Object.hasOwn(messages, row.expiryReason)) detail.push(local(row.expiryReason));
    return detail.join(' · ');
  }
  function taskCard(row) {
    const { key, prompt, group } = row;
    const tool = tools.get(row.source) || sourceName(row.source);
    const project = safeLabel(row.project || prompt?.project);
    const session = sessionName(row);
    const title = [tool, project || (group !== 2 ? session : '')].filter(Boolean).join(' · ');
    const card = element('article', 'task-row', '');
    card.dataset.state = states.has(row.status) ? row.status : 'idle';
    const heading = element('div', 'task-head', '');
    heading.append(element('h3', 'task-title', title), element('span', 'task-state', states.get(row.status) || states.get('idle')));
    card.append(heading);
    line(card, taskDetails(row)).className = 'task-meta';
    if (prompt) line(card, eventText('confirm', prompt.text)).className = 'task-request';

    const controls = element('div', 'task-controls', '');
    const add = (type, label) => {
      const b = button(label, () => ({type, key, jumpId: prompt?.jumpId ?? row.jumpId}));
      b.setAttribute('aria-label', [label, title, project && row.session ? session : ''].filter(Boolean).join(' · '));
      controls.append(b);
    };
    if (row.canJump || prompt?.canJump)
      add('jumpTask', safeLabel(row.jumpLabel || prompt?.jumpLabel, t('Switch to target', '返回目标')));
    else controls.append(element('span', 'task-offline', t('No return link', '跳转未连接')));
    if (prompt) {
      if (!prompt.acked) add('ack', t('Mark read', '标为已读'));
      add('snoozePrompt', t('Snooze 5m', '5 分钟后提醒'));
      add('dismiss', t('Dismiss locally', '在本机忽略'));
    }
    card.append(controls);
    return card;
  }

  function renderDiscovery(d) {
    document.getElementById('discovery').hidden = !d;
    if (!d) return;
    const enabled = !!(d.supported && d.enabled);
    discoveryToggle.disabled = !d.supported;
    discoveryToggle.setAttribute('aria-checked', String(enabled));
    button(enabled ? t('On', '已开启') : t('Off', '已关闭'),
      () => ({type: 'setDiscovery', enabled: !enabled}), discoveryToggle);
    const text = !d.supported ? t('Unavailable on this system.', '此系统暂不支持自动发现。')
      : enabled && d.error ? t('Could not check local windows.', '暂时无法检测本机窗口。')
      : enabled && d.scanning ? t('Checking local windows…', '正在检测本机窗口…') : '';
    const note = document.getElementById('discovery-status');
    if (note.textContent !== text) note.textContent = text;
  }

  let lastTasks;
  function renderList(rows) {
    // Keep controls and keyboard focus intact on timer-only updates.
    const host = document.getElementById('task-list');
    const signature = JSON.stringify(rows.map(r => [
      r.key, r.jumpId, r.prompt?.jumpId, r.status, r.source, r.project || r.prompt?.project, r.session, r.prompt?.text, r.prompt?.acked,
      !!r.prompt, r.canJump || r.prompt?.canJump, r.jumpLabel || r.prompt?.jumpLabel
    ]));
    if (lastTasks === signature) {
      host.querySelectorAll('.task-meta').forEach((meta, i) => {
        const text = taskDetails(rows[i]);
        if (meta.textContent !== text) meta.textContent = text;
      });
      return;
    }
    const list = document.createDocumentFragment();
    if (!rows.length) {
      const empty = element('div', 'tasks-empty', '');
      empty.append(element('h3', '', t('No tasks yet', '还没有任务')));
      line(empty, t('Connect an assistant to see its progress and requests here.', '接入助手后，就能在这里看进度和确认请求。'));
      const setup = element('button', '', t('Connect an assistant', '接入助手'));
      setup.type = 'button';
      setup.onclick = () => document.querySelector('nav [data-page=setup]').click();
      empty.append(setup);
      list.append(empty);
    }
    let lastGroup = -1;
    for (const row of rows) {
      if (row.group === 0 && lastGroup !== 0)
        line(list, t('Read and dismiss only affect this pet. Approve or cancel in the assistant.',
          '标为已读或忽略只影响桌宠。请回到助手里批准或取消。'));
      if (row.group !== lastGroup && row.group >= 2)
        list.append(element('h3', 'task-group', row.group === 2 ? t('Detected windows', '发现的窗口') : t('Recent results', '最近结果')));
      list.append(taskCard(row));
      lastGroup = row.group;
    }
    host.replaceChildren(list);
    lastTasks = signature;
  }

  function renderTasks(data) {
    const rows = taskRows(data);
    const waiting = rows.filter(row => row.group === 0).length;
    const running = rows.filter(row => row.group === 1).length;
    const counts = document.getElementById('task-counts');
    const summary = t(waiting + ' waiting · ' + running + ' running', waiting + ' 项待确认 · ' + running + ' 项运行中');
    if (counts.textContent !== summary) counts.textContent = summary;
    renderList(rows);
    renderDiscovery(data.discovery);
    if (chooseStart) {
      chooseStart = false;
      if (waiting || running) taskTab.click();
    }
  }

  function render(data) {
    current = data;
    const nextDisplays = JSON.stringify(data.displays);
    if (displaySignature && displaySignature !== nextDisplays) resetPosition = true;
    displaySignature = nextDisplays;
    const focusedAction = hub.contains(document.activeElement)
      ? actions.get(document.activeElement)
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
    renderTasks(data);
    if (focusedAction) {
      const matching = [...hub.querySelectorAll('button')].find((b) => actions.get(b) === focusedAction);
      if (matching) matching.focus({preventScroll: true});
      else if (!taskBoard.hidden) taskTab.focus();
    }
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
      status.textContent = t('Could not load companion data. Retrying…', '暂时无法加载伙伴信息，正在重试…');
    } finally {
      refreshing = false;
      if (pending) { pending = false; refresh(); }
    }
  }
  // A tool can publish several events for one prompt. Refresh the visible
  // inbox once per burst, keeping the ordinary timer for elapsed times.
  let activityTimer;
  window.statsAPI.onActivity(() => {
    if (document.hidden || taskBoard.hidden || activityTimer) return;
    activityTimer = setTimeout(() => {
      activityTimer = null;
      if (!document.hidden && !taskBoard.hidden) refresh();
    }, 220);
  });
  window.statsAPI.onGardenChange(() => { if (!document.hidden) refresh(); });
  window.addEventListener('care-refresh', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 3000);
})();
