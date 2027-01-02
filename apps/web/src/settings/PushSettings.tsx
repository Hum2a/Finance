import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { BellRing, Send } from 'lucide-react';
import {
  pushStatusResponseSchema,
  pushTestResponseSchema,
} from '@finance/shared';
import { request } from '../sheet/api';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';

const KEY = ['push-status'] as const;

function supportsPush(): boolean {
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function applicationServerKey(publicKey: string): Uint8Array<ArrayBuffer> {
  const base64 = publicKey.replaceAll('-', '+').replaceAll('_', '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!supportsPush()) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

/**
 * PWA push opt-in for this device (PRJ-2090). The browser subscription is
 * stored server-side per user; the panel is honest when VAPID keys are not
 * configured yet or the browser cannot do push.
 */
export function PushSettings() {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: KEY,
    queryFn: async () =>
      pushStatusResponseSchema.parse(
        await request('/api/notifications/push')
      ),
    retry: false,
  });
  const [subscribedHere, setSubscribedHere] = useState<boolean | null>(null);
  const [message, setMessage] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);
  const supported = supportsPush();

  useEffect(() => {
    let cancelled = false;
    void currentSubscription()
      .then((subscription) => {
        if (!cancelled) setSubscribedHere(subscription !== null);
      })
      .catch(() => {
        if (!cancelled) setSubscribedHere(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = async () => {
    const subscription = await currentSubscription().catch(() => null);
    setSubscribedHere(subscription !== null);
    await queryClient.invalidateQueries({ queryKey: KEY });
  };
  const fail = (error: unknown) =>
    setMessage({
      tone: 'error',
      text: error instanceof Error ? error.message : 'That did not work.',
    });

  const enable = useMutation({
    mutationFn: async () => {
      const publicKey = status.data?.publicKey;
      if (!publicKey) throw new Error('Push is not configured yet.');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted')
        throw new Error(
          'Notifications are blocked for this site in your browser settings.'
        );
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(publicKey),
      });
      await request('/api/notifications/push/subscriptions', {
        method: 'POST',
        body: JSON.stringify(subscription.toJSON()),
      });
    },
    onSuccess: async () => {
      setMessage({
        tone: 'ok',
        text: 'Push is on for this device. Send a test to check it lands.',
      });
      await refresh();
    },
    onError: fail,
  });

  const disable = useMutation({
    mutationFn: async () => {
      const subscription = await currentSubscription();
      if (subscription) {
        await request('/api/notifications/push/subscriptions', {
          method: 'DELETE',
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });
        await subscription.unsubscribe();
      }
    },
    onSuccess: async () => {
      setMessage({ tone: 'ok', text: 'Push is off for this device.' });
      await refresh();
    },
    onError: fail,
  });

  const test = useMutation({
    mutationFn: async () =>
      pushTestResponseSchema.parse(
        await request('/api/notifications/push/test', {
          method: 'POST',
          body: '{}',
        })
      ),
    onSuccess: async (result) => {
      setMessage({
        tone: result.sent > 0 ? 'ok' : 'error',
        text:
          result.sent > 0
            ? `Test push sent to ${result.sent} device${result.sent === 1 ? '' : 's'}.`
            : 'No device accepted the test push. Try turning push off and on again.',
      });
      await refresh();
    },
    onError: fail,
  });

  const busy = enable.isPending || disable.isPending || test.isPending;
  const configured = status.data?.configured ?? false;

  return (
    <section
      className="panel rate-settings-panel"
      aria-labelledby="push-heading"
      data-testid="push-settings"
    >
      <header className="panel-head">
        <h2 id="push-heading">
          <BellRing size={16} aria-hidden="true" /> Push notifications
        </h2>
      </header>
      <p className="hint">
        A nudge on this device when reminders need attention, using the same
        list as the dashboard attention centre. Each device opts in
        separately; nothing is sent until you turn it on here.
      </p>
      {!supported ? (
        <p className="hint">
          This browser does not support push notifications. On iPhone or iPad,
          add Finance to the Home Screen first, then open it from there.
        </p>
      ) : status.isPending ? (
        <p className="hint">Checking push setup…</p>
      ) : status.isError ? (
        <p role="alert" className="form-error">
          Could not load push setup.
        </p>
      ) : !configured ? (
        <p className="hint">
          Push is built but not switched on yet: the server VAPID keys still
          need generating (<code>npm run vapid:generate</code>) and syncing.
          The in-app attention centre keeps working meanwhile.
        </p>
      ) : (
        <>
          <p className="hint">
            {subscribedHere
              ? 'Push is on for this device.'
              : 'Push is off for this device.'}{' '}
            {status.data.subscriptionCount} device
            {status.data.subscriptionCount === 1 ? '' : 's'} subscribed on
            this account.
          </p>
          <div className="rate-form">
            {subscribedHere ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                data-testid="push-disable"
                onClick={() => {
                  setMessage(null);
                  disable.mutate();
                }}
              >
                Turn off on this device
              </Button>
            ) : (
              <AnimatedButton
                type="button"
                disabled={busy}
                data-testid="push-enable"
                onClick={() => {
                  setMessage(null);
                  enable.mutate();
                }}
              >
                <BellRing size={14} />{' '}
                {enable.isPending ? 'Waiting for permission…' : 'Turn on push'}
              </AnimatedButton>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={busy || status.data.subscriptionCount === 0}
              data-testid="push-test"
              onClick={() => {
                setMessage(null);
                test.mutate();
              }}
            >
              <Send size={14} /> {test.isPending ? 'Sending…' : 'Send test push'}
            </Button>
          </div>
        </>
      )}
      {message ? (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={message.tone === 'error' ? 'form-error' : 'hint'}
        >
          {message.text}
        </p>
      ) : null}
    </section>
  );
}
