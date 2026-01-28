// Content script: injects the interceptor into the page's main world
// so it can patch WebSocket.prototype before colonist.io connects.

(function () {
  // Inject msgpack library first, then the interceptor
  const msgpackScript = document.createElement("script");
  msgpackScript.src = chrome.runtime.getURL("lib/msgpack.min.js");

  const interceptorScript = document.createElement("script");
  interceptorScript.src = chrome.runtime.getURL("scripts/interceptor.js");

  // Ensure msgpack loads before interceptor
  msgpackScript.onload = function () {
    (document.head || document.documentElement).appendChild(interceptorScript);
  };

  (document.head || document.documentElement).appendChild(msgpackScript);
})();

// Listen for custom events dispatched by the interceptor (page world -> content script)
window.addEventListener("colonist-game-event", function (event) {
  const data = event.detail;
  chrome.runtime.sendMessage(data);
});
