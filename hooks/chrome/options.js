'use strict';
const el = id => document.getElementById(id);
const zh = /^zh\b/i.test(chrome.i18n?.getUILanguage?.() || navigator.language);
const label = (a, b) => zh ? a : b;
if (!zh) {
  document.documentElement.lang = 'en';
  const english = {
    heading: 'Return to an AI chat',
    sitesLabel: 'Sites to include',
    chatsLabel: 'View projects and return to a chat',
    notePrivacy: 'Up to 20 characters. Labels stay in the extension for this browser session. Save a blank label to clear it.',
    findLabel: 'Search by project, AI or label',
    saveNote: 'Save label', cancelNote: 'Cancel',
    sitesHint: 'Uncheck a site to stop project detection and remove its task cards. Your tabs stay open.',
    pending: 'A page has not confirmed its project. Check again or name the Chrome tab group. Reloading may lose an anonymous chat.',
    landing: 'Site open, but the link does not identify a chat. Open a conversation with its own URL. Home and sign-in pages do not create task cards.',
    check: 'Check chats and projects again',
    intro: 'Give a Chrome tab group the name of your project. Desktop Pet uses that name first, then an explicit project label from the site. Otherwise the project stays blank.',
    hint: 'Copy the local port and token from Desktop Pet settings under Advanced.',
    pair: 'Pair from local file',
    path: 'Select Desktop Pet’s pet-connection.json on this device. No upload or clipboard needed.',
    portLabel: 'Local port', tokenLabel: 'Local token',
    connect: 'Save and enable', disconnect: 'Disable and clear token',
    privacy: 'When enabled, this extension sends the canonical saved chat link, tab ID, random revision, AI name and project to the local app. It ignores incognito tabs, page titles and messages. The token stays in local extension storage on this browser.'
  };
  for (const [id,text] of Object.entries(english)) el(id).textContent = text;
}

const names = {chatgpt:'ChatGPT',claude:'Claude',grok:'Grok',gemini:'Gemini',deepseek:'DeepSeek'};
const sites = Object.keys(names);
const filters = el('chatFilters');
if (!zh) filters.setAttribute('aria-label','Filter chats');
function focused(target) {
  const name = names[target?.source];
  el('focus').textContent = !enabled || !name || !el(target.source).checked ? '' :
    new Date(target.at).toLocaleTimeString() + ' · ' + name + (target.ok
      ? label(' 已切回原标签', ' returned to original tab')
      : label(' 未能确认切换，请刷新', ' could not confirm switch'));
}
// Only show project labels after the user opens the disclosure. Discard
// replies if the page is hidden, a site is paused, or a later scan wins.
const chats = el('chats'), list = el('chatList'), hint = el('chatHint');
let listRequest = 0;
const editor = el('noteEditor'), note = el('note');
function closeEditor() {
  editor.hidden = true;
  note.value = '';
  el('noteLabel').textContent = '';
  el('saveNote').onclick = null;
  el('saveNote').disabled = false;
}
el('cancelNote').onclick = () => { closeEditor(); hint.textContent = ''; };
note.onkeydown = event => {
  if (event.isComposing) return;
  if (event.key === 'Enter') el('saveNote').click();
  if (event.key === 'Escape') el('cancelNote').click();
};
function editNote(row, request) {
  if (request !== listRequest || !el(row.source).checked) return;
  closeEditor();
  hint.textContent = '';
  editor.hidden = false;
  el('noteLabel').textContent = names[row.source] + ' #' + row.suffix + label(' 的备注',' label');
  note.value = row.note || '';
  const save = el('saveNote');
  save.onclick = async function submit() {
    if (request !== listRequest || editor.hidden || save.disabled || !el(row.source).checked) return;
    save.disabled = true;
    const text = note.value.trim();
    let ok = false;
    try { ok = await chrome.runtime.sendMessage({type:'pet-chat-note',ticket:row.ticket,text}); } catch {}
    if (request !== listRequest || save.onclick !== submit) return;
    save.disabled = false;
    if (!ok) {
      hint.textContent = label('未保存。请用简短的文字或数字，也可重新检查对话。','Could not save. Use a short name or check the chat again.');
      return;
    }
    await renderChats();
    if (request + 1 === listRequest)
      hint.textContent = text ? label('已保存到本次会话。','Saved for this session.') : label('备注已清除。','Label cleared.');
  };
  note.focus();
  note.select();
}
// Search only the open list. Never send a query or choose a tab by name.
const finder = el('finder'), query = el('findChat'), result = el('matchCount');
const fold = text => text.normalize('NFKC').toLowerCase();
let entries = [], single = null, scope = '', chips = [];
function resetScope() {
  scope = '';
  chips = [];
  filters.hidden = true;
  filters.replaceChildren();
}
// Scope only the visible conversation list. Site permissions and the
// desktop task panel stay unchanged when switching providers here.
function showFilters(request) {
  const kinds = sites.filter(s => entries.some(e => e.source === s));
  if (kinds.length < 2 && !entries.some(e => e.recent) && !entries.some(e => e.hasNote)) {
    resetScope();
    return;
  }
  const options = [['',label('全部','All')]];
  if (kinds.length > 1) for (const s of kinds) options.push([s,names[s]]);
  if (entries.some(e => e.recent)) options.push(['recent',label('上次切回','Last switch')]);
  if (entries.some(e => e.hasNote)) options.push(['hasNote',label('有备注','Labeled')]);
  if (entries.length < 2) { resetScope(); return; }
  if (!options.some(([k]) => k === scope)) scope = '';
  for (const [key,title] of options) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.setAttribute('data-site',key);
    chip.setAttribute('aria-controls','chatList');
    chip.onclick = () => {
      if (request !== listRequest || !chats.open || chats.hidden || filters.hidden) return;
      scope = key;
      closeEditor();
      hint.textContent = '';
      filterChats();
      query.focus();
    };
    filters.append(chip);
    chips.push({key,chip,title});
  }
  filters.hidden = false;
}
function inScope(entry, key) {
  return !key || entry.source === key || (key === 'recent' && entry.recent) ||
    (key === 'hasNote' && entry.hasNote);
}
function filterChats() {
  const terms = fold(query.value).trim().split(/\s+/).filter(Boolean);
  let count = 0;
  single = null;
  const found = [];
  for (const entry of entries) {
    const {item,button,fields} = entry;
    const match = terms.every(t => fields.some(f => f.includes(t)));
    if (match) found.push(entry);
    item.hidden = !match || !inScope(entry,scope);
    if (!item.hidden && ++count === 1) single = button;
  }
  for (const {key,chip,title} of chips) {
    const total = found.filter(entry => inScope(entry,key)).length;
    chip.textContent = title + ' ' + total;
    chip.setAttribute('aria-pressed',String(scope === key));
  }
  if (count !== 1 || (!terms.length && !scope)) single = null;
  result.textContent = !terms.length && !scope ? '' : !count
    ? label('没有匹配的对话，试试更短的关键词。','No matches. Try a shorter search.')
    : count === 1 ? label('找到 1 个对话，按回车切回。','One match. Press Enter to return.')
    : label('找到 ' + count + ' 个对话，点选一个。', count + ' matches. Choose a chat.');
}
query.oninput = () => {
  closeEditor();
  hint.textContent = '';
  filterChats();
};
query.onkeydown = event => {
  if (event.isComposing || event.keyCode === 229 || event.repeat) return;
  if (event.key === 'Escape' && (query.value || scope)) {
    event.preventDefault();
    scope = '';
    query.value = '';
    query.oninput();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (single && editor.hidden && chats.open && !chats.hidden && !finder.hidden) single.click();
  }
};
async function renderChats() {
  const request = ++listRequest;
  closeEditor();
  list.replaceChildren();
  hint.textContent = '';
  entries = [];
  chips = [];
  filters.hidden = true;
  filters.replaceChildren();
  single = null;
  result.textContent = '';
  if (!enabled || chats.hidden || !chats.open) {
    scope = '';
    finder.hidden = true;
    query.value = '';
    return;
  }
  let cards;
  try { cards = await chrome.runtime.sendMessage({type:'pet-chat-list'}); } catch {}
  if (request !== listRequest || !chats.open || chats.hidden) return;
  if (!Array.isArray(cards) || !cards.length) {
    scope = '';
    finder.hidden = true;
    query.value = '';
    hint.textContent = label('列表更新中，请重新检查。','Updating. Check again in a moment.');
    return;
  }
  const origins = {group:label('标签组','Group'), auto:label('网页项目','Page'),
    code:label('项目代号','Code'), pending:label('待确认','Pending'), none:label('仅对话','Chat only')};
  for (const row of cards) {
    if (!sites.includes(row.source) || !el(row.source).checked) continue;
    const button = document.createElement('button');
    button.type = 'button';
    const project = document.createElement('strong');
    project.textContent = (row.note ? '「' + row.note + '」 ' : '') + (row.project || names[row.source]);
    const detail = document.createElement('small');
    detail.textContent = (row.project ? names[row.source] + ' · ' : '') + origins[row.type] + ' · #' + row.suffix +
      (row.recent ? label(' · 上次切回',' · Last switch') : '');
    const action = document.createElement('span');
    action.textContent = label('回原标签','Return');
    button.append(project,detail,action);
    button.onclick = async () => {
      if (request !== listRequest || item.hidden || !chats.open || button.disabled || !el(row.source).checked) return;
      button.disabled = true;
      let ok = false;
      try { ok = await chrome.runtime.sendMessage({type:'pet-chat-focus',ticket:row.ticket}); } catch {}
      if (request !== listRequest) return;
      if (!ok) hint.textContent = label('对话或项目已变化，请重新检查。','Chat or project changed. Check again.');
      else { button.disabled = false; hint.textContent = label('已切回原标签。','Returned to original tab.'); }
    };
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = row.note ? label('修改','Edit') : label('备注','Label');
    edit.setAttribute('aria-label', edit.textContent + ' ' + names[row.source] + ' #' + row.suffix);
    edit.onclick = () => { if (!item.hidden) editNote(row,request); };
    const item = document.createElement('div');
    item.setAttribute('data-site',row.source);
    button.setAttribute('aria-label',project.textContent + ' · ' + detail.textContent + ' · ' + action.textContent);
    item.append(button,edit);
    list.append(item);
    entries.push({item,button,source:row.source,recent:!!row.recent,hasNote:!!row.note,fields:[row.project, names[row.source], row.note, '#' + row.suffix].filter(Boolean).map(fold)});
  }
  finder.hidden = !entries.length;
  if (finder.hidden) query.value = '';
  showFilters(request);
  filterChats();
}
chats.ontoggle = renderChats;
document.addEventListener?.('visibilitychange', () => { if (document.hidden) { chats.open = false; void renderChats(); } });
let enabled = false;
function status(state) {
  const on = enabled && !state;
  let text = on ? label('正在连接…', 'Connecting…') : label('已关闭', 'Disabled');
  if (enabled && state) {
    if (!sites.some(site => el(site).checked)) text = label('所有站点已暂停', 'All sites paused');
    else if (state.error) text = label('未连上桌宠，请检查桌宠、端口和令牌。', 'Check that Desktop Pet is running and the port and token match.');
    else if (!state.count) text = label('已连接桌宠，请打开已保存的 AI 对话。', 'Connected. Open a saved AI conversation.');
    else text = label('已连接 · ' + state.count + ' 个对话，' + state.named + ' 个有项目名',
      'Connected · ' + state.count + (state.count === 1 ? ' chat, ' : ' chats, ') + state.named + ' with a project');
  }
  chats.hidden = !enabled || !state?.count || !!state.error;
  if (chats.hidden) chats.open = false;
  void renderChats();
  el('check').hidden = !enabled || !sites.some(site => el(site).checked);
  if (el('check').hidden) el('checkResult').textContent = '';
  el('landing').hidden = true;
  el('pending').hidden = !enabled || !state?.sources?.some(([site,type]) => type === 'pending' && el(site)?.checked);
  for (const key of sites) {
    const value = el(key + 'State');
    if (!el(key).checked) {
      value.textContent = label('已暂停','Paused');
      continue;
    }
    const types = state?.sources?.filter(row => row[0] === key).map(row => row[1]) || [];
    const details = [['group',label('标签组','group')],['auto',label('网页项目','page')],['code',label('项目代号','project code')],
      ['none',label('仅对话','chat only')],['pending',label('待确认','pending')]]
      .map(([type,title]) => [types.filter(t => t === type).length,title])
      .filter(([count]) => count).map(([count,title]) => title + ' ' + count);
    if (enabled && !details.length && state?.openSites?.includes(key)) {
      value.textContent = label('已打开 · 无对话地址','Open · no chat link');
      el('landing').hidden = false;
    } else value.textContent = enabled && state?.sources ? details.join(' · ') || label('未发现','Not found') : '';
  }
  el('status').textContent = text;
  el('disconnect').hidden = !enabled;
}

el('check').onclick = async () => {
  if (!enabled || el('check').disabled) return;
  el('check').disabled = true;
  let ok = false;
  try { ok = await chrome.runtime.sendMessage({type:'pet-check-sites'}); } catch {}
  if (ok) void renderChats();
  el('checkResult').textContent = !enabled ? '' : ok
    ? label('已请求检查，标签页不会刷新。','Check requested. Your tabs will not reload.')
    : label('无法检查，请确认已连接。','Check unavailable. Verify your connection.');
  el('check').disabled = false;
};

async function load(keepPort = false) {
  const prefs = await chrome.storage.local.get(['port','enabled',...sites.map(site => 'allow.' + site)]);
  if (!keepPort) el('port').value = prefs.port || 7337;
  enabled = !!prefs.enabled;
  for (const site of sites) el(site).checked = prefs['allow.' + site] !== false;
  const session = await chrome.storage.session.get(['status','lastFocus']);
  status(session.status);
  focused(session.lastFocus);
  el('sites').disabled = false;
}
for (const site of sites) {
  const input = el(site);
  input.onchange = async () => {
    const include = input.checked;
    if (!include) { chats.open = false; void renderChats(); }
    input.disabled = true;
    el('sitesError').textContent = '';
    try {
      // One key per site so concurrent popups cannot undo each other's choices.
      await chrome.storage.local.set({ ['allow.' + site]: include });
    } catch {
      input.checked = !include;
      el('sitesError').textContent = label('站点设置未保存，请重试。','Could not save your selection. Please try again.');
    } finally {
      input.disabled = false;
    }
  };
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') {
    if ('enabled' in changes || 'port' in changes) void load();
    else if (sites.some(site => 'allow.' + site in changes)) void load(true);
  }
  if (area === 'session' && changes.lastFocus) focused(changes.lastFocus.newValue);
  if (area === 'session' && changes.status) status(changes.status.newValue);
});
document.querySelector('form').onsubmit = async event => {
  event.preventDefault();
  await pair(el('port').valueAsNumber, el('token').value.trim());
};
el('pair').onclick = () => el('file').click();
el('file').onchange = async event => {
  const input = event.target;
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try {
    if (file.name !== 'pet-connection.json' || !file.size || file.size > 4096) throw new Error();
    const { port, token, pid } = JSON.parse(await file.text());
    if (!Number.isSafeInteger(pid) || pid < 1) throw new Error();
    await pair(port, token);
  } catch {
    el('error').textContent = label('请选择桌宠生成的 pet-connection.json。', 'Choose the pet-connection.json generated by Desktop Pet.');
  }
};
async function pair(port, token) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof token !== 'string' || !/^[!-~]{1,512}$/.test(token)) {
    el('error').textContent = label('请检查端口和令牌。', 'Check the port and token.');
    return;
  }
  el('error').textContent = '';
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.storage.local.set({ port, token, enabled: true });
  el('token').value = '';
  await load();
}
el('disconnect').onclick = async () => {
  await chrome.storage.local.set({ enabled: false, token: '' });
  el('token').value = '';
  el('error').textContent = '';
  await load();
};
load();
