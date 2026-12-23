import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'node:test';
import { setLanguage, t } from '../src/i18n.ts';

it('translates to Dutch, fills in values, and leaves unknown text alone', () => {
  setLanguage('nl');
  assert.equal(t('All off'), 'Alles uit');
  assert.equal(t('With {name}', { name: 'Kitchen' }), 'Met Kitchen');
  assert.equal(t('3 device(s) did not turn off'), '3 apparaat/apparaten gingen niet uit');
  assert.equal(t('Something new'), 'Something new');
  setLanguage('en');
  assert.equal(t('All off'), 'All off');
});

it('has Dutch for every text the screens ask for', () => {
  const dir = join(import.meta.dirname, '../src');
  const sources = [join(dir, 'App.tsx'), ...readdirSync(join(dir, 'screens')).map((f) => join(dir, 'screens', f))];
  const dictionary = readFileSync(join(dir, 'i18n.ts'), 'utf8');
  const missing = sources.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)]
      .map((m) => m[1]!)
      .filter((key) => !dictionary.includes(`'${key}':`)),
  );
  assert.deepEqual(missing, []);
});
