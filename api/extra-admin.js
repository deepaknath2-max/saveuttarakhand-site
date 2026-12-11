// One serverless function for the admin pages of the daily page (?k=roz) and the village map (?k=gaon).
// They share a function so the site stays within the plan's limit on the number of functions.
import * as roz from './_roz-admin.js';
import * as gaon from './_gaon-admin.js';
import { json } from './_wall.js';

export const maxDuration = 30;

const pick = (request) => {
  const k = new URL(request.url).searchParams.get('k');
  return k === 'roz' ? roz : k === 'gaon' ? gaon : null;
};

export async function GET(request) {
  const m = pick(request);
  return m ? m.GET(request) : json({ error: 'bad' }, 400);
}

export async function POST(request) {
  const m = pick(request);
  return m ? m.POST(request) : json({ error: 'bad' }, 400);
}
