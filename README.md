# 🐾 Desktop Pet

A cross-platform (macOS + Windows + Linux) desktop companion built with Electron.
It floats on top of your screen, you can drag/poke/chat with it, and it **reacts
when an AI assistant (Claude, ChatGPT, Gemini, DeepSeek, Copilot, Cursor, Ollama, …)
is working**.

> The built-in CSS character has expressive gestures and four skins. You can also
> load a sprite sheet from Settings.

## Task switcher · 0.6.0 beta 3

「待处理」只显示需要确认或出错的任务。「稍后」显示剩余时间，可提前恢复一项提醒。
面板打开时按上下方向键选择任务，回车执行当前按钮，未搜索时 Esc 收起。遇到切换失败可直接重试。

Use Needs you to isolate prompts and errors. Later shows time remaining and lets you restore one reminder early.
With the panel focused, press Up or Down to select a task, Enter to activate the focused button and Escape to close.

点宠物旁的小铃铛打开任务列表。多个项目同时运行时，可在搜索框下方筛选项目。ChatGPT、Claude、Grok、Gemini 和 DeepSeek 各有自己的彩色标识。想直接切回 Chrome 原标签，请配置下方的扩展。想让桌宠提示生成状态，可以另外配置[网页脚本](hooks/pet-userscript.user.js)。

按 / 或 ⌘/Ctrl + F 搜索当前栏的项目名或工具名，支持组合关键词。搜索会查找前八项之外的任务。只有一个匹配结果且有入口时按回车即可返回。多个结果时用上下键选择，在搜索框按 Esc 先清空搜索，再清除项目筛选，最后收起面板。搜索只在本次打开的面板中进行。
角标优先显示待确认数，其次为出错数和运行数。
等待最久的请求排在最前。点项目跳回已连接的工具，点「稍后提醒」将这一项延后 5 分钟。
「仅角标提醒」保留状态，关闭自动任务气泡、提示音和系统通知，再点一次恢复。
每栏默认显示前八项，完整记录、稍后提醒的项目和自动发现开关都在「全部任务」中。

Click the bell beside the pet. The count shows waiting prompts first, then errors, then running tasks.
Choose a connected project to switch back or use Later to snooze just that prompt for five minutes.
Badge only keeps task status visible while silencing automatic task bubbles, sounds and system alerts.
Use / or Cmd/Ctrl + F to search the current tab by project and tool, including items beyond the first eight. Press Enter to return to a single match. With multiple matches, choose a row using the arrow keys. Escape clears the search before closing the panel. All tasks includes snoozed prompts and tool discovery.

## AI tasks

**右键桌宠或点菜单栏 → 助手任务 → AI 任务**。需要确认的请求排在最前，
其次是运行中的任务、发现的工具和最近结果。卡片会区分工具、项目和会话。
点「返回终端标签页」「打开项目」或「打开对话」即可继续。切换失败会保留提醒。
桌宠不会代你批准命令。

- **本机自动发现**默认关闭。在任务页开启后，macOS 和 Linux 可识别部分正在运行的工具。
  打开任务列表或伙伴中心时，每 20 秒最多扫描一次，只检查当前用户的进程名、终端信息及已知命令行工具的工作目录。
  只显示 Git 项目名，不读取命令参数、对话或项目文件内容。演示模式暂停发现。发现结果不计入运行时长。
  macOS 可切回已识别的应用，Linux 的自动发现仅供查看。Windows 可以接收接入工具主动发送的事件。
- **命令行**在项目目录执行 `pet-wrap codex`、`pet-wrap gemini` 等。若未安装命令，
  用 `node "/Applications/Desktop Pet.app/Contents/Resources/hooks/pet-wrap.js" codex`（按实际位置修改）。
  包装器只能跟踪命令的生命周期，交互式进程等待输入时仍可能显示运行中。
  Claude Code 可在设置中安装事件钩子来识别待确认请求。同一个进程只选一种接入方式。
- **网页**可自行安装下方的用户脚本，配置本机令牌和端口，并用脚本菜单给对话起项目别名。
  链接在默认浏览器打开，可能新开标签页。不会自动安装脚本或更改你的 AI 配置。
- **权限**仅在主动切换终端标签时，macOS 可能要求允许自动化。未找到标签页时会提示重试。
  其他终端可能只能切回应用。跳转到编辑器会打开项目目录，不能保证选中某个面板。

Choose **AI tasks** in the tray or pet menu. Each card names the tool and
project or session. Pending decisions come first. Opening a target never
approves an assistant command. A failed switch keeps the reminder.

Optional discovery is off by default. With the center open on macOS or Linux,
it samples your own executable names and terminal metadata at most once every
20 seconds, plus a live check before switching. Only matching CLI processes
are checked for their working directory and Git root. No command arguments,
window titles or conversation content are inspected by discovery. Detected
rows are held in memory and never counted as work. Presentation mode pauses
discovery. Mac can activate known apps. Linux discovery is read-only. On all
platforms use event integrations for actual task status and supported URLs.

From a project folder, use `pet-wrap codex`, `pet-wrap gemini` or
`node /path/to/hooks/pet-wrap.js aider`. The wrapper tracks command lifetime,
including interactive processes waiting for input. Use Claude Code hooks
instead of wrapping the same session for permission-level events.
`PET_PROJECT` overrides the Git root or directory label, and `PET_SOURCE`
overrides executable detection. Command arguments are never sent by the wrapper.

## Pocket garden

The right-click menu, tray, settings, companion center and pet bubbles follow
your preferred system language on startup. Chinese locales use Simplified
Chinese and other locales use English. Assistant messages and custom names
stay in their original language.

Right-click your pet and open **Companion center → Garden**. Pet, treat,
play or finish a focus block. Two **different** activities on the same local
day grow one flower. Seven flowers complete the collection, with no streak to
lose. Glasses, a cap, headphones, a scarf and a crown become available at 1,
2, 3, 5 and 7 blooms. Existing task-based unlocks still work. Use **Customize**
to wear a reward. No integration or account is needed for the garden.

**AI tasks** holds waiting requests and presentation mode. **Activity** shows
focus recaps and task history. **Setup** contains the connection test, screen
position and backups. Leaving Setup clears the displayed command. Never share
screenshots showing the command or a token. Garden progress is local and
included in settings backups. This beta disables automatic updates. New
profiles default to low power on battery.

右键桌宠，打开**小花园 · 伙伴中心**。摸摸、喂食、玩耍或完成一次专注，
同一天任选两种互动，就能开出一朵花。点击**装扮**试戴新配饰。
不接 AI 也能集齐七朵花。休息几天不会丢掉进度。
演示时可到**AI 任务**页开启隐藏。要退出，请使用菜单栏或托盘图标。

## Features

- Transparent, frameless, always-on-top window
- **Click-through** on empty areas — it won't block the app behind it
- **Drag** to reposition anywhere — **position is remembered** across restarts
- **Resize** — scroll over the pet (or use the tray) to scale it 0.6×–2.5×, **size is remembered**
- **Click/poke** reactions — keep petting and it warms up, showering hearts; pet
  it enough and it pops on a little **party hat** 🎉
- **Pick it up** — drag it around and it kicks its legs and squeals "wheee~",
  then lands with a squish. With **throw physics** on, *fling* it and it slides
  and bounces off the screen edges, **perching** if it lands near the top
- **Wander mode** — left alone and awake, the pet occasionally walks a short way,
  facing where it's going (the 3D animals trot with a real walk cycle). It stays
  put while asleep, busy, or waiting on you
- **Skins** — pick **Slime**, **Kitten 3D**, or **Puppy 3D** in Settings
- **Cosmetics** — wear a free **bow tie** or **flower**, then unlock **glasses**,
  a **cap**, **headphones**, a **scarf**, and a **crown** by completing tasks.
  The 3D accessories follow the pet’s head and body.
- **Tricks on demand** — **right-click the pet** (or use the tray's **Tricks** menu) to make it **dance**
  (with music notes 🎵), **backflip**, **wave**, **spin**, **yawn & stretch**,
  **curious tilt**, **shake it off**, **blow a kiss**, **sniff around**, **give a paw**, or **groom**
- **Hover to tickle** — rest your cursor on the pet (no click) and it giggles
- **Waves hello** — it waves when it first appears or when you summon it back
- **Time-of-day tint** — warmer/dimmer at night, brighter midday
- **Easter eggs** — **double-click** for a delighted spin; enter the **Konami code**
  (while the pet is focused) to go full rainbow 🌈
- **Focus mode (Pomodoro)** — start a work/break timer from the tray; the pet perks
  up during focus blocks and naps on breaks
- **Eyes follow your cursor** while idle, so it feels like it's watching you
- **Decorations**: a leaf sprout + **blooming flower** on its head, little waving
  **arms** and stubby **feet**, glossy eyes, a drifting body shine, ambient sparkles
- **Speech bubbles** — including a **"done · 2m 13s"** note showing how long the
  AI's last task took
- **Idle behaviors**: blinking, little hops, curious tilts, shakes and kisses,
  without repeating the last idle action; yawns before falling asleep when ignored
- **Respects "reduce motion"** — calms its looping animations if your OS asks
- **Per-AI tint + badges** — a colored glow and badges show which assistant is driving it
- **Multi-AI and multi-session** — if Claude, ChatGPT, Gemini, etc. are active together, the
  pet switches into a team-up bounce. Several Claude Code sessions are tracked separately
  (the badge reads `C×2`): one finishing never clears another, and each session's
  confirm prompt waits on its own (`+1 more waiting`)
- **Context-usage ring** — a gauge around the pet fills (green → amber → red) as the
  conversation's context window fills up, with a compact `85k`-style token label
- **Daily stats** — the tray's **Today** menu tallies per-AI tasks, active time,
  confirms, and errors (resets each day)
- **Activity window** — tray ▸ **Activity…** charts the last 7 days of completed
  tasks, per-assistant totals for today, and the recent-event log
- **While you were away** — hide the pet or step away from the computer, and when
  you're back it sums up what happened (`while you were away: 3 done, 1 waiting on you`)
- **Missed-event log** — the tray's **Recent** menu shows the last ~8 confirms,
  errors, and completions with how long ago they happened (repeats of the same
  event are folded together instead of flooding it)
- **Name + color** — name your pet and pick its body color in **Settings…** (saved)
- **Global hotkeys** — show/hide the pet from anywhere (default `Cmd/Ctrl+Alt+Shift+P`),
  and jump straight to the newest prompt waiting on you (default `Cmd/Ctrl+Alt+Shift+J`)
- **Sound chimes** on done/error (toggle from the tray)
- **Confirm prompts** — when an AI needs your approval, the pet bounces with a `!`,
  chimes, and shows a clickable link back to your editor (or, on macOS, your
  terminal); **left unanswered it keeps nudging**, getting more insistent until you respond
- **Notifies you when hidden** — hide the pet and a confirm or error still
  reaches you as a system notification; click it to bring the pet back (or jump
  straight to the editor)
- **Quiet hours** — a do-not-disturb window where the pet keeps working and
  keeps counting but stops chiming, notifying, and escalating its nudges
- **Sprite-sheet art** — drop in your own animated sheet from **Settings** and it
  replaces the drawn pet, mood for mood
- **Tray menu**: connection status, show/hide, wake/poke, tricks, focus session,
  Today stats, Activity window, Recent log, settings, behavior toggles (wander /
  physics / time-of-day / notify-when-hidden / quiet hours), resize, mute, launch
  at login, reset position, check for updates, quit
- **AI integration** via a tiny local control server + Claude Code hooks
- **Token auth by default** — a secret is generated on first run so no web page
  you have loaded can puppet your pet
- **Auto-update** for stable packaged builds published with an update channel

## Companion center

Open **Companion center…** from the tray or the pet’s right-click menu. The
Activity window now includes:

- **Connection diagnostics**: last received assistant/session event, active port,
  environment-token override status, an authenticated connection test, and a
  redacted diagnostic export. Exported diagnostics omit tokens, project names,
  messages, and session identifiers.
- **Sessions & prompts**: project labels, separate working/waiting time, and
  **Open**, **Acknowledge**, or **Snooze 5m** for each prompt. Acknowledging only
  silences the pet; it does not approve a command in your assistant. A snoozed
  prompt returns if its session has not moved on.
- **Temporary quiet** for 15, 30, or 60 minutes, or until the current focus phase
  ends. Presentation mode hides the pet and silences notifications while events
  continue to be tracked. Ending it restores the previous visibility.
- **Affection** that persists without hunger or decay. Petting, treats, and the
  20-second cursor-chase toy earn points; milestones at 10, 30, and 100 trigger
  a wave, dance, or spin. The toy stops for AI work, prompts, quiet mode, reduced
  motion, dragging, or a hidden window.
- **Perch & profiles**: choose a preferred monitor/corner and a stationary perch.
  Work, Play, and Minimal provide presets; save your own current appearance,
  size, sound, and movement preferences into any of those slots.
- **Backup & export**: versioned settings backups include profiles, affection,
  garden progress and managed sprite art. Tokens, login state, task history, and live sessions
  are excluded. Restore validates the file and backs up the existing config
  before applying it. Export today’s per-assistant statistics or the current/
  recent session list as CSV. Session rows are retained in memory for up to an
  hour after activity ends; task totals remain persisted across restarts.

Task lifecycle is tracked independently of appearance. Starting a session no
longer counts as completing work, high-context completions still count, and
separate turns/sessions with identical messages remain independent. Active time
is the sum of per-session working intervals, excluding permission waiting; two
simultaneously working sessions contribute two intervals.

Integrations may send `event` (`start`, `busy`, `done`, `error`, `confirm`,
`idle`, `session-start`, or `session-end`), `eventId` (a retry identifier scoped
to the source/session), `project` (a display label), and `leaseMs` alongside the
existing mood fields. Without `event`, the legacy mood mapping remains supported.
Use a new `eventId` for each distinct task event, and reuse it only when retrying
that same event. The UI connection test calls authenticated `GET /connection`;
`GET /health` remains public for discovery.

The app writes a private `pet-connection.json` next to its config so hooks can
find the running instance and effective authentication token. The hook installer
passes the exact config location. `PET_CONFIG` or `pet --config /path/to/pet-config.json`
selects a particular install; `PET_PORT` and `PET_TOKEN` remain explicit overrides.
Settings marks an environment-managed token read-only.

The browser bridge separates tabs and saved conversations. `pet-wrap` (or the existing
shell wrapper) creates a session per command and sends heartbeats until exit.
Direct CLI calls share a session with their invoking shell; use `PET_SESSION`
for explicit session identity. Manual failures exit nonzero; assistant hooks
remain best-effort. Long tool hooks receive a bounded 30-minute lease; the
`leaseMs` protocol field can request up to one hour. Wrappers renew their
120-second lease every 30 seconds. Abandoned work therefore eventually expires.

Linux’s **Launch at login** control is explicitly unavailable; configure startup
through your desktop environment. The app now constrains the window size to
its display work area and rescues it after monitor changes.

## Setup, recovery, and customization

- **Companion center → Connect an integration** sends an authenticated sample
  through the real state endpoint and checks receipt. Show or copy the terminal
  command to test from your shell; it uses the current port and token. The command
  contains your token, so keep it private. Verify `setup-check` in the last event.
  Claude Code still uses the hook installer in Settings; no new external adapter
  or account connection is required.
- **Dismiss locally** removes stale prompts from the inbox and ends their local
  waiting clock. It never approves or cancels a command in the assistant. A new
  confirm event can reopen the prompt. Expired sessions show their last event
  time and whether their lease ended or the computer suspended.
- **Settings → Low-power animation** reduces 3D idle rendering from 30 to 10 FPS,
  makes sleeping poses static, and suppresses spontaneous wandering and idle
  gestures. **Use low power on battery** enables it automatically when the OS
  reports battery power. Both options are off by default and included in profiles
  and settings backups. This is not a measured battery-life guarantee.
- **Settings → Sprite art** now previews frames and lets you choose each mood’s
  row, frame count, and FPS. Row numbers in the editor start at 1. Grid dimensions
  must divide the image evenly. Edits stay in the preview until **Apply animation
  mapping**; **Discard mapping edits** reloads the saved mapping. Choosing an image
  still imports it immediately. Reduced-motion mode shows a static preview.
- **Companion center → Focus recaps** retains the last ten work-block summaries,
  including early stops: completed tasks, measured active time, and outstanding
  prompts at the end. Concurrent sessions contribute overlapping active time.
  Recaps persist locally and are excluded from settings backups.

Busy events without an explicit TTL receive a 120-second lease in both the
session tracker and pet display. Renew long-running work with heartbeats.
Source/session names containing `|` or `%` are kept independent. Position drafts
survive periodic refreshes, and placement fits the destination monitor.
Restored sprites are cleaned up when replaced or removed; before-restore config
backups retain a separate copy of their previous image for recovery.

## Run it

Requires [Node.js](https://nodejs.org) 22.12+ (needed by Electron 44).

```bash
cd desktop-pet
npm install
npm start
```

The pet appears bottom-right (or wherever you last left it). Everything else —
show/hide, mute sounds, resize, launch at login, reset position, quit — lives in
the **tray icon** (the menu bar on macOS; there's no dock icon by design).

## Moving & resizing

- **Move** — drag the pet anywhere. A small click is treated as a poke; an
  actual drag moves it. The position is saved and restored on next launch.
- **Resize** — hover the pointer over the pet and **scroll** (two-finger swipe up
  on a Mac trackpad = bigger, down = smaller), or use the tray menu
  **Size → Bigger / Smaller / Reset size**. The scale (0.6×–2.5×) is remembered.

## Customizing your pet

Open **Settings…** from the tray (or **right-click the pet ▸ Settings…**). The window covers:

- **Name** — it'll introduce itself now and then, and the name shows in the tray
- **Color** — pick a body/fur color; Natural restores the original animal coat.
  Peach, Cream, and Cocoa join the existing palette.
- **Skin** — Slime, Kitten 3D, or Puppy 3D
- **Cosmetic** — equip any headwear you've unlocked (locked ones show how many
  completed tasks they need: glasses at 10, headphones at 30, scarf at 50, crown
  at 120)
- **Behavior** — toggle sound effects, time-of-day tint, wander, and throw physics
- **Focus** — set the work/break minutes for the Pomodoro timer
- **Claude Code** — one click installs the pet's hooks into `~/.claude/settings.json`
- **Advanced** — the **show/hide** and **answer-confirm** shortcuts (Electron
  accelerators, blank to disable; a shortcut another app already owns is flagged),
  the **stress threshold** (k tokens before the pet looks strained, 0 = off), and
  the control-server **token** (see *The token*)

Settings saves each control as you change it, and stays in step with changes made
from the tray while it's open.

Everything is remembered across restarts. The wander / physics / time-of-day
toggles are also in the tray's **Behavior** submenu, and a focus session starts
and stops from the tray.

The **Today** tray submenu shows what your assistants did today — completed
tasks, total active time, confirm prompts, and errors per AI — and rolls over at
midnight (or hit **Reset today**). The **Recent** submenu is a rolling log of the
last few confirms, errors, and completions so you can catch up after stepping away.

The **context-usage ring** treats a 200k-token window as "full" by default. If
your model has a different context window, launch with `PET_CTX_MAX` set (e.g.
`PET_CTX_MAX=1000000 npm start`).

## How AI reactions work

When the app runs it starts a local control server on `http://127.0.0.1:7337`.
Copy the token from Settings into `PET_TOKEN` before using raw HTTP. Anything
that POSTs an authenticated mood makes the pet react:

```bash
curl -s localhost:7337/state \
  -H 'Content-Type: application/json' \
  -H "X-Pet-Token: $PET_TOKEN" \
  -d '{"mood":"working","text":"Refactoring auth...","source":"chatgpt","ttl":8000}'
```

| field      | values                                                              |
| ---------- | ------------------------------------------------------------------- |
| `mood`     | `idle` `thinking` `working` `happy` `stressed` `sleeping` `error`   |
| `text`     | optional speech-bubble message                                      |
| `source`   | optional label shown before the text (e.g. `claude`)               |
| `ttl`      | optional ms, then the pet returns to idle automatically            |
| `link`     | optional return URL for a deliberate jump, allowed schemes (`http` `https` `vscode` `vscode-insiders` `cursor` `windsurf`) |
| `linkText` | legacy label, replaced by a localized target description                     |
| `attention`| optional bool; `true` marks a confirm/permission prompt so the pet bounces + chimes for you, even when no `link` is provided |
| `ctx`      | optional number; current context-window size in tokens, drives the usage ring (compared against `PET_CTX_MAX`, default 200000) |

`GET /health` returns `{ ok: true }` so scripts can check the pet is up.

The `source` is also used to tint the pet (`claude`, `chatgpt`, `gemini`,
`deepseek`, `copilot`, `cursor`, `ollama` each get their own glow color). Active
sources also appear as little badges above the pet. If multiple sources are active at once, the pet shows a
combined glow, bouncy team-up animation, and a bubble like
`Claude + ChatGPT + Gemini are working together...`.

Try the three-AI state manually:

```bash
curl -s localhost:7337/state -H "X-Pet-Token: $PET_TOKEN" -H 'Content-Type: application/json' \
  -d '{"mood":"thinking","text":"Claude is planning...","source":"claude","ttl":15000}'
curl -s localhost:7337/state -H "X-Pet-Token: $PET_TOKEN" -H 'Content-Type: application/json' \
  -d '{"mood":"working","text":"ChatGPT is drafting...","source":"chatgpt","ttl":15000}'
curl -s localhost:7337/state -H "X-Pet-Token: $PET_TOKEN" -H 'Content-Type: application/json' \
  -d '{"mood":"thinking","text":"Gemini is checking...","source":"gemini","ttl":15000}'
```

Send a specific source back to idle when it finishes:

```bash
curl -s localhost:7337/state -H "X-Pet-Token: $PET_TOKEN" -H 'Content-Type: application/json' \
  -d '{"mood":"idle","source":"gemini"}'
```

Or clear every active AI:

```bash
curl -s localhost:7337/state -H "X-Pet-Token: $PET_TOKEN" -H 'Content-Type: application/json' \
  -d '{"mood":"idle"}'
```

`happy` and `error` moods play a short chime unless you've muted sounds from the
tray.

### The token (on by default)

The control server only listens on `127.0.0.1`, but CORS is open — so without a
token, any web page you happen to have loaded could POST to it: drive the pet,
and plant a link in its bubble. So **the app generates a token on first run** and
requires it on `/state`. There is nothing to set up:

- `hooks/pet-notify.js` reads the token straight out of the app's config file, so
  Claude Code hooks and the `pet` command just work.
- Anything that *can't* read that file — the browser userscript, a script on
  another machine — needs the value from **Settings… ▸ Advanced ▸ Control-server
  token**, sent as an `X-Pet-Token` header.
- `PET_TOKEN` in the environment overrides the saved one, on both sides.
- `GET /health` stays public, so scripts can check the pet is up without it.

```bash
TOKEN='…from Settings…'
curl -s localhost:7337/state -H "X-Pet-Token: $TOKEN" \
  -H 'Content-Type: application/json' -d '{"mood":"happy"}'
```

Editing the token in Settings takes effect live, with no restart. It can't be
cleared (that would open the pet to any page in your browser); use
**Regenerate** if it has leaked. The hook picks a new token up automatically.

**A note on bubble links.** A confirm prompt can carry a link back to your
editor, and clicking the bubble's link opens it. Poking the pet only *dismisses*
the nudge — it never follows the link — so an incidental click can't send you
somewhere you didn't read. Only `http`, `https`, `vscode`, `vscode-insiders`,
`cursor`, and `windsurf` URLs are accepted, plus the pet's own
macOS terminal targets. Editor links must use the `://file/...` form.

### If port 7337 is taken

The pet walks up to the next free port and writes it into its config, so
`pet-notify.js` still finds it. The tray's top line and **Settings ▸ Advanced ▸
Connection** both show where it actually landed — and say so loudly if it
couldn't get a port at all, rather than sitting there looking healthy while
ignoring every event.

### Claude Code (automatic)

Open **Settings ▸ Claude Code ▸ Install Claude Code hooks…**. It shows exactly
what it will add, backs up `~/.claude/settings.json` to `settings.json.pet-backup`,
keeps all your other settings and hooks, and replaces pet hooks left over from an
older install path. The hooks run `node`, so Node.js must be on your PATH.

To do it by hand instead: open
[hooks/claude-settings-example.json](hooks/claude-settings-example.json), replace
`ABSOLUTE_PATH` with the full path to this folder, and merge the `hooks` block into
your `~/.claude/settings.json`.

Now the pet thinks when you submit a prompt, works while tools run, and cheers
when Claude finishes (and quiets down on session end). The hook script fails
silently if the pet isn't running. If you set a `PET_TOKEN`, export it in the
environment Claude Code runs in too.

**Confirm / permission prompts.** When Claude needs your approval to run a tool
it fires a **`PermissionRequest`** event, and usually a `permission_prompt`
`Notification` too; the pet treats them as one prompt (counted once, notified
once). Each Claude Code session has its own identity. Repeated prompts
do not increase the counter. A poke only acknowledges a local reminder.

**Returning to work.** On macOS, a local Terminal or iTerm session with a
known device can select its tab via Apple Events. macOS may ask for Automation
permission on first use. Device checks reduce the risk of a stale tab and
iTerm can also check its UUID. SSH, tmux and screen skip precise selection.
Other supported terminal programs can only raise their application.
An integrated terminal can open its project folder in VS Code, VS Code
Insiders, Cursor or Windsurf. Set `PET_EDITOR_SCHEME` to choose an editor
when a terminal tab cannot be identified, or `PET_OPEN_URL` for an explicit
supported destination. Don't include credentials in URLs. The default
`Cmd/Ctrl+Alt+Shift+J` shortcut handles the newest waiting prompt.

### Chrome 原标签切换

**先决定哪些站点可以接入。** 在扩展选项的「允许识别的站点」中，可单独勾选 ChatGPT、Claude、Grok、Gemini 和 DeepSeek。默认勾选五个站点，配对前即可修改。取消勾选后，扩展停止读取该站点的项目标记，清除对应的项目缓存和任务卡，并拒绝旧卡片的跳转请求。Chrome 标签页保持打开。重新勾选会检查当前已保存的对话。选择保留在本机的 Chrome 个人资料中，重新配对时也会沿用。

每个开关对本 Chrome 个人资料内该站点的全部账号生效。若需分开测试账号和私人账号，请使用不同的 Chrome 个人资料。这里的选择只控制本扩展，独立安装的网页脚本需要单独管理。

在 Chrome 扩展程序页用「加载已解压的扩展程序」选择本仓库的 [hooks/chrome](hooks/chrome) 目录。在扩展程序的详情页打开「扩展程序选项」，选择「从本机文件配对」，打开桌宠用户数据目录中的 pet-connection.json。也可从桌宠「设置 → 高级」复制端口和本机令牌，保存并启用。勿上传或分享配对文件。“网页待确认”表示扩展还没收到网页识别结果。进入新对话时，扩展会在原标签页确认当前对话和项目。展开“查看项目并切回对话”，可按 AI、项目来源和对话尾号区分同名任务，点击可回原标签。切到别的标签后收起列表。换页、移组或关闭后，旧按钮不会按名字猜测目标。“已打开 · 无对话地址”表示检测到站点，但当前链接不能定位对话。可点“重新检查对话和项目”，无需退出站点或刷新标签。匿名聊天刷新后可能丢失，扩展不会自动刷新页面。“网页未检出项目名”表示页面已检查，未找到明确的项目名。“项目代号”单独列出，不计入已识别的项目名。扩展将随机配对编号保存在本机，重启或更新后可替换旧任务卡。关闭连接时清除编号。只在本地填写令牌，勿分享。

桌宠识别 ChatGPT、Claude、Grok、Gemini、DeepSeek 的已保存对话。把不同网站的几个标签放进同一个命名标签组，就能按组名筛选。没有组名时，只尝试识别页面明确标出的项目或 ChatGPT 项目路径的短编号。检查完成且没有明确名称时显示「网页未检出项目名」。短编号只帮助区分会话。点「回原标签」，扩展会检查标签页和对话地址是否仍然匹配。失效时请刷新任务列表。扩展面板显示各站的识别数和最近一次切回结果。

**不用个人账号做访客测试（扩展 1.12.1）。** 建议另建未登录、不同步的 Chrome 资料。先在扩展顶部勾选「仅限访客」，再配对和打开测试对话。此选项默认关闭，保存在本机资料中。切换会撤销旧任务卡，并清除扩展内的工作集、跟随规则、备注和下一步。切回常规模式前，先关闭不希望识别的标签。

- 只有具备独立对话地址、可见登录入口和可用输入区的顶层页面才进入列表。ChatGPT 只接受匿名对话路径，同时核对登录与注册两个控件。Gemini 排除账号路径和账号参数，登录入口若是页内占位链接，必须另有登录按钮。只匹配固定的中英文登录和注册文案，未通过时显示简短原因。首页、验证页、可见账号控件、无响应的旧标签或休眠标签均不生成访客卡。未确认时可以点「重新检查对话和项目」。不要为测试刷新尚未保存的内容。
- 展开列表和切回时都重新核验原标签。Chrome 组名仅表示浏览器分组。此模式不提取网页项目名、不看标签标题、不提供工作集编辑，也不读取账号名称、登录凭据、表单值或消息正文。未确认的页面不会发送给桌宠。
- 若想从桌宠切回 ChatGPT，另开「在桌宠显示 ChatGPT 访客卡」。桌宠只接收标签编号与随机标识。其余四站通过复核后，只有兼容的本机桌宠能收到 AI 名称、标签编号、随机标识及可用的 Chrome 组名。所有访客对话的网址都留在扩展内。扩展与桌宠显示同一随机编号，点击时按配对资料、原标签和完整标识核对，用户脚本的备注与状态单独显示。旧版桌宠不支持新版访客卡时，这四站仍可在扩展内切回。请同时更新扩展与桌宠，旧扩展仍遵循其原有的对话地址共享规则。
- 访客凭据来自网页界面，不能证明服务端的账号状态。网页改版或弹窗会影响判断。要确保不使用个人账号，请坚持使用独立、未登录的 Chrome 资料。该模式仅控制本扩展，不影响其他资料或用户脚本。

**复核旧页面（扩展 1.11.0）。** 在「查看项目并切回对话」中筛选「回页面」，点某一张卡旁的「复核」。扩展只向该标签的顶层页面发一次请求，查看是否有可见输入区、明确的项目名或登录验证界面。无需打开标题预览。检测到输入区后卡片会转入「回对话」，从当前「回页面」筛选中移出。Chrome 标签组、手动工作集和网页项目的来源仍分别标注。

- 如果网页有回应但尚无输入区，点「打开原页」让它完成加载。切到未确认的标签时，扩展会尝试再检查一次。
- 如果没有回应，常见原因是扩展更新前打开的旧页面没有接入新脚本。点「打开原页」只切回原标签。确认网站已保存对话和草稿后，才考虑在 Chrome 手动刷新。匿名内容可能丢失。对话、组或备注已变时请重新选择。
- 复核不会强制唤醒休眠标签、重载网页、提交输入、读取聊天正文或处理验证。ChatGPT 访客卡不提供复核。新功能无需额外权限。

**先看能切回哪里。** 扩展 1.10.0 把切回目标和项目来源分开显示。展开「查看项目并切回对话」，从「全部来源与归类」中按以下类型筛选。

- 「回对话」表示检测到独立对话地址和可见的输入区。切回时再次核对标签和地址。页面仍可能要求登录，扩展无法确认历史消息是否完整。
- 「回页面」只定位原标签。若页面还在加载、输入区未检出或旧标签没有运行新版内容脚本，可点旁边的「复核」或用「重新检查对话和项目」批量检查。两者都不会刷新页面。
- 「回访客标签」只适用于仍打开的 ChatGPT 访客对话，不尝试恢复已关闭的访客页面。请避免刷新匿名对话。
- 「需登录或验证」表示发现登录或验证入口。明确的登录路径、验证路径以及在支持的已保存对话里检测到的登录表单或验证界面会排除在任务卡之外。网站改版可能影响判断。扩展不会填写表单、处理验证或读取输入值。首页等没有独立对话地址的页面仅显示站点状态。

在不同 AI 的对话旁点「归类」或「修改」，填入同一工作集。选中该工作集，再点 AI 名称切换列表。可同时筛选「待跟进」，同名对话可临时看标题、序号和位置。切回不会按标题猜测目标。

**查看项目名的来源。** 在扩展 1.9.0 中，展开「查看项目并切回对话」，打开「全部来源与归类」。只有网站在页头或面包屑中明确标注的项目名会计入网页识别。Chrome 标签组、手动工作集和跟随标签组属于本机归类。同一条对话可以同时有网页项目名和 Chrome 组名，两个数字会重叠。此时卡片优先显示组名，只提示网页是否也提供了项目名。访客对话跳过网页项目名和标题检查。

例如，选「只看标签组」，在来源菜单选「未进工作集」，再点「待跟进」，就能找到组内还没归类的待办。也可以筛选「网页未检出项目名」「网页待确认」或「网页只有项目代号」。这些状态分别表示检查后没找到名称、还没收到结果或只能显示短代号。用搜索框中的 Esc 清除筛选。列表自动更新时，已选来源没有匹配项会显示零条，避免跳到其他来源。

**记下下一步。** 在扩展 1.8.0 中，点「归类」或「修改」，在「下一步」手动填入最多 48 字。比如把 Gemini 的「核对进价」和 ChatGPT 访客的「确认库存」放在同一工作集。保存后点「待跟进」，再按工作集、AI 或关键词筛选。点卡片回到原对话。点右侧「完成」不会切换标签，选「已完成」可查看或「重开」。只改备注会保留状态，改写下一步会重新标为待跟进，清空并保存即可移除。

每个标签独立记录。跟随或批量归类不会复制任务，访客只能手动添加。扩展不从标题或正文推断任务，不会把下一步发给桌宠或网站。收起列表会隐藏任务。下一步与备注都只存在本次浏览器会话的扩展中，关闭原标签、换对话或项目、暂停站点、断开配对或重启浏览器会清除。请勿填写密码、令牌或链接。

**在两段对话间来回切换。** 扩展 1.7.0 中，先用扩展或桌宠成功切回两条不同的对话。展开「查看项目并切回对话」，点「← 上一条对话」就能回到前一条，再点一次可切回来。比如在 Gemini 和 ChatGPT 访客对话间交替查看结果。重复切回同一条或切换失败都不会挤掉另一条。普通浏览操作不会计入。仅在扩展后台运行时的内存里保留两个临时标识。切换对话、关闭标签或后台重启后，失效的快捷按钮会消失。

**只看一个 Chrome 标签组。** 有两条及以上可定位的已保存对话时，点「只看标签组」查看这组对话，仍可按 AI、标题预览或备注筛选。同名标签组分别显示。访客卡只能手动归类，选择标签组不会把访客卡加入其中。可在组内继续筛选工作集。「继续上个工作集」会退出标签组筛选。再点一次组名或按 Esc 恢复全部对话。筛选之外的上一条对话也会暂时隐藏。

**区分同名对话。** 扩展 1.6.0 默认隐藏标签标题。展开「查看项目并切回对话」，勾选「仅本次显示本机标签标题」。同一 AI 有多条同名对话时，按当前窗口和标签顺序编号。可搜标题里的词、备注或「同名2」。只剩一条时按回车，或点对应卡片。标签位置发生变化时，重新检查后再选。切回始终核对原标签和对话地址。

标题可能含有私密内容，请在合适的环境中开启。仅在当前列表临时显示可用的已保存对话标题，最多 84 个字符，不读取对话正文。跳过访客对话、无痕窗口、正在加载的页面和部分可能含网址或凭据的标题。取消勾选、收起列表或切到其他标签后，标题和搜索词会清除。扩展不会保存标题、写入日志、将其发给桌宠、网页或其他服务，也不会用标题认定项目。

同一个标签组里有几段对话时，点每行右边的「归类」，给它起个短名，例如「地图草稿」和「人物对白」。清空后保存即可删除。「上次切回」标出最近一次成功切换的标签。备注只在本次浏览器会话的扩展里显示，关闭弹窗后仍可用。关闭原标签、切换对话或项目、暂停该站点、断开配对或重启浏览器都会清除相应备注。备注不会发给桌宠或 AI 网站。

**访客对话默认只在扩展显示。** ChatGPT 访客对话有独立的 `chatgpt.com/uc/<uuid>` 地址时，可在扩展中添加备注、归类或切回。登录页、新对话页和无独立地址的聊天不会生成卡片。

配对后勾选「在桌宠显示 ChatGPT 访客卡」。看到「访客 · 已连桌宠」后，可在桌宠面板按相同的六位随机编号切回原标签。扩展 1.3.0 只向支持此功能的本机桌宠提供访客标签页编号和随机标识。访客地址、网页标题、对话正文和备注不会传给桌宠。访客对话不参与项目识别。旧版桌宠不会显示访客卡，仍可从扩展返回。切换对话、关闭标签或 Chrome 回收页面后，旧卡会失效。取消勾选即可撤回访客卡，断开配对也会关闭此选项。

**把不同 AI 的对话放进同一工作集。** 展开「查看项目并切回对话」，在两段有独立网址的对话旁分别点「归类」。给它们填写同一个工作集名，例如「南墙灯市」。第二次可直接选择已有名称。选中该工作集后，再按 AI 或关键词筛选。工作集按完整名称匹配，输入框则可模糊搜索。即使网页没有提供项目名也能使用。若列表刷新后只剩另一个匹配项，请点选确认。 上次切回的对话属于跨 AI 工作集时，点「继续上个工作集」可查看该组仍然打开的对话，再选择要切回的标签。

**把整个 Chrome 标签组加入工作集。** 在扩展 1.4.0 中，打开同一命名标签组里的两个或更多已保存对话，点「归类」或「修改」。可直接点「将…个未归类对话加入…」，也可以先在工作集输入框选择已有名称。留空时，整组按钮默认使用标签组名。请先保存修改过的备注。

整组操作包含该组内本次搜索没有显示的对话。已归类的对话和已有备注会保留，跳过访客、登录页和暂停的站点。标签组同名也不会串组。若成员、组名或备注发生变化，请重新检查后再试。面板分别列出来自 Chrome 标签组和网页项目的对话数。站点已打开并不代表已识别到项目或通过回跳测试。

**让同组的新对话自动加入工作集。** 扩展 1.5.0 的「跟随此组」默认关闭。把一个有独立地址的已保存对话放进有名称的 Chrome 标签组。在「归类」或「修改」里选好工作集，留空可直接用组名。点「跟随此组」后，组内现有和新来的未归类对话都会标出「跟随标签组」。只包括已允许的站点，跳过访客卡、首页、登录页和无痕窗口。两组名字相同也只跟随你点选的那一组。

手动归类优先。只修改备注可继续跟随。要让一条对话退出本次跟随，清空它的工作集后保存。也可填写其他工作集。点「停止跟随」会移除该组的自动归类，保留手动归类和备注。把对话移出原组会解除它在原组的绑定。组改名、被移除或不再包含可识别的已保存对话时，跟随结束。关闭连接、重新加载扩展或重启 Chrome 也会结束跟随。本次会话的跟随设置只在扩展内使用。

工作集只保存在本次浏览器会话的扩展里，清除规则和备注相同。「修改」时可以单独清空任一栏。工作集不会更改 Chrome 标签组、站点项目、自动识别计数或桌宠任务卡。

### Original Chrome tabs

**Choose your sites before pairing.** In the extension’s **Sites to include** list, ChatGPT, Claude, Grok, Gemini and DeepSeek are checked by default. Uncheck any site to stop checking that site for project labels, clear its cached projects and cards, and reject clicks from its old cards. Tabs stay open. Rechecking a site scans its open saved conversations. Your choices stay in this Chrome profile across restarts and re-pairing.

Each switch covers every account on that site in this Chrome profile. Keep personal and test accounts in separate Chrome profiles when you need different settings. These controls apply only to this extension. Manage any standalone userscript separately.

Load [hooks/chrome](hooks/chrome) as an unpacked extension in Chrome. In Extension options, choose **Pair from local file** and select the running pet’s private pet-connection.json in its user data directory. Never upload or share this file. Alternatively, enter the port and local token shown in Desktop Pet settings under Advanced and enable the connection. Expand “View projects and return to a chat” to check the provider, project source and chat suffix. Select an entry to return to the original tab. The list closes when hidden. Renaming a group or changing a chat invalidates old buttons. “Open · no chat link” means there is no address for an individual chat. Use “Check chats and projects again” without reloading tabs. “Site check pending” means the page has not reported a scan yet. When a conversation opens, the extension checks the current chat and project in the original tab. Use **Recheck** next to a pending Page card for an individual result. Reloading can lose an anonymous chat. The extension never reloads the page. “No site project name found” means the scan found no explicit project name. Short codes are listed separately and do not count as names. A random local pairing ID lets Chrome replace old task cards after a browser restart or extension update. Disabling the connection clears it. By default the desktop shows saved chats only. A named Chrome tab group takes precedence over an explicit page project. A ChatGPT project URL can supply a short project code. Unidentified chats stay ungrouped. The popup reports matches per provider and the last switch result.

When paired, Chrome sends the saved conversation URL without query or fragment, tab identifier, provider, project label and a random route revision to the local pet. No chat content or page titles are required. Incognito tabs are excluded. The token stays in extension-local storage. Disable and clear it in the popup. The app expires disconnected targets after 55 seconds. This optional connection works independently of process discovery.

Use a provider chip, **Last switch** or **Labeled** to filter the open cards. Counts follow the search terms. Escape clears both the search and filter. These filters do not change site access or hide tasks in the desktop app.

Search the open list by project, AI name, label or chat suffix. Combine words like “Gemini Map” to narrow the list. Press Enter when one conversation matches, or click a card when several do. Searches stay in the open panel and disappear when you close the list.

**Test without a personal account (extension 1.12.1).** Use a separate signed-out Chrome profile with sync off. Turn on **Guests only** at the top of the extension before pairing or opening test conversations. This local preference defaults to off. Switching modes invalidates previous cards and clears extension labels, worksets, follow rules and next steps. Close sensitive tabs before returning to ordinary mode.

- Checks require a distinct chat address, a visible sign-in control and a usable input in the top frame. ChatGPT requires an anonymous route and separate login and sign-up controls. Gemini excludes account paths and account parameters. Its local placeholder link needs an additional sign-in button. Only fixed Chinese and English authentication labels are matched. The panel shows short exclusion reasons. Landing pages, verification gates, account controls, unresponsive older tabs and sleeping tabs cannot create guest cards. Try **Check chats and projects again** if unsure. Avoid reloading unsaved chats.
- The extension rechecks the exact tab when displaying cards and before switching. Chrome groups only identify browser groups. This mode skips site projects, tab titles and workset editing. It never reads account names, credentials, field values or messages, and never sends unconfirmed pages to Desktop Pet.
- To switch back to ChatGPT from the pet, separately enable **Show ChatGPT guest cards in Desktop Pet**. Only the tab number and a random identifier are shared. For the other four sites, a compatible local pet receives the AI provider, tab number, random identifier and eligible Chrome group label once the page passes verification. All guest links stay in the extension. The two panels show the same random tag. Switches check the paired profile, original tab and full binding. Userscript labels and status stay separate. With an older desktop pet these four sites remain available in the extension only. Upgrade both components, since older extensions still use their original link-sharing rules.
- These checks use visible page structure. They cannot establish server-side account status. Site changes or overlays can affect detection. Keep a dedicated signed-out profile for tests that must avoid personal accounts. This preference applies only to this extension in that profile, independently of any userscript.

**Recheck an older page (extension 1.11.0).** Expand **View projects and return to a chat**, filter for **Page**, then select **Recheck** beside a card. The extension asks only that tab’s top frame about a visible input, explicit project labels and access gates. No title preview is needed. Finding a chat input moves the card to **Chat** and out of the **Page** filter. Chrome groups, manual worksets and site project labels still have separate origins.

- If the page responds without a visible input, choose **Open tab** to let it finish loading. Activating an unconfirmed page triggers a single additional check.
- If there is no response, a tab opened before an extension update may lack the current content script. **Open tab** only switches back to the original tab. Consider a manual Chrome reload only after confirming that the site has saved the conversation and any drafts. Anonymous chats may be lost. Select the card again if the chat, group or label changed.
- Recheck never wakes a discarded tab, reloads a page, submits input, reads messages or completes verification. ChatGPT guest cards skip this check. No additional permissions are needed.

**Check the return target first.** Extension 1.10.0 separates the return target from the project source. Expand **View projects and return to a chat** and choose a target in **All sources and assignments**.

- **Chat** indicates a recognized chat address and a visible input area. Returning checks the tab and address again. A site can still require sign-in. The extension cannot verify the contents of the history.
- **Page** only focuses the original tab. The page may be loading or lack a recognized input or the updated content script. Use **Check chats and projects again** without reloading.
- **Guest tab** returns only to a still-open ChatGPT guest tab. Closing that tab ends access. Avoid reloading anonymous conversations.
- **Sign-in or verification** identifies an access gate. Recognized sign-in and verification paths and detected access forms on supported saved chat pages are excluded from cards. Site changes can affect detection. The extension never fills forms, handles challenges or reads input values. Other pages without a chat link only show site status.

Use **Organize** or **Edit** to place chats from multiple AIs in the same workset. Select that workset and then an AI to switch the list. Combine it with **Follow up** or temporarily preview titles, order and position for same-name chats. Titles never decide which tab to activate.

**Check where a project name came from.** In extension 1.9.0, expand **View projects and return to a chat** and open **All sources and assignments**. Only an explicit project name in a site header or breadcrumb counts as a site project name. Chrome groups, manual worksets and group following describe local organization. A chat may count toward both the site and Chrome totals. When both apply, the card shows the group name and indicates that a site name was detected. Guest chats skip site project and title checks.

Choose **Group only**, then **No workset** and **Follow up** to find outstanding steps without a workset in that group. Other filters distinguish **No site project name found** after a completed check, **Site check pending** and **Project code only**. Press Escape in the search field to clear the filters. If a selected source disappears during a refresh, the list stays empty until you change the filter.

**Keep a next step with a chat.** In extension 1.8.0, choose **Organize** or **Edit**, type a **Next step** of up to 48 characters and save. For example, put “Check prices” on a Gemini chat and “Check stock” on a ChatGPT guest chat in the same workset. Choose **Follow up** and narrow the list by workset, AI or keyword. Click a card to return to its original chat. Mark it **Done** without switching tabs. Use the **Done** filter to review or **Reopen** it. Changing a label keeps the status. Rewriting the step reopens it. Save a blank step to remove it.

Steps are manual and specific to each open tab, including guest chats. Grouping never copies steps. The extension never infers them from titles or messages or shares them with the desktop app or sites. Closing the list hides them. Steps live with labels in extension session storage. Closing the tab, changing its chat or project, pausing the site, disconnecting or restarting the browser clears them. Leave out passwords, tokens and links.

**Switch between two chats.** In extension 1.7.0, first return to two different chats using the extension or desktop panel. Expand **View projects and return to a chat** and choose **← Previous chat**. Use it again to switch back. For example, compare a Gemini chat with a ChatGPT guest chat. Repeating a return or failing to switch does not replace the alternate. Ordinary browsing does not count. Two temporary identifiers live only in the background worker’s memory. Closing a target, navigating to a different chat or restarting the worker clears the shortcut.

**Filter by one Chrome tab group.** Choose **Group only** for any named group with at least two eligible saved chats. Narrow the results by provider, title preview or label. Identically named groups remain distinct. Guest cards stay out of group filters and can join a workset manually. Select a workset to narrow the group. **Resume workset** leaves the group filter. Select the group again or press Escape to show all chats. The previous-chat shortcut hides when its target is outside the filter.

**Tell identical chat titles apart.** In extension 1.6.0, titles are hidden by default. Expand **View projects and return to a chat** and enable **Show local tab titles this time**. Chats with the same title on one provider are numbered in window and tab order. Search by a title word, a label or `same2`. Click a card, or press Enter for a single match. Check again if tabs have moved. Returning still verifies the original tab and chat address.

Titles can contain sensitive information. Preview only where it is safe to show them. The extension displays up to 84 characters of eligible saved tab titles. It skips guest chats, incognito tabs, loading pages and some titles that look like links or credentials. It does not read messages or infer a project from a title. Turning off preview, closing the list or switching tabs clears the preview and search. The extension never stores titles, logs them or sends them to the desktop app, a web page or a remote service.

For several chats in one group, choose **Organize** beside each chat to add a short name such as “Map draft” or “Dialogue”. Save a blank label to clear it. **Last switch** marks the most recent successful return. Labels stay in the extension for the browser session, including when the popup closes. Closing a tab, changing its conversation or project, pausing the site, disconnecting, or restarting the browser clears the corresponding labels. The extension never sends them to the pet or AI sites.

**Guest chats stay in the extension by default.** A ChatGPT guest chat with a distinct `chatgpt.com/uc/<uuid>` address can have a label or workset. Sign-in pages, new-chat pages and chats without distinct addresses cannot be selected.

After pairing extension 1.3.0, enable **Show ChatGPT guest cards in Desktop Pet**. Once the status reads **Guest · paired**, match the six random characters in the desktop panel and extension to return to the same open tab. The extension sends only the guest tab number and a random identifier to the local app. Guest URLs, page titles, messages and labels stay private. Guest chats do not contribute to project counts. With an older app, return from the extension. A changed conversation or a closed or discarded tab invalidates the card. Turn the option off to withdraw guest cards. Disconnecting also clears the option.

**Group chats across AIs.** In “View projects and return to a chat”, choose **Organize** on each chat and give them the same workset name. You can reuse a name from the suggestions. Any open conversation with a supported chat link can join, even if the site has no project label. Pick a workset for an exact match, then filter by AI or search by keyword. If a refresh leaves a different chat as the only match, select it to confirm. If the last chat you switched to belongs to a workset spanning multiple providers, select **Resume workset** to see the open chats in that workset. Choose one to switch tabs.

**File a whole Chrome tab group.** In extension 1.4.0, open at least two saved chats in one named tab group, then choose **Organize** or **Edit**. Select **Add … unassigned chats** to use the group name, or first pick an existing name in the workset field. Save any label edit before filing the group.

The group action includes chats hidden by the current search. It preserves labels and existing worksets and skips guests, sign-in pages and paused sites. Two identically named groups remain distinct. Check the list again if membership, names or labels change. The popup counts chats in tab groups separately from page projects. Detecting an open site alone cannot verify its projects or a return to a chat.

**Include new chats in a tab group automatically.** In extension 1.5.0, following a group is off by default. Put one saved conversation in a named Chrome tab group. Choose **Organize** or **Edit**. Select a workset or leave the field blank to use the group name, then choose **Follow group**. Current and future unassigned chats in the selected group show **Following group**. Only allowed sites qualify. Guest cards, home pages, sign-in pages, incognito windows and other groups with the same name stay out.

Manual worksets take priority. Editing a label alone keeps the automatic assignment. Clear the workset and save to exclude a chat from this rule, or enter a different workset. **Stop following** removes automatic assignments while retaining manual worksets and labels. Moving a chat out of the group releases its original association. Renaming or removing the group, losing its last eligible saved chat, disconnecting, reloading the extension or restarting Chrome ends the rule. Rules stay in the extension for the browser session.

Worksets follow the same session and cleanup rules as labels. Choose **Edit** to clear either field independently. Worksets stay in the extension and leave Chrome tab groups, page projects, detection counts and desktop cards unchanged.

### ChatGPT, Claude, Grok, Gemini and DeepSeek in a browser

1. In a trusted userscript manager, review and add
   [hooks/pet-userscript.user.js](hooks/pet-userscript.user.js).
2. Set `PORT` and `TOKEN` locally from **Settings → Advanced** and allow
   requests to the local pet at 127.0.0.1. Never share the configured script.
3. On a saved conversation use the script menu for an optional project alias.

The script watches for streaming controls and sends status, an alias or a
short label, and the canonical conversation URL to your pet. It excludes page
titles, message content, query strings and fragments. Drafts have no return
link. With just the userscript, a saved chat opens in the default browser, possibly in a new tab. The optional Chrome extension can return to an existing tab.
UI changes on the sites can affect detection. Use the script menu to mark a
turn as running or finished when automatic detection misses the stop button.
Open the task panel to filter by project. Each provider has its own badge and
name. A short conversation ID helps distinguish saved tabs for the same project.
When upgrading, keep your port and token locally and replace the previous script.

### Anything else (APIs, CLIs and custom tools)

Trigger the same endpoint from wherever you can:

- **API wrappers / your own scripts**: call `localhost:7337/state` before/after
  a request (or use [hooks/pet-notify.js](hooks/pet-notify.js)):
  ```bash
  PET_SOURCE=chatgpt node hooks/pet-notify.js thinking "asking ChatGPT..."
  PET_SOURCE=chatgpt node hooks/pet-notify.js happy "got an answer!"
  PET_SOURCE=gemini node hooks/pet-notify.js working "asking Gemini..."
  ```
- **CLI tools**: wrap them with [hooks/pet-wrap.sh](hooks/pet-wrap.sh), which
  pings the pet around any command and passes its exit code straight through:
  ```bash
  PET_SOURCE=aider ./hooks/pet-wrap.sh aider --model sonnet
  ./hooks/pet-wrap.sh npm test
  ```

[hooks/OTHER-AGENTS.md](hooks/OTHER-AGENTS.md) has ready-made wiring for Codex
CLI, Aider, Cursor/VS Code tasks, git hooks, and raw HTTP.

### The `pet` command

`package.json` exposes a `pet` bin (run `npm link` once, or `npx pet …`) that
wraps the notifier so any script can drive the pet in one word:

```bash
pet working "building..."   # show a working mood + bubble
pet done                    # cheer
pet error "tests failed"    # error buzz
pet idle                    # back to idle
pet --help                  # the full list of moods and aliases
```

Busy moods sent this way carry a safety-net TTL, so a script that crashes or
gets Ctrl-C'd before its `pet done` can't leave the pet working forever. An
unrecognized mood exits `2` with a usage message rather than quietly resetting
the pet to idle.

It honours the same `PET_SOURCE` and `PET_TOKEN` env vars, e.g.
`PET_SOURCE=ollama pet thinking "asking llama3..."`. `PET_PORT` overrides the
port, which it otherwise reads from the app's config.

## Project layout

```
src/
  main.js            Electron main: window, tray, play menu, drag, throw physics, wander, focus timer, hotkeys, stats, away summary, notifications, updates, starts the server
  claude-hooks.js    Pure merge of the pet's hooks into Claude Code's settings.json (used by the installer)
  preload.js         Safe IPC bridge to the pet renderer
  settings-preload.js  IPC bridge for the settings window
  stats-preload.js   Read-only IPC bridge for the activity window
  server.js          Local control server (the AI -> pet endpoint + token auth)
  store.js           Tiny JSON config store (position, settings, stats, events, unlocks) in userData
  quiet.js           Do-not-disturb window maths (pure, so it's testable without Electron)
  renderer/
    index.html       Pet markup (body, skins, cosmetics, ring, badges)
    style.css        Pet art + mood animations + skins + cosmetics + per-source tint
    pet.js           Behavior: moods, bubbles, idle loop, click/drag, sounds, ctx ring, skins, focus, easter eggs
    settings.html    Settings window markup (name, color, skin, cosmetic, behavior, quiet hours, focus, advanced, sprite art)
    settings.js      Settings window behavior
    stats.html       Activity window markup (7-day chart, per-AI table, recent events)
    stats.js         Activity window rendering
hooks/
  pet-notify.js      Sends a mood to the pet (CLI args or hook JSON on stdin)
  pet-wrap.sh        Runs any command with the pet reacting to it, passing the exit code through
  pet-userscript.user.js  Browser userscript: ChatGPT/Gemini web -> pet (auto)
  claude-settings-example.json
  OTHER-AGENTS.md    Wiring up Codex, Aider, Cursor, git hooks, and raw HTTP
build/
  icon.png           App icon (electron-builder converts it per platform)
  entitlements.mac.plist
pettest.js           Server + hook + quiet-hours tests (npm run test:server)
wiringtest.js        Loads main.js against a stubbed Electron to check the IPC
                     handlers, tray menu, and settings/stats payloads (npm run test:wiring)
renderertest.js      Runs pet.js against a tiny DOM + fake clock: gestures, confirms,
                     sessions, sleep, walking
.github/workflows/   CI: npm test + 3D bundle build on every push and PR
```

## Swapping in real art (sprite sheets)

The default pet is hand-built from CSS (no image assets — crisp at any size and
consistent across every mood and skin). To use your own art instead, open
**Settings ▸ Sprite art ▸ Choose image…** and pick a sheet. No config-file
editing, no restart.

Lay the sheet out as a grid: **columns are animation frames, rows are moods**,
top to bottom, every frame square:

```
row 0  idle      [f0][f1][f2][f3][f4][f5]
row 1  thinking  [f0][f1][f2][f3][f4][f5]
row 2  working   [f0][f1][f2][f3][f4][f5]
row 3  happy     …
row 4  stressed  …
row 5  sleeping  …
row 6  error     …
```

Then set **Columns**, **Rows**, and **FPS** to match. A sheet with fewer than
seven rows just reuses its last row for the remaining moods, so a two-row
idle/working sheet still animates everything. PNG, GIF, or WebP, up to 4 MB.

The image is copied into the app's userData dir (as `sprite.png`/`.gif`/`.webp`,
next to `pet-config.json`), so your sheet keeps working if you move or delete the
original. It is kept out of the config file itself, which is rewritten on every
AI event and read by every hook call. Configs from older versions that held the
image inline are moved over automatically.

When a sprite is active the CSS character is hidden and the sheet plays the
matching mood row; cosmetics, the AI ring, badges, speech bubble, and particles
still layer on top. **Use drawn pet** puts the CSS art back. (Reduce-motion
pauses the sprite on its first frame.)

<details>
<summary>Hand-editing the config instead</summary>

The GUI writes a `sprite` block into `pet-config.json` in the app's userData
dir. You can still write one yourself for finer control — per-mood row/frame
counts and per-mood FPS:

```json
{
  "sprite": {
    "file": "sprite.png",   // in the userData dir — or "url": a path under src/renderer/
    "cols": 6,
    "rows": 7,
    "fps": 8,
    "moods": {
      "idle":     { "row": 0, "frames": 4 },
      "thinking": { "row": 1, "frames": 4 },
      "working":  { "row": 2, "frames": 6 },
      "happy":    { "row": 3, "frames": 4 },
      "stressed": { "row": 4, "frames": 4 },
      "sleeping": { "row": 5, "frames": 2, "fps": 3 },
      "error":    { "row": 6, "frames": 4 }
    }
  }
}
```

Picking a new sheet in Settings overwrites the `moods` map with the default
one-row-per-mood layout.

</details>

## Staying out of your way

The pet is built to be noticeable exactly when it matters and invisible the rest
of the time.

- **Quiet hours** (Settings ▸ Quiet hours, or the tray's Behavior menu) — set a
  do-not-disturb window and the pet keeps working, keeps counting, and keeps
  showing its mood, but stops chiming, stops sending notifications, and stops
  escalating its nudges. The window wraps past midnight (`22:00` → `08:00`).
- **Notify when hidden** — hiding the pet used to mean a permission prompt had
  nowhere to appear. Now a confirm or error arrives as a system notification;
  clicking it brings the pet back, or jumps straight to your editor when the
  event carried a link. Turn it off in Settings ▸ Behavior.
- **Mute** silences chimes without hiding anything.
- **While you were away** — when you come back (unhiding the pet, or returning
  after 5+ minutes away from the keyboard) it sums up what finished, what failed,
  and what's still waiting on you. The once-a-day greeting likewise waits for your
  first activity of the day rather than firing at midnight.

## Seeing what happened

Tray ▸ **Activity…** opens a window with:

- **totals** for the week and all time,
- a **7-day chart** of completed tasks,
- **today by assistant** — tasks, active time, confirms and errors per AI,
- the **recent-event log**.

It updates live while it's open. The tray's **Today** and **Recent** submenus
show the same data in a glanceable form.

## Packaging (distributables)

[electron-builder](https://www.electron.build/) is already configured in
`package.json`. After `npm install`:

```bash
npm run dist          # build for your current OS
npm run dist:mac      # .dmg
npm run dist:win      # NSIS .exe installer
npm run dist:linux    # AppImage
```

Output lands in `dist/`. macOS builds include both DMG and ZIP artifacts; publish
both so the updater has its required ZIP payload. The same code produces all three. The app icon comes
from [build/icon.png](build/icon.png) — electron-builder converts it to `.icns`
and `.ico` per platform. The `hooks/` folder ships alongside the app (in
`Contents/Resources/hooks` on macOS), so someone who installed the `.dmg` still
has `pet-notify.js` to point their Claude Code hooks at.

### Releasing updates

Packaged builds check for a new release on launch and offer a **Restart to
update** item in the tray once one has downloaded. (Toggle the check in
Settings ▸ Advanced.) The update channel is GitHub Releases, configured in the
`build.publish` block of `package.json`:

```jsonc
"publish": [{ "provider": "github", "owner": "jimabby", "repo": "desktop-pet" }]
```

Bump `version`, then `GH_TOKEN=… npm run dist:mac -- --publish always`.
electron-builder writes `app-update.yml` into the bundle and uploads the
artifacts plus the `latest-*.yml` manifests the updater reads to a draft
release; publish the draft to ship it. **Check for updates…** stays disabled in a
dev run.
Updates on macOS require the build to be **signed** (see below); an unsigned app
can download an update but not install it.

### Signing & notarizing the macOS build

Without this, macOS Gatekeeper shows a scary *"app is damaged / from an
unidentified developer"* warning and users must right-click → Open. A signed +
notarized `.dmg` opens cleanly. The build is **already configured** for it
(hardened runtime, `build/entitlements.mac.plist`, `"notarize": true`); you just
supply the credentials.

**One-time setup:**

1. **Create a *Developer ID Application* certificate** (this is _not_ the same as
   the "Apple Development" cert Xcode makes by default). In Xcode → Settings →
   Accounts → your team → **Manage Certificates… → + → Developer ID Application**,
   or via [developer.apple.com/account/resources/certificates](https://developer.apple.com/account/resources/certificates).
   Confirm it landed in your keychain:

   ```bash
   security find-identity -v -p codesigning   # look for "Developer ID Application: …"
   ```

2. **Make an app-specific password** for notarization at
   [appleid.apple.com](https://appleid.apple.com) → Sign-In & Security →
   App-Specific Passwords.

3. **Find your Team ID** at [developer.apple.com/account](https://developer.apple.com/account)
   (Membership details) — a 10-character string like `AB12CD34EF`.

**Build:** export the three notarization vars and run the mac target. electron-builder
auto-discovers the Developer ID cert in your keychain and notarizes via `notarytool`:

```bash
export APPLE_ID="you@example.com"
export APPLE_APP_SPECIFIC_PASSWORD="abcd-efgh-ijkl-mnop"
export APPLE_TEAM_ID="AB12CD34EF"
npm run dist:mac
```

Notarization adds a few minutes (Apple processes the upload). On success the
ticket is stapled into the `.dmg` in `dist/`. Verify:

```bash
spctl -a -vvv -t install "dist/Desktop Pet-0.1.0.dmg"   # → "accepted / source=Notarized Developer ID"
```

If the cert lives in a `.p12` file instead of the keychain (e.g. CI), point
electron-builder at it with `CSC_LINK=/path/to/cert.p12` and
`CSC_KEY_PASSWORD=…` instead of relying on keychain discovery.


## Blender characters: Kitten 3D / Puppy 3D

Run `npm start`, right-click the pet, then choose **Settings… → Appearance →
Kitten 3D / Puppy 3D**. The selection is saved. Settings shows a live 3D preview.
If a custom sprite sheet is active, choose **Sprite art → Use drawn pet** to
reveal the 3D character. The color palette changes their fur and markings while
keeping eyes, noses, and cream patches intact. **Natural** restores the original
coat. Settings previews both colors and cosmetics. Bow tie and Flower are free;
Glasses unlock at 10 tasks, Cap at 20, Headphones at 30, Scarf at 50, and Crown
at 120. Select **None** to remove the equipped accessory.

These are original Blender models with 18 bones each: torso, head, jaw, eyes,
independent ears, four legs, four paws and a two-part tail, plus the root.
They contain 16 animation clips: idle, working, happy, sleeping, wave, dance,
curious, shake, yawn, kiss, grabbed, petting, sniff, paw, groom and walk (a trot
played while the pet wanders, turned toward the direction of travel). Right-click
the pet to try the tricks.
Cursor head tracking and blinking layer over the animations. Existing spin and
backflip effects move the whole character. Reduced motion uses a still pose;
hidden windows stop rendering. If WebGL/model loading fails, the drawn pet remains.

- Editable sources: `assets/blender/kitten.blend`, `assets/blender/puppy.blend`
- Packaged models: `src/renderer/models/*.glb`
- Reproducible model generator: `scripts/create-animals.py`
- Renderer: `src/renderer/pet3d.js` (Three.js, bundled locally)

Blender is only needed to edit/regenerate art. The desktop pet renders the GLB
files directly and works offline. `npm start` and `npm run dist*` build the
renderer bundle automatically. After source changes, use `npm run build:3d`.

See [the Blender asset notes](assets/blender/README.md) for regeneration and
editing instructions. Run `npm run test:3d` for GLB joint/animation checks and
an isolated Electron/WebGL smoke test, including live Settings previews.

## Validation commands

```bash
npm test          # server/hooks, main wiring, renderer, session clocks, config/export safety
npm run test:3d   # actual Electron/WebGL models, cosmetics, animation and Settings checks
npm run test:ui   # isolated real Electron companion center and integration checks
npm audit         # includes the build dependency graph
```

The UI tests use temporary profiles and do not install hooks or edit your live
pet configuration. Native signing/notarization, update installation, OS login,
notifications, and monitor/drag behavior should also be checked on release
hardware for each supported platform.
