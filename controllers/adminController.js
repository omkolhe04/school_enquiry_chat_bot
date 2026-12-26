/**
 * controllers/adminController.js
 * CRUD operations for intents + admin authentication
 */

const Intent = require('../models/Intent');
const { invalidateCache } = require('../services/nlpService');

const auth = require('../services/auth');

// ─── Admin auth middleware (signed, expiring token) ───────────────────────────
const adminAuth = auth.adminAuth;

// ─── POST /api/admin/login ────────────────────────────────────────────────────
const login = (req, res) => {
  const { username, password } = req.body || {};
  if (auth.checkCredentials(username, password)) {
    return res.json({ success: true, token: auth.issueToken(username), expiresInHours: auth.TOKEN_HOURS, message: 'Login successful' });
  }
  return res.status(401).json({ success: false, error: 'Invalid credentials.' });
};

// ─── GET /api/admin/intents ───────────────────────────────────────────────────
const getAllIntents = async (req, res) => {
  try {
    const category = req.query.category;
    const intents  = await Intent.list({ category });
    return res.json({ success: true, intents, total: intents.length });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

// ─── GET /api/admin/intents/:id ───────────────────────────────────────────────
const getIntentById = async (req, res) => {
  try {
    const intent = await Intent.findById(req.params.id);
    if (!intent) return res.status(404).json({ success: false, error: 'Intent not found.' });
    return res.json({ success: true, intent });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

// ─── POST /api/admin/intents ──────────────────────────────────────────────────
const createIntent = async (req, res) => {
  try {
    const intent = await Intent.create(req.body);
    await invalidateCache();
    return res.status(201).json({ success: true, intent, message: 'Intent created successfully.' });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ success: false, error: 'Intent name already exists.' });
    }
    return res.status(400).json({ success: false, error: err.message });
  }
};

// ─── PUT /api/admin/intents/:id ───────────────────────────────────────────────
const updateIntent = async (req, res) => {
  try {
    const intent = await Intent.update(req.params.id, req.body);
    if (!intent) return res.status(404).json({ success: false, error: 'Intent not found.' });
    await invalidateCache();
    return res.json({ success: true, intent, message: 'Intent updated successfully.' });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ success: false, error: 'Intent name already exists.' });
    }
    return res.status(400).json({ success: false, error: err.message });
  }
};

// ─── DELETE /api/admin/intents/:id ───────────────────────────────────────────
const deleteIntent = async (req, res) => {
  try {
    const intent = await Intent.remove(req.params.id);
    if (!intent) return res.status(404).json({ success: false, error: 'Intent not found.' });
    await invalidateCache();
    return res.json({ success: true, message: `Intent "${intent.intentName}" deleted.` });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

// ─── POST /api/admin/intents/:id/toggle ──────────────────────────────────────
const toggleIntent = async (req, res) => {
  try {
    const intent = await Intent.toggle(req.params.id);
    if (!intent) return res.status(404).json({ success: false, error: 'Intent not found.' });
    await invalidateCache();
    return res.json({
      success: true,
      isActive: intent.isActive,
      message: `Intent ${intent.isActive ? 'activated' : 'deactivated'}.`,
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

// ─── GET /api/admin/readiness ─────────────────────────────────────────────────
// What still has to be filled in before the chatbot is handed over to the school
const readiness = async (req, res) => {
  let dbIntents = null;
  try { dbIntents = await Intent.list(); } catch (_) { /* database not reachable: check files only */ }
  return res.json({ success: true, ...require('../services/readiness').check(dbIntents) });
};

// ─── GET /api/admin/analytics ─────────────────────────────────────────────────
// Messages per day (last N days) and questions answered per category
const analytics = async (req, res) => {
  try {
    const { getSupabase } = require('../config/database');
    const db    = getSupabase();
    const days  = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 90);
    // Days in the school's time zone (hosting servers usually run on UTC)
    const tz = process.env.APP_TIMEZONE || 'Asia/Kolkata';
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    const dayKey = (d) => fmt.format(d);                       // "2026-12-26"
    const today = new Date(`${dayKey(new Date())}T00:00:00Z`);
    const daily = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today); d.setUTCDate(today.getUTCDate() - i);
      daily.push({ date: d.toISOString().slice(0, 10), questions: 0, fallbacks: 0 });
    }
    // Fetch from 14 hours before the first day so every time zone's first day is covered
    const start = new Date(new Date(`${daily[0].date}T00:00:00Z`).getTime() - 14 * 3600e3);
    const byDate = new Map(daily.map(d => [d.date, d]));

    // Bot replies = one per question. Page through in blocks of 1,000 rows.
    for (let from = 0; from < 100000; from += 1000) {
      const { data, error } = await db.from('chat_messages').select('timestamp,intent')
        .eq('role', 'bot').gte('timestamp', start.toISOString())
        .order('id', { ascending: true }).range(from, from + 999);
      if (error) throw error;
      for (const m of data) {
        const day = byDate.get(dayKey(new Date(m.timestamp)));
        if (!day) continue;
        day.questions++;
        if (m.intent === 'fallback') day.fallbacks++;
      }
      if (data.length < 1000) break;
    }

    const { data: intents, error } = await db.from('intents').select('category,hit_count');
    if (error) throw error;
    const cat = {};
    intents.forEach(i => { cat[i.category] = (cat[i.category] || 0) + (i.hit_count || 0); });
    const categories = Object.entries(cat).map(([category, hits]) => ({ category, hits })).sort((a, b) => b.hits - a.hits);

    return res.json({ success: true, days, daily, categories });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

module.exports = { readiness, analytics, adminAuth, login, getAllIntents, getIntentById, createIntent, updateIntent, deleteIntent, toggleIntent };
