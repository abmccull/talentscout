const { Duplex } = require('node:stream');
const tar = require('node-tar');

// node-gyp 12 pipes remote headers into extract(), or awaits it with a local file.
function extract(options, files) {
  if (options.file || options.input) return tar.extract(options, files);
  return Duplex.from(async (input) => {
    await tar.extract({ ...options, input }, files);
  });
}

module.exports = { ...tar, extract, x: extract };
