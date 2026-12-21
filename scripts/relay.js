// Relay script: runs in the ISOLATED world (default).
// Listens for CustomEvents dispatched by the interceptor (MAIN world)
// and forwards them to the background service worker via chrome.runtime.

window.addEventListener("colonist-game-event", function (event) {
  try {
    chrome.runtime.sendMessage(event.detail).catch(function () {});
  } catch (e) {
    // The extension was reloaded; this page needs a refresh to reconnect.
  }
});
