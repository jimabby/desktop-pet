'use strict';
const el = id => document.getElementById(id);
const zh = /^zh\b/i.test(navigator.language);
const label = (a, b) => zh ? a : b;
if (!zh) {
  document.documentElement.lang = 'en';
  const english = {
    heading: 'Return to an AI chat',
    intro: 'Give a Chrome tab group the name of your project. Desktop Pet uses that name first, then an explicit project label from the site. Otherwise the project stays blank.',
    hint: 'Copy the local port and token from Desktop Pet settings under Advanced.',
    portLabel: 'Local port', tokenLabel: 'Local token',
    connect: 'Save and enable', disconnect: 'Disable and clear token',
    privacy: 'When enabled, this extension sends the canonical saved chat link, tab ID, random revision, AI name and project to the local app. It ignores incognito tabs, page titles and messages. The token stays in local extension storage on this browser.'
  };
  for (const [id,text] of Object.entries(english)) el(id).textContent = text;
}

const names = {chatgpt:'ChatGPT',claude:'Claude',grok:'Grok',gemini:'Gemini',deepseek:'DeepSeek'};
function focused(target) {
  const name = names[target?.source];
  el('focus').textContent = !enabled || !name ? '' :
    new Date(target.at).toLocaleTimeString() + ' · ' + name + (target.ok
      ? label(' 已切回原标签', ' returned to original tab')
      : label(' 未能确认切换，请刷新', ' could not confirm switch'));
}
let enabled = false;
function status(state) {
  const on = enabled && !state;
  let text = on ? label('正在连接…', 'Connecting…') : label('已关闭', 'Disabled');
  if (enabled && state) {
    if (state.error) text = label('未连上桌宠，请检查桌宠、端口和令牌。', 'Check that Desktop Pet is running and the port and token match.');
    else if (!state.count) text = label('已启用，请打开已保存的 AI 对话。', 'Enabled. Open a saved AI conversation.');
    else text = label('已连接 · ' + state.count + ' 个对话，' + state.named + ' 个有项目名',
      'Connected · ' + state.count + ' chats, ' + state.named + ' with a project');
  }
  const report = el('report');
  report.replaceChildren();
  report.hidden = !enabled || !state?.sources?.length;
  if (!report.hidden) for (const [key,name] of Object.entries(names)) {
    const types = state.sources.filter(row => row[0] === key).map(row => row[1]);
    const row = document.createElement('div');
    const value = document.createElement('span');
    const details = [['group',label('标签组','group')],['auto',label('网页项目','page')],['none',label('仅对话','chat only')]]
      .map(([type,title]) => [types.filter(t => t === type).length,title])
      .filter(([count]) => count).map(([count,title]) => title + ' ' + count);
    value.textContent = details.join(' · ') || label('未发现','Not found');
    row.append(name,value);
    report.append(row);
  }
  el('status').textContent = text;
  el('disconnect').hidden = !enabled;
}

async function load() {
  const prefs = await chrome.storage.local.get(['port','enabled']);
  el('port').value = prefs.port || 7337;
  enabled = !!prefs.enabled;
  const session = await chrome.storage.session.get(['status','lastFocus']);
  status(session.status);
  focused(session.lastFocus);
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.lastFocus) focused(changes.lastFocus.newValue);
  if (area === 'session' && changes.status) status(changes.status.newValue);
});
document.querySelector('form').onsubmit = async event => {
  event.preventDefault();
  const port = el('port').valueAsNumber;
  const token = el('token').value.trim();
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[!-~]{1,512}$/.test(token)) {
    el('error').textContent = label('请检查端口和令牌。', 'Check the port and token.');
    return;
  }
  el('error').textContent = '';
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.storage.local.set({ port, token, enabled: true });
  el('token').value = '';
  await load();
};
el('disconnect').onclick = async () => {
  await chrome.storage.local.set({ enabled: false, token: '' });
  el('token').value = '';
  el('error').textContent = '';
  await load();
};
load();
