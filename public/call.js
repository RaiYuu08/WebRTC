'use strict';

const elements = Object.fromEntries([
  'videoGrid', 'emptyState', 'joinFromEmpty', 'participantsList', 'participantCount',
  'sidebarParticipantCount', 'chatMessages', 'chatInput', 'sendBtn', 'micBtn', 'camBtn',
  'screenBtn', 'chatBtn', 'participantsBtn', 'leaveBtn', 'enableAudioBtn', 'callControls',
  'chatPanel', 'participantsPanel', 'prejoinModal', 'prejoinVideo', 'previewPlaceholder',
  'speakerSelect', 'confirmJoinBtn', 'joinLabel', 'joinError', 'toastContainer',
  'connectionStatus', 'connectionStatusText'
].map(id => [id, document.getElementById(id)]));

const devices = {
  audio: { name: 'Microphone', shortName: 'Mic', select: 'micSelect', toggle: 'prejoinMicToggle', control: elements.micBtn },
  video: { name: 'Camera', shortName: 'Camera', select: 'cameraSelect', toggle: 'prejoinCamToggle', control: elements.camBtn }
};

const state = {
  socket: null,
  joinTimeout: null,
  id: null,
  peers: new Map(),
  local: null,
  iceServers: [],
  tracks: { audio: null, video: null },
  capture: { audio: null, video: null },
  screenTrack: null,
  screenPending: false,
  audioContext: null
};

function setPressed(button, pressed) {
  button.classList.toggle('active', pressed);
  button.setAttribute('aria-pressed', String(pressed));
}

function setConnectionStatus(status, text) {
  elements.connectionStatus.className = 'connection-status ' + status;
  elements.connectionStatusText.textContent = text;
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = 'toast ' + type;
  const text = document.createElement('span');
  text.className = 'toast-message';
  text.textContent = message;
  const close = document.createElement('button');
  close.className = 'toast-close';
  close.type = 'button';
  close.setAttribute('aria-label', 'Dismiss');
  close.textContent = '×';
  close.addEventListener('click', () => toast.remove());
  toast.append(text, close);
  elements.toastContainer.append(toast);
  setTimeout(() => toast.remove(), 5000);
}

async function listDevices() {
  let available = [];
  try {
    available = await navigator.mediaDevices?.enumerateDevices() || [];
  } catch {
    // The default device choices work when enumeration is unavailable.
  }
  const selects = [
    [devices.audio.select, 'audioinput', 'microphone'],
    [devices.video.select, 'videoinput', 'camera'],
    [elements.speakerSelect, 'audiooutput', 'speaker']
  ];
  for (const [select, kind, name] of selects) {
    const selection = select.value;
    select.replaceChildren(new Option(`Default ${name}`, ''));
    if (kind === 'audiooutput') {
      select.add(new Option('Mute playback', 'muted'));
    }
    if (kind !== 'audiooutput' || 'setSinkId' in HTMLMediaElement.prototype) {
      available.filter(device => device.kind === kind && device.deviceId && device.deviceId !== 'default')
        .forEach((device, index) => select.add(new Option(device.label || `${name} ${index + 1}`, device.deviceId)));
    }
    select.value = [...select.options].some(option => option.value === selection) ? selection : '';
  }
}

function outgoingTrack(kind) {
  return kind === 'video' ? state.screenTrack || state.tracks.video : state.tracks.audio;
}

function setPreviewTrack(video, track) {
  if ((video.srcObject?.getVideoTracks()[0] || null) !== track) {
    video.srcObject = track ? new MediaStream([track]) : null;
  }
}

function refreshMediaControls() {
  for (const [kind, device] of Object.entries(devices)) {
    const enabled = Boolean(state.tracks[kind]);
    const pending = Boolean(state.capture[kind]);
    const usable = Boolean(navigator.mediaDevices?.getUserMedia);
    device.toggle.disabled = pending || !usable;
    device.control.disabled = pending || !usable;
    const label = pending ? `${device.shortName}…` : `${device.shortName} ${enabled ? 'on' : 'off'}`;
    device.toggle.querySelector('span').textContent = label;
    device.control.querySelector('span').textContent = label;
    device.control.classList.toggle('media-off', !enabled);
    setPressed(device.toggle, enabled);
    setPressed(device.control, enabled);
  }
  setPreviewTrack(elements.prejoinVideo, state.local ? null : state.tracks.video);
  elements.previewPlaceholder.classList.toggle('hidden', Boolean(state.tracks.video));
  elements.screenBtn.disabled = state.screenPending || !navigator.mediaDevices?.getDisplayMedia;
  setPressed(elements.screenBtn, Boolean(state.screenTrack));

  if (state.local) {
    const videoTrack = outgoingTrack('video');
    setPreviewTrack(state.local.video, videoTrack);
    state.local.tile.classList.toggle('has-video', Boolean(videoTrack));
    setAudioMeter(state.local, state.tracks.audio);
  }
}

function sendSignal(data) {
  if (state.socket?.readyState === WebSocket.OPEN) state.socket.send(JSON.stringify(data));
}

function publishMedia(kind) {
  refreshMediaControls();
  if (!state.local) return;
  for (const peer of state.peers.values()) {
    peer.senders[kind]?.replaceTrack(outgoingTrack(kind)).catch(error => reportPeerError(peer, error));
  }
  if (kind === 'video') sendSignal({ type: 'media', video: Boolean(outgoingTrack('video')) });
}

function stopCapture(kind) {
  state.capture[kind] = null;
  state.tracks[kind]?.stop();
  state.tracks[kind] = null;
  publishMedia(kind);
}

async function startCapture(kind) {
  if (!navigator.mediaDevices?.getUserMedia || state.capture[kind]) return;
  const device = devices[kind];
  const request = Symbol(kind);
  state.capture[kind] = request;
  refreshMediaControls();
  try {
    const constraints = kind === 'video' ? { width: { ideal: 640 }, height: { ideal: 360 } } : {};
    if (device.select.value) constraints.deviceId = { exact: device.select.value };
    const stream = await navigator.mediaDevices.getUserMedia({ [kind]: constraints });
    const [track] = stream.getTracks();
    if (state.capture[kind] !== request) {
      track.stop();
      return;
    }
    state.tracks[kind]?.stop();
    state.tracks[kind] = track;
    track.addEventListener('ended', () => {
      if (state.tracks[kind] === track) stopCapture(kind);
    });
    publishMedia(kind);
    listDevices();
  } catch (error) {
    if (state.capture[kind] !== request) return;
    const message = error.name === 'NotFoundError'
      ? `No ${device.name.toLowerCase()} was found.`
      : `${device.name} access is unavailable.`;
    showToast(message + ' You can still use the call and chat.', 'info');
  } finally {
    if (state.capture[kind] === request) {
      state.capture[kind] = null;
      refreshMediaControls();
    }
  }
}

function toggleCapture(kind) {
  if (state.tracks[kind]) stopCapture(kind);
  else startCapture(kind);
}

function clearJoinWait() {
  clearTimeout(state.joinTimeout);
  elements.confirmJoinBtn.disabled = false;
  elements.joinLabel.textContent = 'Join Call';
}

function openPrejoin() {
  elements.joinError.classList.add('hidden');
  elements.prejoinModal.classList.remove('hidden');
  elements.confirmJoinBtn.focus();
  listDevices();
}

function joinCall() {
  if (state.socket) return;
  elements.joinError.classList.add('hidden');
  elements.confirmJoinBtn.disabled = true;
  elements.joinLabel.textContent = 'Joining…';
  setConnectionStatus('connecting', 'Connecting…');
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  try {
    if (AudioContext) state.audioContext = new AudioContext();
  } catch {
    // The call works without an audio meter.
  }

  const url = new URL('/signal', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(url);
  state.socket = socket;
  state.joinTimeout = setTimeout(() => leaveCall('Could not reach the call. Please try again.'), 15_000);
  socket.addEventListener('message', event => {
    if (state.socket === socket) handleSignal(JSON.parse(event.data));
  });
  socket.addEventListener('close', () => {
    if (state.socket === socket) leaveCall('The connection closed. Join again to reconnect.');
  });
}

function handleSignal(data) {
  switch (data.type) {
    case 'full':
      leaveCall('The call is full. Try again when one of the five seats opens.');
      break;
    case 'welcome':
      state.id = data.id;
      state.iceServers = data.iceServers;
      clearJoinWait();
      state.local = createParticipant(data.id, true);
      setConnectionStatus('connected', 'Connected');
      elements.prejoinModal.classList.add('hidden');
      elements.emptyState.classList.add('hidden');
      elements.videoGrid.classList.remove('empty');
      document.body.classList.add('in-call');
      elements.callControls.classList.remove('hidden');
      elements.chatInput.disabled = false;
      elements.sendBtn.disabled = false;
      publishMedia('video');
      data.participants.forEach(member => addPeer(member, true));
      updateParticipantCount();
      elements.chatBtn.focus();
      break;
    case 'join':
      addPeer(data.member, false);
      break;
    case 'leave': {
      const peer = state.peers.get(data.id);
      if (peer) {
        state.peers.delete(data.id);
        removeParticipant(peer);
        updateParticipantCount();
      }
      break;
    }
    case 'media': {
      const peer = state.peers.get(data.member.id);
      if (peer) applyRemoteMedia(peer, data.member);
      break;
    }
    case 'chat':
      addChatMessage(data);
      break;
    case 'offer':
    case 'answer':
    case 'candidate':
      handlePeerSignal(data);
      break;
  }
}

function addPeer(member, initiates) {
  const peer = createParticipant(member.id, false);
  peer.stream = new MediaStream();
  peer.video.srcObject = peer.stream;
  peer.senders = {};
  peer.candidates = [];
  peer.signals = Promise.resolve();
  const pc = new RTCPeerConnection({ iceServers: state.iceServers });
  peer.pc = pc;
  state.peers.set(member.id, peer);
  applyRemoteMedia(peer, member);
  updateParticipantCount();

  pc.onicecandidate = ({ candidate }) => {
    if (candidate && state.peers.get(member.id) === peer) {
      sendSignal({ type: 'candidate', to: member.id, candidate });
    }
  };
  pc.ontrack = ({ track }) => {
    peer.stream.addTrack(track);
    if (track.kind === 'audio') setAudioMeter(peer, track);
    track.addEventListener('unmute', () => playRemoteVideo(peer));
    playRemoteVideo(peer);
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') {
      setParticipantStatus(peer, 'connected', 'Connected');
    } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      setParticipantStatus(peer, 'disconnected', 'Media unavailable');
    }
  };

  if (initiates) {
    for (const kind of Object.keys(devices)) {
      peer.senders[kind] = pc.addTransceiver(outgoingTrack(kind) || kind, { direction: 'sendrecv' }).sender;
    }
    setDescription(peer, 'offer').catch(error => reportPeerError(peer, error));
  }
}

async function setDescription(peer, type) {
  const { pc } = peer;
  const description = type === 'offer' ? await pc.createOffer() : await pc.createAnswer();
  await pc.setLocalDescription(description);
  if (state.peers.get(peer.id) === peer) {
    sendSignal({ type, to: peer.id, description: pc.localDescription });
  }
}

function handlePeerSignal(data) {
  const peer = state.peers.get(data.from);
  if (!peer) return;
  const { pc } = peer;
  peer.signals = peer.signals.then(async () => {
    if (state.peers.get(peer.id) !== peer) return;
    if (data.type === 'candidate') {
      if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
      else peer.candidates.push(data.candidate);
      return;
    }

    await pc.setRemoteDescription(data.description);
    for (const candidate of peer.candidates.splice(0)) {
      await pc.addIceCandidate(candidate).catch(error => console.warn('ICE candidate skipped', error));
    }
    if (data.type === 'offer') {
      for (const transceiver of pc.getTransceivers()) {
        const { kind } = transceiver.receiver.track;
        transceiver.direction = 'sendrecv';
        peer.senders[kind] = transceiver.sender;
        await transceiver.sender.replaceTrack(outgoingTrack(kind));
      }
      await setDescription(peer, 'answer');
    }
  }).catch(error => reportPeerError(peer, error));
}

function reportPeerError(peer, error) {
  if (state.peers.get(peer.id) !== peer) return;
  console.warn(`Media setup with participant ${peer.id} failed`, error);
  if (peer.pc.connectionState !== 'connected') setParticipantStatus(peer, 'disconnected', 'Media unavailable');
}

function createParticipant(id, local) {
  const name = local ? 'You' : `Participant ${id}`;
  const tile = document.createElement('div');
  tile.id = `video-${id}`;
  tile.className = 'video-tile' + (local ? ' local' : '');
  tile.setAttribute('role', 'listitem');
  tile.innerHTML = `
    <div class="tile-placeholder"><span class="tile-avatar">${local ? 'Y' : id}</span><span>Camera off</span></div>
    <video autoplay playsinline aria-label="${local ? 'Your video' : `${name} video`}"></video>
    <div class="tile-overlay"><div class="tile-info">
      <div class="participant-name">${name}</div>
      <div class="audio-indicator" aria-hidden="true"></div>
    </div></div>`;
  const video = tile.querySelector('video');
  const speaker = elements.speakerSelect.value;
  video.muted = local || speaker === 'muted';
  if (!local && speaker && speaker !== 'muted') video.setSinkId?.(speaker).catch(() => {});
  elements.videoGrid.appendChild(tile);

  const item = document.createElement('li');
  item.className = 'participant-item' + (local ? ' current' : '');
  item.id = `participant-${id}`;
  item.innerHTML = `
    <div class="participant-avatar">${local ? 'Y' : id}</div>
    <div class="participant-details">
      <div class="participant-name-text">${name}</div>
      <div class="participant-status"><span class="status-dot" aria-hidden="true"></span><span></span></div>
    </div>`;
  elements.participantsList.appendChild(item);
  const participant = { id, tile, video, item, meter: null };
  setParticipantStatus(participant, local ? 'connected' : 'connecting', local ? 'Connected' : 'Connecting…');
  return participant;
}

function setParticipantStatus(participant, status, text) {
  const [dot, label] = participant.item.querySelectorAll('.participant-status span');
  dot.className = `status-dot ${status}`;
  label.textContent = text;
}

function applyRemoteMedia(peer, member) {
  peer.tile.classList.toggle('has-video', member.video);
  playRemoteVideo(peer);
}

function playRemoteVideo(peer) {
  if (!peer.stream.getTracks().length) return;
  peer.video.play().catch(() => {
    if (state.peers.get(peer.id) !== peer || peer.video.muted) return;
    peer.video.muted = true;
    peer.video.play().catch(() => {});
    elements.enableAudioBtn.classList.remove('hidden');
  });
}

function setAudioMeter(participant, track) {
  if (participant.meter?.track === track) return;
  participant.meter?.stop();
  participant.meter = null;
  const context = state.audioContext;
  if (!track || !context) return;

  try {
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 32;
    source.connect(analyser);
    const indicator = participant.tile.querySelector('.audio-indicator');
    const sample = new Uint8Array(analyser.frequencyBinCount);
    const bars = Array.from({ length: 5 }, () => {
      const bar = document.createElement('span');
      bar.className = 'audio-bar';
      indicator.appendChild(bar);
      return bar;
    });
    let frame;
    function update() {
      analyser.getByteFrequencyData(sample);
      bars.forEach((bar, index) => { bar.style.height = `${2 + sample[index] / 12}px`; });
      frame = requestAnimationFrame(update);
    }
    update();
    participant.meter = { track, stop() {
      cancelAnimationFrame(frame);
      source.disconnect();
      indicator.replaceChildren();
    } };
  } catch {
    // Audio playback and signaling are independent of the meter.
  }
}

function removeParticipant(participant) {
  participant.pc?.close();
  participant.meter?.stop();
  participant.video.srcObject = null;
  participant.tile.remove();
  participant.item.remove();
}

function updateParticipantCount() {
  const count = state.peers.size + Number(Boolean(state.local));
  elements.participantCount.textContent = count;
  elements.sidebarParticipantCount.textContent = count;
}

function addChatMessage({ from, message, timestamp }) {
  const ownMessage = from === state.id;
  const entry = document.createElement('div');
  entry.className = 'chat-message' + (ownMessage ? ' own' : '');
  entry.innerHTML = '<div class="message-header"><span class="message-sender"></span><time class="message-time"></time></div><div class="message-bubble"></div>';
  entry.querySelector('.message-sender').textContent = ownMessage ? 'You' : `Participant ${from}`;
  entry.querySelector('time').textContent = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  entry.querySelector('.message-bubble').textContent = message;
  elements.chatMessages.appendChild(entry);
  elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
}

function sendChatMessage() {
  const message = elements.chatInput.value.trim();
  if (!state.local || !message) return;
  sendSignal({ type: 'chat', message });
  elements.chatInput.value = '';
}

async function toggleScreenShare() {
  if (state.screenTrack) {
    state.screenTrack.stop();
    state.screenTrack = null;
    publishMedia('video');
    return;
  }
  if (!state.local || state.screenPending) return;

  const socket = state.socket;
  state.screenPending = true;
  refreshMediaControls();
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 30 } } });
    const [track] = stream.getVideoTracks();
    if (state.socket !== socket) {
      track.stop();
      return;
    }
    state.screenTrack = track;
    track.addEventListener('ended', () => {
      if (state.screenTrack === track) toggleScreenShare();
    });
    publishMedia('video');
  } catch {
    if (state.socket === socket) showToast('Screen sharing could not start.');
  } finally {
    if (state.socket === socket) {
      state.screenPending = false;
      refreshMediaControls();
    }
  }
}

function leaveCall(reason) {
  const socket = state.socket;
  state.socket = null;
  socket?.close();
  clearJoinWait();
  for (const peer of state.peers.values()) removeParticipant(peer);
  state.peers.clear();
  if (state.local) removeParticipant(state.local);
  state.local = null;
  state.id = null;
  state.screenTrack?.stop();
  state.screenTrack = null;
  state.screenPending = false;
  for (const kind of Object.keys(devices)) stopCapture(kind);
  state.audioContext?.close().catch(() => {});
  state.audioContext = null;

  elements.videoGrid.classList.add('empty');
  elements.emptyState.classList.remove('hidden');
  document.body.classList.remove('in-call');
  elements.callControls.classList.add('hidden');
  elements.enableAudioBtn.classList.add('hidden');
  elements.chatInput.disabled = true;
  elements.chatInput.value = '';
  elements.sendBtn.disabled = true;
  elements.chatMessages.replaceChildren();
  updateParticipantCount();
  setConnectionStatus('disconnected', 'Disconnected');
  if (reason) {
    openPrejoin();
    elements.joinError.textContent = reason;
    elements.joinError.classList.remove('hidden');
  } else {
    elements.prejoinModal.classList.add('hidden');
    elements.joinFromEmpty.focus();
  }
}

for (const [kind, device] of Object.entries(devices)) {
  device.select = document.getElementById(device.select);
  device.toggle = document.getElementById(device.toggle);
  device.toggle.addEventListener('click', () => toggleCapture(kind));
  device.control.addEventListener('click', () => toggleCapture(kind));
  device.select.addEventListener('change', () => { if (state.tracks[kind]) startCapture(kind); });
}
for (const [button, panel] of [[elements.chatBtn, elements.chatPanel], [elements.participantsBtn, elements.participantsPanel]]) {
  button.addEventListener('click', () => setPressed(button, !panel.classList.toggle('hidden')));
}
elements.enableAudioBtn.addEventListener('click', () => {
  elements.enableAudioBtn.classList.add('hidden');
  for (const peer of state.peers.values()) {
    peer.video.muted = elements.speakerSelect.value === 'muted';
    playRemoteVideo(peer);
  }
});
elements.joinFromEmpty.addEventListener('click', openPrejoin);
elements.confirmJoinBtn.addEventListener('click', joinCall);
elements.leaveBtn.addEventListener('click', () => leaveCall());
elements.screenBtn.addEventListener('click', toggleScreenShare);
elements.sendBtn.addEventListener('click', sendChatMessage);
elements.chatInput.addEventListener('keydown', event => {
  if (event.key === 'Enter') sendChatMessage();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !elements.prejoinModal.classList.contains('hidden')) leaveCall();
  if (!state.local || event.repeat || event.target.closest('input, select, textarea, [contenteditable]')) return;
  if (event.key === 'm') toggleCapture('audio');
  if (event.key === 'v') toggleCapture('video');
});
window.addEventListener('pagehide', () => { if (state.socket) leaveCall(); });
navigator.mediaDevices?.addEventListener('devicechange', listDevices);
refreshMediaControls();
listDevices();
