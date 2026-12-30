
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

// Fichiers HTML, CSS et JavaScript à la racine
app.use(express.static(__dirname));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

const rooms = new Map();
const CODE_LENGTH = 6;

const makeCode = () => crypto.randomBytes(5)
  .toString("base64url")
  .replace(/[-_]/g, "")
  .toUpperCase()
  .slice(0, CODE_LENGTH);

function newCode() {
  let code;
  do {
    code = makeCode();
  } while (rooms.has(code));
  return code;
}

io.on("connection", socket => {
  socket.on("create-room", (_, reply) => {
    const code = newCode();
    rooms.set(code, new Set([socket.id]));
    socket.join(code);
    socket.data.room = code;
    reply?.({ ok: true, code });
  });

  socket.on("join-room", (rawCode, reply) => {
    const code = String(rawCode || "").trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      return reply?.({
        ok: false,
        error: "Ce code n'existe plus ou le salon est fermé."
      });
    }

    if (room.size >= 8) {
      return reply?.({
        ok: false,
        error: "Ce salon est complet (8 personnes maximum)."
      });
    }

    room.add(socket.id);
    socket.join(code);
    socket.data.room = code;

    reply?.({
      ok: true,
      peers: [...room].filter(id => id !== socket.id)
    });

    socket.to(code).emit("peer-joined", { id: socket.id });
  });

  socket.on("signal", ({ to, data }) => {
    if (to && data) {
      io.to(to).emit("signal", { from: socket.id, data });
    }
  });

  socket.on("close-room", () => removeFromRoom(socket));
  socket.on("disconnect", () => removeFromRoom(socket));
});

function removeFromRoom(socket) {
  const code = socket.data.room;
  if (!code) return;

  const room = rooms.get(code);

  if (room) {
    room.delete(socket.id);
    socket.to(code).emit("peer-left", { id: socket.id });

    if (room.size === 0) {
      rooms.delete(code);
    }
  }

  socket.leave(code);
  delete socket.data.room;
}

const port = process.env.PORT || 3000;

server.listen(port, () => {
  console.log(`Ciné-Salon prêt sur le port ${port}`);
});
