// Service worker for the Colonist Game Tracker extension.
// Writes every captured game message to IndexedDB and opens the stats page
// when the toolbar icon is clicked.

import { recordEvent } from "../lib/db.js";

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message || message.source !== "colonist-tracker" || !message.gameKey) return;

  recordEvent({
    gameKey: message.gameKey,
    settingsId: message.settingsId,
    t: message.t,
    channel: message.channel,
    msgType: message.msgType,
    payload: message.payload,
  }).then(
    () => sendResponse({ ok: true }),
    (error) => {
      console.error("[Colonist BG] Failed to store event:", error);
      sendResponse({ ok: false });
    }
  );
  return true; // keep the worker alive until the write finishes
});

chrome.action.onClicked.addListener(function () {
  chrome.tabs.create({ url: chrome.runtime.getURL("stats.html") });
});
