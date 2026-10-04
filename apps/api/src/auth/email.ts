export const EMAIL_FROM = 'Finance <noreply@humza.website>';
const SUBJECT = 'Your Finance sign-in code';

export const EMAIL_FONT = "'Manrope','Segoe UI',Helvetica,Arial,sans-serif";
const FONT = EMAIL_FONT;
const SERIF = "Georgia,'Iowan Old Style','Palatino Linotype',serif";

export type LoginEmail = {
  to: string;
  otp: string;
  url: string;
};

export type RenderedLoginEmail = {
  subject: string;
  text: string;
  html: string;
};

export function renderLoginEmail(message: LoginEmail): RenderedLoginEmail {
  const otp = message.otp.trim();
  const link = httpUrl(message.url);
  const safeOtp = escapeHtml(otp);
  const preheader = otp
    ? `Welcome back. Your code is ${otp} and it expires in 10 minutes.`
    : 'Welcome back. Your Finance sign-in link expires in 10 minutes.';

  return {
    subject: SUBJECT,
    text: textBody(otp, link),
    html: htmlBody({ otp, safeOtp, link, preheader }),
  };
}

export async function sendLoginEmail(apiKey: string, message: LoginEmail): Promise<void> {
  const rendered = renderLoginEmail(message);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [message.to],
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    }),
  });

  if (!response.ok) {
    throw new Error(`Resend failed with status ${response.status}`);
  }
}

function textBody(otp: string, link: string | null): string {
  const lines = [
    'Welcome back.',
    '',
    otp ? `Your sign-in code is ${otp}.` : 'Your sign-in link is below.',
    'It expires in 10 minutes.',
  ];
  if (link) {
    lines.push('', 'Or open this link:', link);
  }
  lines.push('', 'If you did not request this, you can ignore this email.');
  return lines.join('\n');
}

function htmlBody(input: {
  otp: string;
  safeOtp: string;
  link: string | null;
  preheader: string;
}): string {
  const href = input.link ? escapeHtml(input.link) : '';
  const linkBlock = input.link
    ? `<tr>
        <td align="center" class="stack-pad" style="padding:28px 40px 0;">
          ${divider()}
          <div style="height:28px;line-height:28px;font-size:28px;">&nbsp;</div>
          ${button(href)}
          <p style="margin:18px 0 0;font-family:${FONT};font-size:11px;line-height:1.5;letter-spacing:0.14em;font-weight:700;color:#6f8b7a;">IF THE BUTTON STAYS QUIET</p>
          <p style="margin:8px 0 0;font-family:${FONT};font-size:12px;line-height:1.55;color:#7f9c8c;word-break:break-all;">
            <a href="${href}" style="color:#7f9c8c;text-decoration:underline;">${href}</a>
          </p>
        </td>
      </tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <meta name="x-apple-disable-message-reformatting">
  <title>${SUBJECT}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&display=swap" rel="stylesheet">
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style>
    :root { color-scheme: dark; supported-color-schemes: dark; }
    body, table, td { font-family: ${FONT}; }
    .card {
      background-color: #12261c;
      background-image:
        url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='560' height='720' viewBox='0 0 560 720'><circle cx='548' cy='-8' r='132' fill='none' stroke='%238fc49e' stroke-opacity='0.34' stroke-width='1.25'/><circle cx='572' cy='16' r='86' fill='none' stroke='%23c5e6c0' stroke-opacity='0.22' stroke-width='1.25'/></svg>"),
        linear-gradient(#12261c, #12261c);
      background-repeat: no-repeat;
      background-position: right top, 0 0;
    }
    @media only screen and (max-width: 520px) {
      .stack-pad { padding-left: 22px !important; padding-right: 22px !important; }
      .hero { font-size: 36px !important; letter-spacing: -1.4px !important; }
      .digit {
        width: 40px !important;
        height: 52px !important;
        font-size: 22px !important;
        line-height: 52px !important;
        border-radius: 12px !important;
      }
      .digit-gap { width: 4px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#050b08;color:#e7f3ea;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;color:#050b08;">
    ${escapeHtml(input.preheader)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#050b08" style="background-color:#050b08;background-image:radial-gradient(ellipse at 18% 0%,#1d4d36 0%,rgba(5,11,8,0) 46%),radial-gradient(ellipse at 100% 12%,#163828 0%,rgba(5,11,8,0) 42%),radial-gradient(ellipse at 50% 100%,#10281c 0%,rgba(5,11,8,0) 50%);">
    <tr>
      <td align="center" style="padding:48px 16px 42px;">
        <!--[if mso]><table role="presentation" width="560" align="center" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
        <table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" bgcolor="#12261c" style="max-width:560px;width:100%;background-color:#12261c;border:1px solid #2c4d3b;border-radius:28px;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,0.38);">
          <tr>
            <td height="3" bgcolor="#8fc49e" style="height:3px;background-color:#8fc49e;background-image:linear-gradient(90deg,#143024 0%,#d8f5e2 42%,#8fc49e 68%,#143024 100%);font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td class="stack-pad" style="padding:34px 40px 8px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td width="28" height="28" align="center" valign="middle" bgcolor="#8fc49e" style="width:28px;height:28px;border-radius:50%;background-color:#8fc49e;background-image:linear-gradient(#b7e0c4,#8fc49e);font-family:${SERIF};font-style:italic;font-size:16px;line-height:28px;color:#102116;">F</td>
                  <td style="padding-left:12px;font-family:${FONT};font-size:12px;line-height:28px;font-weight:700;letter-spacing:0.34em;color:#edf6ee;">FINANCE</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="stack-pad" style="padding:28px 40px 8px;">
              <p style="margin:0 0 18px;font-family:${FONT};font-size:11px;line-height:1.4;font-weight:700;letter-spacing:0.22em;color:#9dbea8;">A LITTLE MORE CLARITY</p>
              <h1 class="hero" style="margin:0;font-family:${FONT};font-size:46px;line-height:0.98;font-weight:500;letter-spacing:-2px;color:#f7fbf4;">
                Good things<br>take a little<br><span style="font-family:${SERIF};font-style:italic;font-weight:400;letter-spacing:-1px;color:#c5e6c0;">growing.</span>
              </h1>
            </td>
          </tr>
          <tr>
            <td class="stack-pad" style="padding:18px 40px 8px;">
              <p style="margin:0;font-family:${FONT};font-size:15px;line-height:1.6;color:#a9c3b2;">Your sign-in is ready. Use the code, or step straight in.</p>
            </td>
          </tr>
          <tr>
            <td class="stack-pad" style="padding:28px 40px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0a1410;background-image:linear-gradient(#0a1410,#0a1410);border:1px solid #2a4636;border-radius:22px;">
                <tr>
                  <td align="center" style="padding:26px 16px 24px;">
                    <p style="margin:0 0 18px;font-family:${FONT};font-size:11px;line-height:1.4;font-weight:700;letter-spacing:0.22em;color:#8eaa98;">YOUR CODE</p>
                    ${input.otp ? digitRow(input.otp) : `<p style="margin:0;font-family:${FONT};font-size:16px;color:#f4fff6;">Use the link below.</p>`}
                    <p style="margin:18px 0 0;">
                      <span style="display:inline-block;padding:7px 12px;border-radius:999px;background-color:#163024;background-image:linear-gradient(#163024,#163024);font-family:${FONT};font-size:11px;line-height:1;font-weight:700;letter-spacing:0.12em;color:#c5e0cf;">EXPIRES IN 10 MINUTES</span>
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          ${linkBlock}
          <tr>
            <td class="stack-pad" style="padding:28px 40px 36px;">
              <p style="margin:0;font-family:${FONT};font-size:13px;line-height:1.6;color:#8eaa98;">If you did not request this, you can ignore this email. Nobody can sign in without the code.</p>
              <p style="margin:18px 0 0;font-family:${FONT};font-size:11px;line-height:1.5;letter-spacing:0.08em;color:#6f8b7a;">PASSWORDLESS &nbsp;·&nbsp; JUST FOR YOU</p>
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
        <p style="margin:22px 0 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#6f8b7a;">
          Made for your everyday peace of mind.<br>
          <a href="https://finance.humza.website" style="color:#8eaa98;text-decoration:none;">finance.humza.website</a>
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function digitRow(otp: string): string {
  const cells = Array.from(otp)
    .map((char, index) => {
      const gap =
        index === 0
          ? ''
          : '<td class="digit-gap" style="width:8px;font-size:0;line-height:0;">&nbsp;</td>';
      return `${gap}<td class="digit" align="center" valign="middle" width="52" height="64" bgcolor="#10281c" style="width:52px;height:64px;background-color:#10281c;background-image:linear-gradient(#1a3c2c,#0c1c15);border:1px solid #3d6b52;border-top:2px solid #b7e0c4;border-radius:16px;font-family:${FONT};font-size:28px;line-height:64px;font-weight:700;color:#ffffff;">${escapeHtml(char)}</td>`;
    })
    .join('');

  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>${cells}</tr></table>`;
}

function divider(): string {
  const rule =
    '<div style="height:1px;line-height:1px;font-size:1px;background-color:#2a4033;background-image:linear-gradient(#2a4033,#2a4033);">&nbsp;</div>';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr>
      <td valign="middle" width="40%">${rule}</td>
      <td align="center" width="64" style="font-family:${FONT};font-size:11px;line-height:1;font-weight:700;letter-spacing:0.22em;color:#8eaa98;">OR</td>
      <td valign="middle" width="40%">${rule}</td>
    </tr>
  </table>`;
}

export function button(href: string): string {
  return `<!--[if mso]>
  <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:52px;v-text-anchor:middle;width:240px;" arcsize="50%" fillcolor="#8fc49e" stroke="f">
    <w:anchorlock/>
    <center style="color:#102116;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;font-weight:700;">Open Finance</center>
  </v:roundrect>
  <![endif]-->
  <!--[if !mso]><!-->
  <a href="${href}" style="display:inline-block;background-color:#8fc49e;background-image:linear-gradient(#b7e0c4,#7dba90);color:#102116;font-family:${FONT};font-size:15px;line-height:1;font-weight:700;letter-spacing:-0.01em;text-decoration:none;padding:18px 32px;border-radius:999px;">Open Finance&nbsp;&rarr;</a>
  <!--<![endif]-->`;
}

function httpUrl(value: string): string | null {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return trimmed;
  } catch {
    return null;
  }
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
