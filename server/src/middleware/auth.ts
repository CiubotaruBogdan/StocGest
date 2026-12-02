import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { db } from '../db/database';

export type UserRole =
  | 'administrator'
  | 'gestionar'
  | 'verificator'
  | 'administrator_cladire'
  | 'contabil'
  | 'comandant'
  | 'utilizator';
export type UserStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  full_name: string;
  department: string;
  role: UserRole;
  status: UserStatus;
  must_change_password?: boolean;
  building_id?: number | null;
  warehouse_type_id?: number | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    { sub: user.id, role: user.role, username: user.username },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] }
  );
}

export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const cookieToken = req.cookies?.stocgest_token;
  let token: string | undefined;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (cookieToken) {
    token = cookieToken;
  }

  if (!token) {
    res.status(401).json({ error: 'Autentificare necesară.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, config.jwtSecret) as unknown as { sub: number };
    const row = db
      .prepare(
        'SELECT id, username, email, full_name, department, role, status, must_change_password, building_id, warehouse_type_id FROM users WHERE id = ?'
      )
      .get(decoded.sub) as (Omit<AuthUser, 'must_change_password'> & { must_change_password?: number }) | undefined;

    const user: AuthUser | undefined = row
      ? {
          ...row,
          role: row.role === 'utilizator' ? 'administrator_cladire' : row.role,
          must_change_password: Boolean(row.must_change_password),
        }
      : undefined;

    if (!user) {
      res.status(401).json({ error: 'Cont inexistent sau sesiune expirată.' });
      return;
    }

    if (user.status !== 'approved') {
      res.status(403).json({
        error:
          user.status === 'pending'
            ? 'Contul tău este în așteptarea aprobării de către Administrator.'
            : 'Acces restricționat: contul nu este activ.',
      });
      return;
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Sesiune expirată sau token invalid.' });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Autentificare necesară.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: `Acces interzis. Această operațiune necesită rolul: ${roles.join(' sau ')}.`,
      });
      return;
    }
    next();
  };
}
