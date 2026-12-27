import { verifyDocument } from '../../lib/pipeline.js';

export default async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Use POST' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
  }
  try {
    const body = await req.json();
    const result = await verifyDocument(body.text);
    return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message || 'Verification failed' }), {
      status: err.status || 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
