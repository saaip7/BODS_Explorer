interface Snapshot { document: string; version: number }
export type HostMessage = Snapshot & { origin: 'editor' } & (
  | { type: 'load'; text: string; filename: string; offset: number }
  | { type: 'pending' }
  | { type: 'select'; offset: number }
);
export type PreviewMessage = { origin: 'preview'; type: 'ready' } | Snapshot & { origin: 'preview' } & (
  | { type: 'status'; valid: boolean }
  | { type: 'reveal'; id: number }
  | { type: 'clear' }
);

function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function fromPreview(message: unknown, document: string, version: number, count: number): message is PreviewMessage {
  if (!message || typeof message !== 'object') return false;
  const data = message as Record<string, unknown>;
  if (data.origin !== 'preview') return false;
  if (data.type === 'ready') return true;
  if (data.document !== document || data.version !== version) return false;
  if (data.type === 'clear') return true;
  if (data.type === 'status') return typeof data.valid === 'boolean';
  return data.type === 'reveal' && natural(data.id) && data.id < count;
}

export function fromHost(message: unknown, document: string | undefined, version: number, length: number): message is HostMessage {
  if (!message || typeof message !== 'object') return false;
  const data = message as Record<string, unknown>;
  if (data.origin !== 'editor' || typeof data.document !== 'string' || !data.document ||
    (document && data.document !== document) || !natural(data.version) || data.version < version) return false;
  if (data.type === 'pending') return true;
  if (!natural(data.offset)) return false;
  if (data.type === 'select') return !!document && data.version === version && data.offset <= length;
  return data.type === 'load' && typeof data.text === 'string' && typeof data.filename === 'string' && data.offset <= data.text.length;
}
