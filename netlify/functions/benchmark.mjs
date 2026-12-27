import handler from '../../api/benchmark.js';

export default async (req) => {
  const url = new URL(req.url);
  const query = Object.fromEntries(url.searchParams.entries());
  let payload;
  const res = {
    setHeader() {},
    status(code) { this.code = code; return this; },
    json(obj) { payload = { code: this.code || 200, obj }; },
  };
  await handler({ method: req.method, query, body: null }, res);
  const { code, obj } = payload || { code: 500, obj: { error: 'No response' } };
  return new Response(JSON.stringify(obj), { status: code, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
};
