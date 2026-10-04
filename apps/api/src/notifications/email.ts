import {
  formatPence,
  type Reminder,
  type weeklyDigestFigures,
} from '@finance/shared';
import { button, EMAIL_FONT, EMAIL_FROM, escapeHtml } from '../auth/email';

export type NotificationEmail = { subject: string; text: string; html: string };
function layout(title: string, body: string, origin: string): string {
  const href = escapeHtml(new URL('/settings', origin).href);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(
    title
  )}</title></head>
  <body style="margin:0;background:#050b08;color:#e7f3ea;font-family:${EMAIL_FONT};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#12261c;border:1px solid #2c4d3b;border-top:3px solid #8fc49e;border-radius:28px;"><tr><td style="padding:32px 24px;">
  <p style="font-size:12px;letter-spacing:.3em;color:#c5e6c0;">FINANCE</p><h1 style="font-size:28px;letter-spacing:-1px;font-weight:500;">${escapeHtml(
    title
  )}</h1>
  ${body}<p style="margin-top:28px;">${button(
    escapeHtml(new URL('/dashboard', origin).href)
  )}</p>
  <p style="font-size:12px;line-height:1.6;color:#8eaa98;">Made for your everyday peace of mind.<br><a href="${href}" style="color:#8eaa98;">Manage email preferences</a></p>
  </td></tr></table></td></tr></table></body></html>`;
}
function item(
  title: string,
  detail: string,
  path: string,
  origin: string
): string {
  return `<li style="margin:0 0 18px;line-height:1.6;"><a href="${escapeHtml(
    new URL(path, origin).href
  )}" style="color:#c5e6c0;font-weight:700;">${escapeHtml(
    title
  )}</a><br><span style="color:#a9c3b2;">${escapeHtml(detail)}</span></li>`;
}
export function renderDailyEmail(
  reminders: readonly Reminder[],
  origin: string
): NotificationEmail {
  const title = reminders[0]?.title ?? 'Your Finance reminders';
  const headings = {
    overdue: 'Overdue',
    today: 'Due today',
    upcoming: 'Coming up',
    review: 'Worth a review',
  };
  const text = [title];
  const sections: string[] = [];
  for (const urgency of ['overdue', 'today', 'upcoming', 'review'] as const) {
    const rows = reminders.filter((reminder) => reminder.urgency === urgency);
    if (!rows.length) continue;
    text.push(
      '',
      headings[urgency],
      ...rows.map(
        (row) =>
          `${row.title}\n${row.detail}\n${new URL(row.path, origin).href}`
      )
    );
    sections.push(
      `<h2 style="font-size:17px;color:#8fc49e;">${
        headings[urgency]
      }</h2><ul style="padding-left:20px;">${rows
        .map((row) => item(row.title, row.detail, row.path, origin))
        .join('')}</ul>`
    );
  }
  text.push('', `Email preferences: ${new URL('/settings', origin).href}`);
  return {
    subject: title,
    text: text.join('\n'),
    html: layout(title, sections.join(''), origin),
  };
}
export function renderWeeklyEmail(
  figures: ReturnType<typeof weeklyDigestFigures>,
  origin: string
): NotificationEmail {
  const title = 'Your week in savings';
  const lines = [
    `${figures.from} to ${figures.to}`,
    `Total savings: ${formatPence(figures.totalPence)}${
      figures.unknownBalances
        ? ` (partial: ${figures.unknownBalances} accounts have no balance)`
        : ''
    }`,
    `Change over the week: ${figures.changePence > 0 ? '+' : ''}${formatPence(
      figures.changePence
    )}${
      figures.unknownChanges
        ? ` (excludes ${figures.unknownChanges} accounts without comparable balances)`
        : ''
    }`,
    `Interest logged this week: ${formatPence(figures.interestPence)}`,
    `ISA ${figures.taxYear}: ${formatPence(
      figures.isa.overall.usedPence
    )} used · ${formatPence(figures.isa.overall.remainingPence)} remaining`,
    ...(figures.isa.cash ? [`Cash ISA: ${formatPence(figures.isa.cash.usedPence)} used · ${formatPence(figures.isa.cash.remainingPence)} remaining`] : []),
  ];
  const upcoming = figures.upcoming.map(
    (row) => `${row.dueOn}: ${row.title}\n${new URL(row.path, origin).href}`
  );
  const body = `${lines
    .map(
      (line) =>
        `<p style="line-height:1.6;color:#a9c3b2;">${escapeHtml(line)}</p>`
    )
    .join('')}<h2 style="font-size:17px;color:#8fc49e;">Next 30 days</h2>${
    figures.upcoming.length
      ? `<ul style="padding-left:20px;">${figures.upcoming
          .map((row) => item(row.title, row.dueOn, row.path, origin))
          .join('')}</ul>`
      : '<p>No scheduled deposits, maturities or bonus endings.</p>'
  }<p style="line-height:1.6;"><a href="${escapeHtml(
    new URL('/quick-update', origin).href
  )}" style="color:#8fc49e;font-weight:700;">Update your balances in a minute</a></p>`;
  return {
    subject: title,
    text: [
      title,
      ...lines,
      '',
      'Next 30 days',
      ...(upcoming.length
        ? upcoming
        : ['No scheduled deposits, maturities or bonus endings.']),
      '',
      `Update your balances: ${new URL('/quick-update', origin).href}`,
      `Open Finance: ${new URL('/dashboard', origin).href}`,
      `Email preferences: ${new URL('/settings', origin).href}`,
    ].join('\n'),
    html: layout(title, body, origin),
  };
}
export async function sendNotificationEmail(
  apiKey: string,
  to: string,
  email: NotificationEmail,
  idempotencyKey: string
): Promise<void> {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(20_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ from: EMAIL_FROM, to: [to], ...email }),
  });
  if (!response.ok)
    throw new Error(`Resend failed with status ${response.status}`);
}
