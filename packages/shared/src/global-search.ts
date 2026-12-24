/**
 * Global search ranking across accounts, bills, transactions and cards,
 * plus command-palette action registry (PRJ-2124).
 */

export type SearchEntityKind = 'account' | 'bill' | 'transaction' | 'card' | 'action';

export interface SearchDocument {
  readonly id: string;
  readonly kind: SearchEntityKind;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly href: string;
  readonly keywords?: readonly string[] | undefined;
  readonly amountPence?: number | undefined;
}

export interface SearchResult extends SearchDocument {
  readonly score: number;
}

export const COMMAND_PALETTE_ACTIONS: readonly SearchDocument[] = [
  { id: 'act-quick-update', kind: 'action', title: 'Quick update balances', href: '/overview?action=quick-update', keywords: ['balance', 'update', 'snapshot'] },
  { id: 'act-add-bill', kind: 'action', title: 'Add bill', href: '/bills?action=new', keywords: ['recurring', 'payment'] },
  { id: 'act-import', kind: 'action', title: 'Import statement CSV', href: '/spending/imports', keywords: ['emma', 'csv', 'upload'] },
  { id: 'act-privacy', kind: 'action', title: 'Toggle privacy mode', href: '#privacy-toggle', keywords: ['blur', 'hide', 'mask'] },
  { id: 'act-export', kind: 'action', title: 'Export backup', href: '/settings/data', keywords: ['backup', 'download', 'json'] },
];

export function searchFinanceDocuments(
  documents: readonly SearchDocument[],
  query: string,
  limit = 20,
): SearchResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/).filter(Boolean);

  const scored: SearchResult[] = [];
  for (const doc of documents) {
    const title = doc.title.toLowerCase();
    const subtitle = (doc.subtitle ?? '').toLowerCase();
    const kw = (doc.keywords ?? []).join(' ').toLowerCase();
    const hay = `${title} ${subtitle} ${kw}`;

    if (!terms.every((t) => hay.includes(t))) continue;

    let score = 0;
    if (title === q) score += 100;
    else if (title.startsWith(q)) score += 60;
    else if (title.includes(q)) score += 40;
    if (subtitle.includes(q)) score += 15;
    if (kw.includes(q)) score += 10;
    if (doc.kind === 'action') score += 5;
    scored.push({ ...doc, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, Math.max(1, limit));
}
