// Interceptor: runs in the page's main world (injected by inject.js).
// Patches WebSocket.prototype.send and onmessage to intercept colonist.io traffic.
// Decodes MessagePack-encoded messages and dispatches game events to the content script.

(function () {
  "use strict";

  // ---------- GameUpdate enum (from colonist.io's SocketGameListen.ts) ----------
  // These are the numeric action IDs we care about.
  const GameUpdate = {
    BuildGame: 2,
    GameStateUpdated: 82,
    GameEndState: 111,
    GivePlayerResourcesFromTile: 51,
  };

  const ACTION_NAMES = {};
  for (const [name, id] of Object.entries(GameUpdate)) {
    ACTION_NAMES[id] = name;
  }

  // ---------- Logging helper ----------
  const PREFIX = "[Colonist Tracker]";
  function log(...args) {
    console.log(PREFIX, ...args);
  }

  // ---------- MessagePack decode helper ----------
  function decodeMsgpack(data) {
    // data may be ArrayBuffer, Uint8Array, or Blob
    if (typeof MessagePack === "undefined") {
      console.warn(PREFIX, "MessagePack library not loaded");
      return null;
    }

    try {
      let uint8;
      if (data instanceof ArrayBuffer) {
        uint8 = new Uint8Array(data);
      } else if (data instanceof Uint8Array) {
        uint8 = data;
      } else if (ArrayBuffer.isView(data)) {
        uint8 = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      } else {
        return null; // Can't decode non-binary (e.g. text frames)
      }
      return MessagePack.decode(uint8);
    } catch (e) {
      // Not every binary frame is msgpack; silently ignore decode failures
      return null;
    }
  }

  // ---------- Dispatch helper ----------
  function dispatchGameEvent(type, payload) {
    log("Event:", type, payload);
    window.dispatchEvent(
      new CustomEvent("colonist-game-event", {
        detail: { type, payload, timestamp: Date.now() },
      })
    );
  }

  // ---------- Process a decoded message ----------
  function processMessage(decoded) {
    if (!decoded || typeof decoded !== "object") return;

    // Colonist messages are typically arrays: [actionId, ...data]
    // or objects with an action/type field. We handle both patterns.
    let actionId, data;

    if (Array.isArray(decoded)) {
      actionId = decoded[0];
      data = decoded.length === 2 ? decoded[1] : decoded.slice(1);
    } else if (decoded.action !== undefined) {
      actionId = decoded.action;
      data = decoded.data || decoded;
    } else if (decoded.type !== undefined) {
      actionId = decoded.type;
      data = decoded.data || decoded;
    } else {
      return; // Unknown structure
    }

    const name = ACTION_NAMES[actionId];
    if (!name) return; // Not a game event we track

    switch (actionId) {
      case GameUpdate.BuildGame:
        handleBuildGame(data);
        break;
      case GameUpdate.GameEndState:
        handleGameEnd(data);
        break;
      case GameUpdate.GivePlayerResourcesFromTile:
        handleResourcesFromTile(data);
        break;
      case GameUpdate.GameStateUpdated:
        handleGameStateUpdated(data);
        break;
    }
  }

  // ---------- Event handlers ----------

  function handleBuildGame(data) {
    // BuildGame (BuildGameConfigurations) contains the full initial state.
    // Extract the pieces we care about.
    const payload = {};

    try {
      const gs = data.gameState || data;
      const ms = gs.mapState || {};

      payload.gameSettings = data.gameSettings || null;
      payload.playOrder = data.playOrder || null;
      payload.playerColor = data.playerColor || null;
      payload.playerUserStates = data.playerUserStates || null;

      payload.mapState = {
        tileHexStates: ms.tileHexStates || null,
        portEdgeStates: ms.portEdgeStates || null,
        tileCornerStates: ms.tileCornerStates || null,
        tileEdgeStates: ms.tileEdgeStates || null,
      };

      payload.robberState = data.mechanicRobberState || gs.mechanicRobberState || null;
      payload.playerStates = gs.playerStates || null;
    } catch (e) {
      log("Error extracting BuildGame data:", e);
      payload.raw = data;
    }

    dispatchGameEvent("BuildGame", payload);
  }

  function handleGameEnd(data) {
    dispatchGameEvent("GameEndState", data);
  }

  function handleResourcesFromTile(data) {
    dispatchGameEvent("GivePlayerResourcesFromTile", data);
  }

  function handleGameStateUpdated(data) {
    dispatchGameEvent("GameStateUpdated", data);
  }

  // ---------- WebSocket patching ----------

  const OriginalWebSocket = window.WebSocket;
  const originalSend = OriginalWebSocket.prototype.send;

  // Patch send to observe outgoing messages (useful for debugging)
  OriginalWebSocket.prototype.send = function (data) {
    try {
      if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
        const decoded = decodeMsgpack(data);
        if (decoded) {
          processMessage(decoded);
        }
      }
    } catch (e) {
      // Never break the game
    }
    return originalSend.call(this, data);
  };

  // Patch WebSocket constructor to intercept incoming messages
  window.WebSocket = function (...args) {
    const ws = new OriginalWebSocket(...args);

    log("WebSocket created:", args[0]);

    ws.addEventListener("message", function (event) {
      try {
        const data = event.data;

        if (data instanceof Blob) {
          // Convert Blob to ArrayBuffer, then decode
          data.arrayBuffer().then(function (buf) {
            const decoded = decodeMsgpack(buf);
            if (decoded) {
              processMessage(decoded);
            }
          });
        } else if (data instanceof ArrayBuffer) {
          const decoded = decodeMsgpack(data);
          if (decoded) {
            processMessage(decoded);
          }
        } else if (ArrayBuffer.isView(data)) {
          const decoded = decodeMsgpack(data);
          if (decoded) {
            processMessage(decoded);
          }
        }
        // Text frames are ignored (colonist uses binary msgpack)
      } catch (e) {
        // Never break the game
      }
    });

    return ws;
  };

  // Preserve prototype chain and static properties
  window.WebSocket.prototype = OriginalWebSocket.prototype;
  window.WebSocket.CONNECTING = OriginalWebSocket.CONNECTING;
  window.WebSocket.OPEN = OriginalWebSocket.OPEN;
  window.WebSocket.CLOSING = OriginalWebSocket.CLOSING;
  window.WebSocket.CLOSED = OriginalWebSocket.CLOSED;

  log("WebSocket interceptor installed");
})();
