'use strict';

const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { WebSocket, WebSocketServer } = require('ws');

const MAX_PARTICIPANTS = 5;
const MAX_CHAT_LENGTH = 1000;
const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
if (process.env.TURN_URLS) {
  const urls = process.env.TURN_URLS.split(',').map(url => url.trim());
  const { TURN_USERNAME: username, TURN_CREDENTIAL: credential } = process.env;
  if (!urls.every(url => /^turns?:[^\s]+$/.test(url)) || !username || !credential) {
    throw new Error('Set valid TURN_URLS, TURN_USERNAME, and TURN_CREDENTIAL values together.');
  }
  iceServers.push({ urls, username, credential });
}

const page = readFileSync(join(__dirname, 'public', 'index.html'));
const client = readFileSync(join(__dirname, 'public', 'call.js'));
const server = createServer((request, response) => {
  const path = request.url.split('?')[0];
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
  } else if (path === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
  } else if (path === '/call.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(client);
  } else {
    response.writeHead(404).end('Not found');
  }
});

const signaling = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
const participants = new Map();
let nextId = 1;

function send(socket, data) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
}

function broadcast(data, excludeId) {
  for (const [id, participant] of participants) {
    if (id !== excludeId) send(participant.socket, data);
  }
}

server.on('upgrade', (request, socket, head) => {
  const { host, origin } = request.headers;
  if (request.url !== '/signal' || !host || (origin !== `https://${host}` && origin !== `http://${host}`)) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  signaling.handleUpgrade(request, socket, head, ws => signaling.emit('connection', ws));
});

signaling.on('connection', socket => {
  socket.on('error', () => socket.terminate());
  if (participants.size >= MAX_PARTICIPANTS) {
    send(socket, { type: 'full' });
    socket.close(1008, 'Call is full');
    return;
  }

  const id = nextId++;
  const member = { id, video: false };
  const existing = [...participants.values()].map(participant => participant.member);
  const participant = { member, socket, alive: true };
  participants.set(id, participant);
  send(socket, { type: 'welcome', id, participants: existing, iceServers });
  broadcast({ type: 'join', member }, id);

  socket.on('pong', () => { participant.alive = true; });
  socket.on('close', () => {
    participants.delete(id);
    broadcast({ type: 'leave', id });
  });
  socket.on('message', (raw, isBinary) => {
    if (isBinary) return;
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!data || typeof data !== 'object') return;

    if (data.type === 'media') {
      member.video = data.video === true;
      broadcast({ type: 'media', member }, id);
      return;
    }

    if (data.type === 'chat' && typeof data.message === 'string') {
      const message = data.message.trim();
      if (message && message.length <= MAX_CHAT_LENGTH) {
        broadcast({ type: 'chat', from: id, message, timestamp: Date.now() });
      }
      return;
    }

    const target = participants.get(data.to);
    if (!target || data.to === id) return;
    if ((data.type === 'offer' || data.type === 'answer') &&
        data.description?.type === data.type && typeof data.description.sdp === 'string') {
      send(target.socket, { type: data.type, from: id, description: data.description });
    } else if (data.type === 'candidate' && typeof data.candidate?.candidate === 'string') {
      send(target.socket, { type: 'candidate', from: id, candidate: data.candidate });
    }
  });
});

const heartbeat = setInterval(() => {
  for (const participant of participants.values()) {
    if (participant.alive) {
      participant.alive = false;
      if (participant.socket.readyState === WebSocket.OPEN) participant.socket.ping();
    } else {
      participant.socket.terminate();
    }
  }
}, 25_000);
heartbeat.unref();

const port = Number(process.env.PORT || 8080);
const host = process.env.WEBRTC_HOST || '127.0.0.1';
server.listen(port, host, () => {
  const address = server.address();
  console.log(`WebRTC signaling is listening on http://${host}:${address.port}`);
  process.send?.(address.port);
});
