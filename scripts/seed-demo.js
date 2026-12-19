const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");

const root = path.join(__dirname, "..");
require("dotenv").config({ path: path.join(root, ".env") });

const configuredPath = process.env.DB_PATH || "univoice.db";
const dbPath = path.isAbsolute(configuredPath)
  ? configuredPath
  : path.join(root, configuredPath);

if (!fs.existsSync(dbPath)) {
  throw new Error(
    "Database not found. Start UniVoice once before seeding demo content.",
  );
}

const db = new Database(dbPath);
db.pragma("busy_timeout = 5000");
db.pragma("foreign_keys = ON");

const demoUsers = [
  {
    key: "owl",
    email: "demo-owl@example.invalid",
    realName: "Fictional demo profile 01 (not a real student)",
    studentId: "DEMO-UNI-001",
    nick: "demo_quietowl",
    displayName: "QuietOwl_27",
    color: "#59745f",
  },
  {
    key: "fox",
    email: "demo-fox@example.invalid",
    realName: "Fictional demo profile 02 (not a real student)",
    studentId: "DEMO-UNI-002",
    nick: "demo_wittyfox",
    displayName: "WittyFox_14",
    color: "#8a694e",
  },
  {
    key: "panda",
    email: "demo-panda@example.invalid",
    realName: "Fictional demo profile 03 (not a real student)",
    studentId: "DEMO-UNI-003",
    nick: "demo_sunnypanda",
    displayName: "SunnyPanda_38",
    color: "#587487",
  },
];

const roomName = "Study Break Demo";
const posts = [
  {
    author: "panda",
    category: "Events",
    title: "What would make a good campus event?",
    body: "A book swap, a board-game afternoon, or something outdoors? What would you actually make time for?",
    minutesAgo: 420,
    comments: [
      { author: "fox", body: "A low-key book swap sounds fun." },
      { author: "owl", body: "Or a board-game afternoon with snacks." },
    ],
    likes: ["owl", "fox"],
  },
  {
    author: "owl",
    category: "Funny",
    title: "The campus printer has perfect timing",
    body: "It works flawlessly until you are in a hurry. The moment you stop watching, it prints like a champion.",
    minutesAgo: 280,
    comments: [
      { author: "fox", body: "Printer: 0, me: 1 after waiting patiently." },
    ],
    likes: ["fox", "panda"],
  },
  {
    author: "fox",
    category: "Academics",
    title: "What helps you organize group projects?",
    body: "I am trying a shared checklist and one short weekly check-in. What has worked well for your groups?",
    minutesAgo: 160,
    comments: [
      {
        author: "owl",
        body: "A shared checklist makes it much easier to see what is left.",
      },
    ],
    likes: ["owl", "panda"],
  },
  {
    author: "panda",
    category: "Lost & Found",
    title: "Found a notebook near the library",
    body: "I left a plain notebook at the student help desk. Ask there if you think it might be yours.",
    minutesAgo: 68,
    comments: [
      {
        author: "owl",
        body: "Thanks for taking it somewhere safe.",
      },
    ],
    likes: ["owl", "fox"],
  },
  {
    author: "owl",
    category: "Campus Life",
    title: "A quiet spot between lectures?",
    body: "The courtyard benches are peaceful when the weather is nice. Where do you go for a little break between classes?",
    minutesAgo: 25,
    comments: [
      {
        author: "fox",
        body: "The upper floor of the library is usually calm after lunch.",
      },
      {
        author: "panda",
        body: "I like the courtyard too, especially in the morning.",
      },
    ],
    likes: ["fox", "panda"],
  },
];

const roomMessages = [
  { author: "owl", body: "Welcome to the demo study-break room!" },
  {
    author: "fox",
    body: "I like doing a short focus session, then taking a real break.",
  },
  {
    author: "panda",
    body: "A shared checklist helps me get started when a task feels big.",
  },
  {
    author: "owl",
    body: "Those are both good ideas. What are you working on this week?",
  },
];

function assertDatabaseReady() {
  const tables = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((row) => row.name),
  );
  for (const table of [
    "users",
    "posts",
    "comments",
    "likes",
    "rooms",
    "room_members",
    "messages",
  ]) {
    if (!tables.has(table)) {
      throw new Error(
        "UniVoice database schema is missing. Start the app once first.",
      );
    }
  }
  if (!db.prepare("SELECT 1 FROM users WHERE role='admin'").get()) {
    throw new Error(
      "No admin account found; refusing to seed an uninitialized database.",
    );
  }
}

function userIdsForDemoAccounts() {
  return demoUsers.flatMap((demo) => {
    const user = db
      .prepare("SELECT id FROM users WHERE email=? AND student_id=?")
      .get(demo.email, demo.studentId);
    return user ? [user.id] : [];
  });
}

function clearDemoData() {
  const userIds = userIdsForDemoAccounts();
  if (!userIds.length) return;

  const placeholders = userIds.map(() => "?").join(",");
  const roomIds = db
    .prepare(`SELECT id FROM rooms WHERE owner_id IN (${placeholders})`)
    .all(...userIds)
    .map((room) => room.id);
  const roomPlaceholders = roomIds.map(() => "?").join(",");
  const postIds = db
    .prepare(`SELECT id FROM posts WHERE user_id IN (${placeholders})`)
    .all(...userIds)
    .map((post) => post.id);

  if (postIds.length) {
    const postPlaceholders = postIds.map(() => "?").join(",");
    db.prepare(
      `DELETE FROM likes WHERE post_id IN (${postPlaceholders}) OR user_id IN (${placeholders})`,
    ).run(...postIds, ...userIds);
    db.prepare(
      `DELETE FROM comments WHERE post_id IN (${postPlaceholders}) OR user_id IN (${placeholders})`,
    ).run(...postIds, ...userIds);
    db.prepare(`DELETE FROM posts WHERE id IN (${postPlaceholders})`).run(
      ...postIds,
    );
  } else {
    db.prepare(`DELETE FROM likes WHERE user_id IN (${placeholders})`).run(
      ...userIds,
    );
    db.prepare(`DELETE FROM comments WHERE user_id IN (${placeholders})`).run(
      ...userIds,
    );
  }

  db.prepare(
    roomIds.length
      ? `DELETE FROM messages WHERE group_id IN (${roomPlaceholders}) OR user_id IN (${placeholders})`
      : `DELETE FROM messages WHERE user_id IN (${placeholders})`,
  ).run(...(roomIds.length ? [...roomIds, ...userIds] : userIds));
  db.prepare(
    roomIds.length
      ? `DELETE FROM room_members WHERE room_id IN (${roomPlaceholders}) OR user_id IN (${placeholders})`
      : `DELETE FROM room_members WHERE user_id IN (${placeholders})`,
  ).run(...(roomIds.length ? [...roomIds, ...userIds] : userIds));
  if (roomIds.length) {
    db.prepare(`DELETE FROM rooms WHERE id IN (${roomPlaceholders})`).run(
      ...roomIds,
    );
  }
  db.prepare(`DELETE FROM users WHERE id IN (${placeholders})`).run(...userIds);
}

function seedDemoData() {
  const now = Math.floor(Date.now() / 1000);
  const userIds = new Map();
  const ensureUser = db.prepare(
    "SELECT id,student_id,nick FROM users WHERE email=?",
  );
  const nickTaken = db.prepare("SELECT 1 FROM users WHERE nick=?");
  const studentIdTaken = db.prepare("SELECT 1 FROM users WHERE student_id=?");
  const insertUser = db.prepare(
    "INSERT INTO users(email,real_name,student_id,phone,pass_hash,nick,display_name,color,role,created_at) VALUES(?,?,?,'',?,?,?,?, 'student',?)",
  );

  for (const demo of demoUsers) {
    const existing = ensureUser.get(demo.email);
    if (existing) {
      if (
        existing.student_id !== demo.studentId ||
        existing.nick !== demo.nick
      ) {
        throw new Error(`Reserved demo account conflicts with ${demo.email}.`);
      }
      userIds.set(demo.key, existing.id);
      continue;
    }
    if (nickTaken.get(demo.nick)) {
      throw new Error(`Demo nickname is already in use: ${demo.nick}.`);
    }
    if (studentIdTaken.get(demo.studentId)) {
      throw new Error(`Demo student ID is already in use: ${demo.studentId}.`);
    }
    const passwordHash = bcrypt.hashSync(
      crypto.randomBytes(32).toString("hex"),
      12,
    );
    const result = insertUser.run(
      demo.email,
      demo.realName,
      demo.studentId,
      passwordHash,
      demo.nick,
      demo.displayName,
      demo.color,
      now,
    );
    userIds.set(demo.key, Number(result.lastInsertRowid));
  }

  const findPost = db.prepare(
    "SELECT id FROM posts WHERE user_id=? AND title=?",
  );
  const insertPost = db.prepare(
    "INSERT INTO posts(user_id,category,title,body,pinned,status,created_at) VALUES(?,?,?,?,0,'visible',?)",
  );
  const findComment = db.prepare(
    "SELECT 1 FROM comments WHERE post_id=? AND user_id=? AND body=?",
  );
  const insertComment = db.prepare(
    "INSERT INTO comments(post_id,user_id,body,status,created_at) VALUES(?,?,?,'visible',?)",
  );
  const insertLike = db.prepare(
    "INSERT OR IGNORE INTO likes(post_id,user_id) VALUES(?,?)",
  );
  const postIds = new Map();

  for (const post of posts) {
    const authorId = userIds.get(post.author);
    const existing = findPost.get(authorId, post.title);
    const postId = existing
      ? existing.id
      : Number(
          insertPost.run(
            authorId,
            post.category,
            post.title,
            post.body,
            now - post.minutesAgo * 60,
          ).lastInsertRowid,
        );
    postIds.set(post.title, postId);

    for (const [commentIndex, comment] of post.comments.entries()) {
      const commenterId = userIds.get(comment.author);
      if (findComment.get(postId, commenterId, comment.body)) continue;
      insertComment.run(
        postId,
        commenterId,
        comment.body,
        now - post.minutesAgo * 60 + (commentIndex + 1) * 60,
      );
    }
    for (const key of post.likes) {
      insertLike.run(postId, userIds.get(key));
    }
  }

  const ownerId = userIds.get("owl");
  let room = db
    .prepare("SELECT id FROM rooms WHERE owner_id=? AND name=?")
    .get(ownerId, roomName);
  if (!room) {
    const id = db
      .prepare(
        "INSERT INTO rooms(owner_id,name,description,created_at) VALUES(?,?,?,?)",
      )
      .run(
        ownerId,
        roomName,
        "A fictional sample room for study tips and campus questions.",
        now - 2 * 60 * 60,
      ).lastInsertRowid;
    room = { id: Number(id) };
  }
  const roomId = room.id;
  const addMember = db.prepare(
    "INSERT OR IGNORE INTO room_members(room_id,user_id,status,created_at) VALUES(?,?,'member',?)",
  );
  for (const [index, demo] of demoUsers.entries()) {
    addMember.run(roomId, userIds.get(demo.key), now - (index + 1) * 60);
  }

  const findMessage = db.prepare(
    "SELECT 1 FROM messages WHERE group_id=? AND user_id=? AND body=?",
  );
  const insertMessage = db.prepare(
    "INSERT INTO messages(group_id,user_id,body,status,created_at) VALUES(?,?,?,'visible',?)",
  );
  for (const [index, message] of roomMessages.entries()) {
    const authorId = userIds.get(message.author);
    if (findMessage.get(roomId, authorId, message.body)) continue;
    insertMessage.run(
      roomId,
      authorId,
      message.body,
      now - (roomMessages.length - index) * 4 * 60,
    );
  }

  return { profiles: userIds.size, posts: postIds.size, rooms: 1 };
}

try {
  assertDatabaseReady();
  if (process.argv[2] === "--clear") {
    db.transaction(clearDemoData)();
    console.log("Removed fictional demo accounts and their sample activity.");
  } else if (process.argv.length === 2) {
    const result = db.transaction(seedDemoData)();
    console.log(
      `Ready: ${result.profiles} fictional profiles, ${result.posts} sample posts and ${result.rooms} demo room. No real accounts were changed.`,
    );
    console.log(
      "Demo profiles have random unavailable passwords and cannot log in.",
    );
  } else {
    throw new Error("Usage: node scripts/seed-demo.js [--clear]");
  }
} catch (error) {
  console.error(`Demo data operation failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  db.close();
}
