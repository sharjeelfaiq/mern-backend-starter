import os from "os";
import process from "process";
import { router } from "#api/index.js";
import { env, envFileLoaded } from "#config/env.config.js";
import { logger } from "#lib/logger.lib.js";
import { app, httpServer } from "#server/app.js";
import { connectDatabase } from "#lib/database.lib.js";
import { applyGlobalMiddleware } from "#middlewares/global.middleware.js";
import { createSocketServer } from "#server/sockets.js";

const { PORT, BACKEND_URL, NODE_ENV } = env;

const getNetworkIP = () => {
  const nets = os.networkInterfaces();

  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }

  return null;
};

const RUNTIME_INFO = {
  framework: "Express Server",
  nodeVersion: process.version,
  envFile: envFileLoaded ? ".env" : "none (using environment variables)",
  environment: NODE_ENV ?? "development",
};

// A failed start ends the process with exit code 1, so a supervisor (for
// example Docker `restart: on-failure`) sees it and can restart the API.
// The logger handles uncaught exceptions without exiting, so a thrown error
// alone would leave the process to end with code 0, or keep running.
const exitOnStartupError = (error) => {
  logger.error(`Startup failed: ${error.message}`);
  process.exit(1);
};

const start = async () => {
  await connectDatabase();

  applyGlobalMiddleware(app, router);
  createSocketServer(httpServer);

  app.get("/", (_req, res) => {
    res.json({ status: "OK" });
  });

  // For example, the port is already in use.
  httpServer.once("error", exitOnStartupError);
  httpServer.listen(PORT ?? 8000, () => {
    httpServer.off("error", exitOnStartupError);
    const ip = getNetworkIP();

    logger.info(`
  ⚙️  ${RUNTIME_INFO.framework}
    - Node.js: ${RUNTIME_INFO.nodeVersion}
    - Environment: ${RUNTIME_INFO.environment}
    - Env file: ${RUNTIME_INFO.envFile}

    ➜  Local: ${BACKEND_URL}
    ➜  Network: ${ip ? `http://${ip}:${PORT ?? 8000}` : "Not available"}
`);
  });
};

start().catch(exitOnStartupError);
