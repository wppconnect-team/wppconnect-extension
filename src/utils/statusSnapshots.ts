import type ArchiveStatus from '../types/ArchiveStatus';
import type Log from '../types/Log';
import type QueueStatus from '../types/QueueStatus';
import type { ScheduledExecution } from '../types/ScheduledExecution';

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

function sameRetryDetail(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false;
  const leftDetail = left as Record<string, unknown>;
  const rightDetail = right as Record<string, unknown>;
  return leftDetail.contact === rightDetail.contact
    && leftDetail.message === rightDetail.message
    && Object.is(leftDetail.delay, rightDetail.delay)
    && Object.is(leftDetail.hash, rightDetail.hash)
    && sameJsonValue(leftDetail.attachment, rightDetail.attachment)
    && sameJsonValue(leftDetail.buttons, rightDetail.buttons);
}

function sameQueueItem(left: QueueStatus['items'][number], right: QueueStatus['items'][number]): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  if (left.elapsedTime !== right.elapsedTime || left.error !== right.error) return false;
  if (!left.error) return (left.detail as { contact?: unknown } | null)?.contact === (right.detail as { contact?: unknown } | null)?.contact;
  return sameRetryDetail(left.detail, right.detail);
}

export function sameQueueStatus(left?: QueueStatus, right?: QueueStatus): boolean {
  if (left === right) return true;
  if (!left || !right) return false;

  return left.isProcessing === right.isProcessing
    && left.totalItems === right.totalItems
    && left.processedItems === right.processedItems
    && left.remainingItems === right.remainingItems
    && left.failedItems === right.failedItems
    && left.elapsedTime === right.elapsedTime
    && left.sendingMessage === right.sendingMessage
    && left.waiting === right.waiting
    && left.items.length === right.items.length
    && left.items.every((item, index) => sameQueueItem(item, right.items[index]));
}

export function sameArchiveStatus(left?: ArchiveStatus, right?: ArchiveStatus): boolean {
  if (left === right) return true;
  if (!left || !right) return false;

  return left.isProcessing === right.isProcessing
    && left.phase === right.phase
    && left.totalItems === right.totalItems
    && left.totalChats === right.totalChats
    && left.archivedChats === right.archivedChats
    && left.processedItems === right.processedItems
    && left.remainingItems === right.remainingItems
    && left.failedItems === right.failedItems
    && left.elapsedTime === right.elapsedTime
    && left.currentChat === right.currentChat
    && left.error === right.error
    && left.waiting === right.waiting
    && left.aborted === right.aborted
    && (left.failedChats?.length ?? 0) === (right.failedChats?.length ?? 0);
}

function sameExecutionDetails(left: Log['executionDetails'], right: Log['executionDetails']): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return JSON.stringify(left) === JSON.stringify(right);
}

function sameLog(left: Log, right: Log): boolean {
  if (left === right) return true;
  return left.id === right.id
    && left.level === right.level
    && left.message === right.message
    && left.attachment === right.attachment
    && left.contact === right.contact
    && left.date === right.date
    && sameExecutionDetails(left.executionDetails, right.executionDetails);
}

export function sameLogs(left: Log[], right: Log[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((log, index) => sameLog(log, right[index]));
}

function sameScheduledExecution(left: ScheduledExecution, right: ScheduledExecution): boolean {
  if (left === right) return true;
  return left.id === right.id
    && left.label === right.label
    && left.target === right.target
    && left.scheduledAt === right.scheduledAt
    && left.createdAt === right.createdAt
    && left.updatedAt === right.updatedAt
    && left.status === right.status
    && left.error === right.error
    && sameJsonValue(left.payload, right.payload)
    && sameJsonValue(left.result, right.result);
}

export function sameScheduledExecutions(left: ScheduledExecution[], right: ScheduledExecution[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((execution, index) => sameScheduledExecution(execution, right[index]));
}
