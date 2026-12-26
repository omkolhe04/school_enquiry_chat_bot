/**
 * services/autoSeed.js
 * When the intents table is empty (a brand-new Supabase project), load the
 * school's intents automatically, so the admin panel works without running
 * `npm run seed` by hand. Set AUTO_SEED=false to turn this off.
 */

const Intent = require('../models/Intent');
const school = require('../config/school');

async function ensureIntents() {
  if (process.env.AUTO_SEED === 'false') return;
  try {
    const existing = await Intent.list();
    if (existing.length) return;
    const intents = school.applyAnswerOverrides(require('../data/schoolIntents'));
    await Intent.insertMany(intents);
    console.log(`🌱  Intents table was empty: loaded ${intents.length} intents for ${school.get().profile.name}.`);
  } catch (err) {
    // Two instances starting together may both try: the unique intent_name makes the second one fail harmlessly
    console.warn('Auto-seed skipped:', err.message);
  }
}

module.exports = { ensureIntents };
