import type { DatabaseSync } from "node:sqlite";
import type { Request, Response, NextFunction } from "express";
import type { Session } from "@pallivandi/shared";
import { verifyToken, InvalidTokenError } from "../auth/session.js";

export interface AuthedRequest extends Request {
  session?: Session;
}

export function requireAuth(db: DatabaseSync) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      res.status(401).json({ error: "missing_token" });
      return;
    }
    try {
      req.session = verifyToken(db, header.slice("Bearer ".length));
      next();
    } catch (err) {
      if (err instanceof InvalidTokenError) {
        res.status(401).json({ error: "invalid_token" });
        return;
      }
      next(err);
    }
  };
}

export function sendError(res: Response, status: number, error: string, message?: string): void {
  res.status(status).json({ error, message });
}
