/**
 * services/readiness.js
 * "Is this install ready to hand over to the school?"
 * Lists missing school details, answers that still contain sample data, and unsafe settings.
 * Used by `npm run check` and by the banner on the admin dashboard.
 */

const school = require('../config/school');
const auth   = require('./auth');
const SAMPLE_INTENTS = require('../data/schoolIntents');
const LEGACY = require('../data/legacySampleAnswers.json').answers;

const REQUIRED = {
  name: 'School name', board: 'Board', medium: 'Medium of instruction', type: 'School type (co-ed, girls, boys)',
  classes: 'Classes offered', address: 'Address', phone: 'Phone', email: 'Email', officeHours: 'Office hours',
};
const OPTIONAL = {
  website: 'Website', whatsapp: 'WhatsApp number', mapsUrl: 'Google Maps link', principal: 'Principal name',
  principalMeeting: 'Principal meeting hours', affiliationNo: 'Affiliation number', established: 'Year established',
};

// Answers with no school-specific facts in them (only placeholders or small talk).
const NO_FACTS = new Set([
  'greetings', 'thanks', 'goodbye', 'who_are_you', 'out_of_scope_weather', 'out_of_scope_joke',
  'contact', 'location', 'website', 'co_ed',
]);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Only these are flagged when they equal the sample: a real school can share the
// sample's board, medium or type, but never its name, phone or address.
const UNIQUE_TO_SAMPLE = new Set(['name', 'address', 'phone', 'email', 'website', 'affiliationNo', 'established', 'mapsUrl', 'whatsapp']);

/** True when these responses are a sample answer (current or from an earlier version). */
function isSampleAnswer(intentName, responses) {
  const current = SAMPLE_INTENTS.find(i => i.intentName === intentName);
  if (current && same(current.responses, responses)) return true;
  return (LEGACY[intentName] || []).some(old => same(old, responses));
}

/**
 * @param {Array|null} dbIntents intents from Supabase, or null if the database is not available
 */
function check(dbIntents = null) {
  const s = school.get();
  const p = s.profile, sp = s.sample.profile || {};
  const issues = { profile: [], optional: [], website: [], answers: [], awaiting: [], security: [] };

  if (s.isSample) issues.profile.push('config/school.json does not exist yet: the chatbot is running on SAMPLE school data.');
  for (const [k, label] of Object.entries(REQUIRED)) {
    if (!p[k]) issues.profile.push(`${label} is empty.`);
    else if (!s.isSample && UNIQUE_TO_SAMPLE.has(k) && p[k] === sp[k]) issues.profile.push(`${label} is still the sample value ("${p[k]}").`);
  }
  for (const [k, label] of Object.entries(OPTIONAL)) {
    if (!p[k]) issues.optional.push(`${label} is empty (lines that use it are hidden).`);
    else if (!s.isSample && UNIQUE_TO_SAMPLE.has(k) && p[k] === sp[k]) issues.optional.push(`${label} is still the sample value.`);
  }
  if (same(s.website.highlights, s.sample.website.highlights)) issues.website.push('Website highlights are still the sample ones.');
  if (same(s.website.stats, s.sample.website.stats)) issues.website.push('Website statistics are still the sample ones.');

  const dbByName = new Map((dbIntents || []).map(i => [i.intentName, i]));
  for (const intent of SAMPLE_INTENTS) {
    if (NO_FACTS.has(intent.intentName)) continue;
    if (s.answers[intent.intentName]) continue;                        // answered in school.json
    const db = dbByName.get(intent.intentName);
    if (db && !isSampleAnswer(intent.intentName, db.responses)) continue; // edited in the admin panel
    if (db && db.isActive === false) continue;                          // switched off on purpose
    issues.answers.push({ intentName: intent.intentName, displayName: intent.displayName, category: intent.category });
  }

  // Answered, but only with "please contact the office": not blocking, still worth collecting
  const byName = new Map(SAMPLE_INTENTS.map(i => [i.intentName, i]));
  for (const name of s.awaitingDetails) {
    const i = byName.get(name);
    if (i) issues.awaiting.push({ intentName: name, displayName: i.displayName, category: i.category });
  }

  issues.security = auth.configProblems();
  if (process.env.CORS_ORIGIN === undefined && process.env.NODE_ENV === 'production') {
    issues.security.push('CORS_ORIGIN is not set: any website can call the API.');
  }

  const ready = !issues.profile.length && !issues.website.length && !issues.answers.length && !issues.security.length;
  return {
    ready,
    usingSampleFile: s.isSample,
    checkedDatabase: !!dbIntents,
    totalAnswersToReview: SAMPLE_INTENTS.filter(i => !NO_FACTS.has(i.intentName)).length,
    ...issues,
  };
}

module.exports = { check, isSampleAnswer };
