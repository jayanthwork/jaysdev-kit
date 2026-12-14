// Keyboard shortcut (default Alt+T) toggles conversions everywhere; the toolbar badge shows OFF when disabled.
'use strict';

function paintBadge(enabled) {
  chrome.action.setBadgeText({ text: enabled === false ? 'OFF' : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#6b7a82' });
}

chrome.commands.onCommand.addListener(function (command) {
  if (command !== 'toggle-conversions') return;
  chrome.storage.sync.get({ enabled: true }, function (v) {
    chrome.storage.sync.set({ enabled: !v.enabled });
  });
});

chrome.storage.onChanged.addListener(function (changes, area) {
  if (area === 'sync' && changes.enabled) paintBadge(changes.enabled.newValue);
});

function init() { chrome.storage.sync.get({ enabled: true }, function (v) { paintBadge(v.enabled); }); }
chrome.runtime.onStartup.addListener(init);
chrome.runtime.onInstalled.addListener(init);
