# BSL WebRTC - Multi-Participant Video Calling

A no-login, multi-participant WebRTC video calling application built with **Bonezegei Scripting Language (BSL) v1.3.4**. Supports up to 5 simultaneous participants with mesh WebRTC connections, WebSocket signaling, and a modern redesigned UI.

## Features

- **Multi-Participant Support**: Up to 5 simultaneous users in a mesh WebRTC topology
- **No Authentication Required**: Join instantly with a single click
- **WebSocket Signaling**: Real-time signaling for connection negotiation
- **Mesh WebRTC Connections**: Each participant connects directly to all others
- **Secure Local SSL**: TLS certificates secured via `.gitignore`
- **Modern UI/UX**: Redesigned interface with participant grid, chat, screen sharing
- **Media Controls**: Toggle microphone, camera, screen share
- **Real-time Chat**: In-call messaging with timestamps
- **Device Selection**: Choose camera, microphone, and speaker before joining
- **Audio Visualization**: Live audio level indicators for all participants
- **Responsive Design**: Works on desktop and mobile browsers
- **Keyboard Shortcuts**: `M` to mute/unmute, `V` to toggle video

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                      BSL Server (app.bzg)                   │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐         │
│  │  HTTP/HTTPS │  │  WebSocket  │  │  TLS/SSL    │         │
│  │  Server     │  │  Signaling  │  │  (cert/)    │         │
│  └─────────────┘  └─────────────┘  └─────────────┘         │
│         │                │                                    │
│         ▼                ▼                                    │
│  ┌─────────────────────────────────────┐                    │
│  │     Participant Management          │                    │
│  │  - Max 5 participants               │                    │
│  │  - Join/Leave handling              │                    │
│  │  - Message broadcasting             │                    │
│  └─────────────────────────────────────┘                    │
└─────────────────────────────────────────────────────────────┘
                            │
            ┌───────────────┼───────────────┐
            ▼               ▼               ▼
       ┌─────────┐    ┌─────────┐    ┌─────────┐
       │ Client 1│    │ Client 2│    │ Client N│
       │         │    │         │    │         │
       │ RTCPeer │◄──►│ RTCPeer │◄──►│ RTCPeer │
       │Connection│   │Connection│   │Connection│
       └─────────┘    └─────────┘    └─────────┘
```

### Mesh Topology

Each participant establishes direct WebRTC connections to every other participant:

```
    Client A ◄──────► Client B
       ▲  ▲             ▲  ▲
       │  │             │  │
       ▼  ▼             ▼  ▼
    Client C ◄──────► Client D
       ▲                ▲
       │                │
       ▼                ▼
    Client E ◄─────────┘
```

## Project Structure

```
BSL_WebRTC/
├── app.bzg              # BSL server with WebSocket signaling
├── package.json         # Project configuration
├── .gitignore           # Secures SSL certificates
├── README.md            # This documentation
├── cert/                # SSL certificates (gitignored)
│   ├── cert.pem         # TLS certificate
│   ├── key.pem          # TLS private key
│   └── cert.txt         # Certificate info
└── public/
    └── index.html       # Client application (single-file SPA)
```

## Requirements

- **Bonezegei (BSL) v1.3.4+** - The scripting language runtime
- **Modern Browser** - Chrome 80+, Firefox 75+, Safari 14+, Edge 80+
- **HTTPS Required** - WebRTC requires secure context (localhost with TLS works)

## Installation

```bash
# Clone the repository
git clone <repository-url>
cd BSL_WebRTC

# Install BSL dependencies
bzg install

# Generate SSL certificates (if not present)
# See "SSL Certificates" section below
```

## Running the Application

### Development

```bash
# Start the BSL server
bzg run

# Or using npm script
npm start
```

The server will start on **https://localhost:443** (default HTTPS port).

### Accessing the Application

1. Open **https://localhost** in your browser
2. Accept the self-signed certificate warning (click "Advanced" → "Proceed to localhost")
3. Allow camera and microphone permissions
4. Configure your devices in the pre-join screen
5. Click **"Join Call"**

### Multi-Participant Testing

Open **https://localhost** in multiple browser tabs/windows or different devices on the same network. Each will join as a separate participant (up to 5).

## SSL Certificates

The application requires TLS for WebRTC to work. The `cert/` directory contains:

- `cert.pem` - X.509 certificate
- `key.pem` - RSA private key
- `cert.txt` - Certificate details

### Generating New Certificates

```bash
# Generate self-signed certificate for localhost
openssl req -x509 -newkey rsa:2048 -nodes -keyout cert/key.pem -out cert/cert.pem -days 365 -subj "/CN=localhost"

# Verify certificate
openssl x509 -in cert/cert.pem -text -noout > cert/cert.txt
```

**Important**: The `cert/` directory is gitignored. Never commit private keys to version control.

## Configuration

### Server Configuration (app.bzg)

```bsl
var server = http(443);           # Port (443 for HTTPS)
const MAX_PARTICIPANTS = 5;       # Maximum concurrent participants
```

### Client Configuration (index.html)

```javascript
const CONFIG = {
  MAX_PARTICIPANTS: 5,
  ICE_SERVERS: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" }
  ]
};
```

### ICE Servers

The application uses Google's public STUN servers by default. For production deployments behind NAT/firewalls, add TURN servers:

```javascript
ICE_SERVERS: [
  { urls: "stun:stun.l.google.com:19302" },
  { 
    urls: "turn:your-turn-server.com:3478",
    username: "user",
    credential: "pass"
  }
]
```

## API Reference

### WebSocket Signaling Protocol

**Connection**: `wss://localhost/signal`

#### Client → Server Messages

| Type | Payload | Description |
|------|---------|-------------|
| `offer` | `{ to: string, description: RTCSessionDescriptionInit }` | Send WebRTC offer to specific peer |
| `answer` | `{ to: string, description: RTCSessionDescriptionInit }` | Send WebRTC answer to specific peer |
| `candidate` | `{ to: string, candidate: RTCIceCandidateInit }` | Send ICE candidate to specific peer |
| `chat` | `{ message: string, timestamp: number }` | Broadcast chat message |
| `get-participants` | (empty) | Request current participant list |

#### Server → Client Messages

| Type | Payload | Description |
|------|---------|-------------|
| `participants` | `{ list: string[] }` | List of participant IDs |
| `join` | `{ id: string }` | New participant joined |
| `leave` | `{ id: string }` | Participant left |
| `offer` | `{ from: string, description: RTCSessionDescriptionInit }` | Incoming WebRTC offer |
| `answer` | `{ from: string, description: RTCSessionDescriptionInit }` | Incoming WebRTC answer |
| `candidate` | `{ from: string, candidate: RTCIceCandidateInit }` | Incoming ICE candidate |
| `chat` | `{ from: string, fromName: string, message: string, timestamp: number }` | Chat message |
| `waiting` | (string) | Waiting for other participants |
| `full` | (string) | Call is full (max participants) |
| `invalid-path` | (string) | Invalid WebSocket path |

### BSL Server Functions

| Function | Description |
|----------|-------------|
| `server.get(path, request)` | HTTP GET handler |
| `server.onConnect(clientId, path)` | WebSocket connection handler |
| `server.onData(message, clientId)` | WebSocket message handler |
| `server.onDisconnect(clientId)` | WebSocket disconnect handler |
| `server.send(clientId, message)` | Send message to specific client |
| `server.enableTLS(cert, key)` | Enable TLS with certificates |
| `server.run()` | Start the server |

## UI Components

### Video Grid
- Responsive grid layout (auto-fit, min 280px)
- Local video marked with "You" badge
- Audio level visualization bars
- Hover controls for pinning (future feature)
- Speaking participant highlight

### Sidebar
- **Participants Panel**: Real-time list with connection status
- **Chat Panel**: Real-time messaging with timestamps

### Control Bar
| Button | Action | Shortcut |
|--------|--------|----------|
| Mic | Toggle microphone | `M` |
| Camera | Toggle camera | `V` |
| Screen | Share screen | - |
| Chat | Toggle chat panel | - |
| People | Toggle participants panel | - |
| Leave | Leave call | - |

### Pre-Join Modal
- Live camera/microphone preview
- Device selection dropdowns
- Media toggle buttons
- Join confirmation

## Security Considerations

1. **TLS Required**: All WebRTC traffic encrypted via DTLS-SRTP
2. **No Persistent Storage**: No user data stored on server
3. **Private Keys Protected**: `.gitignore` prevents credential leaks
4. **Self-Signed Certs**: Acceptable for development; use valid certs for production
5. **No Authentication**: Anyone with URL can join (by design for simplicity)

## Browser Compatibility

| Feature | Chrome | Firefox | Safari | Edge |
|---------|--------|---------|--------|------|
| WebRTC | ✅ 80+ | ✅ 75+ | ✅ 14+ | ✅ 80+ |
| getUserMedia | ✅ | ✅ | ✅ | ✅ |
| getDisplayMedia | ✅ 72+ | ✅ 66+ | ✅ 13+ | ✅ 79+ |
| WebSocket | ✅ | ✅ | ✅ | ✅ |
| Audio Visualization | ✅ | ✅ | ✅ | ✅ |

## Troubleshooting

### Camera/Microphone Not Working
- Check browser permissions (lock icon in address bar)
- Ensure HTTPS (not HTTP)
- Try different browser
- Check device selection in pre-join screen

### Cannot Connect to Other Participants
- Verify all participants use `https://localhost`
- Check firewall allows port 443
- For cross-device: use machine's LAN IP with valid cert
- STUN may not work behind symmetric NAT (add TURN server)

### Certificate Warnings
- Click "Advanced" → "Proceed to localhost (unsafe)"
- Or import `cert/cert.pem` into system trust store

### Audio Echo
- Use headphones
- Enable echo cancellation (automatic in WebRTC)
- Mute when not speaking

## Development

### Adding Features

1. **Server-side (app.bzg)**: Modify WebSocket handlers
2. **Client-side (index.html)**: Single-file SPA with vanilla JS
3. **Styling**: CSS custom properties in `<style>` block

### Code Style

- BSL: Follow existing patterns in `app.bzg`
- JavaScript: ES6+, no build step required
- CSS: Custom properties, mobile-first responsive

## License

MIT License - See [LICENSE](LICENSE) file.

## Acknowledgments

- **Bonezegei (BSL)** - The scripting language runtime
- **WebRTC** - Real-time communication standard
- **Google STUN** - Public STUN servers
- **Inter Font** - System UI font stack

---

**Built with BSL v1.3.4** | **No-login • Mesh WebRTC • Up to 5 Participants**