#!/usr/bin/env node
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const crypto = require('crypto');
const { detectSource, taskContext } = require('./task-context');
const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('usage: pet-wrap <command> [args...]');
  process.exit(2);
}
// Keep command details in this process and the command itself. Notify with
// a fixed label and type, even when the executable is a private script.
const context = taskContext(process.env, process.cwd());
const env = {
  ...process.env,
  PET_SOURCE: detectSource(process.env, command, args),
  PET_SESSION: crypto.randomUUID(),
  PET_PROJECT: context.project,
  PET_OPEN_URL: context.link
};
let notifications = Promise.resolve();
const notify = (event, text) => {
  const mood = event === 'start' || event === 'busy' ? 'working' : event;
  notifications = notifications.then(
    () =>
      new Promise((resolve) => {
        const notifier = spawn(
          process.execPath,
          [path.join(__dirname, 'pet-notify.js'), mood, text],
          { env: { ...env, PET_EVENT: event }, stdio: 'ignore' }
        );
        notifier.on('error', resolve);
        notifier.on('close', resolve);
      })
  );
  return notifications;
};
(async () => {
  await notify('start', 'working…');
  const heartbeat = setInterval(
    () => notify('busy', 'still working…'),
    30000
  );
  const child = spawn(command, args, { stdio: 'inherit', shell: false });
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const signal of signals) process.on(signal, () => child.kill(signal));
  let ended = false;
  function finish(code, signal) {
    if (ended) return;
    ended = true;
    clearInterval(heartbeat);
    notify(
      code === 0 ? 'done' : 'error',
      signal
        ? `interrupted (${signal})`
        : code === 0
          ? 'command finished'
          : `command failed (${code})`
    );
    process.exitCode = signal
      ? 128 + ({ SIGINT: 2, SIGTERM: 15, SIGHUP: 1 }[signal] || 1)
      : code;
  }
  child.on('error', (err) => {
    console.error('pet-wrap: could not start command (' + (err.code || 'unknown error') + ')');
    finish(127);
  });
  child.on('exit', (code, signal) => finish(code ?? 1, signal));
})();
