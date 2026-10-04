import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';
import { listPasskeys, registerPasskey, removePasskey, renamePasskey, supportsPasskeys, type Passkey } from '../auth/passkeys';

const KEY = ['passkeys'] as const;

/** Add, rename and remove passkeys for the signed-in user. */
export function PasskeySettings() {
  const queryClient = useQueryClient();
  const passkeys = useQuery({ queryKey: KEY, queryFn: listPasskeys });
  const [name, setName] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
  const fail = (error: unknown) =>
    setMessage({
      tone: 'error',
      text:
        error instanceof Error && error.name === 'NotAllowedError'
          ? 'The passkey prompt was cancelled.'
          : error instanceof Error
            ? error.message
            : 'That did not work.',
    });
  const add = useMutation({
    mutationFn: () => registerPasskey(name.trim() || 'This device'),
    onSuccess: async () => {
      setName('');
      setMessage({ tone: 'ok', text: 'Passkey added. You can sign in with it next time.' });
      await refresh();
    },
    onError: fail,
  });
  const supported = supportsPasskeys();

  return (
    <section className="panel rate-settings-panel" aria-labelledby="passkey-heading" data-testid="passkey-settings">
      <header className="panel-head">
        <h2 id="passkey-heading">
          <KeyRound size={16} aria-hidden="true" /> Passkeys
        </h2>
      </header>
      <p className="hint">
        Sign in with your device's fingerprint, face or PIN instead of waiting for an email code. Passkeys belong to
        this account only.
      </p>
      {!supported ? <p className="hint">This browser does not support passkeys.</p> : null}
      {passkeys.isPending ? <p className="hint">Loading passkeys…</p> : null}
      {passkeys.isError ? (
        <p role="alert" className="form-error">
          Could not load your passkeys.
        </p>
      ) : null}
      {passkeys.data && passkeys.data.length === 0 ? <p className="hint">No passkeys yet.</p> : null}
      <ul className="plain passkey-list" data-testid="passkey-list">
        <AnimatePresence initial={false}>
          {(passkeys.data ?? []).map((item) => (
            <PasskeyRow key={item.id} passkey={item} onChange={refresh} onError={fail} />
          ))}
        </AnimatePresence>
      </ul>
      {supported ? (
        <form
          className="rate-form"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            setMessage(null);
            add.mutate();
          }}
        >
          <label>
            Name
            <input value={name} placeholder="Humza's phone" data-testid="passkey-name" onChange={(event) => setName(event.target.value)} />
          </label>
          <AnimatedButton type="submit" disabled={add.isPending} data-testid="passkey-add">
            <Plus size={14} /> {add.isPending ? 'Waiting for your device…' : 'Add a passkey'}
          </AnimatedButton>
        </form>
      ) : null}
      {message ? (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'form-error' : 'hint'}>
          {message.text}
        </p>
      ) : null}
    </section>
  );
}

function PasskeyRow({ passkey, onChange, onError }: { passkey: Passkey; onChange: () => Promise<void>; onError: (error: unknown) => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(passkey.name ?? '');
  const label = passkey.name || 'Unnamed passkey';
  const rename = useMutation({
    mutationFn: () => renamePasskey(passkey.id, name.trim()),
    onSuccess: async () => {
      setEditing(false);
      await onChange();
    },
    onError,
  });
  const remove = useMutation({ mutationFn: () => removePasskey(passkey.id), onSuccess: onChange, onError });
  return (
    <motion.li layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} data-testid="passkey-row">
      {editing ? (
        <form
          className="budget-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) rename.mutate();
          }}
        >
          <input aria-label={`New name for ${label}`} value={name} onChange={(event) => setName(event.target.value)} autoFocus />
          <Button type="submit" size="sm" variant="outline" disabled={rename.isPending}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <span>
          <KeyRound size={14} aria-hidden="true" /> {label}
          {passkey.createdAt ? <span className="hint"> · added {passkey.createdAt.slice(0, 10)}</span> : null}
          <span className="passkey-actions">
            <Button variant="ghost" size="icon" aria-label={`Rename ${label}`} onClick={() => setEditing(true)}>
              <Pencil size={14} />
            </Button>
            <Button variant="ghost" size="icon" aria-label={`Remove ${label}`} disabled={remove.isPending} onClick={() => remove.mutate()}>
              <Trash2 size={14} />
            </Button>
          </span>
        </span>
      )}
    </motion.li>
  );
}
