// Netlify entry point.
import { handle } from '../../handler.mjs';
export default (req) => handle(req);
export const config = { path: '/api/mail' };
