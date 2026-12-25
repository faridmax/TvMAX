'use strict';
const fs = require('fs/promises');
const { parse, decode } = require('../../tv/js/shared/subs');
const load = async file => parse(decode(await fs.readFile(file)), file.slice(file.lastIndexOf('.')).toLowerCase());
module.exports = { load, parse, decode };
