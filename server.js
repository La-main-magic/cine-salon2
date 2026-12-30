const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: "*" },
  transports: ["websocket", "polling"]
});

app.use(express.static(__dirname));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/health", (req, res) => {
  res.status(200).send("Ciné-Salon OK");
});

// Configuration STUN et TURN
app.get("/ice-config", (req, res) => {
  const iceServers = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ];

  if (
    process.env.TURN_URL &&
    process.env.TURN_USERNAME &&
    process.env.TURN_CREDENTIAL
  ) {
    iceServers.push({
      urls: process.env.TURN_URL.split(",").map(url => url.trim()),
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL
    });
  }

  res.setHeader("Cache-Control", "no-store");
  res.json({ iceServers });
});

const rooms = new Map();
const MAX_ROOM_SIZE = 8;
const CODE_LENGTH = 6;
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeCode() {
  const bytes = crypto.randomBytes(CODE_LENGTH);

  return [...bytes]
    .map(byte => alphabet[byte % alphabet.length])
    .join("");
}

function newCode() {
  let code;

  do {
    code = makeCode();
  } while (rooms.has(code));

  return code;
}

io.on("connection", socket => {
  console.log("Connecté :", socket.id);

  socket.on("create-room", (_, reply) => {
    removeFromRoom(socket);

    const code = newCode();

    rooms.set(code, new Set([socket.id]));

    socket.join(code);
    socket.data.room = code;

    reply?.({ ok: true, code });
  });

  socket.on("join-room", (rawCode, reply) => {
    const code = String(rawCode || "").trim().toUpperCase();

    if (!/^[A-Z0-9]{6}$/.test(code)) {
      return reply?.({
        ok: false,
        error: "Code invalide."
      });
    }

    const room = rooms.get(code);

    if (!room) {
      return reply?.({
        ok: false,
        error: "Ce salon n'existe plus."
      });
    }

    if (room.size >= MAX_ROOM_SIZE) {
      return reply?.({
        ok: false,
        error: "Salon complet."
      });
    }

    removeFromRoom(socket);

    const currentRoom = rooms.get(code);

    if (!currentRoom || currentRoom.size >= MAX_ROOM_SIZE) {
      return reply?.({
        ok: false,
        error: "Salon indisponible."
      });
    }

    const existingPeers = [...currentRoom];

    currentRoom.add(socket.id);

    socket.join(code);
    socket.data.room = code;

    reply?.({
      ok: true,
      peers: existingPeers
    });

    socket.to(code).emit("peer-joined", {
      id: socket.id
    });
  });

  socket.on("signal", payload => {
    if (!payload?.to || !payload?.data) return;

    const room = rooms.get(socket.data.room);

    if (!room || !room.has(socket.id) || !room.has(payload.to)) {
      return;
    }

    io.to(payload.to).emit("signal", {
      from: socket.id,
      data: payload.data
    });
  });

  socket.on("close-room", () => {
    removeFromRoom(socket);
  });

  socket.on("disconnect", () => {
    removeFromRoom(socket);
    console.log("Déconnecté :", socket.id);
  });
});

function removeFromRoom(socket) {
  const code = socket.data.room;

  if (!code) return;

  const room = rooms.get(code);

  if (room) {
    room.delete(socket.id);

    socket.to(code).emit("peer-left", {
      id: socket.id
    });

    if (room.size === 0) {
      rooms.delete(code);
    }
  }

  socket.leave(code);
  delete socket.data.room;
}

const PORT = process.env.PORT || 3000;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Ciné-Salon prêt sur le port ${PORT}`);
});
