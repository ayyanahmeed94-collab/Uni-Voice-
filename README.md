# UniVoice: build, run and launch guide

UniVoice is an anonymous, university-only social network. Students see only random nicknames. **You (the admin) see real names, student IDs, phone numbers and emails**, and can ban users, delete content, read every group chat and act on reports.

## 1. What you get

```
univoice/
  package.json        dependencies
  server.js           backend: API, database, login, admin routes
  .env.example        settings template (copy to .env)
  public/
    index.html        student site: sign up, feed, groups, report, contact
    admin.html        your control panel
    style.css         shared styles
```

Data lives in one SQLite file (`univoice.db`), created automatically on first start.

### What students can do
- **Bottom icon bar** (like Instagram): Home, Chat, a centre **+** for new posts, Groups and Profile.
- **Profiles:** tap any name or picture to open that person's profile and posts. **Share** a post or profile (copies a link that opens inside UniVoice for logged-in students).
- **Customize:** profile picture, display name and username. Each student chooses their own anonymous name or uses their real name. Phone number is required when signing up, and only you can see it.
- **Chat rooms:** any student can create a room and becomes its room admin. Others request to join, and the room admin approves, declines or removes members. As site admin you can open every room.
- **Report** and **Contact** work as before (top right).

### Upgrading from version 1
Your old `univoice.db` upgrades itself (new columns are added). Old group chats are replaced by the new rooms system, so old group messages will not show. For a clean start while testing, stop the server and delete `univoice.db`.

## 2. Build it on your computer

1. Install **Node.js 20 or 22 (LTS)** from nodejs.org. Check with `node -v`.
2. Open a terminal in the `univoice` folder and run `npm install`.
3. Copy the settings file: `cp .env.example .env` (Windows: `copy .env.example .env`).
4. Make a secret key and paste it as `JWT_SECRET` in `.env`:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
5. In `.env` set `ADMIN_EMAIL` and a long, unique `ADMIN_PASSWORD`. Your admin account is created from these on first start. Set `CONTACT_EMAIL` to the email students can write to.
6. Run `npm start`, then open http://localhost:3000.
7. Log in with your admin email and password, then open http://localhost:3000/admin.html.

If `npm install` fails on better-sqlite3, you are probably on a very new or very old Node version. Switch to Node 20 or 22 LTS and try again.

## 3. Test it before launch

1. Create two student accounts in two different browsers (or one normal and one private window).
2. Post, comment, like, and chat in a group from both.
3. From one account, report the other's post. Also try the public **Report** page while logged out.
4. In the admin panel: open the report, remove the content, ban the user, then try to use the banned account (it is blocked immediately).
5. Send a message on the **Contact** page and find it under "Messages to you".

## 4. Your admin controls

| Tab | What you can do |
|---|---|
| Reports | See who reported whom with real identities, read the content, remove it, ban the user, or dismiss |
| Users | Search by name, email, student ID or nickname. Ban (with a reason) or unban |
| Posts | See all posts with the author's real identity, delete posts, view and delete comments |
| Chat rooms | See every room and its members, read every message with real identities (including phone numbers), delete messages, or delete a whole room |
| Messages to you | Read what people send through the Contact page and reply by email |
| Announce | Publish a pinned official announcement |

Bans take effect instantly. Banned users' posts, comments and messages disappear from the site.

## 5. Launch it online

Students need a public **HTTPS** address. Pick one.

### Option A: a hosting service (easiest)
Use a Node host that supports a **persistent disk** (for example Render or Railway). SQLite stores data in a file, so without a persistent disk you would lose all data when the app restarts.

1. Put the project in a private GitHub repository. `.env` and `*.db` are already in `.gitignore`.
2. Create a new web service from the repository. Build command: `npm install`. Start command: `npm start`.
3. Add a persistent disk and set `DB_PATH` to a file on that disk, for example `/data/univoice.db`.
4. Add the environment variables from `.env.example` in the host's settings: `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CONTACT_EMAIL`, `ALLOWED_DOMAIN`, and `NODE_ENV=production`.
5. Open the URL the host gives you, log in as admin and test again.

### Option B: your own server (VPS)
1. Create an Ubuntu server and point a domain to it.
2. Install Node 20, then copy the project up and run `npm install --omit=dev`.
3. Create `.env` on the server with `NODE_ENV=production` and your real values.
4. Keep it running: `sudo npm i -g pm2 && pm2 start server.js --name univoice && pm2 save && pm2 startup`
5. Install nginx and proxy your domain to `http://127.0.0.1:3000`.
6. Get free HTTPS with certbot: `sudo certbot --nginx -d yourdomain.com`

### Before you invite students
- Set `ALLOWED_DOMAIN` to your university email domain (for example `uni.edu.pk`) so only university emails can register.
- Log in once as admin and change nothing else; keep the admin password private.
- Back up `univoice.db` regularly (copy the file daily to a safe place).

## 6. Privacy and safety (important)

This site stores real names, student IDs, phone numbers and emails, and lets you read private chats. Please:

- **Be honest with students.** Registration already shows a notice that admins can see real identities. Also add a short privacy policy and community guidelines page.
- **Do not call it "untraceable".** Say "anonymous to other students".
- **Use the access only for moderation and safety**, never to out or embarrass anyone. Keep identities confidential.
- **Get permission from your university** and check local data-protection and cyber-crime rules. I am not a lawyer, so ask someone who can advise you.
- If a report involves a threat to someone's safety, contact campus security or the authorities.

## 7. Current limits and next steps

- No email verification yet. `ALLOWED_DOMAIN` only checks the address text. Next step: send a confirmation link.
- No password reset or phone verification yet (phone numbers are collected but not checked by SMS). Only profile pictures can be uploaded; posts are text only.
- Rooms are visible to all logged-in students but joining needs the room admin's approval. Chat refreshes every 5 seconds.
- One admin account is created from `.env`. To add a second admin, change that user's `role` to `admin` in the database.
