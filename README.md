# BSL WebRTC

One no-login room for up to five participants, including the host if they join. Share the same call URL with the group. Anyone with the URL can take an open seat.

Select **Join Call** to join with the camera and microphone off. You can watch incoming video or screen shares and use **Chat** without any devices. Enable the camera or microphone from the preview or the in-call controls if you want to send media. Choose **Mute playback** in the Speaker menu to silence incoming audio.

## Run locally

Use Node.js 22.9 or newer. Run these commands from the project folder.

```powershell
npm ci
npm start
```

Open [the local call page](http://127.0.0.1:8080). The server listens on loopback by default. `server.js` handles HTTP and WebSocket signaling. The original Bonezegei server is in `app.bzg` for reference.

## Share the call online

Install `cloudflared` and run `npm run share` from the project folder. If you downloaded the Windows executable without installing it, pass its path to the same command. [Cloudflare downloads](https://developers.cloudflare.com/tunnel/downloads/)

```powershell
npm run share -- "C:\path\to\cloudflared.exe"
```

If dependencies are already installed, `node --env-file-if-exists=.env share.js` also starts the public tunnel. An optional `CLOUDFLARED_PATH` setting in `.env` supplies the executable path for either command.

Share the HTTPS URL ending in `trycloudflare.com` that appears in the terminal. Keep this computer awake and the command running for the whole call. Press **Ctrl+C** to close the room and the tunnel. Each restart creates a new link. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

For a URL independent of this computer, deploy the Node app to a host that supports HTTPS and WebSocket upgrades. Use `npm ci` to install, `npm start` to run, and `WEBRTC_HOST=0.0.0.0` to bind to the host's network interface. The server uses the provider's `PORT` or defaults to `8080`. Run a single instance because the room's roster is held in memory. [Render WebSocket hosting](https://render.com/docs/websocket)

## Media on restrictive networks

The public tunnel carries the page, WebSocket signaling, and text chat. WebRTC sends audio and video between participants. When a network blocks direct media, use a TURN relay by setting the following values in the server environment or the project's ignored `.env` file. Prefer expiring credentials intended for browsers. Set the values before starting or restarting the app. [WebRTC TURN servers](https://webrtc.org/getting-started/turn-server)

```dotenv
TURN_URLS=turn:relay.example.com:3478?transport=udp,turns:relay.example.com:443?transport=tcp
TURN_USERNAME=replace-with-turn-username
TURN_CREDENTIAL=replace-with-turn-password
```
