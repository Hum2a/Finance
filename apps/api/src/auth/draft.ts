import { AsyncLocalStorage } from 'node:async_hooks';

export type LoginDraft = {
  otp?: string;
  url?: string;
  sent: boolean;
  pending?: Promise<void>;
  send: (input: { otp: string; url: string }) => Promise<void>;
};

const drafts = new AsyncLocalStorage<LoginDraft>();

export function runWithLoginDraft<T>(draft: LoginDraft, fn: () => Promise<T>): Promise<T> {
  return drafts.run(draft, fn);
}

export function currentLoginDraft(): LoginDraft | undefined {
  return drafts.getStore();
}

export function noteLoginOtp(otp: string): void {
  const draft = drafts.getStore();
  if (!draft) return;
  draft.otp = otp;
  queueLoginEmail(draft);
}

export function noteLoginLink(url: string): void {
  const draft = drafts.getStore();
  if (!draft) return;
  draft.url = url;
  queueLoginEmail(draft);
}

function queueLoginEmail(draft: LoginDraft): void {
  if (draft.sent || !draft.otp || !draft.url) return;
  draft.sent = true;
  const otp = draft.otp;
  const url = draft.url;
  draft.pending = draft.send({ otp, url });
}
