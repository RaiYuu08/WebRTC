'use strict';

const { fork, spawn } = require('node:child_process');
const { join } = require('node:path');

const cloudflared = process.argv[2] || process.env.CLOUDFLARED_PATH || 'cloudflared';
const server = fork(join(__dirname, 'server.js'), {
  env: { ...process.env, WEBRTC_HOST: '127.0.0.1' },
  execArgv: []
});
let tunnel;
let stopping = false;

function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  tunnel?.kill();
  server.kill();
}

server.once('message', port => {
  if (stopping) return;
  tunnel = spawn(cloudflared, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], {
    stdio: 'inherit',
    windowsHide: true
  });
  tunnel.once('error', error => {
    console.error(error.code === 'ENOENT'
      ? 'Cloudflared could not be found. Install it or pass its executable path after npm run share --.'
      : error.message);
    stop(1);
  });
  tunnel.once('exit', code => stop(code ?? 1));
});
server.once('exit', code => stop(code ?? 1));
server.once('error', error => {
  console.error(error.message);
  stop(1);
});
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
