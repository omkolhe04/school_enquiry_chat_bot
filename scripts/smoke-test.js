/**
 * scripts/smoke-test.js — `npm test`
 * Quick checks that need no database: school settings, answer placeholders,
 * admin tokens and a few typical parent questions.
 */

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:9';   // force built-in intents if no DB
const assert = require('assert');
const school = require('../config/school');
const auth   = require('../services/auth');

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (err) { console.error(`  ❌ ${name}\n     ${err.message}`); process.exitCode = 1; }
};

(async () => {
  console.log('\nSchool settings');
  await test('profile has a name', () => assert.ok(school.get().profile.name));
  await test('placeholders are filled', () => {
    const out = school.fill('Call {{PHONE}} or visit {{WEBSITE}}');
    assert.ok(!out.includes('{{'), out);
  });
  await test('a line with an empty placeholder is hidden', () => {
    const p = school.get().profile, saved = p.whatsapp;
    p.whatsapp = '';
    const out = school.fill('Phone: {{PHONE}}\nWhatsApp: {{WHATSAPP}}\nBye');
    p.whatsapp = saved;
    assert.ok(!out.includes('WhatsApp'), out);
    assert.ok(out.includes('Bye'), out);
  });
  await test('every answer placeholder is known', () => {
    const known = new Set(Object.keys(school.PLACEHOLDERS));
    for (const i of require('../data/schoolIntents')) {
      for (const r of i.responses) for (const [, k] of r.matchAll(/{{(\w+)}}/g)) assert.ok(known.has(k), `${i.intentName}: {{${k}}}`);
    }
  });
  await test('public config has no secrets', () => {
    const json = JSON.stringify(school.publicConfig());
    assert.ok(!/SUPABASE|service_role|ADMIN_PASSWORD/i.test(json));
  });

  console.log('\nAdmin tokens');
  await test('correct password is accepted', () => assert.ok(auth.checkCredentials(process.env.ADMIN_USERNAME || 'admin', process.env.ADMIN_PASSWORD || 'admin123')));
  await test('wrong password is refused', () => assert.ok(!auth.checkCredentials('admin', 'wrong-password')));
  await test('issued token verifies', () => assert.ok(auth.verifyToken(auth.issueToken('admin'))));
  await test('tampered token is refused', () => {
    const t = auth.issueToken('admin');
    assert.strictEqual(auth.verifyToken(t.slice(0, -2) + (t.endsWith('AA') ? 'BB' : 'AA')), null);
  });
  await test('old base64 user:pass token is refused', () => assert.strictEqual(auth.verifyToken(Buffer.from('admin:admin123').toString('base64')), null));

  console.log('\nTypical questions');
  const { classifyIntent } = require('../services/nlpService');
  const cases = [
    ['What is the admission process?', 'admission_process'],
    ['What are the school timings?', 'school_timings'],
    ['Is school bus available?', 'transport'],
    ['What is the fee structure?', 'fee_structure'],
    ['contact number', 'contact'],
  ];
  for (const [q, expected] of cases) {
    await test(`"${q}" → ${expected}`, async () => {
      const r = await classifyIntent(q);
      assert.strictEqual(r.intent, expected, `got ${r.intent} (${r.confidence})`);
      assert.ok(!r.response.includes('{{'), 'unfilled placeholder in answer');
    });
  }

  console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}.\n`);
  process.exit(process.exitCode || 0);
})();
