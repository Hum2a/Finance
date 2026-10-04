import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FCA_REGISTER_URL, providerSchema, type Provider } from '@finance/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { ExternalLink, Landmark } from 'lucide-react';
import { Button } from '../components/ui/button';
import { BankLogo } from '../components/bank-logo';
import { ApiError, loadProviders, request } from '../sheet/api';

function updateLicence(id: string, licenceGroup: string | null): Promise<Provider> {
  return request(`/api/providers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ licenceGroup }),
  }).then((body) => providerSchema.parse(body));
}

/** Providers that share a banking licence share one FSCS limit. */
export function ProviderLicences() {
  const providers = useQuery({ queryKey: ['providers'], queryFn: loadProviders });
  const active = (providers.data ?? []).filter((provider) => provider.archivedAt == null);
  const groups = [...new Set(active.flatMap((provider) => (provider.licenceGroup ? [provider.licenceGroup] : [])))].sort();
  return (
    <section id="licences" className="panel rate-settings-panel" aria-labelledby="licence-heading" data-testid="licence-settings">
      <header className="panel-head">
        <h2 id="licence-heading">
          <Landmark size={16} aria-hidden="true" /> Banking licences
        </h2>
      </header>
      <p className="hint">
        Some brands share one banking licence, so they share one FSCS limit. Give those providers the same group name.
        Leave it blank for a provider with its own licence. Check each firm on the{' '}
        <a href={FCA_REGISTER_URL} target="_blank" rel="noreferrer">
          FCA register <ExternalLink size={11} aria-hidden="true" />
        </a>
        ; nothing here is filled in for you.
      </p>
      {providers.isPending ? <p className="hint">Loading providers…</p> : null}
      {providers.isError ? (
        <p role="alert" className="form-error">
          Could not load providers.
        </p>
      ) : null}
      {providers.data && active.length === 0 ? <p className="hint">Add an account first.</p> : null}
      <datalist id="licence-groups">
        {groups.map((group) => (
          <option key={group} value={group} />
        ))}
      </datalist>
      <div className="benchmark-list">
        {active.map((provider) => (
          <LicenceRow key={provider.id} provider={provider} />
        ))}
      </div>
    </section>
  );
}

function LicenceRow({ provider }: { provider: Provider }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(provider.licenceGroup ?? '');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  useEffect(() => setValue(provider.licenceGroup ?? ''), [provider.licenceGroup]);
  const save = useMutation({
    mutationFn: (group: string | null) => updateLicence(provider.id, group),
    onSuccess: async () => {
      setMessage({ tone: 'ok', text: 'Saved.' });
      await queryClient.invalidateQueries({ queryKey: ['providers'] });
      await queryClient.invalidateQueries({ queryKey: ['overview'] });
    },
    onError: (error) => setMessage({ tone: 'error', text: error instanceof ApiError ? error.message : 'Could not save.' }),
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    save.mutate(value.trim() ? value.trim().slice(0, 80) : null);
  }
  return (
    <form className="licence-row" onSubmit={submit} data-testid={`licence-${provider.id}`}>
      <span className="provider-cell">
        <BankLogo name={provider.name} />
        {provider.name}
      </span>
      <label>
        <span className="sr-only">Licence group for {provider.name}</span>
        <input
          value={value}
          list="licence-groups"
          placeholder="Own licence"
          data-testid={`licence-input-${provider.id}`}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <Button type="submit" variant="outline" size="sm" disabled={save.isPending} data-testid={`licence-save-${provider.id}`}>
        {save.isPending ? 'Saving…' : 'Save'}
      </Button>
      {message ? (
        <span role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'form-error' : 'hint'}>
          {message.text}
        </span>
      ) : null}
    </form>
  );
}
