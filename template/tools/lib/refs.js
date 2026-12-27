'use strict';
/* Classify local references, fragment links and external URLs. */

function isExternal(url) {
  return /^(https?:)?\/\//i.test(url);
}

function schemeOf(url) {
  const found = /^([a-z][a-z0-9+.-]*):/i.exec(url);
  return found ? found[1].toLowerCase() : null;
}

function localPath(reference) {
  try {
    return decodeURIComponent(reference);
  } catch {
    return null;
  }
}

module.exports = { isExternal, schemeOf, localPath };
