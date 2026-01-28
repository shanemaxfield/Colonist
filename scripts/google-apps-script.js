// Google Apps Script — deploy as Web App to receive game data from the extension.
//
// Setup:
// 1. Go to https://script.google.com and create a new project
// 2. Paste this entire file into Code.gs
// 3. Click Deploy > New deployment > Web app
//    - Execute as: Me
//    - Who has access: Anyone
// 4. Copy the web app URL and paste it into background.js SHEETS_WEBHOOK_URL
//
// The script creates two sheets:
//   "Games"     — one row per game (start/end, settings, players, winner)
//   "Resources" — one row per resource production event

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var event = payload.event;
    var data = payload.data;
    var timestamp = payload.timestamp;

    if (event === "BuildGame") {
      recordGameStart(data, timestamp);
    } else if (event === "GameEndState") {
      recordGameEnd(data, timestamp);
    }

    return ContentService.createTextOutput(
      JSON.stringify({ status: "ok" })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ status: "error", message: err.message })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

function getOrCreateSheet(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
  }
  return sheet;
}

function recordGameStart(data, timestamp) {
  var headers = [
    "Timestamp",
    "Game ID",
    "Map Setting",
    "Mode Setting",
    "VP to Win",
    "Player 1",
    "Player 2",
    "Player 3",
    "Player 4",
    "Play Order",
    "Your Color",
  ];
  var sheet = getOrCreateSheet("Games", headers);

  var settings = data.gameSettings || {};
  var players = data.playerUserStates || [];

  // Build player strings: "username (color)"
  var playerStrings = players.map(function (p) {
    return (p.username || "Bot") + " (color:" + p.selectedColor + (p.isBot ? ", bot" : "") + ")";
  });

  // Pad to 4
  while (playerStrings.length < 4) {
    playerStrings.push("");
  }

  var row = [
    new Date(timestamp),
    settings.id || "",
    settings.mapSetting || "",
    settings.modeSetting || "",
    settings.victoryPointsToWin || "",
    playerStrings[0],
    playerStrings[1],
    playerStrings[2],
    playerStrings[3],
    JSON.stringify(data.playOrder || []),
    data.playerColor || "",
  ];

  sheet.appendRow(row);
}

function recordGameEnd(data, timestamp) {
  var headers = [
    "Timestamp",
    "Winner",
    "End Data (JSON)",
  ];
  var sheet = getOrCreateSheet("GameResults", headers);

  var row = [
    new Date(timestamp),
    JSON.stringify(data.winner || data),
    JSON.stringify(data),
  ];

  sheet.appendRow(row);
}

// Optional: GET handler for testing
function doGet() {
  return ContentService.createTextOutput(
    JSON.stringify({ status: "ok", message: "Colonist Tracker webhook is running" })
  ).setMimeType(ContentService.MimeType.JSON);
}
