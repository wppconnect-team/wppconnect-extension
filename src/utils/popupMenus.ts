export type ModuleGroupId = 'messaging' | 'tools' | 'insights';
export type ActionGroupKey = 'messaging' | 'media' | 'chat' | 'contacts' | 'lab';

export const MODULE_GROUPS: Array<{ id: ModuleGroupId; modules: string[] }> = [
  { id: 'messaging', modules: ['waExecutions', 'broadcasts', 'messageTemplates', 'automations'] },
  { id: 'tools', modules: ['utilities', 'improvements', 'businessTools', 'webhooksApi'] },
  { id: 'insights', modules: ['statistics', 'history', 'export'] }
];

export const ACTION_GROUP_BY_ACTION: Record<string, ActionGroupKey> = {
  sendMessage: 'messaging',
  sendText: 'messaging',
  sendPoll: 'messaging',
  sendLocation: 'messaging',
  sendVCard: 'messaging',
  sendImage: 'media',
  sendAudio: 'media',
  sendVideo: 'media',
  sendDocument: 'media',
  archiveChats: 'chat',
  listChats: 'chat',
  listUnreadChats: 'chat',
  activeChat: 'chat',
  openChat: 'chat',
  openNewChat: 'chat',
  markRead: 'chat',
  markUnread: 'chat',
  pinChat: 'chat',
  unpinChat: 'chat',
  muteChat: 'chat',
  unmuteChat: 'chat',
  archiveChat: 'chat',
  unarchiveChat: 'chat',
  typing: 'chat',
  recording: 'chat',
  pauseTyping: 'chat',
  setInput: 'chat',
  queryContact: 'contacts',
  contactStatus: 'contacts',
  profile: 'contacts',
  profilePicture: 'contacts',
  businessProfile: 'contacts',
  commonGroups: 'contacts',
  diagnostics: 'lab',
  allWaJsFunctions: 'lab'
};

export const ACTION_HOME_MODULE: Record<string, string> = {
  sendMessage: 'broadcasts',
  sendText: 'broadcasts',
  sendPoll: 'broadcasts',
  sendLocation: 'broadcasts',
  sendVCard: 'broadcasts',
  sendImage: 'broadcasts',
  sendAudio: 'broadcasts',
  sendVideo: 'broadcasts',
  sendDocument: 'broadcasts',
  archiveChats: 'waExecutions',
  diagnostics: 'waExecutions',
  listChats: 'utilities',
  listUnreadChats: 'utilities',
  activeChat: 'utilities',
  queryContact: 'utilities',
  openChat: 'utilities',
  openNewChat: 'utilities',
  contactStatus: 'businessTools',
  profile: 'businessTools',
  profilePicture: 'businessTools',
  businessProfile: 'businessTools',
  commonGroups: 'businessTools',
  markRead: 'improvements',
  markUnread: 'improvements',
  pinChat: 'improvements',
  unpinChat: 'improvements',
  muteChat: 'improvements',
  unmuteChat: 'improvements',
  archiveChat: 'improvements',
  unarchiveChat: 'improvements',
  typing: 'improvements',
  recording: 'improvements',
  pauseTyping: 'improvements',
  setInput: 'improvements',
  allWaJsFunctions: 'automations'
};

export function getActionGroupKey(action: string): ActionGroupKey {
  return ACTION_GROUP_BY_ACTION[action] || 'lab';
}

export function getActionHomeModule(action: string): string {
  return ACTION_HOME_MODULE[action] || 'waExecutions';
}

export function normalizeMenuText(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function filterMenuItems<T>(items: T[], query: string, getText: (item: T) => Array<string | undefined | null>): T[] {
  const normalizedQuery = normalizeMenuText(query);
  if (!normalizedQuery) return items.slice();
  const tokens = normalizedQuery.split(' ').filter(Boolean);
  if (tokens.length === 0) return items.slice();

  return items.filter(item => {
    const haystack = normalizeMenuText(getText(item).filter(Boolean).join(' '));
    return tokens.every(token => haystack.includes(token));
  });
}

export function groupMenuItems<T>(items: T[], getGroup: (item: T) => string): Array<{ group: string; items: T[] }> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = getGroup(item);
    const bucket = groups.get(group);
    if (bucket) bucket.push(item);
    else groups.set(group, [item]);
  }
  return Array.from(groups.entries()).map(([group, groupItems]) => ({ group, items: groupItems }));
}

export function moveMenuIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return delta >= 0 ? 0 : count - 1;
  return ((current + delta) % count + count) % count;
}

export function getFocusTrapIndex(currentIndex: number, shiftKey: boolean, count: number): number {
  if (count <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= count) return shiftKey ? count - 1 : 0;
  if (shiftKey) return currentIndex === 0 ? count - 1 : currentIndex - 1;
  return currentIndex === count - 1 ? 0 : currentIndex + 1;
}

export function pushRecentModule(recent: string[], moduleId: string, max = 4): string[] {
  if (!moduleId) return recent.slice(0, Math.max(1, max));
  return [moduleId, ...recent.filter(id => id !== moduleId)].slice(0, Math.max(1, max));
}

export function parseRecentModules(raw: string | null | undefined, allowed: string[], max = 4): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: string[] = [];
    for (const value of parsed) {
      if (typeof value !== 'string') continue;
      if (!allowed.includes(value) || result.includes(value)) continue;
      result.push(value);
      if (result.length >= max) break;
    }
    return result;
  } catch {
    return [];
  }
}
