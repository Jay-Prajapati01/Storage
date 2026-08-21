// Intentionally left blank.
// File data is now transferred via chrome.runtime.sendMessage (STAGE_FILE) and
// held in the service worker's in-memory `stagedFiles` map, so the offscreen
// document does not need IndexedDB access (which is not available there).
export {}
