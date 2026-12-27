/* Keep identity helpers synchronized with the authoring tools. */

export const dict = () => Object.create(null);

export const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);

/* Stable FNV-1a keys associate existing records with quizzes and tasks that have no explicit ID. */
export function hash(text) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
  }
  return (value >>> 0).toString(36);
}
