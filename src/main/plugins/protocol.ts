import {openAsBlob} from 'node:fs';
import {stat} from 'node:fs/promises';
import {extname} from 'node:path';
import {PLUGIN_HOST_ID} from '@core/schema/plugins/manifest';
import {PLUGIN_SCHEME} from '@core/schema/plugins/uiMessage';
import {containedPath} from './scan';

const HOST = `${PLUGIN_SCHEME}://${PLUGIN_HOST_ID}`;
const CSP = [
  "default-src 'self'",
  `script-src 'self' ${HOST}/plugin-ui.js`,
  `style-src 'self' 'unsafe-inline' ${HOST}/theme.css`,
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "webrtc 'block'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
const ASSET_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.svg', 'image/svg+xml'],
  ['.webp', 'image/webp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
]);
const URL_PATTERN = /^llp-plugin:\/\/([a-z0-9-]{1,40})\/([^?#]*)(?:[?#].*)?$/;
const UNSAFE_SEGMENT = /[\\/:]|[. ]$/u;
const NOT_FOUND = 404;
const METHOD_NOT_ALLOWED = 405;

interface Options {
  readonly folderFor: (id: string) => string | undefined;
  readonly theme: string;
  readonly bridge: string;
}

/** Serves local plugin pages and the two public host resources. */
export function createPluginHandler(options: Options) {
  return async (
    request: Pick<Request, 'url' | 'method'>,
  ): Promise<Response> => {
    if (request.method !== 'GET') {
      return new Response(null, {status: METHOD_NOT_ALLOWED});
    }
    const [, id, path] = URL_PATTERN.exec(request.url) ?? [];
    if (id === undefined || path === undefined) return missing();
    if (id === PLUGIN_HOST_ID && path === 'plugin-ui.js') {
      return response(options.bridge, '.js', id);
    }
    if (id === PLUGIN_HOST_ID && path === 'theme.css') {
      return response(options.theme, '.css', id);
    }
    const root = options.folderFor(id);
    if (root === undefined) return missing();
    try {
      const parts = path.split('/').map(part => decodeURIComponent(part));
      if (parts.some(unsafeSegment)) {
        return missing();
      }
      const file = await containedPath(root, ...parts);
      if (!(await stat(file)).isFile()) return missing();
      const extension = extname(path).toLowerCase();
      if (!ASSET_TYPES.has(extension)) return missing();
      return response(await openAsBlob(file), extension, id);
    } catch {
      return missing();
    }
  };
}

function unsafeSegment(segment: string): boolean {
  return (
    !segment ||
    UNSAFE_SEGMENT.test(segment) ||
    Array.from(segment).some(char => char < ' ' || char === '\u007f')
  );
}

function missing(): Response {
  return new Response(null, {status: NOT_FOUND});
}

function response(
  body: ConstructorParameters<typeof Response>[0],
  extension: string,
  id: string,
): Response {
  return new Response(body, {
    headers: {
      'Content-Type': ASSET_TYPES.get(extension) ?? 'application/octet-stream',
      'Content-Security-Policy': CSP,
      'Connection-Allowlist': `("${PLUGIN_SCHEME}://${id}/*" "${HOST}/plugin-ui.js" "${HOST}/theme.css" "data:*")`,
      'X-DNS-Prefetch-Control': 'off',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}
