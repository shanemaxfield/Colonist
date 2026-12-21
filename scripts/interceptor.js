// Interceptor: runs in the page's main world (see manifest.json, world: MAIN).
// Patches WebSocket to read colonist.io traffic, decodes the MessagePack
// frames, and hands every message of the current game to the relay script.
// It only reads; the game's own traffic is never changed.

(function () {
  "use strict";

  // Game messages arrive as { id: "130", data: { type, payload } }.
  const GAME_CHANNEL = "130";
  const MSG_BUILD_GAME = 4; // full snapshot of the game
  const MSG_STATE_UPDATE = 91; // incremental diff

  // Message types we do not understand yet are still stored, so they can be
  // decoded later, but only this many per type per game.
  const UNKNOWN_TYPE_LIMIT = 300;

  // ---------- Logging helper ----------
  // Verbose logs are off by default. Turn them on from the colonist.io console:
  //   localStorage.setItem("colonistTrackerDebug", "1")
  const PREFIX = "[Colonist Tracker]";
  let debug = false;
  try {
    debug = localStorage.getItem("colonistTrackerDebug") === "1";
  } catch (e) {}
  function log(...args) {
    if (debug) console.log(PREFIX, ...args);
  }

  // ---------- MessagePack decode helper ----------
  function decodeMsgpack(data) {
    if (typeof MessagePack === "undefined") return null;
    try {
      let uint8;
      if (data instanceof ArrayBuffer) {
        uint8 = new Uint8Array(data);
      } else if (ArrayBuffer.isView(data)) {
        uint8 = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      } else {
        return null;
      }
      return MessagePack.decode(uint8);
    } catch (e) {
      return null; // not every binary frame is msgpack
    }
  }

  // ---------- Current game ----------
  let currentGame = null; // { key, settingsId, unknownCounts }

  function hashString(text) {
    let hash = 5381;
    for (let i = 0; i < text.length; i++) {
      hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
    }
    return hash.toString(36);
  }

  // Room ids can be reused, so a game is identified by its room id plus its
  // board layout and seating. A reconnect to the same game gives the same key.
  function gameKeyFor(payload) {
    const settings = payload.gameSettings || {};
    const state = payload.gameState || payload;
    const hexes = (state.mapState && state.mapState.tileHexStates) || {};
    const layout = Object.keys(hexes)
      .sort((a, b) => a - b)
      .map((index) => hexes[index].type + ":" + hexes[index].diceNumber)
      .join(",");
    const seating = JSON.stringify(payload.playOrder || null);
    return (settings.id || "game") + "-" + hashString(layout + "|" + seating);
  }

  // ---------- Process a decoded message ----------
  function processMessage(decoded) {
    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) return;
    if (decoded.id === undefined || !decoded.data || typeof decoded.data !== "object") return;

    const channel = String(decoded.id);
    const wrapped = decoded.data.type !== undefined && decoded.data.payload !== undefined;
    const msgType = wrapped ? Number(decoded.data.type) : null;
    const payload = wrapped ? decoded.data.payload : decoded.data;

    if (channel === GAME_CHANNEL && msgType === MSG_BUILD_GAME && payload && typeof payload === "object") {
      const key = gameKeyFor(payload);
      if (!currentGame || currentGame.key !== key) {
        currentGame = {
          key: key,
          settingsId: (payload.gameSettings && payload.gameSettings.id) || null,
          unknownCounts: {},
        };
      }
      console.log(PREFIX, "Tracking game", key);
    }

    if (!currentGame) return; // nothing to attach this message to yet

    const known = channel === GAME_CHANNEL && (msgType === MSG_BUILD_GAME || msgType === MSG_STATE_UPDATE);
    if (!known) {
      const label = channel + ":" + msgType;
      const seen = (currentGame.unknownCounts[label] || 0) + 1;
      currentGame.unknownCounts[label] = seen;
      if (seen > UNKNOWN_TYPE_LIMIT) return;
    }

    log("Message", channel, msgType, payload);
    window.dispatchEvent(
      new CustomEvent("colonist-game-event", {
        detail: {
          source: "colonist-tracker",
          gameKey: currentGame.key,
          settingsId: currentGame.settingsId,
          t: Date.now(),
          channel: channel,
          msgType: msgType,
          payload: payload,
        },
      })
    );
  }

  // ---------- WebSocket patching ----------

  // Save original IMMEDIATELY before anything else
  const OriginalWebSocket = window.WebSocket;
  log("Original WebSocket captured:", OriginalWebSocket);
  
  const originalAddEventListener = OriginalWebSocket.prototype.addEventListener;
  
  // Check if WebSocket was already patched (shouldn't happen, but just in case)
  if (OriginalWebSocket.toString().includes("OriginalWebSocket")) {
    log("WARNING: WebSocket appears to already be patched!");
  }
  
  // Track how many WebSockets are created
  let websocketCreationCount = 0;

  // Message handler function
  function handleWebSocketMessage(event) {
    try {
      const data = event.data;
      log("WebSocket message received, type:", data.constructor.name, "size:", data.byteLength || data.size || "unknown");

      if (data instanceof Blob) {
        // Convert Blob to ArrayBuffer, then decode
        data.arrayBuffer().then(function (buf) {
          const decoded = decodeMsgpack(buf);
          if (decoded) {
            processMessage(decoded);
          } else {
            log("Failed to decode Blob message");
          }
        });
      } else if (data instanceof ArrayBuffer) {
        const decoded = decodeMsgpack(data);
        if (decoded) {
          processMessage(decoded);
        } else {
          log("Failed to decode ArrayBuffer message");
        }
      } else if (ArrayBuffer.isView(data)) {
        const decoded = decodeMsgpack(data);
        if (decoded) {
          processMessage(decoded);
        } else {
          log("Failed to decode TypedArray message");
        }
      } else {
        log("Non-binary message (text?):", typeof data, data);
      }
      // Text frames are ignored (colonist uses binary msgpack)
    } catch (e) {
      log("Error processing message:", e);
      // Never break the game
    }
  }

  // Track which WebSocket instances already have our interceptor
  const interceptedSockets = new WeakSet();

  // Patch addEventListener on prototype to intercept all message events
  // IMPORTANT: We must NOT interfere with the original behavior - just add our listener
  OriginalWebSocket.prototype.addEventListener = function(type, listener, options) {
    if (type === "message" && !interceptedSockets.has(this)) {
      // Add our interceptor only once per WebSocket instance
      interceptedSockets.add(this);
      originalAddEventListener.call(this, "message", handleWebSocketMessage, options);
    }
    // Always call the original - this is critical for the game to work
    return originalAddEventListener.call(this, type, listener, options);
  };

  // Also patch onmessage property setter
  const originalOnMessageDescriptor = Object.getOwnPropertyDescriptor(OriginalWebSocket.prototype, "onmessage") || 
    Object.getOwnPropertyDescriptor(EventTarget.prototype, "onmessage");
  
  if (originalOnMessageDescriptor) {
    Object.defineProperty(OriginalWebSocket.prototype, "onmessage", {
      get: originalOnMessageDescriptor.get,
      set: function(handler) {
        // Set the original handler
        originalOnMessageDescriptor.set.call(this, handler);
        // Also add our interceptor
        originalAddEventListener.call(this, "message", handleWebSocketMessage);
      },
      configurable: true,
      enumerable: true
    });
  }

  // Patch WebSocket constructor to intercept incoming messages
  // Use Object.defineProperty to make it non-configurable and ensure it sticks
  try {
    Object.defineProperty(window, "WebSocket", {
      value: function (...args) {
        const ws = new OriginalWebSocket(...args);
        const url = args[0] || "unknown";

        websocketCreationCount++;
        log("WebSocket #" + websocketCreationCount + " created via patched constructor:", url);
        interceptedSockets.add(ws); // Mark as intercepted

        // Log connection state changes
        const openHandler = function() {
          log("WebSocket opened:", url);
        };
        const closeHandler = function() {
          log("WebSocket closed:", url);
        };
        const errorHandler = function(e) {
          log("WebSocket error:", url, e);
        };

        // Use original addEventListener to ensure these fire
        try {
          originalAddEventListener.call(ws, "open", openHandler);
          originalAddEventListener.call(ws, "close", closeHandler);
          originalAddEventListener.call(ws, "error", errorHandler);
          
          // Always add our message interceptor immediately
          originalAddEventListener.call(ws, "message", handleWebSocketMessage);
          log("Message interceptor attached to WebSocket:", url);
        } catch (e) {
          log("Error attaching event listeners:", e);
        }

        // DON'T patch onmessage property - it breaks the game!
        // Instead, we rely on addEventListener which doesn't interfere with onmessage
        // The game can set ws.onmessage and it will work normally
        // Our interceptor via addEventListener will still catch all messages

        return ws;
      },
      writable: true,
      configurable: true
    });
    
    // Preserve prototype chain and static properties
    window.WebSocket.prototype = OriginalWebSocket.prototype;
    window.WebSocket.CONNECTING = OriginalWebSocket.CONNECTING;
    window.WebSocket.OPEN = OriginalWebSocket.OPEN;
    window.WebSocket.CLOSING = OriginalWebSocket.CLOSING;
    window.WebSocket.CLOSED = OriginalWebSocket.CLOSED;
    
    log("WebSocket constructor patched using Object.defineProperty");
  } catch (e) {
    log("Failed to patch WebSocket with Object.defineProperty, using direct assignment:", e);
    // Fallback to direct assignment
    window.WebSocket = function (...args) {
      const ws = new OriginalWebSocket(...args);
      const url = args[0] || "unknown";

      websocketCreationCount++;
      log("WebSocket #" + websocketCreationCount + " created via patched constructor (fallback):", url);
      interceptedSockets.add(ws);

      const openHandler = function() {
        log("WebSocket opened:", url);
      };
      const closeHandler = function() {
        log("WebSocket closed:", url);
      };
      const errorHandler = function(e) {
        log("WebSocket error:", url, e);
      };

      originalAddEventListener.call(ws, "open", openHandler);
      originalAddEventListener.call(ws, "close", closeHandler);
      originalAddEventListener.call(ws, "error", errorHandler);
      originalAddEventListener.call(ws, "message", handleWebSocketMessage);
      log("Message interceptor attached to WebSocket:", url);

      return ws;
    };
    
    // Preserve prototype chain and static properties
    window.WebSocket.prototype = OriginalWebSocket.prototype;
    window.WebSocket.CONNECTING = OriginalWebSocket.CONNECTING;
    window.WebSocket.OPEN = OriginalWebSocket.OPEN;
    window.WebSocket.CLOSING = OriginalWebSocket.CLOSING;
    window.WebSocket.CLOSED = OriginalWebSocket.CLOSED;
  }

  // Verify MessagePack is loaded
  if (typeof MessagePack === "undefined") {
    log("WARNING: MessagePack library not found! Decoding will fail.");
  } else {
    log("MessagePack library loaded successfully");
  }

  console.log(PREFIX, "WebSocket interceptor installed");

  // Check if any WebSockets already exist (in case they were created before our interceptor)
  // This is just for debugging - we can't intercept existing connections
  setTimeout(function() {
    log("Interceptor check: WebSocket creation count so far:", websocketCreationCount);
    log("If you see 2 WebSockets in Network tab but count is 0, they were created before our interceptor ran");
    log("If count is 2, our interceptor should be working");
  }, 2000);
})();
