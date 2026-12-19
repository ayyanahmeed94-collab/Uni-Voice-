require("dotenv").config();
const express = require("express"),
  Database = require("better-sqlite3"),
  bcrypt = require("bcryptjs"),
  jwt = require("jsonwebtoken"),
  cookie = require("cookie-parser"),
  rate = require("express-rate-limit"),
  path = require("path");
const {
  JWT_SECRET,
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  ALLOWED_DOMAIN = "",
  CONTACT_EMAIL = "",
  DB_PATH = "univoice.db",
  PORT = 3000,
  TRUST_PROXY = "false",
  NODE_ENV,
} = process.env;
const PORT_NUMBER = Number(PORT);
const TRUST_PROXY_VALUE = TRUST_PROXY === "false" ? false : Number(TRUST_PROXY);
if (!JWT_SECRET || JWT_SECRET.length < 24) {
  console.error("Set JWT_SECRET (24+ random characters) in .env");
  process.exit(1);
}
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .env");
  process.exit(1);
}
if (!/^\S+@\S+\.\S+$/.test(ADMIN_EMAIL.trim())) {
  console.error("ADMIN_EMAIL must be a valid email address.");
  process.exit(1);
}
if (
  Buffer.byteLength(ADMIN_PASSWORD, "utf8") < 8 ||
  Buffer.byteLength(ADMIN_PASSWORD, "utf8") > 72
) {
  console.error("ADMIN_PASSWORD must be between 8 and 72 UTF-8 bytes.");
  process.exit(1);
}
if (!Number.isInteger(PORT_NUMBER) || PORT_NUMBER < 1 || PORT_NUMBER > 65535) {
  console.error("PORT must be a valid port number.");
  process.exit(1);
}
if (
  typeof TRUST_PROXY_VALUE !== "boolean" &&
  (!Number.isInteger(TRUST_PROXY_VALUE) || TRUST_PROXY_VALUE < 0)
) {
  console.error("TRUST_PROXY must be false or a non-negative hop count.");
  process.exit(1);
}

/* ---------- Database ---------- */
const dbFile = path.isAbsolute(DB_PATH)
  ? DB_PATH
  : path.join(__dirname, DB_PATH);
const db = new Database(dbFile);
db.pragma("journal_mode=WAL");
db.pragma("busy_timeout = 5000");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,real_name TEXT NOT NULL,student_id TEXT NOT NULL,phone TEXT DEFAULT '',pass_hash TEXT NOT NULL,nick TEXT UNIQUE NOT NULL,display_name TEXT DEFAULT '',avatar TEXT DEFAULT '',av_v INTEGER DEFAULT 0,color TEXT NOT NULL,role TEXT DEFAULT 'student',banned INTEGER DEFAULT 0,ban_reason TEXT DEFAULT '',created_at INTEGER DEFAULT(strftime('%s','now')));
CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,category TEXT,title TEXT DEFAULT '',body TEXT NOT NULL,pinned INTEGER DEFAULT 0,status TEXT DEFAULT 'visible',created_at INTEGER DEFAULT(strftime('%s','now')));
CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY,post_id INTEGER NOT NULL,user_id INTEGER NOT NULL,body TEXT NOT NULL,status TEXT DEFAULT 'visible',created_at INTEGER DEFAULT(strftime('%s','now')));
CREATE TABLE IF NOT EXISTS rooms(id INTEGER PRIMARY KEY,owner_id INTEGER NOT NULL,name TEXT NOT NULL,description TEXT DEFAULT '',created_at INTEGER DEFAULT(strftime('%s','now')));
CREATE TABLE IF NOT EXISTS room_members(room_id INTEGER,user_id INTEGER,status TEXT,created_at INTEGER DEFAULT(strftime('%s','now')),PRIMARY KEY(room_id,user_id));
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,group_id INTEGER NOT NULL,user_id INTEGER NOT NULL,body TEXT NOT NULL,status TEXT DEFAULT 'visible',created_at INTEGER DEFAULT(strftime('%s','now')));
CREATE TABLE IF NOT EXISTS likes(post_id INTEGER,user_id INTEGER,PRIMARY KEY(post_id,user_id));
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY,reporter_id INTEGER,target_type TEXT,target_id INTEGER,target_nick TEXT DEFAULT '',category TEXT,details TEXT,status TEXT DEFAULT 'open',note TEXT DEFAULT '',created_at INTEGER DEFAULT(strftime('%s','now')));
CREATE TABLE IF NOT EXISTS contacts(id INTEGER PRIMARY KEY,name TEXT,email TEXT,message TEXT,status TEXT DEFAULT 'new',created_at INTEGER DEFAULT(strftime('%s','now')));
CREATE INDEX IF NOT EXISTS idx_posts_feed ON posts(status,pinned,id);
CREATE INDEX IF NOT EXISTS idx_comments_post_status ON comments(post_id,status,id);
CREATE INDEX IF NOT EXISTS idx_messages_room_status ON messages(group_id,status,id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status,id);
CREATE INDEX IF NOT EXISTS idx_contacts_status ON contacts(status,id);
`);
// Upgrade an older database (version 1) in place
const have = db
  .prepare("PRAGMA table_info(users)")
  .all()
  .map((c) => c.name);
for (const [c, t] of [
  ["phone", "TEXT DEFAULT ''"],
  ["display_name", "TEXT DEFAULT ''"],
  ["avatar", "TEXT DEFAULT ''"],
  ["av_v", "INTEGER DEFAULT 0"],
])
  if (!have.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${t}`);

const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const COL = [
  "#5b4bdb",
  "#c2255c",
  "#0b7285",
  "#2b8a3e",
  "#d9480f",
  "#1971c2",
  "#862e9c",
  "#a61e4d",
];
const ADJ = [
    "Quiet",
    "Silent",
    "Brave",
    "Calm",
    "Swift",
    "Gentle",
    "Witty",
    "Sunny",
    "Cosmic",
    "Mellow",
  ],
  ANI = [
    "Owl",
    "Panda",
    "Fox",
    "Otter",
    "Falcon",
    "Koala",
    "Lynx",
    "Heron",
    "Tiger",
    "Robin",
  ];
const gen = () => {
  for (;;) {
    const a = rnd(ADJ) + rnd(ANI) + "_" + (10 + Math.floor(Math.random() * 90));
    if (!db.prepare("SELECT 1 FROM users WHERE nick=?").get(a.toLowerCase()))
      return [a.toLowerCase(), a];
  }
};
const adminEmail = ADMIN_EMAIL.trim().toLowerCase();
const existingAdmin = db
  .prepare("SELECT role FROM users WHERE email=?")
  .get(adminEmail);
if (!existingAdmin) {
  db.prepare(
    "INSERT INTO users(email,real_name,student_id,pass_hash,nick,display_name,color,role) VALUES(?,?,?,?,?,?,?,'admin')",
  ).run(
    adminEmail,
    "Site Owner",
    "ADMIN",
    bcrypt.hashSync(ADMIN_PASSWORD, 12),
    "univoice_admin",
    "UniVoice Admin",
    "#a61e4d",
  ); // admin needs no phone number
} else if (existingAdmin.role !== "admin") {
  console.error("ADMIN_EMAIL belongs to a non-admin account.");
  process.exit(1);
}

/* ---------- App + helpers ---------- */
const CATS = [
  "Confession",
  "Campus Life",
  "Academics",
  "Events",
  "Lost & Found",
  "Mental Health",
  "Funny",
  "Help",
];
const RC = [
  "Harassment",
  "Online bullying",
  "Hate speech",
  "Threats",
  "Impersonation",
  "Shares personal information",
  "Self-harm concern",
  "Spam or scam",
  "Other",
];
const PII = /\+?\d[\d\s-]{8,}\d|\b(house|flat)\s*(no\.?|#)?\s*\d+/i;
const TB = { post: "posts", comment: "comments", message: "messages" };
const T = (q, k) => String(q.body?.[k] ?? "").trim();
const lim = (m, n) =>
  rate({
    windowMs: m * 6e4,
    limit: n,
    standardHeaders: true,
    legacyHeaders: false,
  });
const bad = (s, m, c = 400) => s.status(c).json({ error: m });
const ban = (id, on, why = "") =>
  db
    .prepare(
      "UPDATE users SET banned=?,ban_reason=? WHERE id=? AND role!='admin'",
    )
    .run(on ? 1 : 0, on ? why : "", id);
const signIn = (s, id) =>
  s.cookie("token", jwt.sign({ id }, JWT_SECRET, { expiresIn: "7d" }), {
    httpOnly: true,
    sameSite: "lax",
    secure: NODE_ENV === "production",
    maxAge: 6048e5,
  });
// What other students may see about a user: display name, @username, picture. Never real name, email or phone.
const PUB =
  "u.id uid,u.nick,COALESCE(NULLIF(u.display_name,''),u.nick) dn,u.color,CASE WHEN u.avatar!='' THEN u.av_v END avv";
const PSEL = `p.id,p.category,p.title,p.body,p.pinned,p.created_at,${PUB},u.role,(p.user_id=?) mine,
  (SELECT COUNT(*) FROM comments c WHERE c.post_id=p.id AND c.status='visible') cc,(SELECT COUNT(*) FROM likes l WHERE l.post_id=p.id) rc,
  EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=?) my`;
const posts = (q, where, params) =>
  db
    .prepare(
      `SELECT ${PSEL} FROM posts p JOIN users u ON u.id=p.user_id WHERE p.status='visible' AND u.banned=0 ${where} ORDER BY p.pinned DESC,p.id DESC LIMIT 100`,
    )
    .all(q.user.id, q.user.id, ...params);

const app = express();
app.set("trust proxy", TRUST_PROXY_VALUE);
app.use((q, s, n) => {
  s.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  n();
});
app.use(express.json({ limit: "100kb" }));
app.use(cookie());
app.use("/api", (q, s, n) => {
  s.set("Cache-Control", "no-store");
  if (["POST", "PUT", "PATCH"].includes(q.method) && q.body === undefined)
    return bad(s, "A JSON request body is required.");
  if (
    q.body !== undefined &&
    (!q.body || typeof q.body !== "object" || Array.isArray(q.body))
  )
    return bad(s, "Request body must be a JSON object.");
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(q.method)) return n();
  if (q.get("sec-fetch-site") === "cross-site")
    return bad(s, "Cross-site requests are not allowed.", 403);
  const origin = q.get("origin");
  if (!origin) return n();
  try {
    if (new URL(origin).origin !== `${q.protocol}://${q.get("host")}`)
      return bad(s, "Cross-site requests are not allowed.", 403);
  } catch {
    return bad(s, "Invalid request origin.", 403);
  }
  n();
});
app.use(express.static(path.join(__dirname, "public")));
app.use((q, s, n) => {
  if (!q.cookies.token) return n();
  let token;
  try {
    token = jwt.verify(q.cookies.token, JWT_SECRET);
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return n();
    return n(error);
  }
  q.user = db.prepare("SELECT * FROM users WHERE id=?").get(token.id);
  n();
}); // Re-read every request so bans take effect immediately.
const need = (q, s, n) =>
  !q.user
    ? bad(s, "Please log in.", 401)
    : q.user.banned
      ? bad(
          s,
          "Your account is suspended." +
            (q.user.ban_reason ? " Reason: " + q.user.ban_reason : ""),
          403,
        )
      : n();
const admin = (q, s, n) =>
  need(q, s, () =>
    q.user.role === "admin" ? n() : bad(s, "Admins only.", 403),
  );

/* ---------- Public + auth ---------- */
app.get("/api/config", (q, s) =>
  s.json({ contactEmail: CONTACT_EMAIL, domain: ALLOWED_DOMAIN || "" }),
);
app.get("/api/health", (q, s) => {
  db.prepare("SELECT 1").get();
  s.json({ status: "ok" });
});
app.post("/api/register", lim(15, 10), (q, s) => {
  const e = T(q, "email").toLowerCase(),
    rn = T(q, "real_name"),
    sid = T(q, "student_id"),
    pw = String(q.body?.password ?? ""),
    ph = T(q, "phone").replace(/[\s()-]/g, "");
  if (e.length > 254 || !/^\S+@\S+\.\S+$/.test(e))
    return bad(s, "Enter a valid email.");
  const allowedDomain = ALLOWED_DOMAIN.trim().toLowerCase();
  if (allowedDomain && !e.endsWith("@" + allowedDomain))
    return bad(s, "Use your university email (@" + allowedDomain + ").");
  if (rn.length < 3 || sid.length < 2)
    return bad(s, "Enter your full name and student ID.");
  if (!/^\+?\d{10,15}$/.test(ph))
    return bad(s, "Enter a valid phone number (10 to 15 digits).");
  if (Buffer.byteLength(pw, "utf8") < 8 || Buffer.byteLength(pw, "utf8") > 72)
    return bad(s, "Password must be between 8 and 72 UTF-8 bytes.");
  if (q.body.consent !== true)
    return bad(s, "Please accept the privacy notice to continue.");
  if (db.prepare("SELECT 1 FROM users WHERE email=?").get(e))
    return bad(s, "This email is already registered.", 409);
  if (db.prepare("SELECT 1 FROM users WHERE phone=?").get(ph))
    return bad(s, "This phone number is already registered.", 409);
  const [un, dn] = gen();
  const id = db
    .prepare(
      "INSERT INTO users(email,real_name,student_id,phone,pass_hash,nick,display_name,color) VALUES(?,?,?,?,?,?,?,?)",
    )
    .run(
      e,
      rn.slice(0, 80),
      sid.slice(0, 30),
      ph,
      bcrypt.hashSync(pw, 10),
      un,
      dn,
      rnd(COL),
    ).lastInsertRowid;
  signIn(s, id);
  s.json({ ok: true });
});
app.post("/api/login", lim(15, 10), (q, s) => {
  const password = String(q.body?.password ?? "");
  if (Buffer.byteLength(password, "utf8") > 72)
    return bad(s, "Wrong email or password.", 401);
  const u = db
    .prepare("SELECT * FROM users WHERE email=?")
    .get(T(q, "email").toLowerCase());
  if (!u || !bcrypt.compareSync(password, u.pass_hash))
    return bad(s, "Wrong email or password.", 401);
  signIn(s, u.id);
  s.json({ ok: true });
});
app.post("/api/logout", (q, s) => {
  s.clearCookie("token");
  s.json({ ok: true });
});
app.get("/api/me", (q, s) =>
  s.json(
    q.user
      ? {
          id: q.user.id,
          nick: q.user.nick,
          dn: q.user.display_name || q.user.nick,
          real_name: q.user.real_name,
          color: q.user.color,
          avv: q.user.avatar ? q.user.av_v : null,
          role: q.user.role,
          banned: q.user.banned,
          ban_reason: q.user.ban_reason,
        }
      : null,
  ),
);

// Anyone (logged in or not) can report; anyone can contact the owner.
app.post("/api/report", lim(15, 6), (q, s) => {
  const cat = T(q, "category"),
    d = T(q, "details"),
    tt = TB[T(q, "target_type")] ? T(q, "target_type") : "user",
    rawTargetId = Number(q.body.target_id),
    targetId =
      Number.isSafeInteger(rawTargetId) && rawTargetId > 0 ? rawTargetId : null;
  if (!RC.includes(cat)) return bad(s, "Choose what happened.");
  if (d.length < 10 || d.length > 1000)
    return bad(s, "Describe what happened (10 to 1000 characters).");
  db.prepare(
    "INSERT INTO reports(reporter_id,target_type,target_id,target_nick,category,details) VALUES(?,?,?,?,?,?)",
  ).run(
    q.user?.id ?? null,
    tt,
    targetId,
    T(q, "target_nick").slice(0, 60),
    cat,
    d,
  );
  s.json({ ok: true });
});
app.post("/api/contact", lim(15, 5), (q, s) => {
  const n = T(q, "name").slice(0, 80),
    e = T(q, "email").slice(0, 120),
    m = T(q, "message");
  if (!/^\S+@\S+\.\S+$/.test(e))
    return bad(s, "Enter an email so I can reply.");
  if (m.length < 5 || m.length > 2000)
    return bad(s, "Write your message (5 to 2000 characters).");
  db.prepare("INSERT INTO contacts(name,email,message) VALUES(?,?,?)").run(
    n,
    e,
    m,
  );
  s.json({ ok: true });
});

/* ---------- Profiles ---------- */
app.get("/api/avatar/:id", need, (q, s) => {
  const u = db
      .prepare("SELECT avatar FROM users WHERE id=? AND banned=0")
      .get(q.params.id),
    m = u && /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(u.avatar);
  if (!m) return s.status(404).end();
  s.set({ "Content-Type": m[1], "Cache-Control": "private, max-age=86400" });
  s.send(Buffer.from(m[2], "base64"));
});
app.get("/api/users/:id", need, (q, s) => {
  const u = db
    .prepare(`SELECT ${PUB},u.role FROM users u WHERE u.id=? AND u.banned=0`)
    .get(q.params.id);
  if (!u) return bad(s, "This account isn’t available.", 404);
  u.posts = posts(q, "AND p.user_id=?", [u.uid]);
  s.json(u);
});
app.post("/api/profile", need, lim(10, 20), (q, s) => {
  const dn = T(q, "display_name"),
    un = T(q, "username").toLowerCase().replace(/^@/, ""),
    av = String(q.body?.avatar ?? ""),
    hasAv = q.body && "avatar" in q.body;
  if (dn.length < 2 || dn.length > 40)
    return bad(s, "Display name must be 2 to 40 characters.");
  if (!/^[a-z0-9_]{3,20}$/.test(un))
    return bad(s, "Username: 3 to 20 letters, numbers or underscores.");
  if (q.user.role !== "admin" && /admin|moderator|official/i.test(dn + un))
    return bad(s, "That name is reserved.");
  if (
    db.prepare("SELECT 1 FROM users WHERE nick=? AND id!=?").get(un, q.user.id)
  )
    return bad(s, "That username is taken.", 409);
  if (
    hasAv &&
    av &&
    (av.length > 60000 ||
      !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(av))
  )
    return bad(s, "That picture is invalid or too large.");
  db.transaction(() => {
    db.prepare("UPDATE users SET display_name=?,nick=? WHERE id=?").run(
      dn,
      un,
      q.user.id,
    );
    if (hasAv)
      db.prepare("UPDATE users SET avatar=?,av_v=av_v+1 WHERE id=?").run(
        av,
        q.user.id,
      );
  })();
  s.json({ ok: true });
});

/* ---------- Posts ---------- */
app.get("/api/posts", need, (q, s) => {
  const c = q.query.cat;
  s.json(posts(q, c ? "AND p.category=?" : "", c ? [c] : []));
});
app.get("/api/posts/:id", need, (q, s) => {
  const p = posts(q, "AND p.id=?", [q.params.id])[0];
  p ? s.json(p) : bad(s, "This post isn’t available.", 404);
});
app.post("/api/posts", need, lim(10, 30), (q, s) => {
  const b = T(q, "body"),
    t = T(q, "title"),
    c = T(q, "category");
  if (!b || b.length > 600 || t.length > 80)
    return bad(s, "Write something (up to 600 characters).");
  if (!CATS.includes(c)) return bad(s, "Choose a valid post category.");
  if (PII.test(b + " " + t))
    return bad(s, "Remove phone numbers or addresses to protect privacy.");
  db.prepare(
    "INSERT INTO posts(user_id,category,title,body) VALUES(?,?,?,?)",
  ).run(q.user.id, c, t, b);
  s.json({ ok: true });
});
app.post("/api/posts/:id/like", need, (q, s) => {
  const post = db
    .prepare(
      "SELECT p.id FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=? AND p.status='visible' AND u.banned=0",
    )
    .get(q.params.id);
  if (!post) return bad(s, "This post isn’t available.", 404);
  db.transaction(() => {
    const r = db
      .prepare("DELETE FROM likes WHERE post_id=? AND user_id=?")
      .run(q.params.id, q.user.id);
    if (!r.changes)
      db.prepare("INSERT INTO likes(post_id,user_id) VALUES(?,?)").run(
        q.params.id,
        q.user.id,
      );
  })();
  s.json({ ok: true });
});
app.get("/api/posts/:id/comments", need, (q, s) => {
  const post = db
    .prepare(
      "SELECT p.id FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=? AND p.status='visible' AND u.banned=0",
    )
    .get(q.params.id);
  if (!post) return bad(s, "This post isn’t available.", 404);
  s.json(
    db
      .prepare(
        `SELECT c.id,c.body,c.created_at,${PUB} FROM comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=? AND c.status='visible' AND u.banned=0 ORDER BY c.id`,
      )
      .all(q.params.id),
  );
});
app.post("/api/posts/:id/comments", need, lim(10, 40), (q, s) => {
  const b = T(q, "body");
  if (!b || b.length > 280)
    return bad(s, "Write a reply (up to 280 characters).");
  if (PII.test(b))
    return bad(s, "Remove phone numbers or addresses to protect privacy.");
  const post = db
    .prepare(
      "SELECT p.id FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=? AND p.status='visible' AND u.banned=0",
    )
    .get(q.params.id);
  if (!post) return bad(s, "This post isn’t available.", 404);
  db.prepare("INSERT INTO comments(post_id,user_id,body) VALUES(?,?,?)").run(
    q.params.id,
    q.user.id,
    b,
  );
  s.json({ ok: true });
});

/* ---------- Chat rooms (made by students; the creator is the room admin) ---------- */
const RM = (id) => db.prepare("SELECT * FROM rooms WHERE id=?").get(id);
const MS = (r, u) =>
  db
    .prepare("SELECT status FROM room_members WHERE room_id=? AND user_id=?")
    .get(r, u)?.status;
const own = (q, s, n) => {
  const r = RM(q.params.id);
  if (!r) return bad(s, "Room not found.", 404);
  if (r.owner_id !== q.user.id)
    return bad(s, "Only the room admin can do this.", 403);
  q.room = r;
  n();
};
const chatOK = (q, s, n) => {
  const r = RM(q.params.id);
  if (!r) return bad(s, "Room not found.", 404);
  if (q.user.role !== "admin" && MS(r.id, q.user.id) !== "member")
    return bad(s, "You’re not a member of this room.", 403);
  q.room = r;
  n();
};
const people = (rid, st) =>
  db
    .prepare(
      `SELECT ${PUB} FROM room_members m JOIN users u ON u.id=m.user_id WHERE m.room_id=? AND m.status=? AND u.banned=0 ORDER BY m.created_at`,
    )
    .all(rid, st);
app.get("/api/rooms", need, (q, s) => {
  const id = q.user.id;
  s.json(
    db
      .prepare(
        `SELECT r.id,r.name,r.description,r.owner_id,COALESCE(NULLIF(o.display_name,''),o.nick) owner,
  (SELECT COUNT(*) FROM room_members m WHERE m.room_id=r.id AND m.status='member') members,
  (SELECT status FROM room_members m WHERE m.room_id=r.id AND m.user_id=?) mine,
  CASE WHEN r.owner_id=? THEN (SELECT COUNT(*) FROM room_members m WHERE m.room_id=r.id AND m.status='pending') ELSE 0 END pending
  FROM rooms r JOIN users o ON o.id=r.owner_id WHERE o.banned=0 ORDER BY r.id DESC LIMIT 200`,
      )
      .all(id, id),
  );
});
app.post("/api/rooms", need, lim(10, 10), (q, s) => {
  const n = T(q, "name"),
    d = T(q, "description");
  if (n.length < 3 || n.length > 40)
    return bad(s, "Room name must be 3 to 40 characters.");
  if (d.length > 140) return bad(s, "Description is too long (140 max).");
  if (
    db.prepare("SELECT COUNT(*) n FROM rooms WHERE owner_id=?").get(q.user.id)
      .n >= 5
  )
    return bad(s, "You can own up to 5 rooms.");
  const id = db.transaction(() => {
    const roomId = db
      .prepare("INSERT INTO rooms(owner_id,name,description) VALUES(?,?,?)")
      .run(q.user.id, n, d).lastInsertRowid;
    db.prepare(
      "INSERT INTO room_members(room_id,user_id,status) VALUES(?,?,'member')",
    ).run(roomId, q.user.id);
    return roomId;
  })();
  s.json({ id });
});
app.post("/api/rooms/:id/join", need, (q, s) => {
  const r = RM(q.params.id);
  if (!r) return bad(s, "Room not found.", 404);
  const st = MS(r.id, q.user.id);
  if (st === "kicked") return bad(s, "You were removed from this room.", 403);
  if (!st)
    db.prepare(
      "INSERT INTO room_members(room_id,user_id,status) VALUES(?,?,'pending')",
    ).run(r.id, q.user.id);
  s.json({ ok: true });
});
app.get("/api/rooms/:id/manage", need, own, (q, s) =>
  s.json({
    requests: people(q.room.id, "pending"),
    members: people(q.room.id, "member"),
  }),
);
app.post("/api/rooms/:id/requests/:uid", need, own, (q, s) => {
  if (q.body.approve === true)
    db.prepare(
      "UPDATE room_members SET status='member' WHERE room_id=? AND user_id=? AND status='pending'",
    ).run(q.room.id, q.params.uid);
  else
    db.prepare(
      "DELETE FROM room_members WHERE room_id=? AND user_id=? AND status='pending'",
    ).run(q.room.id, q.params.uid);
  s.json({ ok: true });
});
app.post("/api/rooms/:id/kick/:uid", need, own, (q, s) => {
  if (+q.params.uid === q.user.id) return bad(s, "You can’t remove yourself.");
  db.prepare(
    "UPDATE room_members SET status='kicked' WHERE room_id=? AND user_id=? AND status='member'",
  ).run(q.room.id, q.params.uid);
  s.json({ ok: true });
});
app.get("/api/rooms/:id/messages", need, chatOK, (q, s) =>
  s.json(
    db
      .prepare(
        `SELECT m.id,m.body,m.created_at,${PUB},(m.user_id=?) mine FROM messages m JOIN users u ON u.id=m.user_id
  WHERE m.group_id=? AND m.status='visible' AND u.banned=0 ORDER BY m.id DESC LIMIT 100`,
      )
      .all(q.user.id, q.room.id)
      .reverse(),
  ),
);
app.post("/api/rooms/:id/messages", need, chatOK, lim(1, 30), (q, s) => {
  const b = T(q, "body");
  if (!b || b.length > 300)
    return bad(s, "Write a message (up to 300 characters).");
  if (PII.test(b))
    return bad(s, "Remove phone numbers or addresses to protect privacy.");
  db.prepare("INSERT INTO messages(group_id,user_id,body) VALUES(?,?,?)").run(
    q.room.id,
    q.user.id,
    b,
  );
  s.json({ ok: true });
});

/* ---------- Site admin / owner controls (real identities are visible here only) ---------- */
const A = express.Router();
A.use(admin);
const ID =
  "u.id uid,u.nick,u.display_name dn,u.real_name,u.email,u.phone,u.student_id,u.banned";
A.get("/summary", (q, s) =>
  s.json({
    users: db.prepare("SELECT COUNT(*) n FROM users").get().n,
    banned: db.prepare("SELECT COUNT(*) n FROM users WHERE banned=1").get().n,
    posts: db
      .prepare("SELECT COUNT(*) n FROM posts WHERE status='visible'")
      .get().n,
    openReports: db
      .prepare("SELECT COUNT(*) n FROM reports WHERE status='open'")
      .get().n,
    newContacts: db
      .prepare("SELECT COUNT(*) n FROM contacts WHERE status='new'")
      .get().n,
  }),
);
A.get("/users", (q, s) =>
  s.json(
    db
      .prepare(
        "SELECT id,email,real_name,student_id,phone,nick,display_name dn,role,banned,ban_reason,created_at FROM users ORDER BY id DESC",
      )
      .all(),
  ),
);
A.post("/users/:id/ban", (q, s) => {
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(q.params.id);
  if (!u) return bad(s, "User not found.", 404);
  if (u.role === "admin") return bad(s, "You can’t ban an admin.");
  ban(u.id, q.body.ban === true, T(q, "reason").slice(0, 200));
  s.json({ ok: true });
});
A.get("/posts", (q, s) =>
  s.json(
    db
      .prepare(
        `SELECT p.id,p.category,p.title,p.body,p.status,p.created_at,${ID} FROM posts p JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 200`,
      )
      .all(),
  ),
);
A.get("/posts/:id/comments", (q, s) =>
  s.json(
    db
      .prepare(
        `SELECT c.id,c.body,c.status,c.created_at,${ID} FROM comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=? ORDER BY c.id`,
      )
      .all(q.params.id),
  ),
);
A.delete("/posts/:id", (q, s) => {
  db.prepare("UPDATE posts SET status='removed' WHERE id=?").run(q.params.id);
  s.json({ ok: true });
});
A.delete("/comments/:id", (q, s) => {
  db.prepare("UPDATE comments SET status='removed' WHERE id=?").run(
    q.params.id,
  );
  s.json({ ok: true });
});
A.delete("/messages/:id", (q, s) => {
  db.prepare("UPDATE messages SET status='removed' WHERE id=?").run(
    q.params.id,
  );
  s.json({ ok: true });
});
A.get("/rooms", (q, s) =>
  s.json(
    db
      .prepare(
        `SELECT r.id,r.name,r.created_at,(SELECT COUNT(*) FROM room_members m WHERE m.room_id=r.id AND m.status='member') members,${ID.replace(/u\./g, "u.")} FROM rooms r JOIN users u ON u.id=r.owner_id ORDER BY r.id DESC`,
      )
      .all(),
  ),
);
A.get("/rooms/:id/members", (q, s) =>
  s.json(
    db
      .prepare(
        `SELECT m.status,${ID} FROM room_members m JOIN users u ON u.id=m.user_id WHERE m.room_id=? ORDER BY m.status,m.created_at`,
      )
      .all(q.params.id),
  ),
);
A.get("/rooms/:id/messages", (q, s) =>
  s.json(
    db
      .prepare(
        `SELECT m.id,m.body,m.status,m.created_at,${ID} FROM messages m JOIN users u ON u.id=m.user_id WHERE m.group_id=? ORDER BY m.id DESC LIMIT 300`,
      )
      .all(q.params.id)
      .reverse(),
  ),
);
A.delete("/rooms/:id", (q, s) => {
  db.transaction(() => {
    db.prepare("DELETE FROM room_members WHERE room_id=?").run(q.params.id);
    db.prepare("UPDATE messages SET status='removed' WHERE group_id=?").run(
      q.params.id,
    );
    db.prepare("DELETE FROM rooms WHERE id=?").run(q.params.id);
  })();
  s.json({ ok: true });
});
A.get("/reports", (q, s) => {
  const rs = db
    .prepare(
      "SELECT r.*,u.nick rnick,u.real_name rname,u.email remail,u.phone rphone FROM reports r LEFT JOIN users u ON u.id=r.reporter_id ORDER BY (r.status='open') DESC,r.id DESC LIMIT 200",
    )
    .all();
  const U =
    "SELECT id uid,nick,display_name dn,real_name,email,phone,student_id,banned FROM users WHERE ";
  rs.forEach((r) => {
    const t =
      TB[r.target_type] &&
      db
        .prepare(`SELECT body,user_id FROM ${TB[r.target_type]} WHERE id=?`)
        .get(r.target_id);
    if (t) {
      r.text = t.body;
      r.target = db.prepare(U + "id=?").get(t.user_id);
    } else if (r.target_nick) {
      const n = r.target_nick.replace(/^@/, "");
      r.target =
        db.prepare(U + "nick=? COLLATE NOCASE").get(n) ||
        db.prepare(U + "display_name=? COLLATE NOCASE").get(n) ||
        null;
    }
  });
  s.json(rs);
});
A.post("/reports/:id", (q, s) => {
  const r = db.prepare("SELECT * FROM reports WHERE id=?").get(q.params.id);
  if (!r) return bad(s, "Report not found.", 404);
  const a = T(q, "action");
  if (!["remove", "ban", "dismiss"].includes(a))
    return bad(s, "Choose a valid report action.");
  if (a === "remove" && !TB[r.target_type])
    return bad(s, "This report does not target removable content.");
  if (a === "ban") {
    const userId = Number(q.body.user_id);
    if (!Number.isSafeInteger(userId) || userId < 1)
      return bad(s, "Choose a valid user to ban.");
    const user = db.prepare("SELECT role FROM users WHERE id=?").get(userId);
    if (!user) return bad(s, "User not found.", 404);
    if (user.role === "admin") return bad(s, "You can’t ban an admin.");
  }
  db.transaction(() => {
    if (a === "remove")
      db.prepare(
        `UPDATE ${TB[r.target_type]} SET status='removed' WHERE id=?`,
      ).run(r.target_id);
    else if (a === "ban") ban(+q.body.user_id, true, r.category);
    db.prepare("UPDATE reports SET status=?,note=? WHERE id=?").run(
      a === "dismiss" ? "dismissed" : "actioned",
      T(q, "note").slice(0, 300),
      r.id,
    );
  })();
  s.json({ ok: true });
});
A.get("/contacts", (q, s) =>
  s.json(
    db
      .prepare(
        "SELECT * FROM contacts ORDER BY (status='new') DESC,id DESC LIMIT 200",
      )
      .all(),
  ),
);
A.post("/contacts/:id", (q, s) => {
  db.prepare("UPDATE contacts SET status='done' WHERE id=?").run(q.params.id);
  s.json({ ok: true });
});
A.post("/announce", (q, s) => {
  const b = T(q, "body");
  if (!b || b.length > 600)
    return bad(s, "Write the announcement (up to 600 characters).");
  db.prepare(
    "INSERT INTO posts(user_id,category,title,body,pinned) VALUES(?,?,?,?,1)",
  ).run(q.user.id, "Events", "Official announcement", b);
  s.json({ ok: true });
});
app.use("/api/admin", A);

app.use("/api", (q, s) => bad(s, "Not found.", 404));
app.use((e, q, s, n) => {
  const status = e.status || 500;
  if (status >= 500) console.error(e);
  bad(s, status === 400 ? "Bad request." : "Something went wrong.", status);
});
const server = app.listen(PORT_NUMBER, () =>
  console.log(
    `UniVoice running on http://localhost:${PORT_NUMBER}  (admin panel: /admin.html)`,
  ),
);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
