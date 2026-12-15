export async function solveKeyBotChallenge(
  deviceId: string,
  appCheckHeaders: Record<string, string>
): Promise<{ challengeToken: string; challengeNonce: string }> {
  const challengeRes = await fetch(`/api/keys/challenge?deviceId=${encodeURIComponent(deviceId)}`, {
    headers: appCheckHeaders,
    cache: 'no-store',
  });
  const challengeText = await challengeRes.text();
  let challengeData: { challengeToken?: string; difficulty?: number; error?: string } = {};
  try {
    challengeData = JSON.parse(challengeText);
  } catch {
    throw new Error(`Security challenge check failed (HTTP ${challengeRes.status}).`);
  }
  if (!challengeRes.ok || !challengeData.challengeToken) {
    throw new Error(challengeData.error || `Security challenge failed (HTTP ${challengeRes.status}).`);
  }

  const token = challengeData.challengeToken;
  const difficulty = Math.max(1, Math.min(5, Number(challengeData.difficulty) || 3));
  const prefix = '0'.repeat(difficulty);
  const encoder = new TextEncoder();

  for (let nonce = 0; nonce < 250000; nonce++) {
    const buf = await crypto.subtle.digest('SHA-256', encoder.encode(`${token}:${nonce}`));
    const bytes = new Uint8Array(buf);
    let hex = '';
    for (let i = 0; i < 4; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    if (hex.startsWith(prefix)) {
      return { challengeToken: token, challengeNonce: String(nonce) };
    }
    if (nonce > 0 && nonce % 400 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  throw new Error('Could not complete anti-bot challenge. Please retry.');
}
