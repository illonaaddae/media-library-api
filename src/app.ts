// app.ts — builds and configures the Express application. No DB connection or
// server.listen here; server.ts owns process lifecycle. The React frontend
// (web/) is served separately: by Vite in dev and by Vercel's CDN in prod.
import path from "path";
import express from "express";
import pinoHttp from "pino-http";
import config from "./config/env";
import logger from "./config/logger";
import mediaRoutes from "./routes/mediaRoutes";
import healthRoute from "./routes/healthRoute";
import notFound from "./middlewares/notFound";
import errorHandler from "./middlewares/errorHandler";

const app = express();

// On Vercel requests arrive through one proxy hop; trust it so req.ip is the
// client address (used by the upload rate limiter), not the proxy's.
if (config.isVercel) app.set("trust proxy", 1);

// Structured request logging (info) with sensitive headers redacted by logger.
app.use(pinoHttp({ logger }));

// Parse JSON request bodies. Multipart (file uploads) is handled per-route by
// Multer, not here.
app.use(express.json());

// Serve uploaded files + thumbnails so the UI can render them. On Vercel these
// live in the ephemeral /tmp and won't persist — the UI falls back to an icon.
// nosniff stops browsers from guessing a type, and anything that is not one of
// the allowed image types is served as a download so it never renders on this
// origin.
const INLINE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
app.use(
  "/uploads",
  express.static(config.uploadDir, {
    setHeaders: (res, filePath) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (!INLINE_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
        res.setHeader("Content-Disposition", "attachment");
      }
    },
  }),
);

// Health check — no DB dependency.
app.use("/health", healthRoute);

// Media routes.
app.use("/media", mediaRoutes);

// 404 for any unmatched route, then the central error handler — must be last.
app.use(notFound);
app.use(errorHandler);

export default app;
