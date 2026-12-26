/**
 * database/seed.js
 * Load the school's intents into Supabase.
 *
 *   npm run seed            add intents that are missing, and update intents that have
 *                           an answer in config/school.json or still hold an unedited
 *                           sample answer. Answers edited in the admin panel are kept.
 *   npm run seed -- --reset delete ALL intents and load them again from
 *                           data/schoolIntents.js + config/school.json
 *                           (admin-panel edits are lost).
 */

require('dotenv').config();
const Intent = require('../models/Intent');
const school = require('../config/school');
const { isSampleAnswer } = require('../services/readiness');

const INTENTS = school.applyAnswerOverrides(require('../data/schoolIntents'));
const RESET   = process.argv.includes('--reset');

async function seed() {
  try {
    console.log('✅  Using Supabase project:', process.env.SUPABASE_URL);
    console.log(`🏫  School profile: ${school.get().profile.name}${school.get().isSample ? '  (SAMPLE data — create config/school.json)' : ''}`);

    if (RESET) {
      await Intent.deleteAll();
      const inserted = await Intent.insertMany(INTENTS);
      console.log(`🗑️   Cleared all intents and loaded ${inserted.length} again.`);
    } else {
      const existing = new Map((await Intent.list()).map(i => [i.intentName, i]));
      const overrides = school.get().answers;
      const missing = INTENTS.filter(i => !existing.has(i.intentName));
      if (missing.length) await Intent.insertMany(missing);

      let updated = 0;
      for (const intent of INTENTS) {
        const row = existing.get(intent.intentName);
        if (!row || JSON.stringify(row.responses) === JSON.stringify(intent.responses)) continue;
        // Update when school.json has an answer, or when the stored answer is an unedited sample
        // from an earlier version. Answers edited in the admin panel are never touched.
        if (overrides[intent.intentName] || isSampleAnswer(intent.intentName, row.responses)) {
          await Intent.update(row._id, { responses: intent.responses });
          updated++;
        }
      }
      console.log(`🌱  Added ${missing.length} missing intents, updated ${updated} (school.json answers and unedited sample answers), kept ${existing.size - updated} as they are.`);
    }

    const categories = {};
    INTENTS.forEach(({ category }) => { categories[category] = (categories[category] || 0) + 1; });
    console.log('📊  Intents per category:');
    Object.entries(categories).forEach(([cat, count]) => console.log(`    ${cat.padEnd(12)} : ${count}`));
    console.log('\n✨  Done. Run "npm run check" to see what still needs the school\'s details.');
  } catch (err) {
    console.error('❌  Seed failed:', err.message || err);
    process.exitCode = 1;
  }
}

seed();
