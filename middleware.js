export const config = {
  matcher: ['/admin', '/admin.html', '/admin/:path*', '/api/admin/:path*'],
};

function timingSafeEqualString(a, b) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

function nextResponse() {
  const headers = new Headers();
  headers.set('x-middleware-next', '1');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  return new Response(null, { headers });
}

function unauthorized() {
  return new Response('Требуется авторизация', {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Basic realm="Volny Linux Admin", charset="UTF-8"',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

export default function middleware(request) {
  const user = process.env.ADMIN_USER;
  const password = process.env.ADMIN_PASSWORD;

  if (!user || !password) {
    return new Response('Админка не настроена: не заданы ADMIN_USER и ADMIN_PASSWORD', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const header = request.headers.get('authorization') || '';
  if (header.startsWith('Basic ')) {
    try {
      const decoded = atob(header.slice(6));
      if (timingSafeEqualString(decoded, `${user}:${password}`)) {
        return nextResponse();
      }
    } catch {
      // fall through to 401
    }
  }

  return unauthorized();
}
