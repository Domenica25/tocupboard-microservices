const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const cron = require('node-cron');
require('dotenv').config();

const logger = require('./utils/logger');
const errorHandler = require('./middleware/errorHandler');
const authMiddleware = require('./middleware/auth');

// Routes
const paymentRoutes = require('./routes/payments');
const healthRoutes = require('./routes/health');
const webhookRoutes = require('./routes/webhooks');
const docsRoutes = require('./routes/docs');

// Services
const TransactionService = require('./services/TransactionService');
const FraudDetection = require('./services/FraudDetection');

const app = express();
const PORT = process.env.PORT || 3001;

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"]
    }
  }
}));

// CORS configuration
app.use(cors({
  origin: function (origin, callback) {
    // Permitir requests del API Gateway y desarrollo local
    const allowedOrigins = [
      'http://localhost:3000',
      'http://localhost:8080',
      process.env.API_GATEWAY_URL
    ].filter(Boolean);
    
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('No permitido por CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
}));

app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Rate limiting específico para pagos
const paymentLimiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 50,
  message: {
    error: 'Demasiadas solicitudes de pago',
    code: 'PAYMENT_RATE_LIMIT_EXCEEDED'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// Request logging
app.use((req, res, next) => {
  logger.info('Payment service request', {
    method: req.method,
    url: req.url,
    ip: req.ip,
    userAgent: req.get('User-Agent')
  });
  next();
});

// Health check (sin autenticación)
app.use('/health', healthRoutes);

// API Documentation
app.use('/docs', docsRoutes);

// Webhook endpoints (con validación de firma)
app.use('/webhooks', webhookRoutes);

// Payment routes con autenticación y rate limiting
app.use('/payments', authMiddleware, paymentLimiter, paymentRoutes);

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    service: 'ToCupboard Payment Simulator',
    version: '1.0.0',
    status: 'active',
    endpoints: {
      health: '/health',
      payments: '/payments',
      webhooks: '/webhooks',
      docs: '/docs'
    },
    features: {
      credit_cards: true,
      paypal_simulation: true,
      fraud_detection: process.env.FRAUD_DETECTION_ENABLED === 'true',
      real_payments: process.env.ENABLE_REAL_PAYMENTS === 'true'
    }
  });
});

// Catch 404
app.use('*', (req, res) => {
  logger.warn('404 Not Found', {
    method: req.method,
    url: req.originalUrl,
    ip: req.ip
  });
  
  res.status(404).json({
    error: 'Endpoint no encontrado',
    service: 'payment-simulator',
    timestamp: new Date().toISOString()
  });
});

// Error handling
app.use(errorHandler);

// Tareas programadas
if (process.env.NODE_ENV !== 'test') {
  // Limpiar transacciones expiradas cada hora
  cron.schedule('0 * * * *', () => {
    logger.info('Running scheduled cleanup of expired transactions');
    TransactionService.cleanupExpiredTransactions();
  });

  // Generar reporte diario de transacciones
  cron.schedule('0 0 * * *', () => {
    logger.info('Generating daily transaction report');
    TransactionService.generateDailyReport();
  });
}

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down gracefully');
  process.exit(0);
});

// Inicializar servicios
async function initializeServices() {
  try {
    await TransactionService.initialize();
    await FraudDetection.initialize();
    logger.info('All services initialized successfully');
  } catch (error) {
    logger.error('Failed to initialize services', { error: error.message });
    process.exit(1);
  }
}

module.exports = app;

// Start server
if (require.main === module) {
  initializeServices().then(() => {
    app.listen(PORT, () => {
      logger.info(`🚀 Payment Simulator running on port ${PORT}`);
      logger.info(`📝 Documentation available at http://localhost:${PORT}/docs`);
      logger.info(`💳 Payment endpoints at http://localhost:${PORT}/payments`);
      logger.info(`🔗 Webhooks at http://localhost:${PORT}/webhooks`);
    });
  });
}