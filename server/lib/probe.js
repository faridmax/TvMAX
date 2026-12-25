'use strict';
const fs = require('fs/promises');
const path = require('path');
const { probe: analyse, Bytes } = require('../../tv/js/shared/probe');

async function probe(file) {
  const fh = await fs.open(file, 'r');
  try {
    const { size } = await fh.stat();
    return await analyse({
      size,
      async at(pos, len) {
        const b = new Bytes(Math.max(0, Math.min(len, size - pos)));
        const { bytesRead } = await fh.read(b, 0, b.length, pos);
        return b.subarray(0, bytesRead);
      }
    }, path.extname(file).toLowerCase());
  } finally { await fh.close(); }
}
module.exports = { probe };
