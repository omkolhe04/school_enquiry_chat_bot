# 🏫 School Enquiry Chatbot

An AI chatbot that answers parents' and students' questions about a school — admissions, age criteria, fees, timings, transport, uniform, exams, facilities and more. Built with Node.js, Socket.io and Supabase, with a custom NLP engine that needs no paid AI API.

---

## ✨ Features

| Feature | Details |
|---|---|
| 🧠 NLP engine | Keyword + stemmed Jaccard similarity intent classifier (no external API) |
| 📚 Knowledge base | 76 ready-made school intents (`data/schoolIntents.js`) |
| 🌐 Multilingual | English, Hindi & Marathi |
| 🎙️ Voice input | Web Speech API |
| 💬 Live chat | Hands the conversation to a human admin when the bot isn't confident |
| 🛠️ Admin panel | Edit answers, view sessions, real usage charts, and a checklist of what is still sample data |
| 🏫 One settings file | Every school-specific detail lives in `config/school.json` |
| 🔒 Security | Signed, expiring admin logins, rate limits, safe-start checks in production |
| 📦 Database | Supabase (Postgres) — intents, chat logs, live chats |

---

## 📁 Project Structure

```
school-enquiry-chatbot/
├── server.js               # Express + Socket.io server
├── .env.example            # Environment variables template
│
├── data/
│   └── schoolIntents.js    # ⭐ The school knowledge base — edit answers here
│
├── config/
│   ├── school.sample.json  # Sample school profile — copy to school.json
│   ├── school.js           # Loads the school profile, fills {{PLACEHOLDERS}}
│   └── database.js         # Supabase client
├── models/                 # Supabase data-access modules
│   ├── Intent.js           # intents table
│   ├── ChatLog.js          # chat_logs + chat_messages tables
│   └── LiveChat.js         # live_chats + live_chat_messages tables
├── controllers/            # REST API logic
├── routes/                 # /api/chat, /api/admin, /api/livechat, /api/translate
├── services/
│   ├── nlpService.js       # Intent classifier
│   ├── liveChatService.js  # Live chat queue & sessions
│   ├── auth.js             # Admin login tokens
│   ├── readiness.js        # "What is still sample data?" check
│   └── translationService.js
├── scripts/
│   ├── check-school.js     # npm run check
│   └── smoke-test.js       # npm test
│
├── public/                 # Chat website (index.html, chat.js, style.css, images/)
├── public/admin/           # Admin panel + admin live chat console
│
├── supabase/
│   └── schema.sql          # Tables, functions, RLS — run once in Supabase
└── database/
    └── seed.js             # Loads data/schoolIntents.js into Supabase
```

---

## ⚙️ Setup

### Prerequisites
- Node.js 18+
- A free [Supabase](https://supabase.com) project

### 1. Install
```bash
git clone https://github.com/omkolhe04/school_enquiry_chat_bot.git
cd school_enquiry_chat_bot
npm install
```

### 2. Create the database tables
1. In your Supabase project, open **SQL Editor → New query**.
2. Paste the contents of `supabase/schema.sql` and click **Run**.

### 3. Configure `.env`
```bash
cp .env.example .env
```
Fill in:

| Variable | Where to find it |
|---|---|
| `SUPABASE_URL` | Supabase → Project Settings → API → **Project URL** |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → **service_role** key |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Admin panel login (password: 10+ characters) |
| `ADMIN_SESSION_SECRET` | A random string: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |

> The service_role key bypasses Row Level Security, so keep it server-side only (`.env` is git-ignored). RLS is enabled on every table with no policies, so the public anon key can't read or write anything.

### 3b. Add the school's details
```bash
cp config/school.sample.json config/school.json
```
Edit `config/school.json` (see [Delivering to a school](#-delivering-to-a-school)). Until this file exists the chatbot runs on sample data and says so in the admin panel.

### 4. Load the school intents
```bash
npm run seed            # adds missing intents, keeps answers edited in the admin panel
npm run seed -- --reset # deletes everything and loads it again
```

### 5. Run
```bash
npm start        # production
npm run dev      # development, auto-reload
```

| URL | Page |
|---|---|
| http://localhost:3000 | 💬 Chat website |
| http://localhost:3000/admin | 🛠️ Admin panel |
| http://localhost:3000/admin/chat | 🎧 Admin live chat console |

---

## 🏫 Delivering to a School

Everything specific to one school is in **`config/school.json`**. Nothing school-specific needs to be changed in the code.

### 1. Collect the details
Send the school the details checklist (basic information, admissions, fees, timings, facilities, website highlights, admin contact).

### 2. Fill `config/school.json`

| Section | What goes in it |
|---|---|
| `profile` | Name, board, medium, type, classes, address, Maps link, phone, WhatsApp, email, website, office hours, principal |
| `chat` | `languages` to switch on (`en`, `hi`, `mr`) and live chat hours |
| `website` | `highlights` (carousel slides, each with an optional `image` URL) and `stats` (number tiles) on the chat page. Tile icons: `calendar`, `teachers`, `book`, `students`, `bus`, `star`, `chart`, `clock` |
| `answers` | The school's own answer for any intent, by intent name. It replaces the sample answer |
| `awaitingDetails` | Intents whose answer only points parents to the office for now. Listed by `npm run check` and on the dashboard, without blocking launch |
| `brand` | `logo`, `logoMark` (square header icon), `favicon` and colours `primary`, `primaryDark`, `primaryLight`, `accent`. Put image files in `public/images/` |

Example `answers` entry:
```json
"answers": {
  "school_timings": "⏰ **School Timings:**\n\n• **Nursery – UKG:** 9:00 AM – 12:00 PM\n• **Class 1 – 10:** 8:00 AM – 2:00 PM\n\nOffice: {{OFFICE_HOURS}}"
}
```
Answers can use these placeholders, filled from `profile`: `{{SCHOOL_NAME}}`, `{{PHONE}}`, `{{WHATSAPP}}`, `{{EMAIL}}`, `{{WEBSITE}}`, `{{ADDRESS}}`, `{{MAPS_URL}}`, `{{BOARD}}`, `{{MEDIUM}}`, `{{SCHOOL_TYPE}}`, `{{CLASSES}}`, `{{ESTABLISHED}}`, `{{AFFILIATION_NO}}`, `{{OFFICE_HOURS}}`, `{{PRINCIPAL}}`, `{{PRINCIPAL_MEETING}}`, `{{ADMISSION_CONTACT}}`. A line whose placeholder is empty (for example no WhatsApp number) is hidden automatically.

Answers can also be edited later by the school staff in **Admin Panel → Intent Manager**. That edits the database directly, and `npm run seed` never overwrites those edits.

### 3. Check what is still missing
```bash
npm run check
```
It lists missing school details, answers that still contain sample fees, timings or dates, sample website content and unsafe admin settings. The same list appears as a yellow banner on the admin dashboard until everything is done.

### 4. Load the answers and test
```bash
npm run seed
npm test
npm start
```

### 5. Hand over
- Give the school the admin panel address (`/admin`), the live chat console (`/admin/chat`) and the admin login, shared privately.
- Show the staff how to edit an answer and how to take a live chat.

### Intent format
```js
{
  intentName: 'school_timings',          // unique id
  displayName: 'School Timings',         // label in the admin panel
  category: 'campus',                    // admissions | academics | fees | campus | contact | events | general
  keywords: ['timing', 'school hours'],  // matter most for short questions
  trainingPhrases: ['what are the school timings'], // matter most for long questions
  responses: ['⏰ School runs 7:45 AM – 2:15 PM…'], // one is picked at random
}
```

### Tuning
```env
CONFIDENCE_THRESHOLD=0.35   # minimum score to answer; raise for stricter matching
LIVE_CHAT_THRESHOLD=0.25    # below this, the parent is offered live chat with the school staff
```

---

## 🧠 What the Bot Knows

| Category | Topics |
|---|---|
| Admissions | Process, dates, age criteria, documents, entrance test, seats, mid-year transfer, RTE 25%, Class 11 streams, status, cancellation, campus visit, TC & certificates |
| Fees | Fee structure, payment methods, instalments, late fee, sibling concession, scholarships, other charges, transport fee |
| Academics | Classes, curriculum (CBSE/NCERT/NEP), subjects, exams, results, homework, attendance, PTMs, remedial classes, special needs, books, parent app, teachers |
| School life | Timings, holidays, uniform, canteen, phone policy, discipline, facilities, library, labs, medical, daycare, hostel (day school), bus, bus safety, pickup, safety, anti-bullying, counselling |
| Events | Sports, clubs & activities, annual events, trips & camps, Olympiads, scouts & guides |
| Contact | Phone & email, address, office hours, website, complaints, jobs |
| General | Greetings, about the school, board, medium, co-ed, principal |

---

## 🔌 API Reference

### Chat
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/chat` | `{ message, sessionId }` → bot reply with intent & confidence |
| `GET` | `/api/chat/history/:sessionId` | Messages for a session |
| `GET` | `/api/chat/sessions` | Paginated sessions (admin) |
| `GET` | `/api/chat/stats` | Totals and answered rate (admin) |
| `GET` | `/api/config` | Public school details from `config/school.json` |
| `GET` | `/school-config.js` | The same details as a script for the chat page |
| `GET` | `/api/health` | Health check |

### Admin (header `Authorization: Bearer <token>` from `/api/admin/login`; tokens expire after `ADMIN_SESSION_HOURS`)
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/admin/login` | `{ username, password }` → `{ token }` |
| `GET` | `/api/admin/intents` | List intents (`?category=fees`) |
| `POST` | `/api/admin/intents` | Create intent |
| `PUT` | `/api/admin/intents/:id` | Update intent |
| `DELETE` | `/api/admin/intents/:id` | Delete intent |
| `POST` | `/api/admin/intents/:id/toggle` | Enable / disable |
| `GET` | `/api/admin/analytics?days=7` | Questions per day and per category |
| `GET` | `/api/admin/readiness` | What is still sample data or unsafe |

### Live chat (admin)
`GET /api/livechat/queue` · `/active` · `/stats` · `/history` · `/session/:roomId` · `POST /api/livechat/session/:roomId/close`
Public: `POST /api/livechat/session/:roomId/rate` — `{ rating: 1–5, feedback }`

### Socket.io events
| Event | Direction | Description |
|---|---|---|
| `chat_message` | client → server | `{ message, sessionId, language }` |
| `bot_response` | server → client | Reply with intent, confidence, `canEscalate` |
| `request_live_chat` | client → server | Join the admin queue |
| `admin_register` / `admin_accept_chat` | admin → server | Go online / take a chat |
| `live_chat_message` | both | Message in a live chat room |
| `end_live_chat` | both | Close the chat |

---

## 🚀 Deploying (Supabase + Vercel)

1. **Supabase:** create a project (region: Mumbai), open **SQL Editor → New query**, paste `supabase/schema.sql` and **Run**. Copy the **Project URL** and a **secret key** (`sb_secret_…`; on older projects the legacy `service_role` key) from **Project Settings → API Keys**.
2. **Vercel:** **Add New → Project**, import this GitHub repository. Leave the build settings as detected (Express, no build command).
3. **Environment variables** (Vercel → Settings → Environment Variables):

| Name | Value |
|---|---|
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret key |
| `ADMIN_USERNAME` | e.g. `admin` |
| `ADMIN_PASSWORD` | 10+ characters |
| `ADMIN_SESSION_SECRET` | random string (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `TRUST_PROXY` | `1` |
| `APP_TIMEZONE` | `Asia/Kolkata` |

4. **Deploy.** On first start the app fills the empty `intents` table from `config/school.json` automatically (`AUTO_SEED`).

Vercel runs the app as a function: the chatbot, admin panel and dashboard work normally. Live chat uses WebSockets, which Vercel closes when the function reaches its maximum duration, and two people can land on different instances, so live chat is best effort there. For a reliable live chat, host on a server that keeps one long-running Node process (for example Render, Railway or a VPS) with `npm start`.

---

## 🛡️ Before Going Live

- [ ] `npm run check` shows no ❌ (school details, answers, website content, security)
- [ ] `NODE_ENV=production`: the server then refuses to start with a default or short `ADMIN_PASSWORD` or without `ADMIN_SESSION_SECRET`
- [ ] `CORS_ORIGIN` set to the school's website address, `TRUST_PROXY=1` behind a hosting proxy, `APP_TIMEZONE=Asia/Kolkata`
- [ ] `SUPABASE_SERVICE_ROLE_KEY` kept secret (never in browser code or in git)
- [ ] Served over HTTPS
- [ ] Hosting supports WebSockets and runs one instance (live chat keeps online admins in memory)

Built in: signed admin tokens that expire, rate limits on chat (30/min), login (10 per 15 min) and the whole API, a 20-messages-a-minute limit per chat connection, and admin-only session and statistics endpoints.

---

## 📄 License

MIT
