# ToCupboard Microservices - Guía de Arquitectura
## Arquitectura modular para integración con WordPress

### 🏗️ Arquitectura General

```mermaid
graph TB
    WP[WordPress Site] --> LB[Load Balancer/Nginx]
    LB --> AG[API Gateway :3000]
    AG --> PS[Payment Simulator :3001]
    AG --> Redis[(Redis Cache)]
    
    AG --> AUTH[Auth Service]
    AG --> PROD[Products API]
    AG --> PAY[Payments API]
    
    PS --> FRAUD[Fraud Detection]
    PS --> TRANS[Transaction Storage]
    
    WP --> CLIENT[WordPress Client JS]
    CLIENT --> AG
    
    AG --> LOGS[Centralized Logging]
    PS --> LOGS
    
    MONITOR[Monitoring] --> AG
    MONITOR --> PS
    MONITOR --> Redis
```

### 🔧 Componentes del Sistema

#### 1. **API Gateway** (Puerto 3000)
**Responsabilidades:**
- Punto de entrada único para WordPress
- Autenticación JWT y validación de API Keys
- Rate limiting y throttling
- Enrutamiento a microservicios
- Logging centralizado
- Health checks

**Endpoints principales:**
```
GET  /health              # Health check
POST /api/auth/login      # Autenticación
GET  /api/products        # Listar productos
POST /api/payments/process # Procesar pagos
GET  /wp-api/config       # Configuración para WordPress
```

#### 2. **Payment Simulator** (Puerto 3001)
**Responsabilidades:**
- Simulación segura de pagos
- Procesamiento de tarjetas de crédito
- Simulación PayPal
- Detección de fraude
- Manejo de webhooks
- Reportes de transacciones

**Características:**
- Tarjetas de prueba predefinidas
- Simulación de delays realistas
- Tasa de éxito configurable
- Logs detallados de transacciones

#### 3. **WordPress Client**
**Responsabilidades:**
- Scripts JavaScript para integración
- Manejo de formularios
- Cliente API con reintentos
- Cache local de tokens
- Utilidades para WordPress

### 🔐 Seguridad Implementada

#### Autenticación y Autorización
```javascript
// Flujo de autenticación
1. WordPress → API Gateway (API Key)
2. Usuario → Login (username/password)
3. API Gateway → JWT Token
4. Requests subsecuentes con Bearer Token
5. Auto-refresh de tokens
```

#### Validación de Datos
- Validación Joi en API Gateway
- Sanitización de entradas
- Rate limiting por IP
- Headers de seguridad (CORS, CSP, etc.)

#### Comunicación Inter-servicios
- API Gateway ↔ Payment Simulator: API Secret compartido
- Encriptación de datos sensibles
- Logs de auditoría completos

### 📊 Monitoreo y Observabilidad

#### Health Checks
```bash
# API Gateway
curl http://localhost:3000/health

# Payment Simulator  
curl http://localhost:3001/health

# Status detallado
curl http://localhost:3000/health/status
```

#### Métricas Disponibles
- Tiempo de respuesta de APIs
- Tasa de éxito de pagos
- Errores por endpoint
- Uso de memoria y CPU
- Conexiones activas

#### Logging Estructurado
```json
{
  "timestamp": "2024-01-15T10:30:00Z",
  "service": "api-gateway",
  "level": "info",
  "message": "Payment processed",
  "transactionId": "tx_123456",
  "amount": 99.99,
  "status": "approved"
}
```

### 🚀 Deployment

#### Desarrollo Local
```bash
# Clonar repositorio
git clone <repository-url>
cd tocupboard-microservices

# Configurar variables de entorno
cp .env.example .env
# Editar .env con tus configuraciones

# Instalar dependencias
npm run install:all

# Iniciar servicios individualmente
cd api-gateway && npm run dev
cd ../payment-simulator && npm run dev

# O usar Docker Compose
docker-compose up -d
```

#### Producción con Docker
```bash
# Build y deploy
docker-compose -f docker-compose.prod.yml up -d

# Verificar servicios
docker-compose ps
docker-compose logs -f api-gateway
```

#### Kubernetes (Opcional)
```yaml
# Ejemplo de deployment
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api-gateway
spec:
  replicas: 3
  selector:
    matchLabels:
      app: api-gateway
  template:
    metadata:
      labels:
        app: api-gateway
    spec:
      containers:
      - name: api-gateway
        image: tocupboard/api-gateway:latest
        ports:
        - containerPort: 3000
        env:
        - name: NODE_ENV
          value: "production"
```

### 🔄 Integración con WordPress

#### Configuración Básica
```php
// En functions.php de tu tema WordPress
function enqueue_tocupboard_scripts() {
    wp_enqueue_script(
        'tocupboard-api',
        get_template_directory_uri() . '/js/tocupboard-api.js',
        array(),
        '1.0.0',
        true
    );
    
    wp_localize_script('tocupboard-api', 'TOCUPBOARD_CONFIG', array(
        'apiGatewayUrl' => 'http://localhost:3000',
        'apiKey' => get_option('tocupboard_api_key'),
        'environment' => wp_get_environment_type()
    ));
}
add_action('wp_enqueue_scripts', 'enqueue_tocupboard_scripts');
```

#### Formulario de Contacto
```html
<form class="tocupboard-contact-form">
    <input type="text" name="name" placeholder="Nombre" required>
    <input type="email" name="email" placeholder="Email" required>
    <input type="text" name="subject" placeholder="Asunto">
    <textarea name="message" placeholder="Mensaje" required></textarea>
    <button type="submit">Enviar</button>
</form>
```

#### Checkout de Pagos
```html
<form class="tocupboard-checkout-form">
    <input type="hidden" name="amount" value="99.99">
    <input type="hidden" name="currency" value="USD">
    
    <select name="payment_method">
        <option value="credit_card">Tarjeta de Crédito</option>
        <option value="paypal">PayPal</option>
    </select>
    
    <div class="credit-card-fields">
        <input type="text" name="card_number" placeholder="Número de tarjeta">
        <input type="text" name="exp_month" placeholder="MM">
        <input type="text" name="exp_year" placeholder="YYYY">
        <input type="text" name="cvv" placeholder="CVV">
    </div>
    
    <input type="text" name="customer_name" placeholder="Nombre completo" required>
    <input type="email" name="customer_email" placeholder="Email" required>
    
    <button type="submit">Procesar Pago</button>
</form>
```

### 🧪 Testing

#### Tarjetas de Prueba
```javascript
// Tarjetas que siempre aprueban
'4111111111111111' // Visa
'5555555555554444' // Mastercard
'378282246310005'  // American Express

// Tarjetas que siempre declinan
'4000000000000002' // Visa declined
'5555555555554445' // Mastercard declined

// Casos especiales
'4000000000000119' // Processing error
'4000000000000127' // Fraud detected
'4000000000000135' // Insufficient funds
```

#### Tests Automatizados
```bash
# Ejecutar tests
npm test

# Coverage
npm run test:coverage

# Tests de integración
npm run test:integration
```

### 📈 Escalabilidad

#### Horizontal Scaling
- API Gateway: Múltiples instancias con load balancer
- Payment Simulator: Stateless, fácil de escalar
- Redis: Redis Cluster para alta disponibilidad

#### Optimizaciones
- Cache en Redis para productos y configuraciones
- Compresión gzip en responses
- Connection pooling para bases de datos
- Rate limiting inteligente

### 🔧 Configuración Avanzada

#### Variables de Entorno Críticas
```bash
# Seguridad
JWT_SECRET=your-super-secret-jwt-key-minimum-32-characters
API_SECRET=payment-service-shared-secret
REDIS_PASSWORD=secure-redis-password

# Performance
RATE_LIMIT_MAX_REQUESTS=100
PROCESSING_DELAY_MS=2000
SUCCESS_RATE=85

# Integración
WORDPRESS_API_KEY=wp-integration-key
PAYPAL_CLIENT_ID=your-paypal-client-id
```

#### Nginx Configuration
```nginx
upstream api_gateway {
    server api-gateway:3000;
    # Agregar más instancias para load balancing
    # server api-gateway-2:3000;
}

upstream payment_simulator {
    server payment-simulator:3001;
}

server {
    listen 80;
    server_name your-domain.com;
    
    location /api/ {
        proxy_pass http://api_gateway;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
    
    location /payments/ {
        proxy_pass http://payment_simulator;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

### 📚 Documentación Adicional

- [API Gateway Documentation](./api-gateway/README.md)
- [Payment Simulator Guide](./payment-simulator/README.md)
- [WordPress Integration](./wordpress-client/README.md)
- [Deployment Guide](./docs/deployment.md)
- [Security Best Practices](./docs/security.md)

### 🆘 Troubleshooting

#### Problemas Comunes

**1. CORS Errors**
```javascript
// Verificar configuración CORS en API Gateway
const corsOptions = {
  origin: ['http://localhost:8080', 'https://your-wordpress-site.com'],
  credentials: true
};
```

**2. Token Expiration**
```javascript
// El cliente maneja auto-refresh automáticamente
tocupboard.loadStoredTokens(); // Cargar tokens guardados
await tocupboard.refreshTokenIfNeeded(); // Refresh si es necesario
```

**3. Payment Processing Delays**
```bash
# Configurar timeout apropiado
PROCESSING_DELAY_MS=2000  # 2 segundos para desarrollo
PROCESSING_DELAY_MS=5000  # 5 segundos para simular realismo
```

**4. Health Check Failures**
```bash
# Verificar servicios
curl http://localhost:3000/health
curl http://localhost:3001/health

# Verificar logs
docker-compose logs api-gateway
docker-compose logs payment-simulator
```

### 📞 Soporte

**Documentación:**
- API Documentation: http://localhost:3000/docs
- Payment Simulator Docs: http://localhost:3001/docs

**Logging:**
- API Gateway Logs: `./api-gateway/logs/`
- Payment Simulator Logs: `./payment-simulator/logs/`

**Monitoreo:**
- Health Checks: `/health` endpoints
- Metrics: `/health/metrics` (formato Prometheus)
- Status: `/health/status` (detallado)

---

*Esta arquitectura está diseñada para ser modular, escalable y segura, perfecta para integrar con WordPress manteniendo la separación de responsabilidades.*