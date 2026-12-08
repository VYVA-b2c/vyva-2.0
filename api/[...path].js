import serverModule from "../server-dist/index.cjs";

const app = serverModule.default ?? serverModule;

export default async function handler(req, res) {
  process.env.VYVA_SERVERLESS = "1";
  return app(req, res);
}

export const config = { maxDuration: 300 };
