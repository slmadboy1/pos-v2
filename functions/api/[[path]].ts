interface PagesProxyEnv {
  API_ORIGIN?: string;
}

interface PagesFunctionContext {
  request: Request;
  env: PagesProxyEnv;
}

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
]);

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'content-encoding',
]);

/**
 * Cloudflare Pages Function proxy for `/api/*`.
 * Routes all API calls (including POST /api/auth/login) to the Node/Express backend (`server.ts`)
 * configured via the `API_ORIGIN` environment variable in Cloudflare Pages.
 */
export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  const { request, env } = context;
  const rawOrigin = String(env.API_ORIGIN || '').trim().replace(/\/+$/, '');

  if (!rawOrigin) {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'API_ORIGIN_MISSING',
        diagnosticCode: 'AUTH_BACKEND_UNAVAILABLE',
        error: 'Cloudflare Pages environment variable API_ORIGIN is not configured.',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  let originUrl: URL;
  try {
    originUrl = new URL(rawOrigin);
    if (originUrl.protocol !== 'https:' && originUrl.protocol !== 'http:') {
      throw new Error('Unsupported protocol');
    }
  } catch {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'API_ORIGIN_INVALID',
        diagnosticCode: 'AUTH_BACKEND_UNAVAILABLE',
        error: 'Cloudflare Pages API_ORIGIN must be a valid http(s) origin URL.',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const incomingUrl = new URL(request.url);
  if (!incomingUrl.pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ success: false, error: 'Not found.' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const targetUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, originUrl);

  const forwardHeaders = new Headers();
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) {
      forwardHeaders.set(key, value);
    }
  });

  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp) {
    forwardHeaders.set('x-forwarded-for', cfIp);
  }
  forwardHeaders.set('x-forwarded-proto', incomingUrl.protocol.replace(':', ''));
  forwardHeaders.set('x-forwarded-host', incomingUrl.host);

  const method = request.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD';

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(targetUrl.toString(), {
      method,
      headers: forwardHeaders,
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
    });
  } catch {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'BACKEND_UNREACHABLE',
        diagnosticCode: 'AUTH_BACKEND_UNAVAILABLE',
        error: 'Authoritative backend server is unreachable from Cloudflare proxy.',
      }),
      { status: 502, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const responseHeaders = new Headers();
  upstreamRes.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === 'set-cookie' || HOP_BY_HOP_RESPONSE_HEADERS.has(lower)) return;
    responseHeaders.set(key, value);
  });

  // Preserve one or multiple Set-Cookie headers cleanly
  const setCookies =
    typeof (upstreamRes.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
      ? (upstreamRes.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
      : [];
  if (setCookies.length > 0) {
    for (const cookie of setCookies) {
      responseHeaders.append('set-cookie', cookie);
    }
  } else {
    const singleCookie = upstreamRes.headers.get('set-cookie');
    if (singleCookie) {
      responseHeaders.append('set-cookie', singleCookie);
    }
  }

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: responseHeaders,
  });
}
