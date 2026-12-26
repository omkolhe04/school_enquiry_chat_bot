/**
 * config/school.js
 * Loads the school profile: everything that is specific to one school.
 *
 *   config/school.json         ← the real school's details (create it from the sample)
 *   config/school.sample.json  ← sample data, used only when school.json does not exist
 *
 * SCHOOL_NAME, SCHOOL_PHONE, SCHOOL_EMAIL, SCHOOL_WEBSITE and SCHOOL_ADDRESS in
 * the environment still override the file, for older installs.
 */

const fs   = require('fs');
const path = require('path');

const SAMPLE_PATH = path.join(__dirname, 'school.sample.json');
const REAL_PATH   = process.env.SCHOOL_CONFIG
  ? path.resolve(process.env.SCHOOL_CONFIG)
  : path.join(__dirname, 'school.json');

const ENV_OVERRIDES = {
  name: 'SCHOOL_NAME', phone: 'SCHOOL_PHONE', email: 'SCHOOL_EMAIL',
  website: 'SCHOOL_WEBSITE', address: 'SCHOOL_ADDRESS',
};

// Placeholder → profile field. Used in answers as {{PLACEHOLDER}}.
const PLACEHOLDERS = {
  SCHOOL_NAME: 'name', SHORT_NAME: 'shortName', TAGLINE: 'tagline', ESTABLISHED: 'established',
  BOARD: 'board', AFFILIATION_NO: 'affiliationNo', UDISE_NO: 'udise', MEDIUM: 'medium', SCHOOL_TYPE: 'type',
  CLASSES: 'classes', ADDRESS: 'address', MAPS_URL: 'mapsUrl', PHONE: 'phone', WHATSAPP: 'whatsapp',
  EMAIL: 'email', WEBSITE: 'website', OFFICE_HOURS: 'officeHours', PRINCIPAL: 'principal',
  PRINCIPAL_MEETING: 'principalMeeting', ADMISSION_CONTACT: 'admissionContact',
};

// Literal references so hosting bundlers (for example Vercel) include these files
try { require.resolve('./school.json'); } catch (_) { /* not created yet */ }
require.resolve('./school.sample.json');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function load() {
  const sample   = readJson(SAMPLE_PATH);
  const isSample = !fs.existsSync(REAL_PATH);
  let data;
  try {
    data = isSample ? sample : readJson(REAL_PATH);
  } catch (err) {
    throw new Error(`Could not read ${REAL_PATH}: ${err.message}`);
  }

  const profile = { ...(data.profile || {}) };
  for (const [field, envName] of Object.entries(ENV_OVERRIDES)) {
    if (process.env[envName]) profile[field] = process.env[envName];
  }

  return {
    isSample,
    file:    isSample ? SAMPLE_PATH : REAL_PATH,
    profile,
    chat:    { languages: ['en', 'hi', 'mr'], liveChatHours: '', ...(data.chat || {}) },
    website: { highlights: [], stats: [], ...(data.website || {}) },
    answers: data.answers || {},
    // Intents whose answer only sends parents to the office until the school sends details
    awaitingDetails: data.awaitingDetails || [],
    brand: { logo: '', primary: '', primaryDark: '', primaryLight: '', accent: '', ...(data.brand || {}) },
    sample,
  };
}

let school = load();

/** Re-read the file (used by tests and after edits). */
function reload() { school = load(); return school; }

/**
 * Fill {{PLACEHOLDERS}} in an answer with the school's details.
 * A line whose placeholder has no value (for example no WhatsApp number) is removed,
 * so parents never see an empty "WhatsApp:" line.
 */
function fill(text) {
  if (!text) return text;
  const valueOf = (key) => {
    const field = PLACEHOLDERS[key];
    if (!field) return null;                       // unknown placeholder: leave as is
    let v = school.profile[field];
    if (typeof v === 'string' && v.includes('{{')) v = v.replace(/{{(\w+)}}/g, (m, k) => (k === key ? '' : valueOf(k) ?? m));
    return (v ?? '').toString().trim();
  };
  return text
    .split('\n')
    .filter(line => {
      const keys = [...line.matchAll(/{{(\w+)}}/g)].map(m => m[1]);
      return keys.every(k => valueOf(k) !== '');
    })
    .join('\n')
    .replace(/{{(\w+)}}/g, (m, k) => valueOf(k) ?? m);
}

/** Answers from config/school.json override the sample answers of the same intent. */
function applyAnswerOverrides(intents) {
  const overrides = school.answers || {};
  return intents.map(intent => {
    const a = overrides[intent.intentName];
    if (!a || (Array.isArray(a) && !a.length)) return intent;
    return { ...intent, responses: Array.isArray(a) ? a : [a] };
  });
}

/** What the public website may show (never secrets). */
function publicConfig() {
  const p = school.profile;
  return {
    name: p.name, shortName: p.shortName, tagline: p.tagline,
    phone: p.phone, whatsapp: p.whatsapp, email: p.email, website: p.website,
    address: p.address, mapsUrl: p.mapsUrl, officeHours: p.officeHours,
    languages: school.chat.languages, liveChatHours: school.chat.liveChatHours,
    highlights: school.website.highlights, stats: school.website.stats,
    brand: school.brand,
    isSample: school.isSample,
  };
}

module.exports = {
  get: () => school, reload, fill, applyAnswerOverrides, publicConfig, PLACEHOLDERS,
};
