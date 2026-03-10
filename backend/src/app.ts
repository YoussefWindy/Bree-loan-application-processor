import express from 'express';
import path from 'path';
import applicationRoutes from './routes/application.routes';
import adminRoutes from './routes/admin.routes';
import webhookRoutes from './routes/webhook.routes';
import { errorHandler } from './middleware/error-handler';

const app = express();

app.use(express.json());

// Serve static frontend
app.use(express.static(path.join(__dirname, '..', '..', 'frontend')));

// Routes
app.use('/applications', applicationRoutes);
app.use('/admin', adminRoutes);
app.use('/webhook', webhookRoutes);

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Global error handler (must be last)
app.use(errorHandler);

export default app;
