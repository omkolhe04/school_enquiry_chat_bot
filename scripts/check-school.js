/**
 * scripts/check-school.js — `npm run check`
 * Lists everything that still has to be filled in before the chatbot goes live:
 * missing school details, sample answers, sample website content and unsafe settings.
 * Exit code 1 when something is missing, so it can also run in a deploy pipeline.
 */

require('dotenv').config();
const school    = require('../config/school');
const readiness = require('../services/readiness');

(async () => {
  let dbIntents = null;
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try { dbIntents = await require('../models/Intent').list(); }
    catch (err) { console.log(`(Could not read intents from Supabase: ${err.message}. Checking files only.)\n`); }
  }
  const r = readiness.check(dbIntents);
  const s = school.get();

  console.log(`\n🏫  ${s.profile.name || '(no name)'}   ·   settings file: ${s.file}\n`);
  const section = (title, items) => {
    if (!items.length) { console.log(`✅  ${title}`); return; }
    console.log(`❌  ${title}`);
    items.forEach(i => console.log(`     • ${typeof i === 'string' ? i : i}`));
  };
  section('School details', r.profile);
  section('Website highlights and statistics', r.website);
  section('Security settings', r.security);

  if (r.answers.length) {
    console.log(`❌  Answers: ${r.answers.length} of ${r.totalAnswersToReview} still contain sample information${r.checkedDatabase ? '' : ' (database not checked)'}`);
    const byCat = {};
    r.answers.forEach(a => (byCat[a.category] ||= []).push(a.intentName));
    Object.entries(byCat).forEach(([c, names]) => console.log(`     ${c.padEnd(11)} ${names.join(', ')}`));
    console.log('     → write the school\'s answer in config/school.json ("answers") or edit it in Admin Panel → Intent Manager.');
  } else {
    console.log('✅  Answers');
  }
  if (r.awaiting.length) {
    console.log(`\nℹ️   ${r.awaiting.length} answers only send parents to the office until the school sends these details:`);
    const byCat = {};
    r.awaiting.forEach(a => (byCat[a.category] ||= []).push(a.displayName));
    Object.entries(byCat).forEach(([c, names]) => console.log(`     ${c.padEnd(11)} ${names.join(', ')}`));
  }
  if (r.optional.length) {
    console.log('\nℹ️   Optional details not filled in:');
    r.optional.forEach(i => console.log(`     • ${i}`));
  }

  console.log(r.ready ? '\n🎉  Ready to hand over to the school.\n' : '\n⚠️   Not ready yet: fix the items marked ❌.\n');
  process.exit(r.ready ? 0 : 1);
})();
