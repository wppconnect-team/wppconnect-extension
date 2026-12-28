import type ArchiveStatus from '../types/ArchiveStatus';
import type Log from '../types/Log';
import type QueueStatus from '../types/QueueStatus';
import type { ScheduledExecution } from '../types/ScheduledExecution';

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
    && left.items.length === right.items.length;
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
    && left.error === right.error;
}

export function sameScheduledExecutions(left: ScheduledExecution[], right: ScheduledExecution[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((execution, index) => sameScheduledExecution(execution, right[index]));
}
