const origins = new Set([
  'https://start.vyva.life',
  'https://vyva-demo.mokadigital.chatgpt.site',
]);

export const bookingPaths = ['brain', 'checkin', 'wellness', 'med']
  .map(service => '/api/public/' + service + '/confirm');

export function acceptsBooking(req, res) {
  return !!req.is('application/json') &&
    (origins.has(req.get('origin')) ||
     (!!res.locals?.accountBooking && req.get('origin') === 'https://v2.vyva.life'));
}

// Installed before the generic CORS middleware, only for public confirmations.
export function bookingCors(req, res, next) {
  const origin = req.get('origin');
  res.vary('Origin');
  res.set('Cache-Control', 'no-store');
  if (!origins.has(origin)) return res.sendStatus(403);
  if (req.method === 'OPTIONS') {
    res.vary('Access-Control-Request-Method');
    res.vary('Access-Control-Request-Headers');
    if (req.get('access-control-request-method') !== 'POST' ||
        req.get('access-control-request-headers')?.trim().toLowerCase() !== 'content-type')
      return res.sendStatus(403);
    res.set('Access-Control-Allow-Methods', 'POST');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Allow-Origin', origin);
    return res.status(204).end();
  }
  if (req.method !== 'POST') return res.sendStatus(405);
  res.set('Access-Control-Allow-Origin', origin);
  if (!req.is('application/json')) return res.sendStatus(403);
  res.locals.publicBookingCors = true;
  next();
}
