const desktopDirectives = require("./production-csp.json");
const mobileDirectives = require("../mobile/production-csp.json");

function rendererCsp(hashes, desktop = false, target = "default") {
  if (!Array.isArray(hashes) || hashes.some((hash) => !/^sha256-[A-Za-z0-9+/]{43}=$/.test(hash))) {
    throw new Error("Invalid renderer bootstrap digest");
  }
  const directives = target === "mobile" ? mobileDirectives : desktopDirectives;
  const sources = hashes.map((hash) => `'${hash}'`);
  const policy = directives.map((rule) => rule.startsWith("script-src ") ? [rule, ...sources].join(" ") : rule);
  if (desktop) policy.push("frame-ancestors 'none'");
  return policy.join("; ");
}

module.exports = { rendererCsp };
