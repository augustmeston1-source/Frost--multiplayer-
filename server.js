const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const WebSocket = require("ws");

const rooms = new Map();

const server = http.createServer((req, res) => {
  const filePath = path.join(__dirname, "index.html");

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500);
      res.end("Could not load FROST. Check that index.html exists.");
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/html"
    });

    res.end(content);
  });
});

const wss = new WebSocket.Server({ server });

function send(socket, data) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(data));
  }
}

function broadcast(room, data) {
  for (const player of room.players.values()) {
    send(player.socket, data);
  }
}

function getPlayers(room) {
  return Array.from(room.players.values()).map(player => ({
    id: player.id,
    name: player.name,
    position: player.position,
    yaw: player.yaw
  }));
}

function makeRoomCode() {
  return Math.random().toString(36).substring(2, 7).toUpperCase();
}

wss.on("connection", socket => {
  let currentRoom = null;
  let playerId = null;

  socket.on("message", rawMessage => {
    let data;

    try {
      data = JSON.parse(rawMessage.toString());
    } catch {
      send(socket, { type: "error", message: "Invalid message." });
      return;
    }

    if (data.type === "create") {
      let code = makeRoomCode();

      while (rooms.has(code)) {
        code = makeRoomCode();
      }

      currentRoom = {
        code,
        players: new Map()
      };

      rooms.set(code, currentRoom);
    }

    if (data.type === "join") {
      const code = String(data.room || "").toUpperCase();
      currentRoom = rooms.get(code);

      if (!currentRoom) {
        send(socket, {
          type: "error",
          message: "Room not found."
        });
        return;
      }
    }

    if (data.type === "create" || data.type === "join") {
      if (currentRoom.players.size >= 10) {
        send(socket, {
          type: "error",
          message: "Room is full."
        });
        return;
      }

      playerId = crypto.randomUUID();

      currentRoom.players.set(playerId, {
        id: playerId,
        name: String(data.name || "Player").slice(0, 20),
        socket,
        position: [0, 0, 0],
        yaw: 0
      });

      socket.roomCode = currentRoom.code;

      send(socket, {
        type: "joined",
        room: currentRoom.code,
        playerId,
        players: getPlayers(currentRoom)
      });

      broadcast(currentRoom, {
        type: "state",
        players: getPlayers(currentRoom)
      });
    }

    if (data.type === "move" && currentRoom && playerId) {
      const player = currentRoom.players.get(playerId);

      if (!player) return;

      if (Array.isArray(data.position) && data.position.length === 3) {
        player.position = data.position.map(value =>
          Number.isFinite(Number(value)) ? Number(value) : 0
        );
      }

      player.yaw = Number(data.yaw) || 0;

      broadcast(currentRoom, {
        type: "state",
        players: getPlayers(currentRoom)
      });
    }
  });

  socket.on("close", () => {
    if (!currentRoom || !playerId) return;

    currentRoom.players.delete(playerId);

    broadcast(currentRoom, {
      type: "playerLeft",
      playerId
    });

    broadcast(currentRoom, {
      type: "state",
      players: getPlayers(currentRoom)
    });

    if (currentRoom.players.size === 0) {
      rooms.delete(currentRoom.code);
    }
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, "0.0.0.0", () => {
  console.log("FROST server running on port " + PORT);
});
