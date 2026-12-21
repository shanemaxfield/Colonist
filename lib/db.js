// IndexedDB storage for the tracker. Used by the service worker (writes) and
// the stats page (reads).
//
//   games  - one record per game: { key, settingsId, startedAt, lastEventAt,
//            eventCount, summary?, summaryEventCount? }
//   events - every captured message, in arrival order:
//            { gameKey, t, channel, msgType, payload }

const DB_NAME = "colonist-tracker";
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore("games", { keyPath: "key" });
        const events = db.createObjectStore("events", { autoIncrement: true });
        events.createIndex("gameKey", "gameKey");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });
  }
  return dbPromise;
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Stores one event and updates its game record in a single transaction.
export async function recordEvent(event) {
  const db = await openDb();
  const tx = db.transaction(["games", "events"], "readwrite");
  tx.objectStore("events").add(event);

  const games = tx.objectStore("games");
  const lookup = games.get(event.gameKey);
  lookup.onsuccess = () => {
    const game = lookup.result || {
      key: event.gameKey,
      settingsId: event.settingsId || null,
      startedAt: event.t,
      eventCount: 0,
    };
    game.lastEventAt = event.t;
    game.eventCount += 1;
    games.put(game);
  };
  await done(tx);
}

export async function listGames() {
  const db = await openDb();
  const games = await result(db.transaction("games").objectStore("games").getAll());
  return games.sort((a, b) => b.startedAt - a.startedAt);
}

export async function getEvents(gameKey) {
  const db = await openDb();
  const index = db.transaction("events").objectStore("events").index("gameKey");
  return result(index.getAll(gameKey));
}

export async function saveSummary(gameKey, summary, eventCount) {
  const db = await openDb();
  const tx = db.transaction("games", "readwrite");
  const games = tx.objectStore("games");
  const lookup = games.get(gameKey);
  lookup.onsuccess = () => {
    const game = lookup.result;
    if (!game) return;
    game.summary = summary;
    game.summaryEventCount = eventCount;
    games.put(game);
  };
  await done(tx);
}

export async function deleteGame(gameKey) {
  const db = await openDb();
  const tx = db.transaction(["games", "events"], "readwrite");
  tx.objectStore("games").delete(gameKey);
  const cursorRequest = tx.objectStore("events").index("gameKey").openKeyCursor(gameKey);
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (!cursor) return;
    tx.objectStore("events").delete(cursor.primaryKey);
    cursor.continue();
  };
  await done(tx);
}

// Adds a game from an export file. Returns false, changing nothing, if a game
// with the same key is already stored.
export async function importGame(game) {
  const db = await openDb();
  const tx = db.transaction(["games", "events"], "readwrite");
  const games = tx.objectStore("games");
  let added = false;
  const lookup = games.get(game.key);
  lookup.onsuccess = () => {
    if (lookup.result) return;
    added = true;
    const events = game.events.filter((event) => event.channel === "130");
    for (const event of events) {
      tx.objectStore("events").add({
        gameKey: game.key,
        t: event.t,
        channel: event.channel,
        msgType: event.msgType,
        payload: event.payload,
      });
    }
    games.put({
      key: game.key,
      settingsId: game.settingsId || null,
      startedAt: game.startedAt || (events[0] && events[0].t) || Date.now(),
      lastEventAt: events.length ? events[events.length - 1].t : game.lastEventAt,
      eventCount: events.length,
    });
  };
  await done(tx);
  return added;
}
