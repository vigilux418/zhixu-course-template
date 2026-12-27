/* Paragraph/section annotations and personal paragraph revisions have transactional stores and format 1/2 backup. */
import { course } from './course.js';

const readerDatabases = new Map();
const annotationIndex = 'annotations';
const revisionIndex = 'revisions';
const SOURCE_HASH_RE = /^v\d+:[a-z0-9]+x[a-z0-9]+x[a-z0-9]+$/;

function openReaderDatabase(bucket) {
  if (readerDatabases.has(bucket)) return readerDatabases.get(bucket);
  const work = new Promise((resolve, reject) => {
    const request = indexedDB.open(`zhixu-reader-${bucket}`, 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('The annotation database is locked by another page'));
    };
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(bucket, { keyPath: ['course', 'id'] });
      store.createIndex('course', 'course');
      store.createIndex('lesson', ['course', 'file']);
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      db.onversionchange = () => {
        db.close();
        readerDatabases.delete(bucket);
      };
      resolve(db);
    };
  }).catch((error) => {
    readerDatabases.delete(bucket);
    throw error;
  });
  readerDatabases.set(bucket, work);
  return work;
}

export async function readerTransaction(bucket, mode, requestFor, apply = (rows) => rows) {
  const db = await openReaderDatabase(bucket);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(bucket, mode);
    const store = tx.objectStore(bucket);
    let result;
    let failure;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('The annotation transaction was aborted'));
    const request = requestFor(store);
    request.onsuccess = () => {
      try {
        result = apply(request.result, store);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
  });
}

const annotationTransaction = (mode, request, apply) => readerTransaction(annotationIndex, mode, request, apply);
const revisionTransaction = (mode, request, apply) => readerTransaction(revisionIndex, mode, request, apply);

const byCourse = (store) => store.index('course').getAll(course.id);
const byAnnotation = (id) => (store) => store.get([course.id, id]);

export const listAnnotations = () => annotationTransaction('readonly', byCourse);
export const readAnnotation = (id) => annotationTransaction('readonly', byAnnotation(id));
export const listReaderRevisions = () => revisionTransaction('readonly', byCourse);

export function lessonAnnotations(file) {
  return annotationTransaction('readonly', (store) => store.index('lesson').getAll([course.id, file]));
}

export function annotationId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join('');
}

function withAnnotationRevision(row) {
  return { ...row, course: course.id, rev: annotationId() };
}

export function saveAnnotation(target, base, markdown) {
  const { id, file, anchor } = target;
  return annotationTransaction('readwrite', byAnnotation(id), (existing, store) => {
    if ((existing?.rev ?? null) !== base) return { status: 'conflict' };
    const row = withAnnotationRevision({ id, file, anchor, markdown });
    store.put(row);
    return { status: 'saved', base: row.rev };
  });
}

export function deleteAnnotation(id, base) {
  return annotationTransaction('readwrite', byAnnotation(id), (existing, store) => {
    if (!existing || existing.rev !== base) return false;
    store.delete([course.id, id]);
    return true;
  });
}

export function clearAnnotations(snapshot) {
  const versions = new Map(snapshot.map((row) => [row.id, row.rev]));
  return annotationTransaction('readwrite', byCourse, (rows, store) => {
    if (rows.length !== versions.size || rows.some((row) => versions.get(row.id) !== row.rev)) return false;
    for (const row of rows) store.delete([course.id, row.id]);
    return true;
  });
}

export function clearReaderRevisions(snapshot) {
  const versions = new Map(snapshot.map((row) => [row.id, row.rev]));
  return revisionTransaction('readwrite', byCourse, (rows, store) => {
    if (rows.length !== versions.size || rows.some((row) => versions.get(row.id) !== row.rev)) return false;
    for (const row of rows) store.delete([course.id, row.id]);
    return true;
  });
}

function annotationContent({ id, file, anchor, markdown }) {
  return { id, file, anchor, markdown };
}

function revisionContent({ id, file, anchor, markdown, baseSourceHash, hashVersion }) {
  const item = { id, file, anchor, markdown };
  if (typeof baseSourceHash === 'string' && baseSourceHash) {
    item.baseSourceHash = baseSourceHash;
    item.hashVersion = Number.isInteger(hashVersion) && hashVersion >= 1 ? hashVersion : 1;
  }
  return item;
}

/* Format 2 includes personal revisions. Annotation-only exports retain the format 1 schema. */
export function annotationBackup(rows, revisions = [], { pureV1 = false } = {}) {
  const annotations = rows.map(annotationContent);
  if (pureV1 || !revisions.length) {
    return { app: 'zhixu-annotations', format: 1, course: course.id, annotations };
  }
  return {
    app: 'zhixu-annotations',
    format: 2,
    course: course.id,
    annotations,
    revisions: revisions.map(revisionContent)
  };
}

function parseAnnotationAnchor(input, allowSection = true) {
  const { section, kind, block, quote, before, after, duplicated, uniqueContext, index, revision } = input ?? {};
  const kinds = allowSection ? ['section', 'p', 'li'] : ['p', 'li'];
  if (
    typeof section !== 'string' ||
    !/^[a-z][a-z0-9-]*$/.test(section) ||
    !kinds.includes(kind) ||
    typeof block !== 'string' ||
    !/^(?:[a-z][a-z0-9-]*)?$/.test(block) ||
    typeof quote !== 'string' ||
    !quote ||
    typeof before !== 'string' ||
    typeof after !== 'string' ||
    typeof duplicated !== 'boolean' ||
    typeof uniqueContext !== 'boolean' ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    typeof revision !== 'string' ||
    !/^[a-z0-9]+$/.test(revision)
  ) {
    throw new Error('Invalid or incomplete annotation or revision target');
  }
  return { section, kind, block, quote, before, after, duplicated, uniqueContext, index, revision };
}

function parseEntryList(list, label, { allowSection = true, allowHash = false } = {}) {
  const seen = new Set();
  return list.map((row) => {
    const { id, file, anchor, markdown, baseSourceHash, hashVersion } = row ?? {};
    if (
      typeof id !== 'string' ||
      !/^[a-f0-9]{32}$/.test(id) ||
      seen.has(id) ||
      typeof file !== 'string' ||
      !/^[a-z0-9][a-z0-9-]*\.html$/.test(file) ||
      typeof markdown !== 'string'
    ) {
      throw new Error(`Duplicate or invalid ${label} in the backup`);
    }
    seen.add(id);
    const parsed = { id, file, anchor: parseAnnotationAnchor(anchor, allowSection), markdown };
    if (allowHash && baseSourceHash !== undefined) {
      if (typeof baseSourceHash !== 'string' || !SOURCE_HASH_RE.test(baseSourceHash)) {
        throw new Error(`Invalid ${label} fingerprint in the backup`);
      }
      if (hashVersion !== undefined && (!Number.isSafeInteger(hashVersion) || hashVersion < 1)) {
        throw new Error(`Invalid ${label} fingerprint version in the backup`);
      }
      parsed.baseSourceHash = baseSourceHash;
      parsed.hashVersion = hashVersion ?? 1;
    }
    return parsed;
  });
}

export function parseAnnotationBackup(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON backup');
  }
  if (payload?.app !== 'zhixu-annotations' || !Array.isArray(payload.annotations)) {
    throw new Error('Not a Zhixu annotation backup');
  }
  if (payload.format !== 1 && payload.format !== 2) {
    throw new Error(`Unsupported annotation backup version: ${String(payload.format)}`);
  }
  if (payload.format === 2 && !Array.isArray(payload.revisions)) {
    throw new Error('Format 2 requires a valid revisions array');
  }
  if (payload.course !== course.id) throw new Error('This annotation backup belongs to another course');
  return {
    format: payload.format,
    annotations: parseEntryList(payload.annotations, 'annotation', { allowSection: true }),
    revisions:
      payload.format === 2
        ? parseEntryList(payload.revisions, 'revision', { allowSection: false, allowHash: true })
        : []
  };
}

function planBucketImport(incoming, rows, normalize) {
  const previous = new Map(rows.map((row) => [row.id, row]));
  return incoming.map((content) => {
    const existing = previous.get(content.id);
    const same = existing && JSON.stringify(content) === JSON.stringify(normalize(existing));
    const status = same ? 'same' : existing ? 'conflict' : 'new';
    return { content, status, expected: existing?.rev ?? null, prior: existing ? { ...existing } : null };
  });
}

export function planAnnotationImport(incoming, rows) {
  return planBucketImport(incoming, rows, annotationContent);
}

function canonicalRevisionFile(file) {
  const aliases = course.annotationAliases;
  return (aliases && Object.hasOwn(aliases, file) && aliases[file]) || file;
}

function revisionTargetKey(row) {
  const file = canonicalRevisionFile(row.file);
  const a = row.anchor;
  if (a.block) return JSON.stringify([file, a.kind, a.block]);
  if (!a.duplicated) return JSON.stringify([file, a.section, a.kind, a.quote]);
  return JSON.stringify([file, a.section, a.kind, a.quote, a.before, a.after, a.index]);
}

function sameRevisionBody(first, second) {
  return (
    first.markdown === second.markdown &&
    (first.baseSourceHash ?? '') === (second.baseSourceHash ?? '') &&
    (first.hashVersion ?? 1) === (second.hashVersion ?? 1)
  );
}

export function planRevisionImport(incoming, rows) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const byKey = new Map();
  for (const row of rows) {
    const key = revisionTargetKey(row);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }
  const claimed = new Map();
  return incoming.map((content) => {
    const key = revisionTargetKey(content);
    const exact = byId.get(content.id);
    const existingList = byKey.get(key) ?? [];
    const existing = exact ?? existingList[0];
    const priorClaimed = claimed.get(key) ?? [];
    const collectReplaceIds = (ids) => [...new Set(ids.filter((id) => id && id !== content.id))];
    const expectedRevs = existingList.map((row) => [row.id, row.rev]);
    if (exact && !existingList.some((row) => row.id === exact.id)) expectedRevs.push([exact.id, exact.rev]);
    if (existing) {
      const ref = priorClaimed.at(-1) ?? existing;
      const same =
        !priorClaimed.length && exact
          ? JSON.stringify(content) === JSON.stringify(revisionContent(existing))
          : sameRevisionBody(content, ref);
      const status = same ? 'same' : 'conflict';
      const replaceIds = collectReplaceIds([
        ...existingList.map((row) => row.id),
        existing.id,
        ...priorClaimed.map((row) => row.id)
      ]);
      if (!same) claimed.set(key, [...priorClaimed, content]);
      return {
        content,
        status,
        expectedId: existing.id,
        expected: existing.rev,
        expectedRevs,
        prior: { ...existing },
        replaceId: replaceIds[0] ?? null,
        replaceIds
      };
    }
    const duplicate = priorClaimed.at(-1);
    if (duplicate) {
      const same = sameRevisionBody(content, duplicate);
      const replaceIds = collectReplaceIds(priorClaimed.map((row) => row.id));
      if (!same) claimed.set(key, [...priorClaimed, content]);
      return {
        content,
        status: same ? 'same' : 'conflict',
        expectedId: content.id,
        expected: null,
        expectedRevs: [],
        prior: null,
        replaceId: replaceIds[0] ?? null,
        replaceIds
      };
    }
    claimed.set(key, [content]);
    return {
      content,
      status: 'new',
      expectedId: content.id,
      expected: null,
      expectedRevs: [],
      prior: null,
      replaceId: null,
      replaceIds: []
    };
  });
}

export async function importReaderBackup(annotationPlan, revisionPlan, replaceConflicts) {
  const annWrites = annotationPlan.filter(
    ({ status }) => status === 'new' || (replaceConflicts && status === 'conflict')
  );
  const revWrites = revisionPlan.filter(
    ({ status }) => status === 'new' || (replaceConflicts && status === 'conflict')
  );
  const revVersionsMatch = (rows) => {
    const versions = new Map(rows.map((row) => [row.id, row.rev]));
    return revisionPlan.every(({ content, expectedId = content.id, expected, expectedRevs = [] }) => {
      if ((versions.get(expectedId) ?? null) !== expected) return false;
      if (expectedId !== content.id && versions.has(content.id)) return false;
      return expectedRevs.every(([id, rev]) => (versions.get(id) ?? null) === rev);
    });
  };

  if (revisionPlan.length && !revVersionsMatch(await listReaderRevisions())) return false;

  let appliedAnnotations = [];
  if (annotationPlan.length) {
    const annResult = await annotationTransaction('readwrite', byCourse, (rows, store) => {
      const versions = new Map(rows.map((row) => [row.id, row.rev]));
      if (annotationPlan.some(({ content, expected }) => (versions.get(content.id) ?? null) !== expected)) {
        return null;
      }
      const snapshot = [];
      for (const item of annWrites) {
        const nextRow = withAnnotationRevision(item.content);
        snapshot.push({ id: item.content.id, prior: item.prior, writtenRev: nextRow.rev });
        store.put(nextRow);
      }
      return snapshot;
    });
    if (annResult === null) return false;
    appliedAnnotations = annResult;
  }

  const rollbackAnnotations = async () => {
    if (!appliedAnnotations.length) return;
    await annotationTransaction('readwrite', byCourse, (rows, store) => {
      const current = new Map(rows.map((row) => [row.id, row.rev]));
      for (const { id, prior, writtenRev } of appliedAnnotations) {
        if (current.get(id) !== writtenRev) continue;
        if (prior) store.put(prior);
        else store.delete([course.id, id]);
      }
    });
  };

  if (revisionPlan.length) {
    let revOk = false;
    try {
      revOk = await revisionTransaction('readwrite', byCourse, (rows, store) => {
        if (!revVersionsMatch(rows)) return false;
        for (const { content, replaceId, replaceIds } of revWrites) {
          const toDelete = replaceIds?.length ? replaceIds : replaceId ? [replaceId] : [];
          for (const oldId of toDelete) {
            if (oldId && oldId !== content.id) store.delete([course.id, oldId]);
          }
          store.put(withAnnotationRevision(content));
        }
        return true;
      });
    } catch (error) {
      await rollbackAnnotations();
      throw error;
    }
    if (!revOk) {
      await rollbackAnnotations();
      return false;
    }
  }
  return true;
}
