/*
 * Summa: invoice files kept on this phone (IndexedDB). Nothing is uploaded.
 * One file per payment, stored under the payment's id: { blob, name, type, size, added }.
 * localStorage is too small for PDFs, so files live here and the payment only keeps
 * a short description of its file (item.file).
 */
(function (root) {
  'use strict';
  var DB = 'summa-files', STORE = 'files', db = null;

  function open() {
    if (db) return db;
    db = new Promise(function (resolve, reject) {
      if (!root.indexedDB) { reject(new Error('no_idb')); return; }
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    db.catch(function () { db = null; });
    return db;
  }

  function run(mode, fn) {
    return open().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
        tx.oncomplete = function () { resolve(req && req.result); };
        tx.onerror = tx.onabort = function () { reject(tx.error); };
      });
    });
  }

  root.SummaFiles = {
    put: function (id, rec) { return run('readwrite', function (s) { return s.put(rec, id); }); },
    get: function (id) { return run('readonly', function (s) { return s.get(id); }); },
    del: function (id) { return run('readwrite', function (s) { return s.delete(id); }); },
    /** Ask the browser not to clear these files when space runs low (where supported). */
    persist: function () { try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {} }
  };
})(this);
