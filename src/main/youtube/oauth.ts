import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {createServer} from 'node:http';
import {parseYoutubeToken} from '@core/schema/youtube/youtubeResponse';
import {YoutubeError} from './failure';

/** The installed-app credential and refresh token kept in encrypted storage. */
export interface OAuthCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

/** Encrypted credential storage used by the OAuth flow. */
export interface CredentialStore {
  read(): Promise<OAuthCredentials | null>;
  write(credentials: OAuthCredentials): Promise<void>;
  clear(): Promise<void>;
}

interface OAuthOptions {
  store: CredentialStore;
  openBrowser(url: string): Promise<void>;
  authorizationUrl: string;
  tokenUrl: string;
  fetch: typeof fetch;
}

interface TokenResponse {
  access_token?: string | undefined;
  refresh_token?: string | undefined;
  expires_in?: number | undefined;
}

/** Authorizes an installed app over loopback and refreshes its access token. */
export class OAuth {
  private accessToken = '';
  private expiresAt = 0;
  private refreshing: Promise<string> | null = null;

  constructor(private readonly options: OAuthOptions) {}

  async signIn(clientId: string, clientSecret: string): Promise<void> {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const state = randomBytes(32).toString('base64url');
    const code = await this.authorize(clientId, challenge, state);
    const token = await this.exchange({
      client_id: clientId,
      client_secret: clientSecret,
      code: code.code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: code.redirectUri,
    });
    if (!token.refresh_token || !token.access_token) {
      throw new YoutubeError('로그인 토큰을 받지 못했습니다.');
    }
    await this.options.store.write({
      clientId,
      clientSecret,
      refreshToken: token.refresh_token,
    });
    this.remember(token);
  }

  async signOut(): Promise<void> {
    this.accessToken = '';
    this.expiresAt = 0;
    await this.options.store.clear();
  }

  async signedIn(): Promise<boolean> {
    return (await this.options.store.read()) !== null;
  }

  async clientId(): Promise<string | undefined> {
    return (await this.options.store.read())?.clientId;
  }

  async token(force = false): Promise<string> {
    if (!force && this.accessToken && Date.now() < this.expiresAt) {
      return this.accessToken;
    }
    if (this.refreshing) return this.refreshing;
    this.refreshing = this.refresh();
    try {
      return await this.refreshing;
    } finally {
      this.refreshing = null;
    }
  }

  private async refresh(): Promise<string> {
    const credentials = await this.options.store.read();
    if (!credentials) throw new YoutubeError('Google에 로그인하십시오.');
    const token = await this.exchange({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      refresh_token: credentials.refreshToken,
      grant_type: 'refresh_token',
    });
    if (!token.access_token) {
      throw new YoutubeError('로그인 토큰을 갱신하지 못했습니다.');
    }
    if (token.refresh_token) {
      await this.options.store.write({
        ...credentials,
        refreshToken: token.refresh_token,
      });
    }
    this.remember(token);
    return token.access_token;
  }

  private remember(token: TokenResponse): void {
    this.accessToken = token.access_token ?? '';
    this.expiresAt =
      Date.now() + Math.max(0, (token.expires_in ?? 3600) - 60) * 1000;
  }

  private async exchange(
    fields: Record<string, string>,
  ): Promise<TokenResponse> {
    const response = await this.options.fetch(this.options.tokenUrl, {
      method: 'POST',
      headers: {'content-type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams(fields),
    });
    if (!response.ok) {
      throw new YoutubeError('Google에 로그인하지 못했습니다.', {
        cause: new YoutubeError(`HTTP ${response.status}`),
      });
    }
    const input: unknown = await response.json();
    const parsed = parseYoutubeToken(input);
    if (!parsed.ok) {
      throw new YoutubeError(
        'Google에 로그인하지 못했습니다. 응답 형식이 올바르지 않습니다.',
      );
    }
    return parsed.value;
  }

  private async authorize(
    clientId: string,
    challenge: string,
    state: string,
  ): Promise<{code: string; redirectUri: string}> {
    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new YoutubeError('로그인 수신기를 열지 못했습니다.');
    }
    const redirectUri = `http://127.0.0.1:${address.port}/oauth`;
    const url = new URL(this.options.authorizationUrl);
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube',
      access_type: 'offline',
      prompt: 'consent',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
    }).toString();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = new Promise<string>((resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new YoutubeError(
                'Google에 로그인하지 못했습니다. 로그인 시간이 초과되었습니다. 다시 로그인하십시오.',
              ),
            ),
          180000,
        );
        server.on('request', (request, response) => {
          const callback = new URL(request.url ?? '/', redirectUri);
          const actual = Buffer.from(callback.searchParams.get('state') ?? '');
          const expected = Buffer.from(state);
          if (
            callback.pathname !== '/oauth' ||
            actual.length !== expected.length ||
            !timingSafeEqual(actual, expected)
          ) {
            response.writeHead(400).end('Invalid request');
            return;
          }
          clearTimeout(timer);
          const code = callback.searchParams.get('code');
          response
            .writeHead(code ? 200 : 400, {
              'content-type': 'text/plain; charset=utf-8',
            })
            .end(
              code
                ? '로그인이 완료되었습니다. 이 창을 닫아도 됩니다.'
                : 'Google 로그인을 완료하지 못했습니다.',
            );
          if (code) resolve(code);
          else reject(new YoutubeError('Google 로그인을 완료하지 못했습니다.'));
        });
      });
      await this.options.openBrowser(url.toString());
      return {code: await result, redirectUri};
    } finally {
      clearTimeout(timer);
      server.close();
    }
  }
}
