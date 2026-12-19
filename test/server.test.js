const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { once } = require("node:events");
const Database = require("better-sqlite3");

const root = path.join(__dirname, "..");
const temporaryDirectory = fs.mkdtempSync(
  path.join(os.tmpdir(), "univoice-test-"),
);
const adminEmail = "admin@example.edu";
const adminPassword = "test-admin-password";
let child;
let baseUrl;
let databasePath;
let startupOutput = "";

async function availablePort() {
  const listener = net.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function waitForServer() {
  const deadline = Date.now() + 15000;
  let lastError;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Test server exited early.\n${startupOutput}`);
    }

    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(
    `Test server did not start: ${lastError?.message || "timeout"}\n${startupOutput}`,
  );
}

function cookieFrom(response) {
  const cookie = response.headers.get("set-cookie");
  assert.ok(cookie, "expected the server to set an authentication cookie");
  return cookie.split(";", 1)[0];
}

async function json(response) {
  return response.json();
}

before(async () => {
  const port = await availablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  databasePath = path.join(temporaryDirectory, "test.db");
  child = spawn(process.execPath, [path.join(root, "server.js")], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      JWT_SECRET: "integration-test-secret-with-enough-length",
      ADMIN_EMAIL: adminEmail,
      ADMIN_PASSWORD: adminPassword,
      ALLOWED_DOMAIN: "EXAMPLE.EDU",
      CONTACT_EMAIL: "",
      DB_PATH: databasePath,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => {
    startupOutput += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    startupOutput += chunk.toString();
  });
  await waitForServer();
});

after(async () => {
  if (child && child.exitCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    let timeout;
    await Promise.race([
      exited,
      new Promise((resolve) => {
        timeout = setTimeout(resolve, 5000);
      }),
    ]);
    clearTimeout(timeout);
  }
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

test("health, authentication boundaries, CSRF guard, and student flows", async () => {
  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.equal((await json(health)).status, "ok");
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.equal(health.headers.get("x-frame-options"), "DENY");

  const me = await fetch(`${baseUrl}/api/me`);
  assert.equal(me.status, 200);
  assert.equal(await json(me), null);

  const protectedPosts = await fetch(`${baseUrl}/api/posts`);
  assert.equal(protectedPosts.status, 401);

  const crossSite = await fetch(`${baseUrl}/api/report`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://attacker.example",
    },
    body: JSON.stringify({
      category: "Other",
      details: "This report should be rejected as cross-site.",
    }),
  });
  assert.equal(crossSite.status, 403);

  const invalidBody = await fetch(`${baseUrl}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "null",
  });
  assert.equal(invalidBody.status, 400);

  const missingBody = await fetch(`${baseUrl}/api/contact`, {
    method: "POST",
  });
  assert.equal(missingBody.status, 400);

  const invalidRegistration = await fetch(`${baseUrl}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "not-an-email" }),
  });
  assert.equal(invalidRegistration.status, 400);

  const overlongPassword = await fetch(`${baseUrl}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "student@example.edu",
      real_name: "Test Student",
      student_id: "T-100",
      phone: "+15551234567",
      password: "x".repeat(73),
      consent: true,
    }),
  });
  assert.equal(overlongPassword.status, 400);

  const registration = await fetch(`${baseUrl}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "student@example.edu",
      real_name: "Test Student",
      student_id: "T-100",
      phone: "+15551234567",
      password: "student-test-password",
      consent: true,
    }),
  });
  assert.equal(registration.status, 200);
  const studentCookie = cookieFrom(registration);
  const duplicatePhone = await fetch(`${baseUrl}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "another@example.edu",
      real_name: "Another Student",
      student_id: "T-101",
      phone: "+15551234567",
      password: "student-test-password",
      consent: true,
    }),
  });
  assert.equal(duplicatePhone.status, 409);

  const student = await fetch(`${baseUrl}/api/me`, {
    headers: { Cookie: studentCookie },
  });
  assert.equal((await json(student)).role, "student");

  const postResponse = await fetch(`${baseUrl}/api/posts`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: studentCookie,
      Origin: baseUrl,
    },
    body: JSON.stringify({
      category: "Campus Life",
      title: "Test post",
      body: "A test post for the integration suite.",
    }),
  });
  assert.equal(postResponse.status, 200);

  const invalidCategory = await fetch(`${baseUrl}/api/posts`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: studentCookie,
      Origin: baseUrl,
    },
    body: JSON.stringify({ category: "Unknown", body: "Invalid category." }),
  });
  assert.equal(invalidCategory.status, 400);

  const postsResponse = await fetch(`${baseUrl}/api/posts`, {
    headers: { Cookie: studentCookie },
  });
  const posts = await json(postsResponse);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].title, "Test post");

  const likePost = async () =>
    fetch(`${baseUrl}/api/posts/${posts[0].id}/like`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie,
        Origin: baseUrl,
      },
      body: "{}",
    });
  assert.equal((await likePost()).status, 200);
  let likedPosts = await json(
    await fetch(`${baseUrl}/api/posts`, {
      headers: { Cookie: studentCookie },
    }),
  );
  assert.equal(likedPosts[0].rc, 1);
  assert.equal(likedPosts[0].my, 1);
  assert.equal((await likePost()).status, 200);
  likedPosts = await json(
    await fetch(`${baseUrl}/api/posts`, {
      headers: { Cookie: studentCookie },
    }),
  );
  assert.equal(likedPosts[0].rc, 0);
  assert.equal(likedPosts[0].my, 0);

  const commentResponse = await fetch(
    `${baseUrl}/api/posts/${posts[0].id}/comments`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({ body: "A useful reply ✨" }),
    },
  );
  assert.equal(commentResponse.status, 200);
  const comments = await json(
    await fetch(`${baseUrl}/api/posts/${posts[0].id}/comments`, {
      headers: { Cookie: studentCookie },
    }),
  );
  assert.equal(comments.length, 1);
  assert.equal(comments[0].body, "A useful reply ✨");
  assert.equal("email" in comments[0], false);

  const profileResponse = await fetch(`${baseUrl}/api/profile`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: studentCookie,
      Origin: baseUrl,
    },
    body: JSON.stringify({
      display_name: "Study Buddy✨",
      username: "test_student_1",
    }),
  });
  assert.equal(profileResponse.status, 200);
  const updatedStudent = await json(
    await fetch(`${baseUrl}/api/me`, {
      headers: { Cookie: studentCookie },
    }),
  );
  assert.equal(updatedStudent.dn, "Study Buddy✨");
  assert.equal(updatedStudent.nick, "test_student_1");

  const missingPostComments = await fetch(`${baseUrl}/api/posts/999/comments`, {
    headers: { Cookie: studentCookie },
  });
  assert.equal(missingPostComments.status, 404);

  const badLike = await fetch(`${baseUrl}/api/posts/999/like`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: studentCookie,
      Origin: baseUrl,
    },
    body: "{}",
  });
  assert.equal(badLike.status, 404);

  const adminLogin = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = cookieFrom(adminLogin);

  const deniedAdminAccess = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Cookie: studentCookie },
  });
  assert.equal(deniedAdminAccess.status, 403);

  const adminUsers = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(adminUsers.status, 200);
  assert.equal((await json(adminUsers)).length, 2);

  const secondRegistration = await fetch(`${baseUrl}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "second@example.edu",
      real_name: "Second Student",
      student_id: "T-102",
      phone: "+15551234568",
      password: "second-test-password",
      consent: true,
    }),
  });
  assert.equal(secondRegistration.status, 200);
  const secondStudentCookie = cookieFrom(secondRegistration);
  const secondStudent = await json(
    await fetch(`${baseUrl}/api/me`, {
      headers: { Cookie: secondStudentCookie },
    }),
  );

  const roomResponse = await fetch(`${baseUrl}/api/rooms`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: studentCookie,
      Origin: baseUrl,
    },
    body: JSON.stringify({
      name: "Test room",
      description: "Integration room.",
    }),
  });
  assert.equal(roomResponse.status, 200);
  const roomId = (await json(roomResponse)).id;

  const joinResponse = await fetch(`${baseUrl}/api/rooms/${roomId}/join`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: secondStudentCookie,
      Origin: baseUrl,
    },
    body: "{}",
  });
  assert.equal(joinResponse.status, 200);
  const pendingMessages = await fetch(
    `${baseUrl}/api/rooms/${roomId}/messages`,
    { headers: { Cookie: secondStudentCookie } },
  );
  assert.equal(pendingMessages.status, 403);

  const pendingRequests = await json(
    await fetch(`${baseUrl}/api/rooms/${roomId}/manage`, {
      headers: { Cookie: studentCookie },
    }),
  );
  assert.equal(pendingRequests.requests.length, 1);
  assert.equal(pendingRequests.requests[0].uid, secondStudent.id);

  const approveRequest = await fetch(
    `${baseUrl}/api/rooms/${roomId}/requests/${secondStudent.id}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({ approve: true }),
    },
  );
  assert.equal(approveRequest.status, 200);
  const sendMessage = await fetch(
    `${baseUrl}/api/rooms/${roomId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: secondStudentCookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({ body: "Hello room ✨" }),
    },
  );
  assert.equal(sendMessage.status, 200);
  const roomMessages = await json(
    await fetch(`${baseUrl}/api/rooms/${roomId}/messages`, {
      headers: { Cookie: studentCookie },
    }),
  );
  assert.equal(roomMessages.length, 1);
  assert.equal(roomMessages[0].body, "Hello room ✨");
  assert.equal(roomMessages[0].mine, 0);

  const kickMember = await fetch(
    `${baseUrl}/api/rooms/${roomId}/kick/${secondStudent.id}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie,
        Origin: baseUrl,
      },
      body: "{}",
    },
  );
  assert.equal(kickMember.status, 200);
  const kickedJoin = await fetch(`${baseUrl}/api/rooms/${roomId}/join`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: secondStudentCookie,
      Origin: baseUrl,
    },
    body: "{}",
  });
  assert.equal(kickedJoin.status, 403);

  const backupDirectory = path.join(temporaryDirectory, "backups");
  const backup = spawnSync(
    process.execPath,
    [path.join(root, "scripts", "backup.js")],
    {
      cwd: root,
      env: {
        ...process.env,
        DB_PATH: databasePath,
        BACKUP_DIR: backupDirectory,
      },
      encoding: "utf8",
    },
  );
  assert.equal(backup.status, 0, backup.stderr);
  const backupFiles = fs.readdirSync(backupDirectory);
  assert.equal(backupFiles.length, 1);
  const backupDatabase = new Database(
    path.join(backupDirectory, backupFiles[0]),
    { readonly: true },
  );
  assert.equal(
    backupDatabase.prepare("SELECT COUNT(*) AS n FROM posts").get().n,
    1,
  );
  backupDatabase.close();

  const reportResponse = await fetch(`${baseUrl}/api/report`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: baseUrl,
    },
    body: JSON.stringify({
      category: "Other",
      details: "Please review this test post.",
      target_type: "post",
      target_id: posts[0].id,
    }),
  });
  assert.equal(reportResponse.status, 200);

  const reportListResponse = await fetch(`${baseUrl}/api/admin/reports`, {
    headers: { Cookie: adminCookie },
  });
  const reports = await json(reportListResponse);
  assert.equal(reports.length, 1);

  const removeReportedPost = await fetch(
    `${baseUrl}/api/admin/reports/${reports[0].id}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({ action: "remove" }),
    },
  );
  assert.equal(removeReportedPost.status, 200);
  const remainingPosts = await fetch(`${baseUrl}/api/posts`, {
    headers: { Cookie: studentCookie },
  });
  assert.deepEqual(await json(remainingPosts), []);

  const contactResponse = await fetch(`${baseUrl}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({
      name: "Test visitor",
      email: "visitor@example.edu",
      message: "A valid contact request.",
    }),
  });
  assert.equal(contactResponse.status, 200);
  const contactList = await json(
    await fetch(`${baseUrl}/api/admin/contacts`, {
      headers: { Cookie: adminCookie },
    }),
  );
  assert.equal(contactList.length, 1);
  assert.equal(contactList[0].email, "visitor@example.edu");
});
