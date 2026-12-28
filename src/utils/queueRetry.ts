import type { Message } from '../types/Message';

type QueueItemLike = {
  detail?: {
    contact?: unknown;
    hash?: unknown;
    message?: unknown;
    attachment?: unknown;
    buttons?: unknown;
    delay?: unknown;
  } | null;
  error?: string;
};
type QueueStatusLike = {
  items?: QueueItemLike[];
};

export function collectFailedMessages(status?: QueueStatusLike): Message[] {
  const items = status?.items;
  if (!Array.isArray(items)) return [];

  return items.reduce<Message[]>((retryable, item) => {
    const detail = item?.detail;
    if (!item?.error || !detail || typeof detail.contact !== 'string') return retryable;

    const contact = detail.contact.trim();
    if (!contact) return retryable;

    const retry: Message = {
      contact,
      message: typeof detail.message === 'string' ? detail.message : '',
      attachment: (detail.attachment as Message['attachment']) ?? null,
      buttons: Array.isArray(detail.buttons) ? detail.buttons as Message['buttons'] : [],
      delay: typeof detail.delay === 'number' && Number.isFinite(detail.delay) ? detail.delay : 0
    };
    if (typeof detail.hash === 'number' && Number.isFinite(detail.hash)) retry.hash = detail.hash;
    retryable.push(retry);
    return retryable;
  }, []);
}
