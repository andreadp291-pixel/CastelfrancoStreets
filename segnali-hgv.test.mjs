// Controlla i cartelli disegnati dai tag: node segnali-hgv.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';

const segnaliHgv = new Function(fs.readFileSync(new URL('segnali-hgv.js', import.meta.url), 'utf8') + 'return segnaliHgv;')();
const signs = t => segnaliHgv(t).split('<svg').length - 1;

for (const [tags, n] of [
  [{}, 0], [{ hgv: 'yes' }, 0], [{ maxheight: 'default' }, 0], [{ maxheight: '<b>' }, 0],
  [{ hgv: 'no' }, 1], [{ 'maxweightrating:hgv': '3.5' }, 1], [{ maxweight: '12 t' }, 1],
  [{ hgv: 'no', maxheight: '4' }, 2],
]) assert.equal(signs(tags), n, JSON.stringify(tags));
assert.match(segnaliHgv({ hgv: 'local;delivery' }), /traffico.*scarico/);
assert.match(segnaliHgv({ maxheight: '2.10 m' }), />2<.*>,10<.*>m</);
console.log('ok');
