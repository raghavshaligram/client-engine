// Vercel entry point.
import { handle } from '../handler.mjs';
export const maxDuration = 60;
export const GET = (req) => handle(req);
export const POST = (req) => handle(req);
