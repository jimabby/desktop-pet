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
    returnHint: 'Chat means a chat link and input were found. Use Recheck on a Page card without reloading. Select a workset, then an AI to switch across sites.',
    gates: 'Sign-in and verification pages are excluded. Complete the check on the site yourself. The extension never signs in or reloads the page.',
    peekLabel: 'Show local tab titles this time',
    peekHint: 'Cleared when hidden or closed. Excludes guest titles. Never saved or shared with the pet.',
    worksetLabel: 'Workset · group chats across AIs',
    stepLabel: 'Next step · new or edited steps need follow-up',
    notePrivacy: 'Up to 20 characters for a label, 32 for a workset and 48 for a step. These stay in this extension for the browser session. Clear a field to remove it. Avoid passwords and links.',
    findLabel: 'Find a project, workset, AI, label or step',
    saveNote: 'Save', cancelNote: 'Cancel',
    sitesHint: 'Uncheck a site to stop project detection and remove its task cards. Your tabs stay open.',
    pending: 'Some pages have not confirmed a project yet. You can check again without reloading. A manual reload may lose an anonymous chat.',
    landing: 'Open means only the site was detected. Home and sign-in pages cannot verify projects or returns. Open a conversation with its own URL.',
    check: 'Check chats and projects again',
    intro: 'Desktop Pet uses the Chrome tab group name first, then a project label from the site. Choose Organize to create a workset across AIs or add a next step. Follow group includes new chats in that group. Worksets and steps stay in this extension.',
    hint: 'Copy the local port and token from Desktop Pet settings under Advanced.',
    pair: 'Pair from local file',
    path: 'Select Desktop Pet’s pet-connection.json on this device. No upload or clipboard needed.',
    portLabel: 'Local port', tokenLabel: 'Local token',
    connect: 'Save and enable', disconnect: 'Disable and clear token',
    guestOnlyLabel: 'Guests only',
    guestOnlyHint: 'Show chats with clear guest signals only. Switching clears earlier cards, labels and worksets. Use a separate signed-out Chrome profile and enable before pairing.',
    guestOnlyInfo: 'Chrome groups only. No tab titles or site projects. Enable ChatGPT guest cards separately for anonymous returns. Other guest cards share the AI name, tab number, random ID and Chrome group with a compatible local pet. No guest links are sent. With older versions these cards stay in the extension.',
    guestLabel: 'Show ChatGPT guest cards in Desktop Pet',
    guestHint: 'Send only the tab number and a random ID to the local app to return to open guest chats. Off by default.',
    privacy: 'Guest links stay in this extension. When enabled, this extension sends the canonical saved chat link, tab ID, random revision, AI name and project to the local app. It ignores incognito tabs and messages. Tab titles are used only for temporary previews. The token stays in local extension storage on this browser.'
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
const previousChat = el('previousChat'), groupFilters = el('groupFilters');
if (!zh) groupFilters.setAttribute('aria-label','Filter by Chrome tab group');
const peek = el('peekTitles');
peek.checked = false;
let listRequest = 0;
const reviewHint = el('reviewHint');
const verdicts = {
  ready:label('已检测到对话输入区。项目来源仍单独显示。','Chat input found. Project source is shown separately.'),
  page:label('网页有回应，尚未检测到对话输入区。打开原页，等它加载后再试。','Page responded but no chat input was found. Open the tab and let it finish loading.'),
  silent:label('未收到网页回应。扩展更新前打开的标签可能尚未接入。点「打开原页」，仅在确认对话已保存后手动刷新。匿名对话或草稿可能丢失。','No response. Older tabs may not be connected after an update. Choose Open tab. Reload manually only if the chat is saved. Anonymous chats or drafts could be lost.'),
  blocked:label('需在网站登录或验证，已移除这张卡片。','The site requires sign-in or verification. Card removed.'),
  loading:label('原页还在加载，请稍后复核。','The tab is still loading. Check again shortly.'),
  sleeping:label('Chrome 已休眠此标签。唤醒可能重载网页，复核不会主动唤醒。','Chrome discarded this tab. Waking it may reload the page. Recheck leaves it asleep.')
};
const editor = el('noteEditor'), note = el('note'), workset = el('workset');
const nextStep = el('nextStep'), taskFilters = el('taskFilters');
if (!zh) taskFilters.setAttribute('aria-label','Filter by next step status');
const worksets = el('worksetFilter'), suggestions = el('worksetNames');
const sourceFilter = el('sourceFilter'), sourceHint = el('sourceHint');
if (!zh) sourceFilter.setAttribute('aria-label','Filter by project source or workset assignment');
const resume = el('resumeWorkset');
const batch = el('fileGroup'), fileAll = el('fileAll'), fileScope = el('fileScope');
const followGroup = el('followGroup');
if (!zh) worksets.setAttribute('aria-label','Filter by workset');
function closeEditor() {
  editor.hidden = true;
  note.value = '';
  workset.value = '';
  nextStep.value = '';
  note.oninput = workset.oninput = nextStep.oninput = fileAll.onclick = followGroup.onclick = null;
  batch.hidden = true;
  fileScope.textContent = fileAll.textContent = followGroup.textContent = '';
  el('noteLabel').textContent = '';
  el('saveNote').onclick = null;
  el('saveNote').disabled = false;
}
el('cancelNote').onclick = () => { void renderChats(); };
note.onkeydown = workset.onkeydown = nextStep.onkeydown = event => {
  if (event.isComposing || event.keyCode === 229 || event.repeat) return;
  // Workset suggestions may consume Enter to accept a completion.
  if (event.key === 'Enter' && event.target !== workset) el('saveNote').click();
  if (event.key === 'Escape') el('cancelNote').click();
};
function offerGroup(row, cards, request, save) {
  if (!row.groupKey || row.type !== 'group') return;
  const rows = cards.filter(c => c.type === 'group' && c.groupKey === row.groupKey);
  const count = rows.filter(r => !r.workset).length;
  const following = row.following;
  fileAll.hidden = !!following || rows.length < 2 || !count;
  const members = rows.map(({ticket,editId}) => ({ticket,editId}));
  const target = () => workset.value.trim() || row.project;
  batch.hidden = false;
  fileScope.textContent = following
    ? label('正在跟随「' + row.project + '」。清空工作集并保存可单独排除此对话。停止跟随时只移除自动归类。',
        'Following “' + row.project + '”. Clear the workset and save to exclude this chat. Stopping removes only automatic assignments.')
    : label('整个标签组「' + row.project + '」含筛选外对话。跟随也会归类新加入的对话，仅本次浏览器会话有效。保留手动归类，跳过访客。',
        'Whole group “' + row.project + '”, including filtered chats. Following also includes new chats this browser session. Keep manual worksets and skip guests.');
  const update = () => {
    const dirty = note.value.trim() !== (row.note || '') || nextStep.value.trim() !== (row.step || '');
    const name = target();
    fileAll.disabled = save.disabled || dirty || name.length > 32;
    fileAll.textContent = dirty ? label('请先保存修改','Save your edits first') :
      name.length > 32 ? label('请填写更短的工作集名','Enter a shorter workset name') :
      label('将 ' + count + ' 个未归类对话加入「' + name + '」',
        'Add ' + count + ' unassigned ' + (count === 1 ? 'chat' : 'chats') + ' to “' + name + '”');
    const unsaved = following && workset.value.trim() !== (row.workset || '');
    followGroup.disabled = save.disabled || !!unsaved || dirty || (!following && name.length > 32);
    followGroup.textContent = dirty || unsaved ? label('请先保存修改','Save your edits first') :
      following ? label('停止跟随 · ' + following,'Stop following · ' + following) :
      name.length > 32 ? label('请填写更短的工作集名','Enter a shorter workset name') :
      label('跟随此组 → ' + name, 'Follow group → ' + name);
  };
  note.oninput = workset.oninput = nextStep.oninput = update;
  update();
  const handler = button => async function apply() {
    if (request !== listRequest || button.onclick !== apply || button.hidden || !chats.open || chats.hidden ||
        editor.hidden || save.disabled || rows.some(r => !el(r.source).checked)) return;
    update();
    if (button.disabled) return;
    const watch = button === followGroup;
    const name = following || target();
    fileAll.disabled = followGroup.disabled = save.disabled = true;
    let added = false;
    try {
      added = await chrome.runtime.sendMessage(watch ?
        {type:'pet-group-follow',members,workset:name,follow:!following} :
        {type:'pet-group-workset',members,workset:name});
    } catch {}
    if (request !== listRequest || button.onclick !== apply) return;
    if (added !== (watch ? true : count)) {
      save.disabled = false;
      update();
      hint.textContent = label('未完成归类，请检查标签组和工作集名后重试。','Could not file the group. Check the tabs and workset name.');
      return;
    }
    await renderChats();
    if (request + 1 === listRequest) hint.textContent = !watch
      ? label('已加入工作集「' + name + '」。','Added to “' + name + '”.')
      : following ? label('已停止跟随。','Stopped following.') : label('已跟随此组。','Following this group.');
  };
  fileAll.onclick = handler(fileAll);
  followGroup.onclick = handler(followGroup);
}
function editNote(row, request, cards) {
  if (request !== listRequest || !chats.open || chats.hidden || !el(row.source).checked) return;
  closeEditor();
  hint.textContent = '';
  editor.hidden = false;
  el('noteLabel').textContent = names[row.source] + ' #' + row.suffix + label(' 的备注',' label');
  el('worksetLabel').textContent = row.automatic
    ? label('工作集 · 跟随标签组','Workset · following group')
    : label('工作集 · 手动归类，可跨 AI','Workset · group chats across AIs');
  note.value = row.note || '';
  workset.value = row.workset || '';
  nextStep.value = row.step || '';
  const save = el('saveNote');
  save.onclick = async function submit() {
    if (request !== listRequest || !chats.open || chats.hidden || editor.hidden || save.disabled || !el(row.source).checked) return;
    save.disabled = true;
    const text = note.value.trim(), assigned = workset.value.trim(), step = nextStep.value.trim();
    let ok = false;
    try {
      ok = await chrome.runtime.sendMessage({type:'pet-chat-note', ticket:row.ticket, editId:row.editId, text, workset:assigned, step});
    } catch {}
    if (request !== listRequest || save.onclick !== submit) return;
    save.disabled = false;
    if (!ok) {
      hint.textContent = label('未保存。请移除网址或敏感信息，也可重新检查对话。','Could not save. Remove links or sensitive text, or check the chat again.');
      return;
    }
    await renderChats();
    if (request + 1 === listRequest)
      hint.textContent = text || assigned || step ? label('已保存到本次会话。','Saved for this session.') : label('已清除手动设置。','Manual entries cleared.');
  };
  offerGroup(row,cards,request,save);
  note.focus();
  note.select();
  editor.scrollIntoView?.({block:'nearest'});
}
// Search only the open list. Never send a query or choose a tab by name.
const finder = el('finder'), query = el('findChat'), result = el('matchCount');
peek.onchange = () => {
  query.value = '';
  scope = enterTarget = '';
  return renderChats();
};
const fold = text => text.normalize('NFKC').toLowerCase();
let entries = [], single = null, scope = '', chips = [], groupButtons = [], selectedGroup = '';
// A workset is an exact local selection, independent of the project's
// evidence and provider. An expired selection must never switch to another chat.
let folder = '', enterTarget = '', taskScope = '';
const taskChips = [['pending',el('pendingTasks'),label('待跟进','Follow up')],['done',el('doneTasks'),label('已完成','Done')]];
for (const [key,chip] of taskChips) chip.onclick = () => {
  if (!chats.open || chats.hidden || taskFilters.hidden) return;
  taskScope = taskScope === key ? '' : key;
  closeEditor();
  hint.textContent = '';
  filterChats();
  query.focus();
};
// Website evidence and local organization are independent. A saved chat
// can have a site label, a Chrome group and a manual workset at once.
let sourceScope = '', sourceOptions = [], worksetOptions = [];
const sourceLabels = {
  '':label('全部来源与归类','All sources and assignments'),
  ready:label('回对话 · 已检测到输入区','Chat · input detected'),
  page:label('回页面 · 对话待确认','Page · chat unconfirmed'),
  auto:label('网页已识别项目名','Site project name detected'),
  code:label('网页只有项目代号','Project code only'),
  none:label('网页未检出项目名','No site project name found'),
  pending:label('网页待确认','Site check pending'),
  guest:label('访客对话','Guest chats'),
  group:label('Chrome 标签组','Chrome tab group'),
  manual:label('手动工作集','Manual workset'),
  follow:label('跟随标签组','Following group'),
  unassigned:label('未进工作集','No workset')
};
const sourceHelp = {
  ready:label('独立对话地址和可见输入区均已检测到。切回时再次核对标签和地址。','Both a chat link and a visible input were found. Returning checks the original tab and address again.'),
  page:label('仅确认原标签地址，无法确认对话是否可用。可重新检查，无须刷新网页。','Only the tab address is known. Check again without reloading to see whether the conversation is available.'),
  auto:label('只看网页明确标注项目名的对话。已分组的卡片仍优先显示 Chrome 组名。','Show only chats with a site project name. Grouped cards still show the Chrome group name.'),
  code:label('代号只帮助区分项目，网页未提供可用的项目名。','A short code distinguishes projects when a site label is unavailable.'),
  none:label('网页检查已完成，未找到明确的项目名。','The page was checked. No explicit project name was found.'),
  pending:label('尚未收到网页确认，可点「重新检查对话和项目」。','Waiting for the page. Try Check chats and projects again.'),
  guest:label('访客对话不检查网页项目名或标题，只能手动归类。','Guest chats skip site project and title checks. Assign them manually.'),
  unassigned:label('这些对话还没有本机工作集，点「归类」或「修改」可添加。','These chats have no local workset. Use Organize or Edit to add one.')
};
function showSources() {
  for (const [key,title] of Object.entries(sourceLabels)) {
    if (guestOnly.checked && !['','group','guest'].includes(key)) continue;
    if (key && key !== 'auto' && key !== 'ready' && key !== sourceScope && !entries.some(e => e.origins.includes(key))) continue;
    const option = document.createElement('option');
    option.value = key;
    sourceFilter.append(option);
    sourceOptions.push({option,key,title});
  }
  sourceFilter.hidden = !entries.length;
  sourceFilter.value = sourceScope;
}
sourceFilter.onchange = () => {
  if (!chats.open || chats.hidden || sourceFilter.hidden) return;
  sourceScope = sourceFilter.value;
  closeEditor();
  hint.textContent = '';
  filterChats();
  query.focus();
};
const vanished = ':vanished';
function showWorksets(request) {
  const folders = new Set(entries.map(e => e.workset).filter(Boolean));
  if (folder && !folders.has(folder)) folder = vanished;
  if (!folders.size && !folder) return;
  const add = (value,title) => {
    const option = document.createElement('option');
    option.value = value;
    worksets.append(option);
    worksetOptions.push({option,value,title});
  };
  add('',label('全部工作集','All worksets'));
  for (const name of folders) {
    add(name,name);
    const choice = document.createElement('option');
    choice.value = name;
    suggestions.append(choice);
  }
  if (folder === vanished) add(vanished,label('工作集已清除','Workset cleared'));
  worksets.hidden = false;
  worksets.value = folder;
  // Continue from the last successful return, even if that return came
  // from the desktop. Reveal the set without opening any of its tabs.
  const recent = entries.find(e => e.recent)?.workset;
  if (!recent) return;
  const providers = [...new Set(entries.filter(e => e.workset === recent).map(e => names[e.source]))];
  if (providers.length < 2) return;
  resume.textContent = label('继续上个工作集 · ','Resume workset · ') + recent + ' › ' + providers.join(' / ');
  resume.onclick = () => {
    if (request !== listRequest || !chats.open || chats.hidden || resume.hidden) return;
    scope = taskScope = selectedGroup = sourceScope = sourceFilter.value = '';
    query.value = '';
    worksets.value = recent;
    worksets.onchange();
  };
  resume.hidden = false;
}
worksets.onchange = () => {
  if (!chats.open || chats.hidden || worksets.hidden) return;
  folder = worksets.value;
  closeEditor();
  hint.textContent = '';
  filterChats();
  query.focus();
};
// Group markers come only from validated Chrome groups. A matching label
// alone never includes another group, page project, workset or guest.
function showGroups(request) {
  const sets = new Map(), names = new Map();
  for (const entry of entries) if (entry.group) {
    if (!sets.has(entry.group)) sets.set(entry.group,[]);
    sets.get(entry.group).push(entry);
  }
  for (const rows of sets.values()) {
    const name = rows[0].project;
    names.set(name,(names.get(name) || 0) + 1);
  }
  const add = (key,title,expired = false) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.textContent = title;
    chip.setAttribute('aria-controls','chatList');
    chip.onclick = () => {
      if (request !== listRequest || !chats.open || chats.hidden || groupFilters.hidden) return;
      selectedGroup = selectedGroup === key ? '' : key;
      scope = folder = query.value = worksets.value = '';
      if (!selectedGroup) taskScope = sourceScope = sourceFilter.value = '';
      closeEditor();
      hint.textContent = '';
      filterChats();
      query.focus();
    };
    groupFilters.append(chip);
    groupButtons.push({key,chip,expired});
  };
  if (selectedGroup && !sets.has(selectedGroup))
    add(selectedGroup,label('标签组已变化 · 显示全部','Group changed · Show all'),true);
  for (const [key,rows] of sets) {
    if (rows.length < 2 && selectedGroup !== key) continue;
    const {project,suffix} = rows[0];
    const disambiguate = names.get(project) > 1 ? ' · #' + suffix : '';
    add(key,label('只看标签组 · ','Group only · ') + project + disambiguate + ' · ' + rows.length);
  }
  groupFilters.hidden = !groupButtons.length;
}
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
  if (kinds.length < 2 && !entries.some(e => e.recent || e.hasNote || e.duplicate)) {
    resetScope();
    return;
  }
  const options = [['',label('全部','All')]];
  if (kinds.length > 1) for (const s of kinds) options.push([s,names[s]]);
  if (entries.some(e => e.recent)) options.push(['recent',label('上次切回','Last switch')]);
  if (entries.some(e => e.hasNote)) options.push(['hasNote',label('有备注','Labeled')]);
  if (entries.some(e => e.duplicate)) options.push(['duplicate',label('同名','Same title')]);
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
    (key === 'hasNote' && entry.hasNote) || (key === 'duplicate' && entry.duplicate);
}
function filterChats(explicit = true) {
  const terms = fold(query.value).trim().split(/\s+/).filter(Boolean);
  let count = 0;
  single = null;
  const found = [];
  const totals = new Map(), byFolder = new Map();
  const tasks = {pending:0,done:0};
  for (const entry of entries) {
    const {item,fields} = entry;
    const candidate = (!selectedGroup || entry.group === selectedGroup) && terms.every(t => fields.some(f => f.includes(t)));
    const inFolder = !folder || entry.workset === folder;
    const inSource = entry.origins.includes(sourceScope);
    const inTask = !taskScope || entry.task === taskScope;
    const provider = inScope(entry,scope);
    if (candidate && inTask && provider) {
      if (inFolder) for (const key of entry.origins) totals.set(key,(totals.get(key) || 0) + 1);
      if (inSource) {
        byFolder.set('',(byFolder.get('') || 0) + 1);
        if (entry.workset) byFolder.set(entry.workset,(byFolder.get(entry.workset) || 0) + 1);
      }
    }
    const match = candidate && inFolder && inSource;
    const inView = match && provider;
    if (match && inTask) found.push(entry);
    if (inView && entry.task) tasks[entry.task]++;
    item.hidden = !inView || !inTask;
    if (!item.hidden && ++count === 1) single = entry;
  }
  previousChat.hidden = !entries.some(e => e.previous && !e.item.hidden);
  for (const {key,chip,expired} of groupButtons) {
    chip.hidden = expired && selectedGroup !== key;
    chip.setAttribute('aria-pressed',String(selectedGroup === key));
  }
  groupFilters.hidden = !groupButtons.some(({chip}) => !chip.hidden);
  for (const {option,key,title} of sourceOptions)
    option.textContent = title + ' · ' + (totals.get(key) || 0);
  for (const {option,value,title} of worksetOptions)
    option.textContent = title + ' · ' + (byFolder.get(value) || 0);
  sourceHint.hidden = !entries.length;
  sourceHint.textContent = sourceHelp[sourceScope] ||
    label('只有网页标注的项目名算自动识别。Chrome 组名和工作集是本机归类。','Only site project names count as automatic detection. Chrome groups and worksets are local assignments.');
  for (const {key,chip,title} of chips) {
    const total = found.filter(entry => inScope(entry,key)).length;
    chip.textContent = title + ' ' + total;
    chip.setAttribute('aria-pressed',String(scope === key));
  }
  taskFilters.hidden = !taskScope && !entries.some(e => e.task);
  for (const [key,chip,title] of taskChips) {
    chip.textContent = title + ' ' + tasks[key];
    chip.setAttribute('aria-pressed',String(taskScope === key));
  }
  const filtered = terms.length || scope || folder || taskScope || sourceScope;
  if (count !== 1 || !filtered) single = null;
  // If another card becomes the sole match while the user is typing,
  // Enter must not jump to it without an explicit choice.
  const target = single?.target || '';
  if (!explicit && target && target !== enterTarget) {
    single = null;
    enterTarget = '';
    result.textContent = label('列表已更新，请点选对话。','List changed. Select the chat to confirm.');
    return;
  }
  enterTarget = target;
  result.textContent = !filtered ? '' : !count
    ? label('没有匹配的对话。按 Esc 清除筛选。','No matches. Press Esc to clear filters.')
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
  if (event.key === 'Escape' && (query.value || scope || folder || selectedGroup || taskScope || sourceScope)) {
    event.preventDefault();
    sourceScope = sourceFilter.value = '';
    taskScope = '';
    selectedGroup = '';
    scope = '';
    folder = '';
    worksets.value = '';
    query.value = '';
    query.oninput();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (single && editor.hidden && chats.open && !chats.hidden && !finder.hidden) single.button.click();
  }
};
async function renderChats() {
  const request = ++listRequest;
  closeEditor();
  taskFilters.hidden = true;
  for (const [,chip] of taskChips) chip.textContent = '';
  list.replaceChildren();
  hint.textContent = '';
  entries = [];
  previousChat.hidden = true;
  previousChat.disabled = false;
  previousChat.textContent = '';
  previousChat.onclick = null;
  groupButtons = [];
  groupFilters.hidden = true;
  groupFilters.replaceChildren();
  resume.hidden = true;
  resume.textContent = '';
  resume.onclick = null;
  sourceOptions = [];
  worksetOptions = [];
  sourceFilter.hidden = sourceHint.hidden = true;
  sourceHint.textContent = '';
  sourceFilter.replaceChildren();
  worksets.hidden = true;
  worksets.replaceChildren();
  suggestions.replaceChildren();
  chips = [];
  filters.hidden = true;
  filters.replaceChildren();
  single = null;
  result.textContent = '';
  if (!enabled || chats.hidden || !chats.open || document.hidden) {
    peek.checked = false;
    reviewHint.textContent = '';
    selectedGroup = '';
    scope = '';
    sourceScope = taskScope = folder = enterTarget = '';
    finder.hidden = true;
    query.value = '';
    return;
  }
  const strict = guestOnly.checked === true;
  if (strict) peek.checked = false;
  const show = peek.checked === true;
  el('findLabel').textContent = strict ? label('搜索 Chrome 组名、AI 或访客编号','Find a Chrome group, AI or guest number') : show ? label('搜索标题、项目或同名序号（如 同名2）','Find a title, project or order (e.g. same2)') :
    label('搜索项目、工作集、AI、备注或下一步','Find a project, workset, AI, label or step');
  let cards;
  try { cards = await chrome.runtime.sendMessage({type:show ? 'pet-chat-preview' : 'pet-chat-list'}); } catch {}
  if (request !== listRequest || !chats.open || chats.hidden || document.hidden || show !== peek.checked) return;
  if (!Array.isArray(cards) || !cards.length) {
    selectedGroup = '';
    scope = '';
    sourceScope = taskScope = folder = enterTarget = '';
    finder.hidden = true;
    query.value = '';
    hint.textContent = label('列表更新中，请重新检查。','Updating. Check again in a moment.');
    return;
  }
  const origins = {guest:guestSynced ? label('访客 · 已连桌宠','Guest · paired') : label('访客 · 仅限扩展','Guest · extension only'),
    auto:label('网页项目名','Site project name'),code:label('仅项目代号','Project code only'),
    pending:label('网页待确认','Site check pending'),none:label('网页未检出项目名','No site project name found')};
  const totals = new Map(), order = new Map();
  const previewOf = row => show && row.type !== 'guest' ? row.preview : null;
  const titleKey = row => row.source + '/' + fold(previewOf(row)?.caption || '');
  for (const row of cards) if (previewOf(row)?.caption && sites.includes(row.source) && el(row.source).checked) {
    const key = titleKey(row);
    totals.set(key,(totals.get(key) || 0) + 1);
  }
  for (const row of cards) {
    if (!sites.includes(row.source) || !el(row.source).checked || strict !== !!row.verifiedGuest) continue;
    const button = document.createElement('button');
    button.type = 'button';
    const project = document.createElement('strong');
    project.textContent = (row.note ? '「' + row.note + '」 ' : '') + (row.project || names[row.source]);
    const detail = document.createElement('small');
    const preview = previewOf(row);
    const caption = document.createElement('em');
    const key = titleKey(row);
    const total = totals.get(key) || 0;
    const rank = (order.get(key) || 0) + 1;
    order.set(key,rank);
    const duplicate = total > 1;
    const ordinal = duplicate ? label('同名','Same ') + rank + '/' + total + ' · ' : '';
    const position = preview ? label('窗' + preview.window + ' 标签' + preview.position,
      'W' + preview.window + ' Tab' + preview.position) : '';
    caption.className = duplicate ? 'preview duplicate' : 'preview';
    caption.textContent = ordinal + (preview?.caption || '');
    const grouped = row.type === 'group' || (strict && !!row.groupKey);
    const pageType = strict ? 'guest' : grouped ? row.pageType || 'pending' : row.type;
    const evidence = strict ? ((grouped ? sourceLabels.group + ' · ' : '') +
      (guestPaired(row.source) ? label('访客 · 已连桌宠','Guest · paired') : label('访客 · 仅限扩展','Guest · extension only'))) : grouped ? sourceLabels.group + ' · ' + (pageType === 'auto' ?
      label('网页也有项目名','Site name also detected') : origins[pageType]) : origins[pageType];
    detail.textContent = (row.project ? names[row.source] + ' · ' : '') + evidence + ' · #' + row.suffix +
      (position ? ' · ' + position : '') +
      (row.recent ? label(' · 上次切回',' · Last switch') : '');
    const action = document.createElement('span');
    const target = row.type === 'guest' ? 'guest' : row.target === 'ready' ? 'ready' : 'page';
    action.className = target;
    action.textContent = target === 'guest' ? label('回访客标签','Guest tab') :
      target === 'ready' ? label('回对话','Chat') : label('回页面','Page');
    const manual = document.createElement('b');
    manual.className = 'workset';
    manual.textContent = row.automatic ? label('跟随标签组 · ','Following group · ') + row.workset :
      row.workset ? sourceLabels.manual + ' · ' + row.workset :
      row.following ? label('已单独排除','Excluded from group rule') : '';
    const stepLine = document.createElement('b');
    stepLine.className = row.done ? 'next-step complete' : 'next-step';
    stepLine.textContent = row.step ? (row.done ? label('已完成 · ','Done · ') : label('待跟进 · ','Follow up · ')) + row.step : '';
    button.append(project,detail,action,...[caption,manual,stepLine].filter(node => node.textContent));
    const jump = async back => {
      if (request !== listRequest || item.hidden || !chats.open || button.disabled || !el(row.source).checked) return;
      if (back && (previousChat.hidden || previousChat.disabled || !row.backId)) return;
      button.disabled = true;
      if (back) previousChat.disabled = true;
      let ok = false;
      try { ok = await chrome.runtime.sendMessage({type:'pet-chat-focus',ticket:row.ticket,editId:row.editId,
        ...(back && {backId:row.backId}),
        ...(preview && {position:preview.position})}); } catch {}
      if (request !== listRequest) return;
      if (back && !ok) {
        await renderChats();
        if (request + 1 === listRequest)
          hint.textContent = label('上一条对话已变化，请重新选择。','Previous chat changed. Choose a chat again.');
        return;
      }
      if (back) previousChat.disabled = false;
      if (!ok) hint.textContent = label('对话或项目已变化，请重新检查。','Chat or project changed. Check again.');
      else { button.disabled = false; hint.textContent = label('已切回原标签。','Returned to original tab.'); }
    };
    button.onclick = () => jump(false);
    if (row.backId) {
      const context = row.type === 'guest' ? label('访客','Guest') : row.project;
      previousChat.textContent = [label('← 上一条对话','← Previous chat'),names[row.source],row.note || context,
        position,'#' + row.suffix].filter(Boolean).join(' · ');
      previousChat.onclick = () => jump(true);
    }
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = row.note || row.workset || row.step ? label('修改','Edit') : label('归类','Organize');
    edit.setAttribute('aria-label', edit.textContent + ' ' + names[row.source] + ' #' + row.suffix);
    edit.onclick = () => { if (!item.hidden) editNote(row,request,cards); };
    const item = document.createElement('div');
    item.setAttribute('data-site',row.source);
    button.setAttribute('aria-label',[project.textContent,caption.textContent,detail.textContent,manual.textContent,stepLine.textContent,action.textContent].filter(Boolean).join(' · '));
    const controls = strict ? [button] : [button,edit];
    if (row.step) {
      const mark = document.createElement('button');
      mark.type = 'button';
      mark.textContent = row.done ? label('重开','Reopen') : label('完成','Done');
      mark.setAttribute('aria-label', mark.textContent + ' ' + names[row.source] + ' #' + row.suffix);
      mark.onclick = async () => {
        if (request !== listRequest || item.hidden || !chats.open || chats.hidden || mark.disabled || !el(row.source).checked) return;
        if (!editor.hidden) {
          hint.textContent = label('请先保存或取消修改。','Save or cancel your edits first.');
          return;
        }
        mark.disabled = true;
        let ok = false;
        try {
          ok = await chrome.runtime.sendMessage({type:'pet-chat-task',ticket:row.ticket,editId:row.editId,done:!row.done});
        } catch {}
        if (request !== listRequest) return;
        await renderChats();
        if (!ok && request + 1 === listRequest)
          hint.textContent = label('任务未更新，请重新确认对话。','Step not updated. Check the chat again.');
      };
      controls.push(mark);
    }
    if (target === 'page') {
      const review = document.createElement('button');
      review.type = 'button';
      review.className = 'review';
      if (row.step) item.className = 'reviewTask';
      const title = names[row.source] + ' #' + row.suffix;
      const nameButton = text => {
        review.textContent = text;
        review.setAttribute('aria-label',text + ' ' + title);
      };
      const checkText = label('复核','Recheck');
      nameButton(checkText);
      let openOriginal = false;
      review.onclick = async () => {
        if (request !== listRequest || review.disabled || item.hidden || !chats.open || chats.hidden ||
            document.hidden || !el(row.source).checked) return;
        if (!editor.hidden) {
          hint.textContent = label('请先保存或取消修改。','Save or cancel your edits first.');
          return;
        }
        // This is a separate, deliberate click, using the same exact-tab
        // safeguards as a normal return. A scan never selects a tab.
        if (openOriginal) return jump(false);
        review.disabled = true;
        nameButton(label('复核中','Checking'));
        reviewHint.textContent = '';
        let verdict;
        try {
          verdict = await chrome.runtime.sendMessage({type:'pet-chat-review',ticket:row.ticket,editId:row.editId,
            ...(preview && {position:preview.position})});
        } catch {}
        if (request !== listRequest || item.hidden || !chats.open || chats.hidden || document.hidden || !el(row.source).checked) return;
        reviewHint.textContent = title + ' · ' + (verdicts[verdict] ||
          label('原标签或项目已变化，请重新选择。','Tab or project changed. Select it again.'));
        openOriginal = verdict === 'silent' || verdict === 'page';
        nameButton(openOriginal ? label('打开原页','Open tab') : checkText);
        review.disabled = false;
      };
      controls.push(review);
    }
    item.append(...controls);
    list.append(item);
    entries.push({item,button,source:row.source,duplicate,recent:!!row.recent,hasNote:!!row.note,workset:row.workset || '',
      origins:['',pageType,...(target==='guest' ? [] : [target]),...(grouped ? ['group'] : []),row.workset ? (row.automatic ? 'follow' : 'manual') : 'unassigned'],
      task:row.step ? (row.done ? 'done' : 'pending') : '',
      previous:!!row.backId,group:grouped ? row.groupKey : '',project:row.project,suffix:row.suffix,
      target:row.ticket + '/' + (row.editId || '') + '/' + target,
      fields:[row.project, row.workset, names[row.source], row.note, row.step, '#' + row.suffix,caption.textContent,position,
        duplicate && 'same' + rank,duplicate && '同名' + rank].filter(Boolean).map(fold)});
  }
  finder.hidden = !entries.length;
  if (finder.hidden) query.value = '';
  showSources();
  showWorksets(request);
  showGroups(request);
  showFilters(request);
  filterChats(false);
}
chats.ontoggle = renderChats;
function hideChats() { chats.open = false; void renderChats(); }
document.addEventListener?.('visibilitychange', () => { if (document.hidden) hideChats(); });
globalThis.addEventListener?.('pagehide',hideChats);
let enabled = false, guestSynced = false, visitorSynced = false;
function guestPaired(source) {
  return source === 'chatgpt' ? guestSynced : visitorSynced;
}
const guestCards = el('guestCards'), guestOnly = el('guestOnly');
function status(state) {
  const strict = !!guestOnly.checked;
  if (state && !state.error && !!state.guestOnly !== strict) state = null;
  el('guestOnlyInfo').hidden = !strict;
  for (const id of ['intro','returnHint','previewChoice','peekHint','privacy']) el(id).hidden = strict;
  if (strict) peek.checked = false;
  visitorSynced = enabled && strict && !!state?.visitorAccepted;
  guestSynced = enabled && el('chatgpt').checked && guestCards.checked && !!state?.guestAccepted;
  const on = enabled && !state;
  let text = on ? label('正在连接…', 'Connecting…') : label('已关闭', 'Disabled');
  if (enabled && state) {
    if (!sites.some(site => el(site).checked)) text = label('所有站点已暂停', 'All sites paused');
    else if (state.error) text = label('未连上桌宠，请检查桌宠、端口和令牌。', 'Check that Desktop Pet is running and the port and token match.');
    else if (strict) text = label('仅限访客 · 已确认 '+state.count+' 个 · 仅使用 Chrome 标签组','Guests only · '+state.count+' confirmed · Chrome groups only');
    else if (!state.count) text = label('已连接桌宠，请打开有独立网址的 AI 对话。', 'Connected. Open an AI chat with its own link.');
    else {
      const groups = state.sources?.filter(([,kind]) => kind === 'group').length || 0;
      const named = state.sources?.filter(([,kind,page]) => (page || kind) === 'auto').length || 0;
      text = label('已连接 · ' + state.count + ' 个对话，网页识别项目名 ' + named + '，Chrome 标签组内 ' + groups,
        'Connected · ' + state.count + (state.count === 1 ? ' chat, ' : ' chats, ') +
        named + ' with site project names, ' + groups + ' in Chrome groups');
      if (state.targets) {
        const n = kind => state.targets.filter(([,v]) => v === kind).length;
        text = label('已连接 · 回对话 '+n('ready')+' · 回页面 '+n('page')+' · 访客 '+n('guest')+'。网页识别项目名 '+named+'，Chrome 标签组内 '+groups,
          'Connected · Chat '+n('ready')+' · Page '+n('page')+' · Guest '+n('guest')+'. Site project names '+named+', in Chrome groups '+groups);
      }
    }
  }
  chats.hidden = !enabled || !state?.count || !!state.error;
  if (chats.hidden) chats.open = false;
  void renderChats();
  el('check').hidden = !enabled || !sites.some(site => el(site).checked);
  if (el('check').hidden) el('checkResult').textContent = '';
  el('landing').hidden = true;
  el('gates').hidden = strict || !enabled || !state?.blocked?.some(site => el(site)?.checked);
  el('pending').hidden = !enabled || !state?.sources?.some(([site,type,page]) => (page || type) === 'pending' && el(site)?.checked);
  for (const key of sites) {
    const value = el(key + 'State');
    if (!el(key).checked) {
      value.textContent = label('已暂停','Paused');
      continue;
    }
    const types = state?.sources?.filter(row => row[0] === key).flatMap(row => row.slice(1)) || [];
    const details = [['guest',guestPaired(key) ? label('访客 · 已连桌宠','guest · paired') : label('访客 · 仅限扩展','guest · extension only')],['group',label('Chrome 组','Chrome group')],['auto',label('网页项目名','site project')],['code',label('项目代号','project code')],
      ['none',label('未检出项目名','no site name')],['pending',label('网页待确认','site pending')]]
      .map(([type,title]) => [types.filter(t => t === type).length,title])
      .filter(([count]) => count).map(([count,title]) => title + ' ' + count);
    const targets = state?.targets?.filter(([site])=>site===key) || [];
    for (const [kind,title] of [['page',label('回页面','Page')],['ready',label('回对话','Chat')]]) {
      const n = targets.filter(([,type])=>type===kind).length;
      if (n) details.unshift(title+' '+n);
    }
    if (strict && state?.openSites?.includes(key)) {
      const names={
        route:label('非访客地址或未就绪','No guest address or not ready'),
        silent:label('页面未响应','Page not responding'),
        blocked:label('账号或验证控件','Account or verification controls'),
        overlay:label('有弹窗','Dialog open'),
        input:label('缺少可用输入区','No usable input'),
        signin:key==='chatgpt'?label('登录与注册按钮不全','Missing login or sign-up button'):label('未见登录入口','No sign-in control')
      };
      const reasons=state?.excluded?.find(row=>row[0]===key)?.slice(1).map(code=>names[code]).filter(Boolean)||[];
      details.push(label('未确认 · 未发送','Unverified page excluded')+(reasons.length?' · '+reasons.join(' / '):''));
    }
    else if (state?.blocked?.includes(key)) details.push(label('需登录或验证','Sign-in or verification'));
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
  const prefs = await chrome.storage.local.get(['port','enabled','guestCards','guestOnly',...sites.map(site => 'allow.' + site)]);
  if (!keepPort) el('port').value = prefs.port || 7337;
  enabled = !!prefs.enabled;
  for (const site of sites) el(site).checked = prefs['allow.' + site] !== false;
  guestOnly.checked = prefs.guestOnly === true;
  guestOnly.disabled = false;
  guestCards.checked = prefs.guestCards === true;
  guestCards.disabled = !enabled || !el('chatgpt').checked;
  const session = await chrome.storage.session.get(['status','lastFocus']);
  status(session.status);
  focused(session.lastFocus);
  el('sites').disabled = false;
}
for (const site of [...sites,'guestCards','guestOnly']) {
  const input = el(site);
  input.onchange = async () => {
    const include = input.checked;
    if (!include || site==='guestOnly') { chats.open = false; void renderChats(); }
    if (site==='guestOnly') status(null);
    input.disabled = true;
    el('sitesError').textContent = '';
    try {
      // One key per site so concurrent popups cannot undo each other's choices.
      await chrome.storage.local.set({ [sites.includes(site) ? 'allow.' + site : site]: include });
    } catch {
      input.checked = !include;
      if (site==='guestOnly') void load(true);
      el('sitesError').textContent = label('站点设置未保存，请重试。','Could not save your selection. Please try again.');
    } finally {
      input.disabled = false;
    }
  };
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') {
    if ('guestOnly' in changes) {
      guestOnly.checked=changes.guestOnly.newValue===true;
      chats.open=false;
      status(null);
      void load(true);
    } else if ('enabled' in changes || 'port' in changes) void load();
    else if ('guestCards' in changes || sites.some(site => 'allow.' + site in changes)) void load(true);
  }
  if (area === 'session' && changes.lastFocus) focused(changes.lastFocus.newValue);
  if (area === 'session' && changes.status) status(changes.status.newValue);
  else if (area === 'session' && (changes.notes || changes.follows || changes.lastFocus?.newValue?.ok) &&
      chats.open && editor.hidden) void renderChats();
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
  await chrome.storage.local.set({ enabled: false, token: '', guestCards:false });
  el('token').value = '';
  el('error').textContent = '';
  await load();
};
load();
