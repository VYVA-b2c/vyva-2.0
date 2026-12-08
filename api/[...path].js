let appPromise;

export default async function handler(req, res) {
  process.env.VYVA_SERVERLESS = "1";
  appPromise ??= import("../server/index.js").then((module) => module.default);
  const app = await appPromise;
  return app(req, res);
}

export const config = { maxDuration: 300 };
