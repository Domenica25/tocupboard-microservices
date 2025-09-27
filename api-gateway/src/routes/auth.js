const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const router = express.Router();

const logger = require('../utils/logger');
const AuthMiddleware = require('../middleware/auth');
const { asyncHandler, ValidationError, UnauthorizedError } = require('../middleware/errorHandler');

// Simulación de base de datos de usuarios (en producción usar BD real)
const users = new Map();

// Usuario admin por defecto para testing
const defaultAdmin = {
  id: 'admin-001',
  username: 'admin',
  email: 'admin@tocupboard.com',
  password: bcrypt.hashSync('admin123', 12),
  role: 'admin',
  active: true,
  created_at: new Date().toISOString()
};
users.set('admin', defaultAdmin);

/**
 * Registro de nuevos usuarios
 */
router.post('/register', [
  body('username').isLength({ min: 3, max: 20 }).trim().escape(),
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 6, max: 50 })
], asyncHandler(async (req, res) => {
  // Validar entrada
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Datos de registro inválidos', errors.array());
  }

  const { username, email, password, role = 'user' } = req.body;

  // Verificar si el usuario ya existe
  if (users.has(username)) {
    throw new ValidationError('El nombre de usuario ya existe');
  }

  // Verificar email único
  for (const user of users.values()) {
    if (user.email === email) {
      throw new ValidationError('El email ya está registrado');
    }
  }

  // Hash de la contraseña
  const hashedPassword = await bcrypt.hash(password, 12);

  // Crear nuevo usuario
  const newUser = {
    id: `user-${Date.now()}`,
    username,
    email,
    password: hashedPassword,
    role: role === 'admin' ? 'user' : role, // Evitar auto-promoción a admin
    active: true,
    created_at: new Date().toISOString()
  };

  users.set(username, newUser);

  logger.info('User registered', {
    userId: newUser.id,
    username,
    email,
    role: newUser.role
  });

  // Generar tokens
  const accessToken = AuthMiddleware.generateToken({
    id: newUser.id,
    username: newUser.username,
    role: newUser.role
  });

  const refreshToken = AuthMiddleware.generateRefreshToken({
    id: newUser.id,
    username: newUser.username
  });

  res.status(201).json({
    message: 'Usuario registrado exitosamente',
    user: {
      id: newUser.id,
      username: newUser.username,
      email: newUser.email,
      role: newUser.role,
      created_at: newUser.created_at
    },
    tokens: {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'Bearer',
      expires_in: '24h'
    }
  });
}));

/**
 * Login de usuarios
 */
router.post('/login', [
  body('username').trim().escape(),
  body('password').notEmpty()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Credenciales inválidas');
  }

  const { username, password } = req.body;

  // Buscar usuario
  const user = users.get(username);
  if (!user) {
    logger.security.authAttempt(false, {
      username,
      reason: 'user_not_found',
      ip: req.ip
    });
    throw new UnauthorizedError('Credenciales inválidas');
  }

  // Verificar si el usuario está activo
  if (!user.active) {
    logger.security.authAttempt(false, {
      username,
      reason: 'user_inactive',
      ip: req.ip
    });
    throw new UnauthorizedError('Cuenta desactivada');
  }

  // Verificar contraseña
  const isValidPassword = await bcrypt.compare(password, user.password);
  if (!isValidPassword) {
    logger.security.authAttempt(false, {
      username,
      reason: 'invalid_password',
      ip: req.ip
    });
    throw new UnauthorizedError('Credenciales inválidas');
  }

  // Login exitoso
  logger.security.authAttempt(true, {
    userId: user.id,
    username,
    ip: req.ip
  });

  // Generar tokens
  const accessToken = AuthMiddleware.generateToken({
    id: user.id,
    username: user.username,
    role: user.role
  });

  const refreshToken = AuthMiddleware.generateRefreshToken({
    id: user.id,
    username: user.username
  });

  // Actualizar última conexión
  user.last_login = new Date().toISOString();

  res.json({
    message: 'Login exitoso',
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      last_login: user.last_login
    },
    tokens: {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'Bearer',
      expires_in: '24h'
    }
  });
}));

/**
 * Refresh token
 */
router.post('/refresh', asyncHandler(async (req, res) => {
  const { refresh_token } = req.body;

  if (!refresh_token) {
    throw new ValidationError('Refresh token requerido');
  }

  try {
    const decoded = AuthMiddleware.verifyToken(refresh_token);
    
    // Buscar usuario
    const user = users.get(decoded.username);
    if (!user || !user.active) {
      throw new UnauthorizedError('Usuario no válido');
    }

    // Generar nuevo access token
    const newAccessToken = AuthMiddleware.generateToken({
      id: user.id,
      username: user.username,
      role: user.role
    });

    logger.info('Token refreshed', {
      userId: user.id,
      username: user.username
    });

    res.json({
      access_token: newAccessToken,
      token_type: 'Bearer',
      expires_in: '24h'
    });

  } catch (error) {
    logger.security.authAttempt(false, {
      reason: 'invalid_refresh_token',
      ip: req.ip
    });
    throw new UnauthorizedError('Refresh token inválido');
  }
}));

/**
 * Obtener perfil del usuario actual
 */
router.get('/profile', AuthMiddleware.required, asyncHandler(async (req, res) => {
  const user = users.get(req.user.username);
  
  if (!user) {
    throw new UnauthorizedError('Usuario no encontrado');
  }

  res.json({
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      active: user.active,
      created_at: user.created_at,
      last_login: user.last_login
    }
  });
}));

/**
 * Cambiar contraseña
 */
router.put('/password', [
  AuthMiddleware.required,
  body('current_password').notEmpty(),
  body('new_password').isLength({ min: 6, max: 50 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Datos inválidos', errors.array());
  }

  const { current_password, new_password } = req.body;
  const user = users.get(req.user.username);

  if (!user) {
    throw new UnauthorizedError('Usuario no encontrado');
  }

  // Verificar contraseña actual
  const isValidPassword = await bcrypt.compare(current_password, user.password);
  if (!isValidPassword) {
    logger.security.suspiciousActivity('Invalid password change attempt', {
      userId: user.id,
      username: user.username,
      ip: req.ip
    });
    throw new UnauthorizedError('Contraseña actual incorrecta');
  }

  // Hash nueva contraseña
  const hashedNewPassword = await bcrypt.hash(new_password, 12);
  user.password = hashedNewPassword;
  user.password_changed_at = new Date().toISOString();

  logger.info('Password changed', {
    userId: user.id,
    username: user.username
  });

  res.json({
    message: 'Contraseña actualizada exitosamente'
  });
}));

/**
 * Logout (invalidar token - en implementación real invalidar en BD/Redis)
 */
router.post('/logout', AuthMiddleware.required, asyncHandler(async (req, res) => {
  // En una implementación real, agregar el token a una blacklist en Redis
  logger.info('User logged out', {
    userId: req.user.id,
    username: req.user.username
  });

  res.json({
    message: 'Logout exitoso'
  });
}));

/**
 * Validar token (para uso por WordPress)
 */
router.post('/validate', asyncHandler(async (req, res) => {
  const { token } = req.body;

  if (!token) {
    throw new ValidationError('Token requerido');
  }

  try {
    const decoded = AuthMiddleware.verifyToken(token);
    
    // Verificar que el usuario aún existe y está activo
    const user = users.get(decoded.username);
    if (!user || !user.active) {
      throw new UnauthorizedError('Usuario no válido');
    }

    res.json({
      valid: true,
      user: {
        id: user.id,
        username: user.username,
        role: user.role
      },
      expires_at: new Date(decoded.exp * 1000).toISOString()
    });

  } catch (error) {
    res.json({
      valid: false,
      error: error.message
    });
  }
}));

/**
 * Endpoint para WordPress obtener usuarios (solo admin)
 */
router.get('/users', [
  AuthMiddleware.required,
  AuthMiddleware.requireRole(['admin'])
], asyncHandler(async (req, res) => {
  const userList = Array.from(users.values()).map(user => ({
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    active: user.active,
    created_at: user.created_at,
    last_login: user.last_login
  }));

  res.json({
    users: userList,
    total: userList.length
  });
}));

module.exports = router;