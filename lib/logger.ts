import pino from "pino";
import { betterStackLogger } from "./better-stack";

// Configure Pino logger - simplified configuration to avoid worker thread issues
const logger = pino({
  level: process.env.LOG_LEVEL || "warn",
  serializers: {
    err: pino.stdSerializers.err,
    error: pino.stdSerializers.err,
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  // Disable file transport to avoid worker thread issues in Next.js
  transport: undefined,
});

// Error objects serialize to {} in JSON.stringify, so flatten them for Better Stack
function toLogPayload(obj: Record<string, unknown>): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...obj };
  for (const key of ["err", "error"]) {
    const value = payload[key];
    if (value instanceof Error) {
      payload[key] = { message: value.message, stack: value.stack };
    }
  }
  return payload;
}

// Enhanced logger: stdout via Pino, errors also go to Better Stack
const enhancedLogger = {
  error: async (obj: Record<string, unknown>) => {
    // Only run on server-side
    if (typeof window !== "undefined") {
      return;
    }
    logger.error(obj);

    // Send to Better Stack if configured
    if (betterStackLogger.isConfigured()) {
      await betterStackLogger.sendLog(toLogPayload(obj));
    }
  },
  // Bound: Pino level methods rely on `this` and are no-ops below the configured level
  warn: logger.warn.bind(logger),
  info: logger.info.bind(logger),
  debug: logger.debug.bind(logger),
  trace: logger.trace.bind(logger),
  fatal: logger.fatal.bind(logger),
};

export default enhancedLogger;
