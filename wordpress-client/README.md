# WordPress Client para ToCupboard
## Scripts e integración con los microservicios

### Estructura

```
wordpress-client/
├── plugin/                    # Plugin básico de WordPress
│   ├── tocupboard-integration.php
│   └── admin/
├── scripts/                   # Scripts JavaScript
│   ├── tocupboard-api.js     # Cliente para API Gateway
│   ├── checkout.js           # Script para checkout
│   └── products.js           # Manejo de productos
├── examples/                  # Ejemplos de uso
├── css/                      # Estilos CSS
└── README.md
```

### Instalación

1. **Plugin de WordPress**:
   - Subir carpeta `plugin/` a `/wp-content/plugins/`
   - Activar plugin en WordPress admin

2. **Scripts directos**:
   - Incluir scripts en tu tema
   - Configurar variables de entorno

### Configuración

```javascript
// Configuración básica
const TOCUPBOARD_CONFIG = {
    apiGatewayUrl: 'http://localhost:3000',
    apiKey: 'tu-api-key-aqui',
    environment: 'development' // 'development' o 'production'
};
```

### Uso Básico

```javascript
// Inicializar cliente
const tocupboard = new ToCupboardAPI(TOCUPBOARD_CONFIG);

// Obtener productos
const products = await tocupboard.getProducts();

// Procesar pago
const payment = await tocupboard.processPayment({
    amount: 99.99,
    currency: 'USD',
    payment_method: 'credit_card',
    card: {
        number: '4111111111111111',
        exp_month: '12',
        exp_year: '2025',
        cvv: '123'
    }
});
```