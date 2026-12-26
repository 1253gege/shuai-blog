'use strict';

const { randomUUID } = require('node:crypto');
const { copyFile, mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const seed = require('./seed');

const dataFile = path.resolve(process.env.DATA_FILE || path.join(__dirname, '../data/db.json'));
let db;
let loading;
let pending = Promise.resolve();

async function writeAtomic(snapshot) {
  const temporary = `${dataFile}.${randomUUID()}.tmp`;
  const backup = temporary + '.bak';
  try {
    await writeFile(temporary, JSON.stringify(snapshot, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
    const copied = await copyFile(dataFile, backup).then(() => true, (error) => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    });
    if (copied) await rename(backup, dataFile + '.bak');
    await rename(temporary, dataFile);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    await rm(backup, { force: true }).catch(() => {});
    throw error;
  }
}

function load() {
  loading ??= (async () => {
    let snapshot;
    try {
      snapshot = JSON.parse(await readFile(dataFile, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await mkdir(path.dirname(dataFile), { recursive: true });
      snapshot = structuredClone(seed);
      await writeAtomic(snapshot);
    }
    for (const post of snapshot.posts) {
      post.status ??= 'published';
      post.pinned ??= false;
    }
    for (const comment of snapshot.comments) {
      comment.parentId ??= null;
      comment.likes ??= 0;
    }
    return (db = snapshot);
  })();
  return loading;
}

// 返回已持久化的快照。修改数据需通过 save。
function getDb() {
  if (!db) throw new Error('数据库尚未加载');
  return db;
}

function save(change, shouldWrite = () => true) {
  // 读取、修改和落盘进入同一个队列，确保计数或更新不会互相覆盖。
  const operation = pending.then(async () => {
    const draft = structuredClone(getDb());
    const result = await change(draft);
    if (shouldWrite(result)) {
      await writeAtomic(draft);
      db = draft;
    }
    return result;
  });
  pending = operation.catch(() => {});
  return operation;
}

module.exports = { load, getDb, save, flush: () => pending, createId: randomUUID };
