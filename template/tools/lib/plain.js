'use strict';
/* Keep these helpers in sync with engine/src/js/plain.js. */

/* Stable FNV-1a keys must match the reader to preserve saved progress. */
function hash(text) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
  }
  return (value >>> 0).toString(36);
}

module.exports = { hash };
