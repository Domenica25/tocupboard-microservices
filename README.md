# ToCupboard Microservices Architecture
## Arquitectura modular para integración con WordPress

### Estructura del Proyecto

```
tocupboard-microservices/
├── api-gateway/          # API intermedia para WordPress
├── payment-simulator/    # Simulador seguro de pagos
├── wordpress-client/     # Scripts para WordPress
├── shared/              # Utilidades compartidas
├── docker-compose.yml   # Orquestación de servicios
└── README.md
```

### Servicios

1. **API Gateway** (Puerto 3000)
   - Punto de entrada para WordPress
   - Autenticación JWT
   - Rate limiting
   - Logging centralizado

2. **Payment Simulator** (Puerto 3001)
   - Simulador de pasarela de pagos
   - Entorno seguro de testing
   - Compatible con PayPal Sandbox

3. **WordPress Client**
   - Scripts JavaScript para integración
   - Plugin básico de WordPress
   - Ejemplos de uso

### Tecnologías

- **Runtime**: Node.js 18+
- **Framework**: Express.js
- **Database**: MongoDB/PostgreSQL
- **Cache**: Redis
- **Containerización**: Docker
- **Testing**: Jest
- **Documentation**: OpenAPI 3.0

### Quick Start

```bash
# Clonar repositorio
git clone <repository-url>
cd tocupboard-microservices

# Instalar dependencias
npm run install:all

# Levantar servicios
docker-compose up -d

# Verificar servicios
npm run health-check
```

### Endpoints Principales

- **API Gateway**: http://localhost:3000
- **Payment Simulator**: http://localhost:3001
- **Health Check**: http://localhost:3000/health

### Documentación

- [API Gateway Documentation](./api-gateway/README.md)
- [Payment Simulator Guide](./payment-simulator/README.md)
- [WordPress Integration](./wordpress-client/README.md)
- [Deployment Guide](./docs/deployment.md)

### Desarrollo

Cada servicio es independiente y puede desarrollarse/desplegarse por separado.