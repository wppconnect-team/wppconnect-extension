import { createLogMessageHandler, createLogStorage, createLogStore } from './utils/LogStore';

const logStore = createLogStore(createLogStorage({
  get: (keys, callback) => chrome.storage.local.get(keys, callback),
  set: (items, callback) => chrome.storage.local.set(items, callback)
}, () => chrome.runtime.lastError, 'logs'));

const handleLogMessage = createLogMessageHandler(logStore);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => handleLogMessage(message, sendResponse));
