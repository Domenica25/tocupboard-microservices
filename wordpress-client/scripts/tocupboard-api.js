/**
 * ToCupboard API Client
 * Cliente JavaScript para integrar WordPress con los microservicios ToCupboard
 * 
 * @version 1.0.0
 * @author ToCupboard Team
 */

class ToCupboardAPI {
    constructor(config = {}) {
        this.config = {
            apiGatewayUrl: config.apiGatewayUrl || 'http://localhost:3000',
            apiKey: config.apiKey || '',
            environment: config.environment || 'development',
            timeout: config.timeout || 30000,
            retryAttempts: config.retryAttempts || 3,
            debug: config.debug || false
        };
        
        this.authToken = null;
        this.refreshToken = null;
        
        // Vincular métodos al contexto
        this.makeRequest = this.makeRequest.bind(this);
        this.refreshTokenIfNeeded = this.refreshTokenIfNeeded.bind(this);
        
        this.log('ToCupboard API Client initialized', this.config);
    }

    /**
     * Método de logging interno
     */
    log(message, data = null) {
        if (this.config.debug) {
            console.log(`[ToCupboard API] ${message}`, data);
        }
    }

    /**
     * Realizar request HTTP con manejo de errores y reintentos
     */
    async makeRequest(endpoint, options = {}) {
        const url = `${this.config.apiGatewayUrl}${endpoint}`;
        const defaultOptions = {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
                'X-API-Key': this.config.apiKey,
                ...(this.authToken && { 'Authorization': `Bearer ${this.authToken}` })
            },
            timeout: this.config.timeout
        };

        const finalOptions = { ...defaultOptions, ...options };
        
        // Combinar headers
        if (options.headers) {
            finalOptions.headers = { ...defaultOptions.headers, ...options.headers };
        }

        this.log(`Making request to ${endpoint}`, { method: finalOptions.method, headers: finalOptions.headers });

        let lastError;
        
        for (let attempt = 1; attempt <= this.config.retryAttempts; attempt++) {
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), this.config.timeout);
                
                const response = await fetch(url, {
                    ...finalOptions,
                    signal: controller.signal
                });
                
                clearTimeout(timeoutId);
                
                // Verificar si necesitamos refrescar el token
                if (response.status === 401 && this.refreshToken && attempt === 1) {
                    this.log('Token expired, attempting refresh');
                    const refreshed = await this.refreshTokenIfNeeded();
                    if (refreshed) {
                        // Reintentar con nuevo token
                        finalOptions.headers['Authorization'] = `Bearer ${this.authToken}`;
                        continue;
                    }
                }
                
                const data = await response.json();
                
                if (!response.ok) {
                    throw new ToCupboardAPIError(
                        data.error || 'API Error',
                        response.status,
                        data.code || 'API_ERROR',
                        data
                    );
                }
                
                this.log(`Request successful`, { endpoint, status: response.status });
                return data;
                
            } catch (error) {
                lastError = error;
                this.log(`Request attempt ${attempt} failed`, { endpoint, error: error.message });
                
                // No reintentar en ciertos casos
                if (error instanceof ToCupboardAPIError && error.status < 500) {
                    break;
                }
                
                // Esperar antes del siguiente intento
                if (attempt < this.config.retryAttempts) {
                    await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
                }
            }
        }
        
        throw lastError;
    }

    /**
     * Autenticar usuario
     */
    async authenticate(username, password) {
        try {
            const response = await this.makeRequest('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({ username, password })
            });
            
            this.authToken = response.tokens.access_token;
            this.refreshToken = response.tokens.refresh_token;
            
            // Guardar tokens en localStorage si está disponible
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem('tocupboard_access_token', this.authToken);
                localStorage.setItem('tocupboard_refresh_token', this.refreshToken);
            }
            
            this.log('Authentication successful', { user: response.user });
            return response;
            
        } catch (error) {
            this.log('Authentication failed', { error: error.message });
            throw error;
        }
    }

    /**
     * Refrescar token de acceso
     */
    async refreshTokenIfNeeded() {
        if (!this.refreshToken) {
            return false;
        }
        
        try {
            const response = await this.makeRequest('/api/auth/refresh', {
                method: 'POST',
                body: JSON.stringify({ refresh_token: this.refreshToken })
            });
            
            this.authToken = response.access_token;
            
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem('tocupboard_access_token', this.authToken);
            }
            
            this.log('Token refreshed successfully');
            return true;
            
        } catch (error) {
            this.log('Token refresh failed', { error: error.message });
            this.authToken = null;
            this.refreshToken = null;
            
            if (typeof localStorage !== 'undefined') {
                localStorage.removeItem('tocupboard_access_token');
                localStorage.removeItem('tocupboard_refresh_token');
            }
            
            return false;
        }
    }

    /**
     * Cargar tokens desde localStorage
     */
    loadStoredTokens() {
        if (typeof localStorage !== 'undefined') {
            this.authToken = localStorage.getItem('tocupboard_access_token');
            this.refreshToken = localStorage.getItem('tocupboard_refresh_token');
            
            if (this.authToken) {
                this.log('Loaded stored tokens');
            }
        }
    }

    /**
     * Verificar si el usuario está autenticado
     */
    isAuthenticated() {
        return !!this.authToken;
    }

    /**
     * Cerrar sesión
     */
    async logout() {
        try {
            if (this.authToken) {
                await this.makeRequest('/api/auth/logout', { method: 'POST' });
            }
        } catch (error) {
            this.log('Logout request failed', { error: error.message });
        } finally {
            this.authToken = null;
            this.refreshToken = null;
            
            if (typeof localStorage !== 'undefined') {
                localStorage.removeItem('tocupboard_access_token');
                localStorage.removeItem('tocupboard_refresh_token');
            }
            
            this.log('Logged out successfully');
        }
    }

    /**
     * Obtener productos
     */
    async getProducts(params = {}) {
        const queryString = new URLSearchParams(params).toString();
        const endpoint = `/api/products${queryString ? `?${queryString}` : ''}`;
        
        return await this.makeRequest(endpoint);
    }

    /**
     * Obtener producto por ID
     */
    async getProduct(productId) {
        return await this.makeRequest(`/api/products/${productId}`);
    }

    /**
     * Procesar pago
     */
    async processPayment(paymentData) {
        return await this.makeRequest('/api/payments/process', {
            method: 'POST',
            body: JSON.stringify(paymentData)
        });
    }

    /**
     * Verificar estado de pago
     */
    async getPaymentStatus(transactionId) {
        return await this.makeRequest(`/api/payments/${transactionId}/status`);
    }

    /**
     * Enviar mensaje de contacto
     */
    async sendContactMessage(contactData) {
        return await this.makeRequest('/api/contact', {
            method: 'POST',
            body: JSON.stringify(contactData)
        });
    }

    /**
     * Suscribirse a newsletter
     */
    async subscribeNewsletter(email) {
        return await this.makeRequest('/api/newsletter/subscribe', {
            method: 'POST',
            body: JSON.stringify({ email })
        });
    }

    /**
     * Verificar salud del servicio
     */
    async checkHealth() {
        return await this.makeRequest('/health');
    }

    /**
     * Obtener configuración para WordPress
     */
    async getWordPressConfig() {
        return await this.makeRequest('/wp-api/config');
    }

    /**
     * Validar token actual
     */
    async validateToken() {
        if (!this.authToken) {
            return { valid: false, error: 'No token available' };
        }
        
        try {
            return await this.makeRequest('/api/auth/validate', {
                method: 'POST',
                body: JSON.stringify({ token: this.authToken })
            });
        } catch (error) {
            return { valid: false, error: error.message };
        }
    }
}

/**
 * Clase de error personalizada para la API
 */
class ToCupboardAPIError extends Error {
    constructor(message, status = 500, code = 'API_ERROR', details = null) {
        super(message);
        this.name = 'ToCupboardAPIError';
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

/**
 * Utilidades para WordPress
 */
class ToCupboardWordPressUtils {
    
    /**
     * Integrar con formularios de WordPress
     */
    static bindToWordPressForms() {
        // Formulario de contacto
        const contactForms = document.querySelectorAll('.tocupboard-contact-form');
        contactForms.forEach(form => {
            form.addEventListener('submit', this.handleContactFormSubmit);
        });
        
        // Formularios de checkout
        const checkoutForms = document.querySelectorAll('.tocupboard-checkout-form');
        checkoutForms.forEach(form => {
            form.addEventListener('submit', this.handleCheckoutFormSubmit);
        });
    }

    /**
     * Manejar envío de formulario de contacto
     */
    static async handleContactFormSubmit(event) {
        event.preventDefault();
        
        const form = event.target;
        const formData = new FormData(form);
        const submitButton = form.querySelector('[type="submit"]');
        const originalText = submitButton.textContent;
        
        try {
            submitButton.disabled = true;
            submitButton.textContent = 'Enviando...';
            
            const tocupboard = window.tocupboardAPI;
            if (!tocupboard) {
                throw new Error('ToCupboard API no inicializada');
            }
            
            const contactData = {
                name: formData.get('name'),
                email: formData.get('email'),
                subject: formData.get('subject'),
                message: formData.get('message')
            };
            
            const response = await tocupboard.sendContactMessage(contactData);
            
            // Mostrar mensaje de éxito
            this.showMessage(form, 'Mensaje enviado exitosamente', 'success');
            form.reset();
            
        } catch (error) {
            this.showMessage(form, `Error: ${error.message}`, 'error');
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = originalText;
        }
    }

    /**
     * Manejar envío de formulario de checkout
     */
    static async handleCheckoutFormSubmit(event) {
        event.preventDefault();
        
        const form = event.target;
        const formData = new FormData(form);
        const submitButton = form.querySelector('[type="submit"]');
        const originalText = submitButton.textContent;
        
        try {
            submitButton.disabled = true;
            submitButton.textContent = 'Procesando...';
            
            const tocupboard = window.tocupboardAPI;
            if (!tocupboard) {
                throw new Error('ToCupboard API no inicializada');
            }
            
            const paymentData = {
                amount: parseFloat(formData.get('amount')),
                currency: formData.get('currency') || 'USD',
                payment_method: formData.get('payment_method'),
                customer: {
                    name: formData.get('customer_name'),
                    email: formData.get('customer_email')
                }
            };
            
            // Agregar datos de tarjeta si es pago con tarjeta
            if (paymentData.payment_method === 'credit_card') {
                paymentData.card = {
                    number: formData.get('card_number'),
                    exp_month: formData.get('exp_month'),
                    exp_year: formData.get('exp_year'),
                    cvv: formData.get('cvv')
                };
            }
            
            const response = await tocupboard.processPayment(paymentData);
            
            if (response.success) {
                this.showMessage(form, 'Pago procesado exitosamente', 'success');
                // Redirigir o mostrar página de confirmación
                window.location.href = '/thank-you?transaction=' + response.transaction_id;
            } else {
                throw new Error(response.error?.message || 'Error en el procesamiento del pago');
            }
            
        } catch (error) {
            this.showMessage(form, `Error en el pago: ${error.message}`, 'error');
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = originalText;
        }
    }

    /**
     * Mostrar mensaje al usuario
     */
    static showMessage(container, message, type = 'info') {
        // Remover mensajes anteriores
        const existingMessage = container.querySelector('.tocupboard-message');
        if (existingMessage) {
            existingMessage.remove();
        }
        
        const messageDiv = document.createElement('div');
        messageDiv.className = `tocupboard-message tocupboard-message-${type}`;
        messageDiv.textContent = message;
        
        container.insertBefore(messageDiv, container.firstChild);
        
        // Auto-ocultar después de 5 segundos
        setTimeout(() => {
            messageDiv.remove();
        }, 5000);
    }

    /**
     * Cargar productos y mostrarlos
     */
    static async loadProducts(containerId, options = {}) {
        const container = document.getElementById(containerId);
        if (!container) {
            console.error(`Container ${containerId} not found`);
            return;
        }
        
        try {
            const tocupboard = window.tocupboardAPI;
            if (!tocupboard) {
                throw new Error('ToCupboard API no inicializada');
            }
            
            container.innerHTML = '<div class="loading">Cargando productos...</div>';
            
            const response = await tocupboard.getProducts(options);
            const products = response.products || [];
            
            if (products.length === 0) {
                container.innerHTML = '<div class="no-products">No hay productos disponibles</div>';
                return;
            }
            
            const productsHtml = products.map(product => `
                <div class="product-card" data-product-id="${product.id}">
                    <img src="${product.image_url || '/placeholder.jpg'}" alt="${product.name}" class="product-image">
                    <h3 class="product-name">${product.name}</h3>
                    <p class="product-description">${product.description || ''}</p>
                    <div class="product-price">$${product.price}</div>
                    <button class="add-to-cart-btn" data-product-id="${product.id}">
                        Agregar al Carrito
                    </button>
                </div>
            `).join('');
            
            container.innerHTML = `<div class="products-grid">${productsHtml}</div>`;
            
            // Agregar event listeners a botones
            container.querySelectorAll('.add-to-cart-btn').forEach(button => {
                button.addEventListener('click', this.handleAddToCart);
            });
            
        } catch (error) {
            container.innerHTML = `<div class="error">Error cargando productos: ${error.message}</div>`;
        }
    }

    /**
     * Manejar agregar al carrito
     */
    static handleAddToCart(event) {
        const productId = event.target.dataset.productId;
        
        // Disparar evento personalizado para que WordPress lo maneje
        const addToCartEvent = new CustomEvent('tocupboard:addToCart', {
            detail: { productId }
        });
        
        document.dispatchEvent(addToCartEvent);
        
        // Feedback visual
        const button = event.target;
        const originalText = button.textContent;
        button.textContent = 'Agregado!';
        button.disabled = true;
        
        setTimeout(() => {
            button.textContent = originalText;
            button.disabled = false;
        }, 2000);
    }
}

// Exportar para uso en Node.js/módulos
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ToCupboardAPI, ToCupboardAPIError, ToCupboardWordPressUtils };
}

// Auto-inicialización para WordPress
if (typeof window !== 'undefined') {
    window.ToCupboardAPI = ToCupboardAPI;
    window.ToCupboardAPIError = ToCupboardAPIError;
    window.ToCupboardWordPressUtils = ToCupboardWordPressUtils;
    
    // Inicializar cuando el DOM esté listo
    document.addEventListener('DOMContentLoaded', () => {
        // Verificar si hay configuración de WordPress
        if (typeof window.TOCUPBOARD_CONFIG !== 'undefined') {
            window.tocupboardAPI = new ToCupboardAPI(window.TOCUPBOARD_CONFIG);
            window.tocupboardAPI.loadStoredTokens();
            
            // Vincular formularios automáticamente
            ToCupboardWordPressUtils.bindToWordPressForms();
            
            console.log('ToCupboard API initialized for WordPress');
        }
    });
}