import app from "../server-dist/index.cjs";

export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  process.env.VYVA_SERVERLESS = "1";
  return app(req, res);
}
