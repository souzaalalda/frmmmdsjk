// Script para ajustar preços dos produtos
// Carrega ANTES do bundle principal para interceptar os preços
// IMPORTANTE: Este script ajusta os PREÇOS ORIGINAIS antes do React renderizar

(function() {
    'use strict';
    
    // CONFIGURAÇÃO: Defina o multiplicador de preço aqui
    // Para DESCONTO: use valores menores que 1.0
    // Exemplo: 0.9 = 10% de desconto, 0.8 = 20% de desconto, 0.7 = 30% de desconto, 0.5 = 50% de desconto
    // Para AUMENTO: use valores maiores que 1.0
    // Exemplo: 1.2 = aumenta 20%, 1.5 = aumenta 50%, 2.0 = dobra os preços
    const PRICE_MULTIPLIER = 0.8; // 20% de desconto (reduz o preço em 20%)
    const DISCOUNT_PERCENTAGE = (1 - PRICE_MULTIPLIER) * 100;
    
    // Marca para evitar múltiplas modificações
    const ADJUSTED_MARK = 'data-price-adjusted';
    const PROCESSED_ELEMENTS = new WeakSet();
    
    console.log(`💰 Price Adjuster: Aplicando ${DISCOUNT_PERCENTAGE.toFixed(0)}% de desconto nos preços ORIGINAIS (multiplicador: ${PRICE_MULTIPLIER}x)`);
    
    // Intercepta fetch para modificar dados ANTES do React processar
    const originalFetch = window.fetch;
    window.fetch = async function(...args) {
        const response = await originalFetch.apply(this, args);
        
        // Não intercepta chamadas para PHP ou outros endpoints locais
        const url = args[0];
        const urlString = typeof url === 'string' ? url : (url?.url || url?.toString() || '');
        if (urlString.includes('/gerarpix.php') || urlString.includes('/verifyPayment.php')) {
            return response;
        }
        
        // Clona a resposta para poder ler e modificar
        const clonedResponse = response.clone();
        
        try {
            const data = await clonedResponse.json();
            
            // Função recursiva para ajustar preços em objetos
            const adjustPricesInObject = (obj) => {
                if (!obj || typeof obj !== 'object') return;
                
                // Se for array, processa cada item
                if (Array.isArray(obj)) {
                    obj.forEach(item => adjustPricesInObject(item));
                    return;
                }
                
                // Ajusta campos de preço comuns
                const priceFields = ['price', 'originalPrice', 'basePrice', 'regularPrice', 'listPrice'];
                priceFields.forEach(field => {
                    if (obj[field] && typeof obj[field] === 'number' && obj[field] > 0) {
                        // Marca que foi ajustado para evitar ajustar novamente
                        if (!obj[field + '_adjusted']) {
                            obj[field] = Math.round(obj[field] * PRICE_MULTIPLIER);
                            obj[field + '_adjusted'] = true;
                        }
                    }
                });
                
                // Processa propriedades aninhadas
                Object.keys(obj).forEach(key => {
                    if (obj[key] && typeof obj[key] === 'object' && !obj[key + '_adjusted']) {
                        adjustPricesInObject(obj[key]);
                    }
                });
            };
            
            // Ajusta preços se for uma resposta que contém produtos
            if (data && (Array.isArray(data) || (data.products && Array.isArray(data.products)) || data.items)) {
                adjustPricesInObject(data);
                
                // Retorna resposta modificada
                return new Response(JSON.stringify(data), {
                    status: response.status,
                    statusText: response.statusText,
                    headers: response.headers
                });
            }
            
            // Também tenta ajustar se tiver estrutura de produto individual
            if (data && (data.price || data.originalPrice)) {
                adjustPricesInObject(data);
                return new Response(JSON.stringify(data), {
                    status: response.status,
                    statusText: response.statusText,
                    headers: response.headers
                });
            }
        } catch (e) {
            // Não é JSON ou erro ao parsear, retorna original
        }
        
        return response;
    };
    
    // Ajusta preços exibidos no DOM de forma mais inteligente
    // Apenas ajusta elementos que ainda não foram processados
    const adjustPricesInDOM = () => {
        // Busca elementos que contêm preços mas ainda não foram ajustados
        const priceSelectors = [
            '[data-price]',
            '[data-original-price]',
            '.price',
            '.product-price',
            '[class*="price"]'
        ];
        
        // Evita processar elementos já marcados
        const processedSelector = `:not([${ADJUSTED_MARK}])`;
        
        priceSelectors.forEach(selector => {
            try {
                document.querySelectorAll(selector + processedSelector).forEach(element => {
                    if (PROCESSED_ELEMENTS.has(element)) return;
                    
                    // Busca apenas preços originais (não preços já descontados)
                    const text = element.textContent || '';
                    const priceMatches = text.match(/R\$\s*([0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2})/g);
                    
                    if (priceMatches && priceMatches.length > 0) {
                        // Verifica se é um preço original (geralmente aparece antes de preços descontados)
                        // Se tiver texto de desconto próximo, provavelmente não é preço original
                        const hasDiscountNearby = /off|desconto|%|de:/i.test(
                            element.parentElement?.textContent || ''
                        );
                        
                        // Só ajusta se não tiver indicação de que já foi descontado
                        if (!hasDiscountNearby) {
                            let modifiedText = text;
                            priceMatches.forEach(match => {
                                const priceStr = match.replace(/R\$\s*/, '').trim();
                                const priceNumber = parseFloat(priceStr.replace(/\./g, '').replace(',', '.'));
                                
                                if (!isNaN(priceNumber) && priceNumber > 0) {
                                    const newPrice = priceNumber * PRICE_MULTIPLIER;
                                    const formattedNewPrice = newPrice.toLocaleString('pt-BR', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2
                                    });
                                    modifiedText = modifiedText.replace(match, `R$ ${formattedNewPrice}`);
                                }
                            });
                            
                            if (modifiedText !== text) {
                                element.textContent = modifiedText;
                                element.setAttribute(ADJUSTED_MARK, 'true');
                                PROCESSED_ELEMENTS.add(element);
                            }
                        }
                    }
                });
            } catch (e) {
                // Ignora erros de seletores inválidos
            }
        });
    };
    
    // Executa ajuste no DOM após um delay para garantir que React já renderizou
    const scheduleDOMAdjust = () => {
        // Usa requestAnimationFrame para garantir que está após o render do React
        requestAnimationFrame(() => {
            setTimeout(adjustPricesInDOM, 100);
        });
    };
    
    // Observa mudanças no DOM, mas com throttle para evitar processar múltiplas vezes
    let domObserver = null;
    let lastAdjustTime = 0;
    const ADJUST_THROTTLE = 500; // Ajusta no máximo a cada 500ms
    
    const startDOMObserver = () => {
        if (domObserver) return;
        
        domObserver = new MutationObserver(() => {
            const now = Date.now();
            if (now - lastAdjustTime > ADJUST_THROTTLE) {
                lastAdjustTime = now;
                scheduleDOMAdjust();
            }
        });
        
        domObserver.observe(document.body || document.documentElement, {
            childList: true,
            subtree: true
        });
    };
    
    // Inicia quando o DOM estiver pronto
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            scheduleDOMAdjust();
            startDOMObserver();
        });
    } else {
        scheduleDOMAdjust();
        startDOMObserver();
    }
    
    // Ajusta uma vez após o carregamento completo
    window.addEventListener('load', () => {
        setTimeout(adjustPricesInDOM, 500);
    });
    
    console.log('✅ Price Adjuster instalado! Preços serão ajustados na fonte (fetch) e no DOM.');
})();
