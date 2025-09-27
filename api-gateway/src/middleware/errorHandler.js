const logger = require('../utils/logger');

/**
 * Middleware global de manejo de errores
 */
const errorHandler = (error, req, res, next) => {
  // Log del error
  logger.error('Application error', {
    error: error.message,
    stack: error.stack,
    method: req.method,
    url: req.url,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    userId: req.user?.id
  });

  // Error de validación
  if (error.name === 'ValidationError') {
    return res.status(400).json({
      error: 'Error de validación',
      code: 'VALIDATION_ERROR',
      details: error.details || error.message,
      timestamp: new Date().toISOString()
    });
  }

  // Error de JWT
  if (error.name === 'JsonWebTokenError') {
    return res.status(401).json({
      error: 'Token inválido',
      code: 'INVALID_TOKEN',
      timestamp: new Date().toISOString()
    });
  }

  if (error.name === 'TokenExpiredError') {
    return res.status(401).json({
      error: 'Token expirado',
      code: 'TOKEN_EXPIRED',
      timestamp: new Date().toISOString()
    });
  }

  // Error de conexión a base de datos
  if (error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT') {
    return res.status(503).json({
      error: 'Servicio temporalmente no disponible',
      code: 'SERVICE_UNAVAILABLE',
      timestamp: new Date().toISOString()
    });
  }

  // Error de sintaxis JSON
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({
      error: 'JSON malformado',
      code: 'INVALID_JSON',
      timestamp: new Date().toISOString()
    });
  }

  // Error de rate limit
  if (error.statusCode === 429) {
    return res.status(429).json({
      error: 'Demasiadas solicitudes',
      code: 'RATE_LIMIT_EXCEEDED',
      retryAfter: error.retryAfter || 3600,
      timestamp: new Date().toISOString()
    });
  }

  // Error de tamaño de payload
  if (error.code === 'LIMIT_FILE_SIZE' || error.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'Archivo o datos demasiado grandes',
      code: 'PAYLOAD_TOO_LARGE',
      limit: '10MB',
      timestamp: new Date().toISOString()
    });
  }

  // Error de CORS
  if (error.message.includes('CORS')) {
    return res.status(403).json({
      error: 'No permitido por política CORS',
      code: 'CORS_ERROR',
      timestamp: new Date().toISOString()
    });
  }

  // Errores personalizados de la aplicación
  if (error.isOperational) {
    return res.status(error.statusCode || 400).json({
      error: error.message,
      code: error.code || 'APPLICATION_ERROR',
      timestamp: new Date().toISOString()
    });
  }

  // Error interno del servidor (no exponer detalles en producción)
  const isDevelopment = process.env.NODE_ENV === 'development';
  
  return res.status(500).json({
    error: 'Error interno del servidor',
    code: 'INTERNAL_SERVER_ERROR',
    ...(isDevelopment && {
      details: error.message,
      stack: error.stack
    }),
    timestamp: new Date().toISOString()
  });
};

/**
 * Clase personalizada para errores de aplicación
 */
class AppError extends Error {
  constructor(message, statusCode, code = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Errores específicos comunes
 */
class ValidationError extends AppError {
  constructor(message, details = null) {
    super(message, 400, 'VALIDATION_ERROR');
    this.details = details;
  }
}

class NotFoundError extends AppError {
  constructor(resource = 'Recurso') {
    super(`${resource} no encontrado`, 404, 'NOT_FOUND');
  }
}

class UnauthorizedError extends AppError {
  constructor(message = 'No autorizado') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'Acceso prohibido') {
    super(message, 403, 'FORBIDDEN');
  }
}

class ConflictError extends AppError {
  constructor(message = 'Conflicto de recursos') {
    super(message, 409, 'CONFLICT');
  }
}

class ServiceUnavailableError extends AppError {
  constructor(service = 'Servicio') {
    super(`${service} no disponible`, 503, 'SERVICE_UNAVAILABLE');
  }
}

/**
 * Wrapper para funciones async que captura errores automáticamente
 */
const asyncHandler = (fn) => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

/**
 * Middleware para capturar 404s
 */
const notFoundHandler = (req, res, next) => {
  const error = new NotFoundError('Endpoint');
  next(error);
};

module.exports = {
  errorHandler,
  asyncHandler,
  notFoundHandler,
  AppError,
  ValidationError,
  NotFoundError,
  UnauthorizedError,
  ForbiddenError,
  ConflictError,
  ServiceUnavailableError
};