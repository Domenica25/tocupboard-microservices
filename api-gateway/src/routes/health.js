const express = require('express');
const router = express.Router();
const axios = require('axios');
const logger = require('../utils/logger');
const { asyncHandler, ValidationError } = require('../middleware/errorHandler');

/**
 * Health check del API Gateway
 */
router.get('/', asyncHandler(async (req, res) => {
  const healthCheck = {
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    status: 'OK',
    service: 'api-gateway',
    version: process.env.npm_package_version || '1.0.0',
    environment: process.env.NODE_ENV || 'development',
    checks: {}
  };

  try {
    // Check Payment Service
    const paymentServiceUrl = process.env.PAYMENT_SERVICE_URL;
    if (paymentServiceUrl) {
      try {
        const response = await axios.get(`${paymentServiceUrl}/health`, {
          timeout: 5000
        });
        healthCheck.checks.payment_service = {
          status: 'OK',
          response_time: response.duration || 'N/A'
        };
      } catch (error) {
        healthCheck.checks.payment_service = {
          status: 'ERROR',
          error: error.message
        };
        healthCheck.status = 'DEGRADED';
      }
    }

    // Check Redis (si está configurado)
    if (process.env.REDIS_HOST) {
      try {
        const redis = require('redis');
        const client = redis.createClient({
          host: process.env.REDIS_HOST,
          port: process.env.REDIS_PORT,
          password: process.env.REDIS_PASSWORD
        });
        
        await client.connect();
        await client.ping();
        await client.disconnect();
        
        healthCheck.checks.redis = {
          status: 'OK'
        };
      } catch (error) {
        healthCheck.checks.redis = {
          status: 'ERROR',
          error: error.message
        };
        healthCheck.status = 'DEGRADED';
      }
    }

    // Memory usage
    const memUsage = process.memoryUsage();
    healthCheck.memory = {
      rss: `${Math.round(memUsage.rss / 1024 / 1024 * 100) / 100} MB`,
      heapTotal: `${Math.round(memUsage.heapTotal / 1024 / 1024 * 100) / 100} MB`,
      heapUsed: `${Math.round(memUsage.heapUsed / 1024 / 1024 * 100) / 100} MB`,
      external: `${Math.round(memUsage.external / 1024 / 1024 * 100) / 100} MB`
    };

    logger.info('Health check completed', { status: healthCheck.status });
    
    // Código de estado basado en el health check
    const statusCode = healthCheck.status === 'OK' ? 200 : 
                      healthCheck.status === 'DEGRADED' ? 200 : 503;
    
    res.status(statusCode).json(healthCheck);
    
  } catch (error) {
    logger.error('Health check failed', { error: error.message });
    
    healthCheck.status = 'ERROR';
    healthCheck.error = error.message;
    
    res.status(503).json(healthCheck);
  }
}));

/**
 * Readiness check (para Kubernetes)
 */
router.get('/ready', asyncHandler(async (req, res) => {
  try {
    // Verificar que las dependencias críticas estén disponibles
    const checks = [];
    
    // Check que JWT_SECRET esté configurado
    if (!process.env.JWT_SECRET) {
      checks.push('JWT_SECRET not configured');
    }
    
    // Check que las URLs de servicios estén configuradas
    if (!process.env.PAYMENT_SERVICE_URL) {
      checks.push('PAYMENT_SERVICE_URL not configured');
    }
    
    if (checks.length > 0) {
      return res.status(503).json({
        ready: false,
        issues: checks,
        timestamp: new Date().toISOString()
      });
    }
    
    res.json({
      ready: true,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    logger.error('Readiness check failed', { error: error.message });
    
    res.status(503).json({
      ready: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
}));

/**
 * Liveness check (para Kubernetes)
 */
router.get('/live', (req, res) => {
  res.json({
    alive: true,
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

/**
 * Metrics endpoint (formato Prometheus)
 */
router.get('/metrics', asyncHandler(async (req, res) => {
  const memUsage = process.memoryUsage();
  
  const metrics = `
# HELP nodejs_memory_usage_bytes Memory usage in bytes
# TYPE nodejs_memory_usage_bytes gauge
nodejs_memory_rss_bytes ${memUsage.rss}
nodejs_memory_heap_total_bytes ${memUsage.heapTotal}
nodejs_memory_heap_used_bytes ${memUsage.heapUsed}
nodejs_memory_external_bytes ${memUsage.external}

# HELP nodejs_uptime_seconds Process uptime in seconds
# TYPE nodejs_uptime_seconds counter
nodejs_uptime_seconds ${process.uptime()}

# HELP api_gateway_info API Gateway information
# TYPE api_gateway_info gauge
api_gateway_info{version="${process.env.npm_package_version || '1.0.0'}",environment="${process.env.NODE_ENV || 'development'}"} 1
`.trim();

  res.set('Content-Type', 'text/plain');
  res.send(metrics);
}));

/**
 * Status detallado del sistema
 */
router.get('/status', asyncHandler(async (req, res) => {
  const startTime = Date.now();
  
  const status = {
    service: 'ToCupboard API Gateway',
    version: process.env.npm_package_version || '1.0.0',
    environment: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString(),
    uptime: {
      seconds: process.uptime(),
      human: formatUptime(process.uptime())
    },
    system: {
      node_version: process.version,
      platform: process.platform,
      arch: process.arch,
      pid: process.pid,
      memory: process.memoryUsage(),
      cpu_usage: process.cpuUsage()
    },
    services: {},
    configuration: {
      port: process.env.PORT || 3000,
      jwt_configured: !!process.env.JWT_SECRET,
      redis_configured: !!process.env.REDIS_HOST,
      payment_service_configured: !!process.env.PAYMENT_SERVICE_URL
    }
  };

  // Test servicios externos
  try {
    if (process.env.PAYMENT_SERVICE_URL) {
      const serviceStart = Date.now();
      await axios.get(`${process.env.PAYMENT_SERVICE_URL}/health`, {
        timeout: 3000
      });
      status.services.payment_service = {
        status: 'available',
        response_time_ms: Date.now() - serviceStart
      };
    }
  } catch (error) {
    status.services.payment_service = {
      status: 'unavailable',
      error: error.message
    };
  }

  const totalTime = Date.now() - startTime;
  status.check_duration_ms = totalTime;

  logger.info('Status check completed', { duration: totalTime });
  res.json(status);
}));

/**
 * Formatear tiempo de actividad
 */
function formatUptime(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  
  return `${days}d ${hours}h ${minutes}m ${secs}s`;
}

module.exports = router;