function decodePath(value) {
    let current = value;
    for (let i = 0; i < 3; i += 1) {
        try {
            const decoded = decodeURIComponent(current);
            if (decoded === current) break;
            current = decoded;
        } catch (error) {
            break;
        }
    }
    return current.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
}

function isInternalPath(value) {
    const pathname = decodePath(value);
    return pathname === '/docs' || pathname.startsWith('/docs/') || pathname === '/tests' || pathname.startsWith('/tests/');
}

export async function onRequest(context) {
    const rawPath = context.request.url.replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0];
    const pathname = new URL(context.request.url).pathname;
    if (isInternalPath(rawPath) || isInternalPath(pathname)) {
        return new Response('Not Found', {
            status: 404,
            headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Robots-Tag': 'noindex'
            }
        });
    }
    return context.next();
}
