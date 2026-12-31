/**
 * server.js — v2.0
 * School Enquiry Chatbot — Main Application Entry Point
 * ─────────────────────────────────────────────────────────────────────────────
 * Features:
 *   · REST API  (chat, admin, live-chat, translation)
 *   · Socket.io real-time (bot chat + LIVE CHAT with admin)
 *   · Multilingual support via Translation Service
 *   · Live Chat escalation when confidence < threshold
 * ─────────────────────────────────────────────────────────────────────────────
 */

require('dotenv').config();

const express        = require('express');
const http           = require('http');
const { Server }     = require('socket.io');
const cors           = require('cors');
const path           = require('path');

const connectDB          = require('./config/database');
const chatRoutes         = require('./routes/chat');
const adminRoutes        = require('./routes/admin');
const liveChatRoutes     = require('./routes/liveChat');
const translationRoutes  = require('./routes/translation');

const { classifyIntent }       = require('./services/nlpService');
const { translateToEnglish, translateFromEnglish, detectLanguage } = require('./services/translationService');
const liveChatService          = require('./services/liveChatService');

const ChatLog  = require('./models/ChatLog');
const auth     = require('./services/auth');
const school   = require('./config/school');
const rateLimit = require('express-rate-limit');
const { ensureIntents } = require('./services/autoSeed');

// A failed database call must never take the whole server down
process.on('unhandledRejection', (err) => console.error('[Unhandled]', err && err.message ? err.message : err));

// On Vercel the app runs as a function: no app.listen, no process.exit
const ON_VERCEL = !!process.env.VERCEL;

// ─── Configuration ─────────────────────────────────────────────────────────────
const PORT                  = process.env.PORT || 3000;
const LIVE_CHAT_THRESHOLD   = parseFloat(process.env.LIVE_CHAT_THRESHOLD)   || 0.25;
const CONFIDENCE_THRESHOLD  = parseFloat(process.env.CONFIDENCE_THRESHOLD)  || 0.20;

// ─── App setup ─────────────────────────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);
// Allowed origins for the API and sockets: comma-separated in CORS_ORIGIN, or any origin if unset
const CORS_ORIGIN = process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map(s => s.trim()) : '*';
const io     = new Server(server, {
  cors: { origin: CORS_ORIGIN, methods: ['GET', 'POST'] },
  pingTimeout:  60000,
  pingInterval: 25000,
});

app.get("/admin/chat", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin", "adminChat.html"));
});

app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin", "admin-panel.html"));
});

// ─── Middleware ────────────────────────────────────────────────────────────────
// Behind a host's proxy (Render, Railway, nginx…) this makes rate limits see the real visitor IP
if (process.env.TRUST_PROXY) app.set('trust proxy', parseInt(process.env.TRUST_PROXY, 10) || 1);
app.disable('x-powered-by');

// Unsafe admin settings in production: on Vercel, explain on every page instead of crashing
const problems = auth.configProblems();
if (problems.length && process.env.NODE_ENV === 'production' && ON_VERCEL) {
  app.use((req, res) => res.status(503).type('text/plain').send(
    `The chatbot is not configured yet. Set these environment variables in your hosting dashboard and redeploy:\n\n${problems.map(p => '• ' + p).join('\n')}`));
}
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json({ limit: '100kb' }));

// Rate limits: stop one visitor from flooding the bot or guessing the admin password
const limit = (windowMinutes, max, message) => rateLimit({
  windowMs: windowMinutes * 60 * 1000, max, standardHeaders: true, legacyHeaders: false,
  message: { success: false, error: message },
});
app.use('/api/admin/login', limit(15, 10, 'Too many login attempts. Try again in 15 minutes.'));
app.use('/api/chat',        limit(1, 30, 'Too many messages. Please wait a minute.'));
app.use('/api/translate',   limit(1, 60, 'Too many requests. Please wait a minute.'));
app.use('/api',             limit(1, 300, 'Too many requests. Please wait a minute.'));
app.use(express.urlencoded({ extended: true }));

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// ─── REST Routes ───────────────────────────────────────────────────────────────
app.use('/api/chat',       chatRoutes);
app.use('/api/admin',      adminRoutes);
app.use('/api/livechat',   liveChatRoutes);
app.use('/api/translate',  translationRoutes);

// Public school details for the website — from config/school.json
app.get('/api/config', (req, res) => {
  res.json({ success: true, school: school.publicConfig() });
});

// Same details as a script, so the page can draw them before it first paints
app.get('/school-config.js', (req, res) => {
  res.type('application/javascript').set('Cache-Control', 'no-cache')
    .send(`window.SCHOOL = ${JSON.stringify(school.publicConfig()).replace(/</g, '\\u003c')};`);
});

app.get('/api/health', (req, res) => {
  res.json({
    status:    'ok',
    service:   'School Enquiry Chatbot API v3.0',
    features:  ['nlp', 'voice', 'multilingual', 'live-chat'],
    timestamp: new Date().toISOString(),
  });
});

// ─── Utility ───────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ══════════════════════════════════════════════════════════════════════════════
//  SOCKET.IO EVENT HANDLING
// ══════════════════════════════════════════════════════════════════════════════

io.on('connection', (socket) => {
  console.log(`🔌  Client connected: ${socket.id}`);

  // ────────────────────────────────────────────────────────────────────────────
  // FEATURE A: Standard Bot Chat (with multilingual support)
  // Event: chat_message { message, sessionId, userId?, language? }
  // ────────────────────────────────────────────────────────────────────────────
  // Simple per-connection flood guard: at most 20 questions a minute
  const recent = [];
  socket.on('chat_message', async ({ message, sessionId, userId = 'anonymous', language = 'en' } = {}) => {
    if (typeof message !== 'string' || !message.trim() || !sessionId) return;
    const now = Date.now();
    while (recent.length && now - recent[0] > 60000) recent.shift();
    if (recent.length >= 20) {
      socket.emit('bot_response', { message: 'You are sending messages too quickly. Please wait a moment.', intent: 'rate_limited', confidence: 0, isFallback: true, timestamp: new Date().toISOString() });
      return;
    }
    recent.push(now);
    if (message.length > 500) message = message.slice(0, 500);

    try {
      const originalMessage = message.trim();

      // ── Step 1: Translate user input → English (for NLP) ──────────────────
      let englishMessage = originalMessage;
      if (language && language !== 'en') {
        englishMessage = await translateToEnglish(originalMessage, language);
        console.log(`[i18n] ${language} → en: "${originalMessage}" → "${englishMessage}"`);
      }

      // ── Step 2: Run NLP classification ────────────────────────────────────
      const nlpResult = await classifyIntent(englishMessage);

      // ── Step 3: Typing animation ───────────────────────────────────────────
      socket.emit('bot_typing', true);
      await sleep(400 + Math.random() * 500);
      socket.emit('bot_typing', false);

      // ── Step 4: Check if escalation to live chat is needed ─────────────────
      const shouldEscalate = nlpResult.isFallback || nlpResult.confidence < LIVE_CHAT_THRESHOLD;

      // ── Step 5: Translate bot response → user's language ──────────────────
      let responseText = nlpResult.response;
      if (language && language !== 'en') {
        responseText = await translateFromEnglish(nlpResult.response, language);
      }

      // ── Step 6: Emit response ──────────────────────────────────────────────
      socket.emit('bot_response', {
        message:       responseText,
        originalEn:    nlpResult.response,
        intent:        nlpResult.intent,
        displayName:   nlpResult.displayName,
        confidence:    nlpResult.confidence,
        entities:      nlpResult.entities,
        isFallback:    nlpResult.isFallback,
        canEscalate:   shouldEscalate,
        language,
        timestamp:     new Date().toISOString(),
      });

      // ── Step 7: Persist to Supabase ────────────────────────────────────────
      await persistChatLog(sessionId, userId, originalMessage, nlpResult, language);

    } catch (err) {
      console.error('[Socket] chat_message error:', err);
      socket.emit('bot_response', {
        message:    'Sorry, something went wrong. Please try again! 🙏',
        intent:     'error',
        confidence: 0,
        isFallback: true,
        timestamp:  new Date().toISOString(),
      });
    }
  });

  // ────────────────────────────────────────────────────────────────────────────
  // FEATURE B: Request Live Chat (student escalates to human admin)
  // Event: request_live_chat { sessionId, userId?, studentName?, language?, triggerMessage?, triggerConfidence? }
  // ────────────────────────────────────────────────────────────────────────────
  socket.on('request_live_chat', async ({
    sessionId,
    userId        = 'anonymous',
    studentName   = 'Student',
    language      = 'en',
    triggerMessage     = '',
    triggerConfidence  = 0,
  }) => {
    try {
      // Create a queued session in Supabase
      const chat = await liveChatService.createSession({
        studentSocketId: socket.id,
        studentId:       userId,
        studentName,
        sessionId,
        language,
        triggerMessage,
        triggerConfidence,
      });

      // Student joins the live chat room
      socket.join(chat.roomId);
      socket.liveChatRoomId = chat.roomId;

      // Notify the student
      socket.emit('live_chat_queued', {
        roomId:   chat.roomId,
        position: 1,
        message:  'You are now in the queue. An admin will join shortly...',
      });

      // Broadcast new chat request to ALL connected admin sockets
      io.to('admin_room').emit('new_chat_request', {
        roomId:           chat.roomId,
        studentName,
        triggerMessage,
        triggerConfidence,
        language,
        queuedAt:         new Date().toISOString(),
      });

      // Check if an admin is immediately available
      const availableAdmin = liveChatService.getAvailableAdmin();
      if (availableAdmin) {
        io.to('admin_room').emit('admin_alert', {
          type:    'new_chat',
          message: `New chat from ${studentName}`,
          roomId:  chat.roomId,
        });
      }

      console.log(`[LiveChat] Queued: ${chat.roomId} — Student: ${studentName}`);
    } catch (err) {
      console.error('[Socket] request_live_chat error:', err);
      socket.emit('live_chat_error', { message: 'Could not create live chat session. Please try again.' });
    }
  });

  // ────────────────────────────────────────────────────────────────────────────
  // FEATURE B: Admin registers (joins admin_room)
  // Event: admin_register { adminId, adminName, token }
  // ────────────────────────────────────────────────────────────────────────────
  socket.on('admin_register', ({ adminId, adminName, token }) => {
    // Validate the signed admin session token
    if (!auth.verifyToken(token)) {
      socket.emit('admin_auth_error', { message: 'Session expired or invalid. Please log in again.' });
      return;
    }

    liveChatService.registerAdmin(socket.id, adminId, adminName);
    socket.join('admin_room');
    socket.adminId   = adminId;
    socket.adminName = adminName;
    socket.isAdmin   = true;

    socket.emit('admin_registered', { message: `Welcome, ${adminName}! You are now online.` });

    // Send current queue to new admin
    liveChatService.getQueue()
      .then(queue => socket.emit('chat_queue_update', { queue }))
      .catch(err => console.error('[LiveChat] getQueue error:', err.message));

    console.log(`[LiveChat] Admin online: ${adminName} (${socket.id})`);
  });

  // ────────────────────────────────────────────────────────────────────────────
  // FEATURE B: Admin accepts a queued chat
  // Event: admin_accept_chat { roomId }
  // ────────────────────────────────────────────────────────────────────────────
  socket.on('admin_accept_chat', async ({ roomId }) => {
    if (!socket.isAdmin) return;

    try {
      const chat = await liveChatService.acceptSession(
        roomId, socket.id, socket.adminId, socket.adminName
      );

      // Admin joins the room
      socket.join(roomId);
      socket.currentRoom = roomId;

      // Notify the student that admin has joined
      io.to(roomId).emit('admin_joined', {
        adminName: socket.adminName,
        message:   `${socket.adminName} has joined the chat. How can I help you?`,
        roomId,
        timestamp: new Date().toISOString(),
      });

      // Confirm to admin with full chat history
      socket.emit('live_chat_accepted', {
        roomId,
        chat,
        message: `You are now chatting with ${chat.studentName}`,
      });

      // Update queue for all admins
      const queue = await liveChatService.getQueue();
      io.to('admin_room').emit('chat_queue_update', { queue });

      console.log(`[LiveChat] ${socket.adminName} accepted ${roomId}`);
    } catch (err) {
      console.error('[Socket] admin_accept_chat error:', err);
      socket.emit('live_chat_error', { message: err.message });
    }
  });

  // ────────────────────────────────────────────────────────────────────────────
  // FEATURE B: Live chat message (both student and admin)
  // Event: live_chat_message { roomId, text, lang? }
  // ────────────────────────────────────────────────────────────────────────────
  socket.on('live_chat_message', async ({ roomId, text, lang = 'en' }) => {
    if (!roomId || !text?.trim()) return;

    try {
      const isAdmin      = socket.isAdmin === true;
      const sender       = isAdmin ? 'admin' : 'student';
      const senderName   = isAdmin ? (socket.adminName || 'Admin') : 'Student';

      // Persist message
      await liveChatService.addMessage(roomId, { sender, senderName, text: text.trim(), lang });

      // Broadcast to everyone in the room
      io.to(roomId).emit('live_message_received', {
        sender,
        senderName,
        text:      text.trim(),
        lang,
        roomId,
        timestamp: new Date().toISOString(),
        isAdmin,
      });

    } catch (err) {
      console.error('[Socket] live_chat_message error:', err);
      socket.emit('live_chat_error', { message: 'Message could not be sent. Please try again.' });
    }
  });

  // ────────────────────────────────────────────────────────────────────────────
  // FEATURE B: Typing indicator for live chat
  // Event: live_typing { roomId, isTyping }
  // ────────────────────────────────────────────────────────────────────────────
  socket.on('live_typing', ({ roomId, isTyping }) => {
    socket.to(roomId).emit('live_typing_indicator', {
      isTyping,
      sender: socket.isAdmin ? 'admin' : 'student',
    });
  });

  // ────────────────────────────────────────────────────────────────────────────
  // FEATURE B: End live chat
  // Event: end_live_chat { roomId }
  // ────────────────────────────────────────────────────────────────────────────
  socket.on('end_live_chat', async ({ roomId }) => {
    try {
      const closer = socket.isAdmin ? (socket.adminName || 'Admin') : 'Student';
      await liveChatService.closeSession(roomId, closer);

      io.to(roomId).emit('live_chat_ended', {
        roomId,
        message:   'The chat has been ended. Thank you!',
        closedBy:  closer,
        timestamp: new Date().toISOString(),
      });

      // Update admin queue
      const queue = await liveChatService.getQueue();
      io.to('admin_room').emit('chat_queue_update', { queue });

      console.log(`[LiveChat] Ended: ${roomId} by ${closer}`);
    } catch (err) {
      console.error('[Socket] end_live_chat error:', err);
    }
  });

  // ────────────────────────────────────────────────────────────────────────────
  // FEATURE B: Admin sends a note/internal message
  // Event: admin_internal_note { roomId, note }
  // ────────────────────────────────────────────────────────────────────────────
  socket.on('admin_internal_note', async ({ roomId, note }) => {
    if (!socket.isAdmin || !roomId || !note) return;
    await liveChatService.addMessage(roomId, {
      sender:     'system',
      senderName: `Admin Note (${socket.adminName})`,
      text:       `📝 ${note}`,
      lang:       'en',
    });
    // Only visible to admins
    socket.emit('internal_note_saved', { roomId, note });
  });

  // ────────────────────────────────────────────────────────────────────────────
  // DISCONNECT
  // ────────────────────────────────────────────────────────────────────────────
  socket.on('disconnect', async () => {
    console.log(`❌  Client disconnected: ${socket.id}`);

    // If an admin disconnects, close their active chat
    if (socket.isAdmin) {
      liveChatService.unregisterAdmin(socket.id);
      if (socket.currentRoom) {
        try {
          await liveChatService.closeSession(socket.currentRoom, 'Admin disconnected');
          io.to(socket.currentRoom).emit('live_chat_ended', {
            roomId:   socket.currentRoom,
            message:  'Admin disconnected. Chat has ended. You can request a new chat.',
            closedBy: 'system',
          });
        } catch (_) {}
      }
      // Update queue for remaining admins
      try {
        const queue = await liveChatService.getQueue();
        io.to('admin_room').emit('chat_queue_update', { queue });
      } catch (err) { console.error('[LiveChat] getQueue error:', err.message); }
    }

    // If a student disconnects from live chat, notify admin
    if (socket.liveChatRoomId) {
      io.to(socket.liveChatRoomId).emit('live_typing_indicator', { isTyping: false, sender: 'student' });
      socket.to('admin_room').emit('student_disconnected', { roomId: socket.liveChatRoomId });
    }
  });
});

// ─── DB helper ─────────────────────────────────────────────────────────────────
async function persistChatLog(sessionId, userId, message, nlpResult, language) {
  try {
    await ChatLog.logExchange({ sessionId, userId, userText: message, nlpResult });
  } catch (err) {
    console.error('[DB] persistChatLog error:', err.message);
  }
}

// ─── Start server ──────────────────────────────────────────────────────────────
if (problems.length) {
  const msg = problems.map(p => '   • ' + p).join('\n');
  if (process.env.NODE_ENV === 'production') {
    console.error(`\n❌  Not starting: fix these settings in your environment first:\n${msg}\n`);
    if (!ON_VERCEL) process.exit(1);
    // On Vercel the guard registered at the top shows the reason on every page
  } else {
    console.warn(`\n⚠️   Admin settings are not safe for real use:\n${msg}\n`);
  }
}
if (school.get().isSample) {
  console.warn('⚠️   config/school.json not found: running with SAMPLE school data. Run "npm run check".\n');
}

if (ON_VERCEL) {
  // Check the database and load the intents on first start (does not block requests)
  connectDB({ exitOnError: false }).then(ok => ok && ensureIntents()).catch(err => console.error(err.message));
} else {
  (async () => {
    await connectDB();
    await ensureIntents();
    server.listen(PORT, () => {
      console.log('\n╔══════════════════════════════════════════════════════╗');
      console.log('║   🏫  School Enquiry Chatbot v3.0 — RUNNING           ║');
      console.log('╠══════════════════════════════════════════════════════╣');
      console.log(`║   🌐  Chat UI       → http://localhost:${PORT}             ║`);
      console.log(`║   🛠️   Admin Panel   → http://localhost:${PORT}/admin       ║`);
      console.log(`║   💬  Admin Chat    → http://localhost:${PORT}/admin/chat   ║`);
      console.log(`║   🔌  API Base      → http://localhost:${PORT}/api         ║`);
      console.log('╚══════════════════════════════════════════════════════╝\n');
    });
  })();
}

// Vercel uses the HTTP server (with Socket.io attached) as the function handler
module.exports = server;
module.exports.app = app;
module.exports.io  = io;
