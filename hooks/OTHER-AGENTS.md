# Hooking up other assistants

Desktop Pet accepts status updates on its local control server.
Use `claude-settings-example.json` for Claude Code, the browser script for
supported chats, or the command-line hooks below for other assistants.

## Browser chats

Install `pet-userscript.user.js` in Tampermonkey or Violentmonkey. Set
`PORT` and `TOKEN` in your local copy using Settings ▸ Advanced ▸ Connection.
Keep the token private. When updating, replace the old script and keep your
local settings. Running two copies can report the same turn twice.

| Provider | HTTPS host | Saved conversation path |
| --- | --- | --- |
| ChatGPT | `chatgpt.com` or `chat.openai.com` | `/c/<UUID>`, including chats under a custom GPT or project |
| Claude | `claude.ai` | `/chat/<UUID>` |
| Gemini | `gemini.google.com` | `/app/<16 hex digits>` or `/u/<account>/app/<16 hex digits>` |
| Grok | `grok.com` | `/c/<UUID>` or `/chat/<UUID>` |
| DeepSeek | `chat.deepseek.com` | `/a/chat/s/<UUID>` |

The script watches for visible, enabled stop controls on the supported chat
routes. ChatGPT, Claude and Gemini also support certain new-chat pages without
a return link. Grok and DeepSeek require a saved conversation ID. Their
controls have been checked with offline fixtures only. Site changes and other
languages may prevent automatic recognition.

If the pet stays idle while the assistant is replying, open the userscript
manager menu on that tab and choose **Desktop Pet · Mark working**. Choose
**Desktop Pet · Mark done** when the reply finishes. A recognized stop control
takes over automatically, and the manual commands leave automatic replies
alone. Changing conversations or leaving the page clears the old status.
**Desktop Pet · Name this chat** sets an optional local nickname on a saved
chat. Leave it blank to clear it.

Only the listed HTTPS hosts are enabled. The script sends status, a local
session ID, the saved conversation URL and a short label or chosen nickname
to `127.0.0.1`. The URL omits query strings, fragments and ChatGPT project
names. The script does not read chat text, form values or page titles.
For an unlisted site, use an available CLI or notification hook below.

在脚本管理器里替换旧版并保留端口与令牌。Grok、DeepSeek
需要先生成带会话编号的地址。自动识别不到回复状态时，在当前对话的脚本
菜单里选 **桌宠 · 手动标记生成中**，回复结束后选 **桌宠 · 手动标记回复完成**。
自动识别到停止按钮后会自行接管。切换对话会清除旧状态。

## Local connection settings

- **The port.** Normally 7337. If that was taken the pet falls back to the next
  free port and writes it into its config; `pet-notify.js` reads that
  automatically, and the pet's Settings ▸ Advanced ▸ Connection shows it.
- **The token.** Generated on first run, since the control server is otherwise
  reachable from any web page you have loaded. `pet-notify.js` reads it from the
  pet's config file for you. Anything that can't read that file (a browser
  userscript, another machine) needs the value from Settings ▸ Advanced.

Set `PET_SOURCE` so the pet can tell your assistants apart — it tints the pet,
labels the badge, and keeps a separate row in the activity window.

## Any CLI — wrap it

`pet-wrap.sh` pings the pet around any command and passes the exit code through:

```bash
PET_SOURCE=aider ./hooks/pet-wrap.sh aider --model sonnet
./hooks/pet-wrap.sh npm test
```

As a shell alias, so every run of a long build reports back:

```bash
alias build='~/desktop-pet/hooks/pet-wrap.sh npm run build'
```

## Codex CLI / Aider / any REPL-style agent

These don't expose per-event hooks, so wrap the session as a whole — the pet
shows "working" for as long as the agent is running:

```bash
PET_SOURCE=codex ./hooks/pet-wrap.sh codex
PET_SOURCE=aider ./hooks/pet-wrap.sh aider
```

For finer-grained reactions, Aider can run a command on each commit:

```bash
# .aider.conf.yml
lint-cmd: "node ~/desktop-pet/hooks/pet-notify.js working 'aider is editing...'"
test-cmd: "node ~/desktop-pet/hooks/pet-notify.js done 'aider finished'"
```

## Cursor / VS Code tasks

Add a task that pings the pet, then chain it as a `dependsOn` of your build:

```jsonc
// .vscode/tasks.json
{
  "label": "pet: working",
  "type": "shell",
  "command": "node ${workspaceFolder}/../desktop-pet/hooks/pet-notify.js working 'building...'",
  "presentation": { "reveal": "never" }
}
```

Set `PET_EDITOR_SCHEME=cursor` so the confirm bubble's link opens Cursor rather
than VS Code.

## Git hooks

```bash
# .git/hooks/pre-push
node ~/desktop-pet/hooks/pet-notify.js working "pushing..."

# .git/hooks/post-commit
node ~/desktop-pet/hooks/pet-notify.js done "committed ✓"
```

## Raw HTTP — anything at all

```bash
TOKEN=$(node -e "…read it from Settings…")
curl -s localhost:7337/state \
  -H 'Content-Type: application/json' \
  -H "X-Pet-Token: $TOKEN" \
  -d '{"source":"ollama","mood":"working","text":"asking llama3...","ttl":30000}'
```

Fields: `mood` (idle | thinking | working | happy | stressed | sleeping |
error), `text`, `source`, `session` (optional id that keeps several runs of one
source apart, so one finishing doesn't clear another; an `idle` without a
session clears every session of that source), `ttl` (ms until the pet clears this source on its
own — **always set one** for a busy mood, or the pet stays busy forever if your
script dies), `ctx` (context size in tokens, drives the usage ring), `attention`
(true for a prompt that needs the user), `link` + `linkText` (a deep link the
user can click; only http/https/vscode/cursor/windsurf schemes are accepted).

`GET /health` needs no token and answers `{"ok":true}` — use it to check the pet
is up before wiring anything else.
