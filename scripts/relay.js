// Relay script: runs in the ISOLATED world (default).
// Listens for CustomEvents dispatched by the interceptor (MAIN world)
// and forwards them to the background service worker via chrome.runtime.

window.addEventListener("colonist-game-event", function (event) {
  const data = event.detail;
  chrome.runtime.sendMessage(data);
});
