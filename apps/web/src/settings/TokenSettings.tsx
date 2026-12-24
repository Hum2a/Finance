import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Check, Copy, KeyRound, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  API_ENDPOINTS, API_RESOURCES, apiTokenCreatedSchema, apiTokenListSchema, apiTokenRevealSchema, normalisePermissions, presetPermissions,
  type ApiAction, type ApiPermissions, type ApiResource, type ApiTokenSummary,
} from '@finance/shared';
import { request } from '../sheet/api';
import { Button } from '../components/ui/button';
import { AnimatedButton } from '../components/animate-ui/button';

const KEY = ['api-tokens'] as const;
const ACTIONS: { id: ApiAction; label: string; hint: string }[] = [
  { id: 'read', label: 'Read', hint: 'View data' },
  { id: 'write', label: 'Write', hint: 'Create & update' },
  { id: 'admin', label: 'Admin', hint: 'Delete & sensitive' },
];

function PermissionGrid({ value, onChange, disabled }: {
  value: ApiPermissions;
  onChange: (next: Record<ApiResource, { read: boolean; write: boolean; admin: boolean }>) => void;
  disabled?: boolean;
}) {
  const perms = normalisePermissions(value);
  const toggle = (resource: ApiResource, action: ApiAction) => {
    const next = normalisePermissions(perms);
    const turningOn = !next[resource][action];
    next[resource][action] = turningOn;
    if (turningOn && action === 'admin') { next[resource].write = true; next[resource].read = true; }
    if (turningOn && action === 'write') next[resource].read = true;
    if (!turningOn && action === 'read') { next[resource].write = false; next[resource].admin = false; }
    if (!turningOn && action === 'write') next[resource].admin = false;
    onChange(next);
  };
  return (
    <div className="token-permissions" role="group" aria-label="Token permissions">
      <div className="token-permission-head" aria-hidden="true">
        <span>Data area</span>{ACTIONS.map((a) => <span key={a.id} title={a.hint}>{a.label}</span>)}
      </div>
      {API_RESOURCES.map((resource) => (
        <div className="token-permission-row" key={resource.id}>
          <div>
            <strong>{resource.label}</strong>
            <p>{resource.description}</p>
          </div>
          {ACTIONS.map((action) => (
            <button
              key={action.id} type="button" disabled={disabled}
              className="token-permission-toggle"
              aria-pressed={perms[resource.id][action.id]}
              aria-label={`${action.label} ${resource.label}`}
              onClick={() => toggle(resource.id, action.id)}
            >
              {perms[resource.id][action.id] ? <Check size={15} aria-hidden="true" /> : <span aria-hidden="true">—</span>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function TokenCard({ token, onCopy, busy }: { token: ApiTokenSummary; onCopy: (t: ApiTokenSummary) => void; busy: boolean }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(token.name);
  const refresh = () => client.invalidateQueries({ queryKey: KEY });
  const save = useMutation({
    mutationFn: (patch: object) => request(`/api/tokens/${token.id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    onSuccess: refresh,
  });
  const revoke = useMutation({
    mutationFn: () => request(`/api/tokens/${token.id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const rotate = useMutation({
    mutationFn: async () => apiTokenCreatedSchema.parse(await request(`/api/tokens/${token.id}/rotate`, { method: 'POST', body: '{}' })),
    onSuccess: async (data) => { await navigator.clipboard.writeText(data.plaintext).catch(() => undefined); await refresh(); },
  });
  const revoked = Boolean(token.revokedAt);
  const granted = API_ENDPOINTS.filter((e) => normalisePermissions(token.permissions)[e.resource][e.action]).length;
  const ageDays = Math.floor((Date.now() - new Date(token.createdAt).getTime()) / 86_400_000);
  const lastUsedDays = token.lastUsedAt ? Math.floor((Date.now() - new Date(token.lastUsedAt).getTime()) / 86_400_000) : null;
  const unusedLong = !revoked && ((lastUsedDays === null && ageDays >= 14) || (lastUsedDays !== null && lastUsedDays >= 30));
  return (
    <motion.li layout className={`token-card${revoked ? ' token-revoked' : ''}`} data-testid="api-token-card">
      <div className="token-card-head">
        <div>
          <strong>{token.name}</strong>
          <p className="hint">
            <code>{token.prefix}</code> · {revoked ? 'Revoked' : `${granted} of ${API_ENDPOINTS.length} endpoints`}
            {token.lastUsedAt ? ` · last used ${new Date(token.lastUsedAt).toLocaleString('en-GB')}` : ' · never used'}
            {token.expiresAt ? ` · expires ${new Date(token.expiresAt).toLocaleDateString('en-GB')}` : !revoked ? ' · never expires' : ''}
          </p>
          {!revoked && (!token.expiresAt || unusedLong) && (
            <p className="hint" role="note">
              {!token.expiresAt ? 'Warning: this token never expires — set an expiry or rotate it regularly. ' : ''}
              {unusedLong ? (lastUsedDays === null ? `Unused since created (${ageDays}d ago) — consider revoking if not needed.` : `Unused for ${lastUsedDays}d — consider revoking if not needed.`) : ''}
            </p>
          )}
        </div>
        {!revoked && (
          <div className="token-actions">
            <Button type="button" variant="outline" disabled={busy} onClick={() => onCopy(token)}>
              <Copy size={15} aria-hidden="true" /> Copy token
            </Button>
            <Button type="button" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? 'Hide permissions' : 'Permissions'}
            </Button>
          </div>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && !revoked && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="token-editor">
            <label className="token-name">
              Name
              <span>
                <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
                <Button type="button" variant="outline" disabled={save.isPending || !name.trim() || name === token.name}
                  onClick={() => save.mutate({ name: name.trim() })}>Rename</Button>
              </span>
            </label>
            <div className="token-presets" role="group" aria-label="Permission presets">
              <span>Preset:</span>
              {(['read', 'write', 'full'] as const).map((preset) => (
                <Button key={preset} type="button" variant="outline" disabled={save.isPending}
                  onClick={() => save.mutate({ permissions: presetPermissions(preset) })}>
                  {preset === 'read' ? 'Read only' : preset === 'write' ? 'Read + write' : 'Full access'}
                </Button>
              ))}
            </div>
            <PermissionGrid value={token.permissions} disabled={save.isPending}
              onChange={(permissions) => save.mutate({ permissions })} />
            <p className="hint">Changes save as you tap. Admin includes delete, backup restore, test emails and (for the API tokens area) token management.</p>
            <div className="token-danger">
              <Button type="button" variant="outline" disabled={rotate.isPending}
                onClick={() => { if (window.confirm(`Rotate “${token.name}”? The old token stops working immediately and the new one is copied.`)) rotate.mutate(); }}>
                <RefreshCw size={15} aria-hidden="true" /> Rotate
              </Button>
              <Button type="button" variant="outline" disabled={revoke.isPending}
                onClick={() => { if (window.confirm(`Revoke “${token.name}”? Agents using it lose access immediately.`)) revoke.mutate(); }}>
                <Trash2 size={15} aria-hidden="true" /> Revoke
              </Button>
            </div>
            {(save.isError || revoke.isError || rotate.isError) && <p role="alert" className="form-error">That did not save. Try again.</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

/** Create, copy and permission-manage agent API tokens (MCP + REST). */
export function TokenSettings() {
  const client = useQueryClient();
  const tokens = useQuery({ queryKey: KEY, queryFn: async () => apiTokenListSchema.parse(await request('/api/tokens')).tokens });
  const [name, setName] = useState('');
  const [preset, setPreset] = useState<'read' | 'write' | 'full' | 'custom'>('write');
  const [custom, setCustom] = useState<ApiPermissions>(() => presetPermissions('write'));
  const [expiry, setExpiry] = useState('90');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: KEY });
  const fail = (error: unknown) => setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'That did not work.' });

  const create = useMutation({
    mutationFn: async () => {
      const days = expiry === 'never' ? null : Number(expiry);
      return apiTokenCreatedSchema.parse(await request('/api/tokens', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          permissions: preset === 'custom' ? custom : presetPermissions(preset),
          expiresAt: days ? new Date(Date.now() + days * 86_400_000).toISOString() : null,
        }),
      }));
    },
    onSuccess: async (data) => {
      await navigator.clipboard.writeText(data.plaintext).catch(() => undefined);
      setName('');
      setMessage({ tone: 'ok', text: `“${data.token.name}” created and copied. Paste it into your agent's secret store — you can copy it again here any time.` });
      await refresh();
    },
    onError: fail,
  });
  const copy = useMutation({
    mutationFn: async (token: ApiTokenSummary) => {
      const data = apiTokenRevealSchema.parse(
        await request(`/api/tokens/${token.id}/reveal`, { method: 'POST', body: '{}' }));
      await navigator.clipboard.writeText(data.plaintext);
      return token;
    },
    onSuccess: (token) => setMessage({ tone: 'ok', text: `“${token.name}” copied to your clipboard.` }),
    onError: fail,
  });
  const submit = (event: FormEvent) => { event.preventDefault(); if (name.trim()) create.mutate(); };

  return (
    <section className="panel rate-settings-panel" aria-labelledby="tokens-heading" data-testid="token-settings">
      <header className="panel-head">
        <h2 id="tokens-heading"><KeyRound size={16} aria-hidden="true" /> API tokens &amp; MCP</h2>
      </header>
      <p className="hint">
        Give an agent its own token, tick exactly what it may touch, and copy it whenever you need it.
        Agents connect to <code>https://finance.humza.website/api/mcp</code> with
        <code> Authorization: Bearer …</code> — the same token works on every Finance endpoint it is allowed.
        Guide: <code>/api/agent-guide</code>.
      </p>
      <form className="token-create" onSubmit={submit}>
        <label>
          Token name
          <input value={name} maxLength={80} placeholder="e.g. Turtwig" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Access
          <select value={preset} onChange={(e) => setPreset(e.target.value as typeof preset)}>
            <option value="read">Read only — everything, no changes</option>
            <option value="write">Read + write — no deletes (recommended)</option>
            <option value="full">Full access — including deletes &amp; tokens</option>
            <option value="custom">Custom — pick per area below</option>
          </select>
        </label>
        <label>
          Expires
          <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
            <option value="30">In 30 days</option>
            <option value="90">In 90 days (recommended)</option>
            <option value="365">In a year</option>
            <option value="never">Never (not recommended)</option>
          </select>
        </label>
        <AnimatedButton type="submit" disabled={create.isPending || !name.trim()}>
          <Plus size={16} aria-hidden="true" /> {create.isPending ? 'Creating…' : 'Create & copy token'}
        </AnimatedButton>
        {preset === 'custom' && (
          <div className="token-create-custom">
            <PermissionGrid value={custom} onChange={setCustom} />
          </div>
        )}
      </form>
      {expiry === 'never' && (
        <p className="hint" role="note">
          Warning: tokens that never expire stay valid until manually revoked. Prefer 90 days and rotate periodically.
        </p>
      )}
      {message && (
        <p role="status" className={message.tone === 'ok' ? 'settings-status' : 'form-error'}>
          {message.tone === 'ok' ? <ShieldCheck size={16} aria-hidden="true" /> : null} {message.text}
        </p>
      )}
      {tokens.isPending ? <p className="hint">Loading tokens…</p> : null}
      {tokens.isError ? <p role="alert" className="form-error">Could not load your tokens.</p> : null}
      {tokens.data && tokens.data.length === 0 ? <p className="hint">No tokens yet. Create one above for your first agent.</p> : null}
      {tokens.data && tokens.data.length > 0 && (() => {
        const active = tokens.data.filter((t) => !t.revokedAt);
        const neverExpires = active.filter((t) => !t.expiresAt).length;
        const neverUsed = active.filter((t) => !t.lastUsedAt).length;
        const revokedCount = tokens.data.length - active.length;
        return (
          <p className="hint" data-testid="token-usage-summary">
            {active.length} active · {neverUsed} never used · {neverExpires} never expire · {revokedCount} revoked
          </p>
        );
      })()}
      <ul className="plain token-list">
        <AnimatePresence initial={false}>
          {(tokens.data ?? []).map((token) => (
            <TokenCard key={token.id} token={token} busy={copy.isPending} onCopy={(t) => copy.mutate(t)} />
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
}
