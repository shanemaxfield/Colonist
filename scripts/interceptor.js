// Interceptor: runs in the page's main world (injected by inject.js).
// Patches WebSocket.prototype.send and onmessage to intercept colonist.io traffic.
// Decodes MessagePack-encoded messages and dispatches game events to the content script.

(function () {
  "use strict";

  // ---------- GameUpdate enum (from colonist.io's SocketGameListen.ts) ----------
  // These are the numeric action IDs we care about.
  // Note: Action IDs may be wrapped in action 130, so we track both direct and wrapped IDs
  const GameUpdate = {
    BuildGame: 2,        // Also seen as 4 in wrapped messages
    GameStateUpdated: 82, // Also seen as 91 in wrapped messages  
    GameEndState: 111,
    GivePlayerResourcesFromTile: 51,
    // Additional IDs found in wrapped messages:
    BuildGameWrapped: 4,      // BuildGame when wrapped in action 130
    GameStateUpdatedWrapped: 91, // GameStateUpdated when wrapped in action 130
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

    // Colonist messages can be in different formats:
    // 1. Arrays: [actionId, ...data]
    // 2. Objects with action/type field: {action: id, data: {...}}
    // 3. Objects with id field: {id: '133', data: {...}} (id is string)
    let actionId, data;

    if (Array.isArray(decoded)) {
      actionId = decoded[0];
      data = decoded.length === 2 ? decoded[1] : decoded.slice(1);
    } else if (decoded.id !== undefined) {
      // Handle {id: '133', data: {...}} format - convert string ID to number
      actionId = typeof decoded.id === 'string' ? parseInt(decoded.id, 10) : decoded.id;
      data = decoded.data || decoded;
    } else if (decoded.action !== undefined) {
      actionId = decoded.action;
      data = decoded.data || decoded;
    } else if (decoded.type !== undefined) {
      actionId = decoded.type;
      data = decoded.data || decoded;
    } else {
      // Log unknown structures for debugging (but don't spam)
      if (Object.keys(decoded).length > 0) {
        log("Unknown message structure:", Object.keys(decoded), decoded);
      }
      return; // Unknown structure
    }

    // Check if this is a wrapped message (action 130 with type/payload structure)
    if (actionId === 130 && data && typeof data === 'object' && data.type !== undefined && data.payload !== undefined) {
      // This is a wrapped message - try to process the inner payload
      const innerType = data.type;
      const innerPayload = data.payload;
      
      // Log wrapped messages for debugging
      log("Wrapped message - outer actionId: 130, inner type:", innerType, "payload keys:", innerPayload && typeof innerPayload === 'object' ? Object.keys(innerPayload) : innerPayload);
      
      // Check if the inner type matches one of our tracked events
      const innerActionId = typeof innerType === 'number' ? innerType : (typeof innerType === 'string' ? parseInt(innerType, 10) : null);
      
      // Map wrapped IDs to their corresponding tracked events
      let mappedActionId = null;
      if (innerActionId === 4) {
        mappedActionId = GameUpdate.BuildGame; // BuildGame wrapped
      } else if (innerActionId === 91) {
        mappedActionId = GameUpdate.GameStateUpdated; // GameStateUpdated wrapped
      } else if (ACTION_NAMES[innerActionId]) {
        mappedActionId = innerActionId; // Direct match
      }
      
      if (mappedActionId) {
        log("Found tracked event inside wrapper! inner type:", innerActionId, "mapped to:", ACTION_NAMES[mappedActionId] || mappedActionId);
        // Process the inner payload as if it were the main message
        actionId = mappedActionId;
        data = innerPayload;
      } else {
        // Not a tracked event, skip it
        return;
      }
    }

    // Log all messages to see what we're receiving (but reduce spam for common untracked IDs)
    if (ACTION_NAMES[actionId] || actionId === 2 || actionId === 51 || actionId === 82 || actionId === 111) {
      log("Decoded message - actionId:", actionId, "type:", typeof actionId, "data keys:", data && typeof data === 'object' ? Object.keys(data) : data);
    }

    const name = ACTION_NAMES[actionId];
    if (!name) {
      // Only log untracked action IDs occasionally to avoid spam
      if (actionId && (actionId === 2 || actionId === 51 || actionId === 82 || actionId === 111 || Math.random() < 0.01)) {
        log("Untracked action ID:", actionId);
      }
      return; // Not a game event we track
    }

    switch (actionId) {
      case GameUpdate.BuildGame:
      case GameUpdate.BuildGameWrapped:
        handleBuildGame(data);
        break;
      case GameUpdate.GameEndState:
        handleGameEnd(data);
        break;
      case GameUpdate.GivePlayerResourcesFromTile:
        handleResourcesFromTile(data);
        break;
      case GameUpdate.GameStateUpdated:
      case GameUpdate.GameStateUpdatedWrapped:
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

  // Save original IMMEDIATELY before anything else
  const OriginalWebSocket = window.WebSocket;
  log("Original WebSocket captured:", OriginalWebSocket);
  
  const originalSend = OriginalWebSocket.prototype.send;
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

  // Patch send to observe outgoing messages (useful for debugging)
  OriginalWebSocket.prototype.send = function (data) {
    try {
      if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
        log("Outgoing message, size:", data.byteLength || data.length);
        const decoded = decodeMsgpack(data);
        if (decoded) {
          processMessage(decoded);
        }
      }
    } catch (e) {
      log("Error processing outgoing message:", e);
      // Never break the game
    }
    return originalSend.call(this, data);
  };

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

  log("WebSocket interceptor installed");

  // Check if any WebSockets already exist (in case they were created before our interceptor)
  // This is just for debugging - we can't intercept existing connections
  setTimeout(function() {
    log("Interceptor check: WebSocket creation count so far:", websocketCreationCount);
    log("If you see 2 WebSockets in Network tab but count is 0, they were created before our interceptor ran");
    log("If count is 2, our interceptor should be working");
  }, 2000);
})();
