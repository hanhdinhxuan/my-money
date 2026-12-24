/** Own port, so a dev preview left running on 4173 is never tested by mistake. */
export const port = Number(process.env.E2E_PORT ?? 4183);
export const origin = `http://127.0.0.1:${port}`;
