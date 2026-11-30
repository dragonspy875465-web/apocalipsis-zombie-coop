const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = process.env.PORT || 3000;
const GAME_FILE = path.join(__dirname, "index.html");

const rooms = new Map();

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

function broadcast(room, sender, data) {
  for (const client of room.players) {
    if (client !== sender) send(client, data);
  }
}

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Apocalipsis Zombie server online");
  }

  if (req.url === "/" || req.url === "/index.html") {
    if (!fs.existsSync(GAME_FILE)) {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Falta index.html. Sube el archivo del juego al repositorio.");
    }

    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return fs.createReadStream(GAME_FILE).pipe(res);
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("No encontrado");
});

const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  ws.roomCode = null;
  ws.playerId = Math.random().toString(36).slice(2, 10);

  ws.on("message", (raw) => {
    let msg;

    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === "hello") {
      if (ws.roomCode) return;

      if (msg.mode === "host") {
        const code = makeCode();
        const room = { players: [ws] };

        rooms.set(code, room);
        ws.roomCode = code;

        send(ws, {
          type: "created",
          room: code,
          id: ws.playerId
        });
        return;
      }

      if (msg.mode === "join") {
        const code = String(msg.room || "").toUpperCase();
        const room = rooms.get(code);

        if (!room) {
          send(ws, { type: "error", message: "No existe esa sala." });
          return;
        }

        if (room.players.length >= 2) {
          send(ws, { type: "error", message: "La sala ya está llena." });
          return;
        }

        room.players.push(ws);
        ws.roomCode = code;

        send(ws, {
          type: "joined",
          room: code,
          id: ws.playerId
        });

        broadcast(room, ws, {
          type: "peer-joined",
          id: ws.playerId
        });
        return;
      }
    }

    const room = rooms.get(ws.roomCode);
    if (!room) return;

    if (msg.type === "peer-state") {
      broadcast(room, ws, {
        type: "peer-state",
        id: ws.playerId,
        state: msg.state
      });
      return;
    }

    if (msg.type === "state") {
      broadcast(room, ws, {
        type: "state",
        id: ws.playerId,
        state: msg.state
      });
      return;
    }

    if (msg.type === "hit" && room.players[0] !== ws) {
      send(room.players[0], {
        type: "hit",
        index: msg.index,
        damage: Math.max(0, Math.min(500, Number(msg.damage) || 0))
      });
      return;
    }

    if (msg.type === "event") {
      broadcast(room, ws, {
        type: "event",
        event: msg.event
      });
    }
  });

  ws.on("close", () => {
    const code = ws.roomCode;
    if (!code) return;

    const room = rooms.get(code);
    if (!room) return;

    room.players = room.players.filter((client) => client !== ws);

    broadcast(room, null, {
      type: "peer-left",
      id: ws.playerId
    });

    if (room.players.length === 0) {
      rooms.delete(code);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Apocalipsis Zombie activo en el puerto ${PORT}`);
});
