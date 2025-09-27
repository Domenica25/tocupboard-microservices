const fs = require('fs').promises;
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const logger = require('../utils/logger');

class PaymentSimulator {
  constructor() {
    this.transactions = new Map();
    this.testCards = this.initializeTestCards();
    this.processingDelay = parseInt(process.env.PROCESSING_DELAY_MS) || 2000;
    this.successRate = parseInt(process.env.SUCCESS_RATE) || 85;
  }

  /**
   * Inicializar tarjetas de prueba
   */
  initializeTestCards() {
    return {
      // Tarjetas que siempre aprueban
      approved: [
        '4111111111111111', // Visa
        '5555555555554444', // Mastercard
        '378282246310005',  // American Express
        '6011111111111117', // Discover
      ],
      // Tarjetas que siempre declinan
      declined: [
        '4000000000000002', // Visa declined
        '5555555555554445', // Mastercard declined
        '378282246310006',  // Amex declined
      ],
      // Tarjetas para casos específicos
      special: {
        '4000000000000119': 'processing_error',
        '4000000000000127': 'fraud_detected',
        '4000000000000135': 'insufficient_funds',
        '4000000000000143': 'expired_card',
        '4000000000000101': 'slow_processing' // 10 segundos
      }
    };
  }

  /**
   * Procesar pago con tarjeta de crédito
   */
  async processCreditCardPayment(paymentData) {
    const startTime = Date.now();
    
    try {
      // Validar datos de la tarjeta
      const cardValidation = this.validateCreditCard(paymentData.card);
      if (!cardValidation.valid) {
        return this.createErrorResponse('INVALID_CARD', cardValidation.error);
      }

      // Generar ID de transacción
      const transactionId = uuidv4();
      
      // Crear transacción inicial
      const transaction = {
        id: transactionId,
        type: 'credit_card',
        status: 'processing',
        amount: paymentData.amount,
        currency: paymentData.currency || 'USD',
        card: {
          number: this.maskCardNumber(paymentData.card.number),
          type: this.getCardType(paymentData.card.number),
          last4: paymentData.card.number.slice(-4)
        },
        customer: paymentData.customer || {},
        merchant_data: paymentData.merchant_data || {},
        created_at: new Date().toISOString(),
        processing_time_ms: null
      };

      this.transactions.set(transactionId, transaction);

      // Log de inicio de transacción
      logger.info('Credit card payment processing started', {
        transactionId,
        amount: paymentData.amount,
        currency: paymentData.currency,
        cardType: transaction.card.type,
        last4: transaction.card.last4
      });

      // Simular procesamiento
      await this.simulateProcessingDelay(paymentData.card.number);

      // Determinar resultado
      const result = this.determinePaymentResult(paymentData.card.number, paymentData.amount);
      
      // Actualizar transacción
      transaction.status = result.status;
      transaction.processing_time_ms = Date.now() - startTime;
      transaction.updated_at = new Date().toISOString();

      if (result.status === 'approved') {
        transaction.authorization_code = this.generateAuthCode();
        transaction.processor_reference = `ref_${Date.now()}`;
      } else {
        transaction.decline_reason = result.reason;
        transaction.decline_code = result.code;
      }

      // Log de resultado
      logger.info('Credit card payment processed', {
        transactionId,
        status: result.status,
        processingTime: transaction.processing_time_ms,
        ...(result.status === 'declined' && { 
          declineReason: result.reason,
          declineCode: result.code 
        })
      });

      return this.formatTransactionResponse(transaction);

    } catch (error) {
      logger.error('Credit card payment processing error', {
        error: error.message,
        paymentData: this.sanitizePaymentData(paymentData)
      });
      
      return this.createErrorResponse('PROCESSING_ERROR', 'Error interno del procesador');
    }
  }

  /**
   * Procesar pago PayPal simulado
   */
  async processPayPalPayment(paymentData) {
    try {
      const transactionId = uuidv4();
      
      const transaction = {
        id: transactionId,
        type: 'paypal',
        status: 'processing',
        amount: paymentData.amount,
        currency: paymentData.currency || 'USD',
        paypal: {
          email: paymentData.paypal_email,
          payer_id: `PAYER_${Date.now()}`
        },
        customer: paymentData.customer || {},
        created_at: new Date().toISOString()
      };

      this.transactions.set(transactionId, transaction);

      logger.info('PayPal payment processing started', {
        transactionId,
        amount: paymentData.amount,
        currency: paymentData.currency,
        paypalEmail: paymentData.paypal_email
      });

      // Simular procesamiento PayPal (más rápido que tarjetas)
      await new Promise(resolve => setTimeout(resolve, 1000));

      // PayPal tiene alta tasa de éxito
      const success = Math.random() < 0.95;
      
      transaction.status = success ? 'approved' : 'declined';
      transaction.updated_at = new Date().toISOString();

      if (success) {
        transaction.paypal_transaction_id = `PAYPAL_${Date.now()}`;
        transaction.authorization_code = this.generateAuthCode();
      } else {
        transaction.decline_reason = 'PayPal account issues';
        transaction.decline_code = 'PAYPAL_DECLINED';
      }

      logger.info('PayPal payment processed', {
        transactionId,
        status: transaction.status
      });

      return this.formatTransactionResponse(transaction);

    } catch (error) {
      logger.error('PayPal payment processing error', {
        error: error.message,
        paymentData: this.sanitizePaymentData(paymentData)
      });
      
      return this.createErrorResponse('PROCESSING_ERROR', 'Error en procesamiento PayPal');
    }
  }

  /**
   * Validar datos de tarjeta de crédito
   */
  validateCreditCard(card) {
    if (!card || !card.number || !card.exp_month || !card.exp_year || !card.cvv) {
      return { valid: false, error: 'Datos de tarjeta incompletos' };
    }

    // Limpiar número de tarjeta
    const cardNumber = card.number.replace(/\s+/g, '');
    
    // Validar longitud
    if (cardNumber.length < 13 || cardNumber.length > 19) {
      return { valid: false, error: 'Número de tarjeta inválido' };
    }

    // Validar que sea numérico
    if (!/^\d+$/.test(cardNumber)) {
      return { valid: false, error: 'Número de tarjeta debe ser numérico' };
    }

    // Algoritmo de Luhn
    if (!this.luhnCheck(cardNumber)) {
      return { valid: false, error: 'Número de tarjeta inválido (Luhn)' };
    }

    // Validar expiración
    const currentDate = new Date();
    const expDate = new Date(parseInt(card.exp_year), parseInt(card.exp_month) - 1);
    
    if (expDate < currentDate) {
      return { valid: false, error: 'Tarjeta expirada' };
    }

    // Validar CVV
    const cvvLength = this.getCardType(cardNumber) === 'amex' ? 4 : 3;
    if (card.cvv.length !== cvvLength) {
      return { valid: false, error: `CVV debe tener ${cvvLength} dígitos` };
    }

    return { valid: true };
  }

  /**
   * Algoritmo de Luhn para validar números de tarjeta
   */
  luhnCheck(cardNumber) {
    let sum = 0;
    let isEven = false;
    
    for (let i = cardNumber.length - 1; i >= 0; i--) {
      let digit = parseInt(cardNumber.charAt(i));
      
      if (isEven) {
        digit *= 2;
        if (digit > 9) {
          digit -= 9;
        }
      }
      
      sum += digit;
      isEven = !isEven;
    }
    
    return sum % 10 === 0;
  }

  /**
   * Determinar tipo de tarjeta
   */
  getCardType(cardNumber) {
    const number = cardNumber.replace(/\s+/g, '');
    
    if (/^4/.test(number)) return 'visa';
    if (/^5[1-5]/.test(number)) return 'mastercard';
    if (/^3[47]/.test(number)) return 'amex';
    if (/^6(?:011|5)/.test(number)) return 'discover';
    if (/^(?:2131|1800|35\d{3})\d{11}$/.test(number)) return 'jcb';
    
    return 'unknown';
  }

  /**
   * Enmascarar número de tarjeta
   */
  maskCardNumber(cardNumber) {
    const cleaned = cardNumber.replace(/\s+/g, '');
    const first4 = cleaned.substring(0, 4);
    const last4 = cleaned.substring(cleaned.length - 4);
    const middle = '*'.repeat(cleaned.length - 8);
    
    return `${first4}${middle}${last4}`;
  }

  /**
   * Simular delay de procesamiento
   */
  async simulateProcessingDelay(cardNumber) {
    let delay = this.processingDelay;
    
    // Tarjeta especial para procesamiento lento
    if (cardNumber === '4000000000000101') {
      delay = 10000; // 10 segundos
    }
    
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  /**
   * Determinar resultado del pago
   */
  determinePaymentResult(cardNumber, amount) {
    const cleanCardNumber = cardNumber.replace(/\s+/g, '');
    
    // Verificar tarjetas de prueba específicas
    if (this.testCards.approved.includes(cleanCardNumber)) {
      return { status: 'approved' };
    }
    
    if (this.testCards.declined.includes(cleanCardNumber)) {
      return { 
        status: 'declined', 
        reason: 'Declined by test card', 
        code: 'TEST_DECLINED' 
      };
    }
    
    // Verificar tarjetas especiales
    if (this.testCards.special[cleanCardNumber]) {
      const specialCase = this.testCards.special[cleanCardNumber];
      
      switch (specialCase) {
        case 'processing_error':
          return { 
            status: 'error', 
            reason: 'Processing error', 
            code: 'PROCESSING_ERROR' 
          };
        case 'fraud_detected':
          return { 
            status: 'declined', 
            reason: 'Fraud detected', 
            code: 'FRAUD_DETECTED' 
          };
        case 'insufficient_funds':
          return { 
            status: 'declined', 
            reason: 'Insufficient funds', 
            code: 'INSUFFICIENT_FUNDS' 
          };
        case 'expired_card':
          return { 
            status: 'declined', 
            reason: 'Card expired', 
            code: 'EXPIRED_CARD' 
          };
        default:
          return { status: 'approved' };
      }
    }
    
    // Montos muy altos tienen más probabilidad de ser declinados
    let successChance = this.successRate;
    if (amount > 1000) successChance -= 10;
    if (amount > 5000) successChance -= 20;
    
    const random = Math.random() * 100;
    
    if (random <= successChance) {
      return { status: 'approved' };
    } else {
      const declineReasons = [
        { reason: 'Insufficient funds', code: 'INSUFFICIENT_FUNDS' },
        { reason: 'Card declined', code: 'CARD_DECLINED' },
        { reason: 'Invalid CVV', code: 'INVALID_CVV' },
        { reason: 'Suspected fraud', code: 'FRAUD_SUSPECTED' }
      ];
      
      const randomReason = declineReasons[Math.floor(Math.random() * declineReasons.length)];
      return { 
        status: 'declined', 
        reason: randomReason.reason,
        code: randomReason.code 
      };
    }
  }

  /**
   * Generar código de autorización
   */
  generateAuthCode() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
  }

  /**
   * Formatear respuesta de transacción
   */
  formatTransactionResponse(transaction) {
    return {
      success: transaction.status === 'approved',
      transaction_id: transaction.id,
      status: transaction.status,
      amount: transaction.amount,
      currency: transaction.currency,
      created_at: transaction.created_at,
      ...(transaction.authorization_code && {
        authorization_code: transaction.authorization_code
      }),
      ...(transaction.processor_reference && {
        processor_reference: transaction.processor_reference
      }),
      ...(transaction.decline_reason && {
        decline_reason: transaction.decline_reason,
        decline_code: transaction.decline_code
      }),
      processing_time_ms: transaction.processing_time_ms
    };
  }

  /**
   * Crear respuesta de error
   */
  createErrorResponse(code, message) {
    return {
      success: false,
      error: {
        code,
        message
      },
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Sanitizar datos de pago para logs
   */
  sanitizePaymentData(paymentData) {
    const sanitized = { ...paymentData };
    
    if (sanitized.card && sanitized.card.number) {
      sanitized.card.number = this.maskCardNumber(sanitized.card.number);
      sanitized.card.cvv = '***';
    }
    
    return sanitized;
  }

  /**
   * Obtener transacción por ID
   */
  getTransaction(transactionId) {
    return this.transactions.get(transactionId);
  }

  /**
   * Obtener todas las transacciones (para reportes)
   */
  getAllTransactions() {
    return Array.from(this.transactions.values());
  }

  /**
   * Obtener estadísticas
   */
  getStatistics() {
    const transactions = this.getAllTransactions();
    const total = transactions.length;
    const approved = transactions.filter(t => t.status === 'approved').length;
    const declined = transactions.filter(t => t.status === 'declined').length;
    
    return {
      total_transactions: total,
      approved_transactions: approved,
      declined_transactions: declined,
      approval_rate: total > 0 ? (approved / total * 100).toFixed(2) + '%' : '0%',
      total_amount: transactions
        .filter(t => t.status === 'approved')
        .reduce((sum, t) => sum + t.amount, 0)
    };
  }
}

module.exports = PaymentSimulator;