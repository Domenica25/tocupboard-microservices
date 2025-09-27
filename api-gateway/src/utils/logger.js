const winston = require('winston');
const path = require('path');

// Configuración de niveles de log personalizados
const logLevels = {
  error: 0,
  warn: 1,
  info: 2,
  http: 3,
  debug: 4
};

const logColors = {
  error: 'red',
  warn: 'yellow',
  info: 'green',
  http: 'magenta',
  debug: 'blue'
};

winston.addColors(logColors);

// Formatters personalizados
const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.json(),
  winston.format.printf((info) => {
    const { timestamp, level, message, ...meta } = info;
    
    let logMessage = `${timestamp} [${level.toUpperCase()}]: ${message}`;
    
    if (Object.keys(meta).length > 0) {
      logMessage += `\n${JSON.stringify(meta, null, 2)}`;
    }
    
    return logMessage;
  })
);

const consoleFormat = winston.format.combine(
  winston.format.colorize({ all: true }),
  winston.format.timestamp({ format: 'HH:mm:ss' }),
  winston.format.printf((info) => {
    const { timestamp, level, message, ...meta } = info;
    
    let logMessage = `${timestamp} ${level}: ${message}`;
    
    if (Object.keys(meta).length > 0 && process.env.NODE_ENV === 'development') {
      logMessage += `\n${JSON.stringify(meta, null, 2)}`;
    }
    
    return logMessage;
  })
);

// Crear directorio de logs si no existe
const fs = require('fs');
const logDir = path.join(process.cwd(), 'logs');
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

// Configuración de transports
const transports = [
  // Console logging
  new winston.transports.Console({
    level: process.env.NODE_ENV === 'development' ? 'debug' : 'info',
    format: consoleFormat
  }),
  
  // Archivo para logs generales
  new winston.transports.File({
    filename: path.join(logDir, 'api-gateway.log'),
    level: 'info',
    format: logFormat,
    maxsize: 10485760, // 10MB
    maxFiles: 5,
    tailable: true
  }),
  
  // Archivo específico para errores
  new winston.transports.File({
    filename: path.join(logDir, 'error.log'),
    level: 'error',
    format: logFormat,
    maxsize: 10485760, // 10MB
    maxFiles: 5,
    tailable: true
  }),
  
  // Archivo para logs de seguridad
  new winston.transports.File({
    filename: path.join(logDir, 'security.log'),
    level: 'warn',
    format: logFormat,
    maxsize: 10485760, // 10MB
    maxFiles: 10,
    tailable: true
  })
];

// Crear logger principal
const logger = winston.createLogger({
  levels: logLevels,
  level: process.env.LOG_LEVEL || 'info',
  format: logFormat,
  transports,
  exitOnError: false
});

// Logger específico para seguridad
const securityLogger = winston.createLogger({
  levels: logLevels,
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json(),
    winston.format.printf((info) => {
      return JSON.stringify({
        timestamp: info.timestamp,
        level: info.level,
        type: 'SECURITY',
        message: info.message,
        ...info
      });
    })
  ),
  transports: [
    new winston.transports.File({
      filename: path.join(logDir, 'security.log'),
      maxsize: 10485760,
      maxFiles: 10,
      tailable: true
    })
  ]
});

// Logger para requests HTTP
const httpLogger = winston.createLogger({
  levels: logLevels,
  level: 'http',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.File({
      filename: path.join(logDir, 'access.log'),
      maxsize: 10485760,
      maxFiles: 5,
      tailable: true
    })
  ]
});

// Funciones de utilidad para logging estructurado
const createLogMethods = (baseLogger) => ({
  info: (message, meta = {}) => {
    baseLogger.info(message, {
      ...meta,
      service: 'api-gateway',
      environment: process.env.NODE_ENV || 'development'
    });
  },
  
  warn: (message, meta = {}) => {
    baseLogger.warn(message, {
      ...meta,
      service: 'api-gateway',
      environment: process.env.NODE_ENV || 'development'
    });
  },
  
  error: (message, meta = {}) => {
    baseLogger.error(message, {
      ...meta,
      service: 'api-gateway',
      environment: process.env.NODE_ENV || 'development'
    });
  },
  
  debug: (message, meta = {}) => {
    baseLogger.debug(message, {
      ...meta,
      service: 'api-gateway',
      environment: process.env.NODE_ENV || 'development'
    });
  },
  
  http: (message, meta = {}) => {
    httpLogger.http(message, {
      ...meta,
      service: 'api-gateway',
      environment: process.env.NODE_ENV || 'development'
    });
  }
});

// Funciones específicas para logs de seguridad
const securityMethods = {
  authAttempt: (success, meta = {}) => {
    securityLogger.info('Authentication attempt', {
      success,
      type: 'AUTH_ATTEMPT',
      ...meta
    });
  },
  
  suspiciousActivity: (activity, meta = {}) => {
    securityLogger.warn('Suspicious activity detected', {
      activity,
      type: 'SUSPICIOUS_ACTIVITY',
      ...meta
    });
  },
  
  securityEvent: (event, level = 'info', meta = {}) => {
    securityLogger[level]('Security event', {
      event,
      type: 'SECURITY_EVENT',
      ...meta
    });
  },
  
  rateLimitHit: (meta = {}) => {
    securityLogger.warn('Rate limit exceeded', {
      type: 'RATE_LIMIT',
      ...meta
    });
  }
};

// Combinar métodos
const loggerWithMethods = {
  ...createLogMethods(logger),
  security: securityMethods,
  
  // Método para logs de performance
  performance: (operation, duration, meta = {}) => {
    logger.info('Performance metric', {
      operation,
      duration,
      type: 'PERFORMANCE',
      ...meta
    });
  },
  
  // Método para logs de API calls externas
  externalCall: (service, method, status, duration, meta = {}) => {
    logger.info('External API call', {
      service,
      method,
      status,
      duration,
      type: 'EXTERNAL_CALL',
      ...meta
    });
  }
};

// Handle uncaught exceptions
if (process.env.NODE_ENV !== 'test') {
  logger.exceptions.handle(
    new winston.transports.File({
      filename: path.join(logDir, 'exceptions.log'),
      maxsize: 10485760,
      maxFiles: 3
    })
  );
  
  logger.rejections.handle(
    new winston.transports.File({
      filename: path.join(logDir, 'rejections.log'),
      maxsize: 10485760,
      maxFiles: 3
    })
  );
}

module.exports = loggerWithMethods;