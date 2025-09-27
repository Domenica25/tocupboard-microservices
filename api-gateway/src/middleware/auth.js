const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');

class AuthMiddleware {
  
  /**
   * Middleware de autenticación requerida
   */
  static required(req, res, next) {
    try {
      const token = AuthMiddleware.extractToken(req);
      
      if (!token) {
        return res.status(401).json({
          error: 'Token de acceso requerido',
          code: 'TOKEN_REQUIRED'
        });
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = decoded;
      
      logger.info('Authentication successful', {
        userId: decoded.id,
        endpoint: req.path,
        ip: req.ip
      });
      
      next();
    } catch (error) {
      logger.warn('Authentication failed', {
        error: error.message,
        endpoint: req.path,
        ip: req.ip
      });
      
      if (error.name === 'TokenExpiredError') {
        return res.status(401).json({
          error: 'Token expirado',
          code: 'TOKEN_EXPIRED'
        });
      }
      
      if (error.name === 'JsonWebTokenError') {
        return res.status(401).json({
          error: 'Token inválido',
          code: 'TOKEN_INVALID'
        });
      }
      
      return res.status(401).json({
        error: 'Error de autenticación',
        code: 'AUTH_ERROR'
      });
    }
  }

  /**
   * Middleware de autenticación opcional
   */
  static optional(req, res, next) {
    try {
      const token = AuthMiddleware.extractToken(req);
      
      if (token) {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded;
        
        logger.info('Optional authentication successful', {
          userId: decoded.id,
          endpoint: req.path,
          ip: req.ip
        });
      }
      
      next();
    } catch (error) {
      // En autenticación opcional, continuamos sin usuario
      logger.info('Optional authentication failed, continuing without user', {
        error: error.message,
        endpoint: req.path,
        ip: req.ip
      });
      
      next();
    }
  }

  /**
   * Middleware de autenticación por API Key (para WordPress)
   */
  static apiKey(req, res, next) {
    try {
      const apiKey = req.headers['x-api-key'];
      const expectedApiKey = process.env.WORDPRESS_API_KEY;
      
      if (!apiKey) {
        return res.status(401).json({
          error: 'API Key requerida',
          code: 'API_KEY_REQUIRED'
        });
      }
      
      if (apiKey !== expectedApiKey) {
        logger.warn('Invalid API Key attempt', {
          providedKey: apiKey.substring(0, 8) + '...',
          endpoint: req.path,
          ip: req.ip
        });
        
        return res.status(401).json({
          error: 'API Key inválida',
          code: 'API_KEY_INVALID'
        });
      }
      
      logger.info('API Key authentication successful', {
        endpoint: req.path,
        ip: req.ip
      });
      
      next();
    } catch (error) {
      logger.error('API Key authentication error', {
        error: error.message,
        endpoint: req.path,
        ip: req.ip
      });
      
      return res.status(500).json({
        error: 'Error de autenticación',
        code: 'AUTH_ERROR'
      });
    }
  }

  /**
   * Middleware para verificar roles específicos
   */
  static requireRole(allowedRoles) {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({
          error: 'Autenticación requerida',
          code: 'AUTH_REQUIRED'
        });
      }
      
      const userRole = req.user.role || 'user';
      
      if (!allowedRoles.includes(userRole)) {
        logger.warn('Insufficient permissions', {
          userId: req.user.id,
          userRole: userRole,
          requiredRoles: allowedRoles,
          endpoint: req.path
        });
        
        return res.status(403).json({
          error: 'Permisos insuficientes',
          code: 'INSUFFICIENT_PERMISSIONS',
          required: allowedRoles,
          current: userRole
        });
      }
      
      next();
    };
  }

  /**
   * Extrae el token del header Authorization
   */
  static extractToken(req) {
    const authHeader = req.headers.authorization;
    
    if (!authHeader) {
      return null;
    }
    
    if (authHeader.startsWith('Bearer ')) {
      return authHeader.substring(7);
    }
    
    if (authHeader.startsWith('Token ')) {
      return authHeader.substring(6);
    }
    
    // Si no tiene prefijo, asumir que es el token directamente
    return authHeader;
  }

  /**
   * Generar token JWT
   */
  static generateToken(payload, expiresIn = null) {
    const options = {};
    
    if (expiresIn) {
      options.expiresIn = expiresIn;
    } else {
      options.expiresIn = process.env.JWT_EXPIRES_IN || '24h';
    }
    
    return jwt.sign(payload, process.env.JWT_SECRET, options);
  }

  /**
   * Generar refresh token
   */
  static generateRefreshToken(payload) {
    return jwt.sign(
      payload, 
      process.env.JWT_SECRET, 
      { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' }
    );
  }

  /**
   * Verificar token sin middleware
   */
  static verifyToken(token) {
    try {
      return jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      throw new Error(`Token verification failed: ${error.message}`);
    }
  }

  /**
   * Middleware para validar origen de WordPress
   */
  static validateWordPressOrigin(req, res, next) {
    const origin = req.get('Origin') || req.get('Referer');
    const userAgent = req.get('User-Agent');
    
    // Lista de dominios de WordPress permitidos
    const allowedWordPressDomains = [
      'localhost:8080',
      'your-wordpress-site.com',
      'staging.tocupboard.com',
      'tocupboard.com'
    ];
    
    let isValidOrigin = false;
    
    if (origin) {
      isValidOrigin = allowedWordPressDomains.some(domain => 
        origin.includes(domain)
      );
    }
    
    // También verificar User-Agent característico de WordPress
    const isWordPressUA = userAgent && (
      userAgent.includes('WordPress') || 
      userAgent.includes('wp-') ||
      req.headers['x-wp-nonce']
    );
    
    if (!isValidOrigin && !isWordPressUA) {
      logger.warn('Suspicious request origin', {
        origin,
        userAgent,
        ip: req.ip,
        endpoint: req.path
      });
      
      // En desarrollo, permitir, en producción bloquear
      if (process.env.NODE_ENV === 'production') {
        return res.status(403).json({
          error: 'Origen no autorizado',
          code: 'INVALID_ORIGIN'
        });
      }
    }
    
    next();
  }
}

module.exports = AuthMiddleware;