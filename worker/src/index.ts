import { handleFetch } from "./handler.ts";
import type { Env } from "./query.ts";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleFetch(request, env);
  },
};
