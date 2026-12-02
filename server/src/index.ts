import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import { config } from './config';
import { initDatabase } from './db/database';
import { seedInitialData } from './db/seed';
import authRoutes from './routes/auth';
import warehouseRoutes from './routes/warehouses';
import globalOptionsRoutes from './routes/globalOptions';
import productRoutes from './routes/products';
import stockRoutes from './routes/stock';
import dashboardRoutes from './routes/dashboard';
import settingsRoutes from './routes/settings';
import personsRoutes from './routes/persons';
import verificationsRoutes from './routes/verifications';
import setupRoutes from './routes/setup';
import complianceRoutes from './routes/compliance';
import notificationsRoutes from './routes/notifications';
import auditRoutes from './routes/audit';
import { auditMiddleware } from './utils/audit';

// Initialize SQLite schema & seed institutional defaults
initDatabase();
seedInitialData();

const app = express();

// Helmet tuned for local LAN HTTP/HTTPS on-premises deployment (no forced HTTPS upgrades)
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginResourcePolicy: false,
  })
);
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '15mb' }));
app.use(cookieParser());

// Health check endpoint for Docker / institutional monitoring
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'stocgest',
    version: '2.2.0',
    timestamp: new Date().toISOString(),
  });
});

// Automatic multi-level audit trail middleware for all API mutations & sensitive exports
app.use('/api', auditMiddleware);

// API Routes
app.use('/api/setup', setupRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/warehouses', warehouseRoutes);
app.use('/api/global-options', globalOptionsRoutes);
app.use('/api/products', productRoutes);
app.use('/api/stock', stockRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/persons', personsRoutes);
app.use('/api/verifications', verificationsRoutes);
app.use('/api/compliance', complianceRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/audit', auditRoutes);

// Serve built React SPA for complete single-port on-premises deployment
if (fs.existsSync(config.clientDistDir)) {
  app.use(express.static(config.clientDistDir));
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(config.clientDistDir, 'index.html'));
  });
}

// API 404 fallback
app.use('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint API inexistent.' });
});

// Global error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[StocGest Error]', err);
  res.status(500).json({ error: 'Eroare internă a serverului.' });
});

app.listen(config.port, config.host, () => {
  console.log('==============================================================');
  console.log('  StocGest v2.2.0 | Sistem gestiune stocuri, conformitate MApN și audit');
  console.log(`  URL local:   http://localhost:${config.port}`);
  console.log(`  Ascultă pe:  ${config.host}:${config.port}`);
  console.log(`  Bază date:   ${config.dbPath}`);
  console.log('==============================================================');
});
