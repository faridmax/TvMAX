'use strict';
const fs = require('fs');
const path = require('path');

const DATA = process.env.SALON_DATA || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA, 'img'), { recursive: true });

// Fichier JSON en mémoire, écrit de façon atomique et groupée.
function json(name, initial) {
  const file = path.join(DATA, name);
  let value = initial, timer = null;
  try { value = { ...initial, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
  catch (e) {
    if (e.code !== 'ENOENT') { try { fs.renameSync(file, file + '.abime'); } catch {} console.warn(`${name} illisible, mis de côté (${e.message})`); }
  }
  const flush = () => {
    clearTimeout(timer); timer = null;
    fs.writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  };
  return { get data() { return value; }, save() { if (!timer) timer = setTimeout(flush, 400); }, flush };
}
module.exports = { DATA, json };
