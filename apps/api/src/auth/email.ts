const FROM = 'Finance <noreply@humza.website>';

export type LoginEmail = {
  to: string;
  otp: string;
  url: string;
};

export async function sendLoginEmail(apiKey: string, message: LoginEmail): Promise<void> {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: FROM,
      to: [message.to],
      subject: 'Your Finance sign-in code',
      text: [
        `Your sign-in code is ${message.otp}.`,
        'It expires in 10 minutes.',
        '',
        'Or open this link:',
        message.url,
        '',
        'If you did not request this, you can ignore this email.',
      ].join('\n'),
    }),
  });

  if (!response.ok) {
    throw new Error(`Resend failed with status ${response.status}`);
  }
}
