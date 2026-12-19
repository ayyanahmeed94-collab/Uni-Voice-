const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const Database = require("better-sqlite3");

const root = path.join(__dirname, "..");
const seedScript = path.join(root, "scripts", "seed-demo.js");

test("demo seeding is repeatable and cleanup preserves the admin", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "univoice-demo-"));
  const databasePath = path.join(directory, "demo.db");
  const db = new Database(databasePath);
  db.exec(`
    CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,real_name TEXT NOT NULL,student_id TEXT NOT NULL,phone TEXT DEFAULT '',pass_hash TEXT NOT NULL,nick TEXT UNIQUE NOT NULL,display_name TEXT DEFAULT '',avatar TEXT DEFAULT '',av_v INTEGER DEFAULT 0,color TEXT NOT NULL,role TEXT DEFAULT 'student',banned INTEGER DEFAULT 0,ban_reason TEXT DEFAULT '',created_at INTEGER DEFAULT(strftime('%s','now')));
    CREATE TABLE posts(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,category TEXT,title TEXT DEFAULT '',body TEXT NOT NULL,pinned INTEGER DEFAULT 0,status TEXT DEFAULT 'visible',created_at INTEGER DEFAULT(strftime('%s','now')));
    CREATE TABLE comments(id INTEGER PRIMARY KEY,post_id INTEGER NOT NULL,user_id INTEGER NOT NULL,body TEXT NOT NULL,status TEXT DEFAULT 'visible',created_at INTEGER DEFAULT(strftime('%s','now')));
    CREATE TABLE likes(post_id INTEGER,user_id INTEGER,PRIMARY KEY(post_id,user_id));
    CREATE TABLE rooms(id INTEGER PRIMARY KEY,owner_id INTEGER NOT NULL,name TEXT NOT NULL,description TEXT DEFAULT '',created_at INTEGER DEFAULT(strftime('%s','now')));
    CREATE TABLE room_members(room_id INTEGER,user_id INTEGER,status TEXT,created_at INTEGER DEFAULT(strftime('%s','now')),PRIMARY KEY(room_id,user_id));
    CREATE TABLE messages(id INTEGER PRIMARY KEY,group_id INTEGER NOT NULL,user_id INTEGER NOT NULL,body TEXT NOT NULL,status TEXT DEFAULT 'visible',created_at INTEGER DEFAULT(strftime('%s','now')));
    INSERT INTO users(email,real_name,student_id,pass_hash,nick,display_name,color,role)
      VALUES('admin@univoice.local','Site Owner','ADMIN','unused','univoice_admin','UniVoice Admin','#37624b','admin');
    INSERT INTO posts(user_id,category,title,body)
      VALUES(1,'Campus Life','Existing admin post','Keep this content.');
  `);
  db.close();

  const run = (argument) =>
    spawnSync(process.execPath, [seedScript, ...(argument ? [argument] : [])], {
      cwd: root,
      env: { ...process.env, DB_PATH: databasePath },
      encoding: "utf8",
    });

  function counts() {
    const reader = new Database(databasePath, { readonly: true });
    const result = Object.fromEntries(
      [
        "users",
        "posts",
        "comments",
        "likes",
        "rooms",
        "room_members",
        "messages",
      ].map((table) => [
        table,
        reader.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count,
      ]),
    );
    reader.close();
    return result;
  }

  try {
    const firstSeed = run();
    assert.equal(firstSeed.status, 0, firstSeed.stderr);
    const seededCounts = counts();
    assert.equal(seededCounts.users, 4);
    assert.equal(seededCounts.posts, 6);
    assert.equal(seededCounts.comments, 7);
    assert.equal(seededCounts.rooms, 1);
    assert.equal(seededCounts.room_members, 3);
    assert.equal(seededCounts.messages, 4);

    const repeatedSeed = run();
    assert.equal(repeatedSeed.status, 0, repeatedSeed.stderr);
    assert.deepEqual(counts(), seededCounts);

    const cleared = run("--clear");
    assert.equal(cleared.status, 0, cleared.stderr);
    assert.deepEqual(counts(), {
      users: 1,
      posts: 1,
      comments: 0,
      likes: 0,
      rooms: 0,
      room_members: 0,
      messages: 0,
    });
    const reader = new Database(databasePath, { readonly: true });
    assert.equal(
      reader.prepare("SELECT title FROM posts WHERE user_id=1").get().title,
      "Existing admin post",
    );
    reader.close();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
