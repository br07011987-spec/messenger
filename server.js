const express = require("express");
const http = require("http");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const db = require("./db");

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const JWT_SECRET = process.env.JWT_SECRET || "dev_secret_change_me";
const USERNAME_RE = /^@[a-zA-Z0-9_]{4,31}$/;

function signToken(user) {
  return jwt.sign({ uid: user.id }, JWT_SECRET, { expiresIn: "30d" });
}

function auth(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: "NO_TOKEN" });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.uid = payload.uid;
    next();
  } catch {
    return res.status(401).json({ error: "BAD_TOKEN" });
  }
}

function getUser(uid) {
  return db.prepare("SELECT id, username, display_name, badge_text, is_verified FROM users WHERE id=?").get(uid);
}

app.get("/", (req, res) => {
  res.json({ ok: true, service: "messenger-running" });
});

app.post("/auth/register", (req, res) => {
  const { username, password } = req.body;
  const uname = String(username || "").toLowerCase();

  if (!USERNAME_RE.test(uname)) return res.status(400).json({ error: "BAD_USERNAME" });
  if (!password || password.length < 6) return res.status(400).json({ error: "WEAK_PASSWORD" });

  const hash = bcrypt.hashSync(password, 10);
  try {
    const info = db.prepare(`
      INSERT INTO users (username, pass_hash, display_name, created_at)
      VALUES (?, ?, ?, ?)
    `).run(uname, hash, uname, Date.now());

    const user = getUser(info.lastInsertRowid);
    res.json({ token: signToken(user), user });
  } catch {
    res.status(409).json({ error: "USERNAME_TAKEN" });
  }
});

app.post("/auth/login", (req, res) => {
  const { username, password } = req.body;
  const uname = String(username || "").toLowerCase();

  const row = db.prepare("SELECT * FROM users WHERE username=?").get(uname);
  if (!row) return res.status(401).json({ error: "BAD_LOGIN" });
  if (!bcrypt.compareSync(password, row.pass_hash)) return res.status(401).json({ error: "BAD_LOGIN" });

  const user = getUser(row.id);
  res.json({ token: signToken(user), user });
});

io.on("connection", (socket) => {
  socket.on("join", (room) => {
    socket.join(room);
  });

  socket.on("message", (data) => {
    io.to(data.room).emit("message", data);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log("Server started on port", PORT);
});
