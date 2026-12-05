const { rm, rmSync } = require('node:fs');

// temp@0.9.4 passes one tracked path and the number of Windows busy retries.
function removalOptions(options) {
  return { recursive: true, force: true, maxRetries: options.maxBusyTries };
}

function removeTrackedPath(path, options, callback) {
  rm(path, removalOptions(options), callback);
}

removeTrackedPath.sync = function removeTrackedPathSync(path, options) {
  rmSync(path, removalOptions(options));
};

module.exports = removeTrackedPath;
