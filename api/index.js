/* Vercel serverless entry. All /api/* requests are rewritten here by vercel.json. */
import { handle } from '../server/app.js';

export default function handler(req, res) {
  return handle(req, res);
}
