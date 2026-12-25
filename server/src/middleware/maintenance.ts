import { NextFunction, Request, Response } from 'express';
import { settingsCache } from '../services/settingsCache';

export function maintenanceGate(req: Request, res: Response, next: NextFunction): void {
  const { maintenanceMode } = settingsCache.get();
  if (!maintenanceMode) {
    next();
    return;
  }
  if (req.user?.role === 'ADMIN') {
    next();
    return;
  }
  res.status(503).json({
    error: 'DosePing is temporarily in maintenance mode. Please try again shortly.',
    maintenanceMode: true,
  });
}
