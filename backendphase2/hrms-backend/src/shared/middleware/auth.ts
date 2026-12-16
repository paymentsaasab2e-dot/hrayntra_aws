import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { runWithTenantContext } from '../prisma';

const JWT_SECRET = process.env.JWT_SECRET || 'secret';

export const authMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const token = req.headers.authorization?.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Authentication required' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as Record<string, unknown>;
    // @ts-ignore
    req.user = decoded;

    const tenantDbName = String(
      decoded?.tenantDbName ||
        req.headers['x-tenant-db-name'] ||
        req.headers['x-tenant'] ||
        '',
    ).trim();

    if (tenantDbName) {
      return runWithTenantContext(tenantDbName, () => next());
    }
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};

export const authorize = (roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    // @ts-ignore
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    next();
  };
};
