# UniVoice: build, run and launch guide

UniVoice is an anonymous, university-only social network. Students see only random nicknames. **You (the admin) see real names, student IDs, phone numbers and emails**, and can ban users, delete content, read every group chat and act on reports.

## 1. What you get

```
univoice/
  package.json        dependencies
  server.js           backend: API, database, login, admin routes
  .env.example        settings template (copy to .env)
  scripts/backup.js   consistent SQLite backup command
  scripts/seed-demo.js add or remove fictional demo posts and chat
  test/               isolated API integration tests
  .github/workflows/  CI checks on Node.js 20 and 22
  public/
    index.html        student site: sign up, feed, groups, report, contact
    admin.html        your control panel
    style.css         shared styles
    emoji-picker.js   reusable emoji picker for writing fields
```

Data lives in one SQLite file (`univoice.db`), created automatically on first start. The app expects one server instance and a persistent disk; it is not configured for multi-instance hosting.

### What students can do

- **Bottom icon bar** (like Instagram): Home, Chat, a centre **+** for new posts, Groups and Profile.
- **Profiles:** tap any name or picture to open that person's profile and posts. **Share** a post or profile (copies a link that opens inside UniVoice for logged-in students).
- **Customize:** profile picture, display name and username. Each student chooses their own anonymous name or uses their real name. Phone number is required when signing up, and only you can see it.
- **Chat rooms:** any student can create a room and becomes its room admin. Others request to join, and the room admin approves, declines or removes members. As site admin you can open every room.
- **Emoji picker:** add emojis to posts, replies, room chats, group details, reports, contact messages and announcements.
- **Report** and **Contact** work as before (top right).

### Upgrading an existing database

The app adds missing profile columns and query indexes on startup. Back up the database before deploying an update. Old group chats from version 1 are replaced by the rooms system, so old group messages will not show.

## 2. Build it on your computer

1. Install **Node.js 20 or 22 (LTS)** from nodejs.org. Check with `node -v`.
2. Open a terminal in the `univoice` folder and run `npm ci` to install the locked dependency versions.
3. Copy the settings file: `cp .env.example .env` (Windows: `copy .env.example .env`).
4. Generate a secret key and set `JWT_SECRET` in `.env`:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
5. Set `ADMIN_EMAIL` and a unique password between 8 and 72 UTF-8 bytes. The admin account is created from these on first start; changing the environment password later does not reset an existing account. Set `CONTACT_EMAIL` and, before launch, `ALLOWED_DOMAIN` to your university email domain.
6. Run `npm start`, then open http://localhost:3000.
7. Log in with your admin email and password, then open http://localhost:3000/admin.html.

To make a local presentation feel populated, run `npm run demo:seed` after the first start. It adds fictional demo profiles, posts, reactions, comments and one chat room; it does not change the admin account. Demo profiles use reserved `.invalid` email addresses and random, unavailable passwords. Remove only this sample content with `npm run demo:clear`. Both commands use the same `DB_PATH` as the app.

If `npm ci` fails on better-sqlite3, you are probably on a very new or very old Node version. Switch to Node 20 or 22 LTS and try again.
If you deploy behind a reverse proxy, set `TRUST_PROXY` to the exact number of trusted proxy hops (commonly `1`). Keep it `false` when the app is directly exposed.

## 3. Test it before launch

Run the automated API and backup checks against a temporary database:

```sh
npm test
```

The test suite does not use or clear your real `univoice.db`. Before launch, also manually test two student accounts, posting and chat, reporting while logged out, moderation, and the contact form.

The demo seed/clear commands are also tested against a temporary database for repeatability and safe cleanup.

## 4. Backups

Create a consistent SQLite backup (including committed WAL data) with:

```sh
npm run db:backup
```

Backups are written to the ignored `backups/` directory by default. Set `BACKUP_DIR` to another private location if needed. Restrict access to backups because they contain the same personal information as the live database. Copy backups off the server and periodically verify that one can be restored. Stop the app before restoring a backup.

## 5. Your admin controls

| Tab             | What you can do                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Reports         | See who reported whom with real identities, read the content, remove it, ban the user, or dismiss                                          |
| Users           | Search by name, email, student ID or nickname. Ban (with a reason) or unban                                                                |
| Posts           | See all posts with the author's real identity, delete posts, view and delete comments                                                      |
| Chat rooms      | See every room and its members, read every message with real identities (including phone numbers), delete messages, or delete a whole room |
| Messages to you | Read what people send through the Contact page and reply by email                                                                          |
| Announce        | Publish a pinned official announcement                                                                                                     |

Bans take effect instantly. Banned users' posts, comments and messages disappear from the site.

## 6. Launch it online

Students need a public **HTTPS** address. Use one app instance with a persistent disk. The in-memory rate limiter and SQLite database are not shared across multiple app instances.

### Option A: a hosting service (easiest)

Use a Node host that supports a **persistent disk** (for example Render or Railway). SQLite stores data in a file, so without a persistent disk you would lose all data when the app restarts.

1. Put the project in a private GitHub repository. `.env` and `*.db` are already in `.gitignore`.
2. Create a new web service from the repository. Build command: `npm ci`. Start command: `npm start`.
3. Add a persistent disk and set `DB_PATH` to a file on that disk, for example `/data/univoice.db`.
4. Add the environment variables from `.env.example` in the host's settings: `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CONTACT_EMAIL`, `ALLOWED_DOMAIN`, `TRUST_PROXY=1`, and `NODE_ENV=production`.
5. Open the URL the host gives you, log in as admin and test again.

### Option B: your own server (VPS)

1. Create an Ubuntu server and point a domain to it.
2. Install Node 20, then copy the project up and run `npm ci --omit=dev`.
3. Create `.env` on the server with `NODE_ENV=production` and your real values.
4. Keep it running: `sudo npm i -g pm2 && pm2 start server.js --name univoice && pm2 save && pm2 startup`
5. Install nginx and proxy your domain to `http://127.0.0.1:3000`.
6. Get free HTTPS with certbot: `sudo certbot --nginx -d yourdomain.com`

### Before you invite students

- Set `ALLOWED_DOMAIN` to your university email domain (for example `uni.edu.pk`) so only university emails can register.
- Log in once as admin and change nothing else; keep the admin password private.
- Schedule `npm run db:backup` and retain encrypted/off-server copies according to your university's retention policy.

## 7. Privacy and safety (important)

This site stores real names, student IDs, phone numbers and emails, and lets you read private chats. Please:

- **Be honest with students.** Registration already shows a notice that admins can see real identities. Also add a short privacy policy and community guidelines page.
- **Do not call it "untraceable".** Say "anonymous to other students".
- **Use the access only for moderation and safety**, never to out or embarrass anyone. Keep identities confidential.
- **Get permission from your university** and check local data-protection and cyber-crime rules. I am not a lawyer, so ask someone who can advise you.
- If a report involves a threat to someone's safety, contact campus security or the authorities.

## 8. Production readiness limits

- No email verification yet. `ALLOWED_DOMAIN` only checks the address text. Next step: send a confirmation link.
- No password reset or phone verification yet (phone numbers are collected but not checked by SMS). Only profile pictures can be uploaded; posts are text only.
- Rooms are visible to all logged-in students but joining needs the room admin's approval. Chat refreshes every 5 seconds.
- One admin account is created from `.env`. There is no admin-management screen for promoting additional accounts.
- Before a real university launch, add a reviewed privacy policy, community guidelines, a data-retention/deletion process, email verification, and a tested recovery plan. Obtain university approval and an independent security review; this app is not a substitute for those steps.
