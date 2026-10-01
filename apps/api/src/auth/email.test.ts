import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderLoginEmail, sendLoginEmail } from './email';

const message = {
  to: 'owner@humza.website',
  otp: '482193',
  url: 'https://finance.humza.website/api/auth/magic-link/verify?token=abc&next=1',
};

describe('login email', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('puts the code and link in both the html and the plain text', () => {
    const rendered = renderLoginEmail(message);

    expect(rendered.subject).toBe('Your Finance sign-in code');
    expect(rendered.text).toContain('482193');
    expect(rendered.text).toContain(message.url);
    expect(rendered.text).toContain('10 minutes');
    expect(rendered.html).toContain('>4<');
    expect(rendered.html).toContain('>8<');
    expect(rendered.html).toContain('>2<');
    expect(rendered.html).toContain('>1<');
    expect(rendered.html).toContain('>9<');
    expect(rendered.html).toContain('>3<');
    expect(rendered.html).toContain(
      'href="https://finance.humza.website/api/auth/magic-link/verify?token=abc&amp;next=1"',
    );
    expect(rendered.html).toContain('Open Finance');
    expect(rendered.html).toContain('growing.');
  });

  it('escapes markup in the code and the link', () => {
    const rendered = renderLoginEmail({
      to: 'owner@humza.website',
      otp: '<script>',
      url: 'https://finance.humza.website/?q="><img>',
    });

    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).not.toContain('<img>');
    expect(rendered.html).toContain('&lt;');
    expect(rendered.html).toContain('&quot;');
    expect(rendered.html).toContain('&gt;');
  });

  it('drops a link that is not http or https', () => {
    const rendered = renderLoginEmail({
      to: 'owner@humza.website',
      otp: '123456',
      url: 'javascript:alert(1)',
    });

    expect(rendered.html).not.toContain('javascript:');
    expect(rendered.html).not.toContain('Open Finance');
    expect(rendered.text).not.toContain('javascript:');
  });

  it('sends the html and the plain text through Resend', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await sendLoginEmail('re_test', message);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer re_test');
    const body = JSON.parse(String(init.body)) as {
      from: string;
      to: string[];
      subject: string;
      text: string;
      html: string;
    };
    expect(body.from).toBe('Finance <noreply@humza.website>');
    expect(body.to).toEqual(['owner@humza.website']);
    expect(body.subject).toBe('Your Finance sign-in code');
    expect(body.text).toContain('482193');
    expect(body.html).toContain('growing.');
    expect(body.html).toContain('token=abc&amp;next=1');
  });

  it('rejects a failed Resend response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 422 })));

    await expect(sendLoginEmail('re_test', message)).rejects.toThrow('Resend failed with status 422');
  });
});
