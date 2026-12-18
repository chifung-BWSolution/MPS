export type AppDialogKind = 'alert' | 'confirm' | 'prompt';

export type AppDialogRequest =
  | { id: number; kind: 'alert'; message: string; resolve: () => void }
  | { id: number; kind: 'confirm'; message: string; resolve: (ok: boolean) => void }
  | { id: number; kind: 'prompt'; message: string; defaultValue: string; resolve: (value: string | null) => void };

type PushDialog = (request: AppDialogRequest) => void;

let nextId = 1;
let host: PushDialog | null = null;
const buffer: AppDialogRequest[] = [];

function enqueue(request: AppDialogRequest) {
  if (host) host(request);
  else buffer.push(request);
}

/** Mounted by AppDialogHost. Requests made before mount wait in a buffer. */
export function registerAppDialogHost(push: PushDialog): () => void {
  host = push;
  const queued = buffer.splice(0, buffer.length);
  queued.forEach(push);
  return () => {
    if (host === push) host = null;
  };
}

export function appAlert(message: string): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    enqueue({
      id: nextId++,
      kind: 'alert',
      message,
      resolve: () => {
        if (settled) return;
        settled = true;
        resolve();
      },
    });
  });
}

export function appConfirm(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    enqueue({
      id: nextId++,
      kind: 'confirm',
      message,
      resolve: (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      },
    });
  });
}

export function appPrompt(message: string, defaultValue = ''): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    enqueue({
      id: nextId++,
      kind: 'prompt',
      message,
      defaultValue,
      resolve: (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      },
    });
  });
}

export function isDestructiveDialogMessage(message: string): boolean {
  return /刪除|停用|撤銷|無法復原|不會取錄|停止|重設|取消關聯/.test(message);
}

export function appDialogTitle(kind: AppDialogKind, message: string): string {
  if (kind === 'prompt') return '請輸入';
  if (kind === 'alert') return /失敗/.test(message) ? '無法完成' : '提示';
  if (/刪除/.test(message)) return '確認刪除';
  if (/停用/.test(message)) return '確認停用';
  if (/撤銷/.test(message)) return '確認撤銷';
  if (/重設/.test(message)) return '確認重設';
  if (/不會取錄/.test(message)) return '確認不取錄';
  if (/取消關聯/.test(message)) return '確認取消關聯';
  if (/停止/.test(message)) return '確認停止合作';
  return '請確認';
}
