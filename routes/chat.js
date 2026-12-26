/**
 * routes/chat.js
 * Public chat endpoints
 */

const express = require('express');
const router  = express.Router();
const {
  sendMessage,
  getHistory,
  getSessions,
  getStats,
} = require('../controllers/chatController');
const { adminAuth } = require('../services/auth');

// POST   /api/chat               — send a message, get NLP response
router.post('/', sendMessage);

// GET    /api/chat/stats          — global accuracy & count stats (admin only)
router.get('/stats', adminAuth, getStats);

// GET    /api/chat/sessions        — list all sessions (paginated, admin only)
router.get('/sessions', adminAuth, getSessions);

// GET    /api/chat/history/:sid   — conversation history for a session
router.get('/history/:sessionId', getHistory);

module.exports = router;
