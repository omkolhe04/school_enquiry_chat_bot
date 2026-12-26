/**
 * routes/liveChat.js
 * Live chat REST API endpoints (admin-protected)
 */

const express    = require('express');
const router     = express.Router();
const {
  getQueue, getActiveChats, getStats,
  getSession, getAllChats, closeSession, rateSession,
} = require('../controllers/liveChatController');

const { adminAuth } = require('../services/auth');

// Public routes (student-facing)
router.post('/session/:roomId/rate', rateSession);

// Admin-protected routes
router.use(adminAuth);
router.get('/queue',              getQueue);
router.get('/active',             getActiveChats);
router.get('/stats',              getStats);
router.get('/history',            getAllChats);
router.get('/session/:roomId',    getSession);
router.post('/session/:roomId/close', closeSession);

module.exports = router;
