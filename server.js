const http = require("http");
const { WebSocketServer, WebSocket } = require("ws");
const crypto = require("crypto");

const PORT = process.env.PORT || 8080;
const rooms = new Map();
const clients = new Map();

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = Array.from({ length: 6 }, () =>
      chars[Math.floor(Math.random() * chars.length)]
    ).join("");
  } while (rooms.has(code));
  return code;
}

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function players(room) {
  return [...room.players.entries()].map(([id, p]) => ({
    id, name: p.name, position: p.position, yaw: p.yaw
  }));
}

function broadcast(room, data, except) {
  for (const ws of room.sockets) {
    if (ws !== except) send(ws, data);
  }
}

function leave(ws) {
  const state = clients.get(ws);
  if (!state) return;

  const room = rooms.get(state.room);
  if (room) {
    room.players.delete(state.id);
    room.sockets.delete(ws);
    broadcast(room, { type: "playerLeft", playerId: state.id });

    if (room.players.size === 0) rooms.delete(state.room);
    else broadcast(room, { type: "state", players: players(room) });
  }

  clients.delete(ws);
}


const fs = require("fs");
const path = require("path");

const server = http.createServer((req, res) => {
  const filePath = path.join(__dirname, "index.html");

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500);
      res.end("Could not load FROST.");
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/html"
    });
    res.end(content);
  });
});

const wss = new WebSocketServer({ server });

wss.on("connection", ws => {
  ws.on("message", raw => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === "create" || msg.type === "join") {
      if (clients.has(ws)) leave(ws);

      let code;

      if (msg.type === "create") {
        code = makeCode();
        rooms.set(code, { players: new Map(), sockets: new Set() });
      } else {
        code = String(msg.room || "").toUpperCase();
        if (!rooms.has(code)) {
          send(ws, { type: "error", message: "Room not found." });
          return;
        }
      }

      const room = rooms.get(code);

      if (room.players.size >= 10) {
        send(ws, { type: "error", message: "Room is full." });
        return;
      }

      const id = crypto.randomUUID();

      room.players.set(id, {
        name: String(msg.name || "Player").slice(0, 18),
        position: [0, 0, 6],
        yaw: 0
      });

      room.sockets.add(ws);
      clients.set(ws, { room: code, id });

      send(ws, {
        type: "joined",
        room: code,
        playerId: id,
        players: room.players.size
      });

      broadcast(room, { type: "state", players: players(room) });
      return;
    }

    const state = clients.get(ws);
    if (!state) return;

    const room = rooms.get(state.room);
    if (!room) return;

    if (msg.type === "move") {
      const player = room.players.get(state.id);
      if (!player) return;

      if (Array.isArray(msg.position)) {
        player.position = [
          Math.max(-12, Math.min(12, Number(msg.position[0]) || 0)),
          0,
          Math.max(-12, Math.min(12, Number(msg.position[2]) || 0))
        ];
      }

      if (Number.isFinite(msg.yaw)) player.yaw = msg.yaw;

      broadcast(room, {
        type: "state",
        players: players(room)
      }, ws);
    }
  });

  ws.on("close", () => leave(ws));
  ws.on("error", () => leave(ws));
});

server.listen(PORT, () => {
  console.log("FROST server running on port " + PORT);
});
