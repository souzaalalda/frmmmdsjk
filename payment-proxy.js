// Intercepta TODAS as chamadas fetch para Supabase Edge Functions e redireciona para PHP
// Este script deve ser carregado ANTES de qualquer outro script
(function() {
    'use strict';
    
    console.log('🚀 Inicializando interceptor de fetch para Supabase...');
    
    // Mapeamento de Edge Functions do Supabase para arquivos PHP
    const functionMap = {
        'process-payment': '/gerarpix.php',
        'payevo-check-status': '/verifyPayment.php'
    };
    
    // Domínio do Supabase que queremos interceptar
    const supabaseDomain = 'dafuxnjqvktoachfxugq.supabase.co';
    const supabaseDomainAlt = 'dafuxnjqvktoachfxugg.supabase.co'; // variação que pode aparecer
    
    // Salva a função fetch original
    const originalFetch = window.fetch;
    
    // Sobrescreve a função fetch global
    window.fetch = async function(url, options = {}) {
        // Normaliza a URL (pode ser string ou Request object)
        let urlString = typeof url === 'string' ? url : url.url || url.toString();
        
        // Verifica se é uma chamada para Supabase Edge Functions
        if (urlString.includes(supabaseDomain) || urlString.includes(supabaseDomainAlt)) {
            // Extrai o nome da função da URL
            const functionMatch = urlString.match(/\/functions\/v1\/([^\/\?]+)/);
            
            if (functionMatch) {
                const functionName = functionMatch[1];
                const phpEndpoint = functionMap[functionName];
                
                // Se for uma função que queremos interceptar
                if (phpEndpoint) {
                    console.log(`🔄 Interceptando chamada para ${functionName}, redirecionando para ${phpEndpoint}`);
                    console.log('📤 Request original:', {
                        url: urlString,
                        method: options.method || 'GET',
                        body: options.body
                    });
                    
                    try {
                        // Prepara o body da requisição
                        let requestBody = {};
                        
                        // Tenta extrair o body se existir
                        if (options.body) {
                            if (typeof options.body === 'string') {
                                try {
                                    requestBody = JSON.parse(options.body);
                                } catch(e) {
                                    requestBody = { raw: options.body };
                                }
                            } else if (options.body instanceof FormData) {
                                // Converte FormData para objeto
                                for (let pair of options.body.entries()) {
                                    requestBody[pair[0]] = pair[1];
                                }
                            } else {
                                requestBody = options.body;
                            }
                        }
                        
                        // Para payevo-check-status, ajusta o formato do order_id
                        if (functionName === 'payevo-check-status') {
                            if (!requestBody.order_id && requestBody.transactionId) {
                                requestBody.order_id = requestBody.transactionId;
                            }
                        }
                        
                        // Captura parâmetros UTM da URL atual e adiciona ao body
                        if (functionName === 'process-payment') {
                            try {
                                // Função para obter parâmetros preservados
                                const getPreservedParams = () => {
                                    return sessionStorage.getItem('__preserved_url_params') || 
                                           localStorage.getItem('__preserved_url_params') ||
                                           sessionStorage.getItem('preserved_url_params') || 
                                           localStorage.getItem('preserved_url_params') ||
                                           window.__preservedParams ||
                                           '';
                                };
                                
                                // Lista de parâmetros UTM/click que devem ser capturados
                                const utmKeys = [
                                    'utm_source', 'utm_medium', 'utm_campaign',
                                    'utm_term', 'utm_content', 'click_id',
                                    'fbclid', 'gclid', 'msclkid', 'ttclid'
                                ];
                                
                                // Tenta pegar da URL atual primeiro
                                const currentUrl = new URL(window.location.href);
                                const urlParams = currentUrl.searchParams;
                                
                                // Também tenta pegar dos storages (onde preservamos os parâmetros)
                                const preservedParamsStr = getPreservedParams();
                                let preservedParams = null;
                                if (preservedParamsStr) {
                                    try {
                                        preservedParams = new URLSearchParams(preservedParamsStr);
                                    } catch (e) {
                                        console.error('Erro ao parsear parâmetros preservados:', e);
                                    }
                                }
                                
                                // Coleta parâmetros UTM
                                const utmParams = {};
                                let hasUtmParams = false;
                                
                                // Primeiro tenta da URL atual
                                for (const key of utmKeys) {
                                    const value = urlParams.get(key);
                                    if (value) {
                                        utmParams[key] = value;
                                        hasUtmParams = true;
                                    }
                                }
                                
                                // Se não encontrou na URL, tenta dos parâmetros preservados
                                if (preservedParams) {
                                    for (const key of utmKeys) {
                                        // Só adiciona se ainda não tiver (URL tem prioridade)
                                        if (!utmParams[key]) {
                                            const value = preservedParams.get(key);
                                            if (value) {
                                                utmParams[key] = value;
                                                hasUtmParams = true;
                                            }
                                        }
                                    }
                                }
                                
                                // Log detalhado para debug
                                console.log('🔍 Debug UTM - URL atual:', window.location.href);
                                console.log('🔍 Debug UTM - Parâmetros preservados:', preservedParamsStr);
                                console.log('🔍 Debug UTM - Parâmetros coletados:', utmParams);
                                
                                // Se encontrou parâmetros UTM, adiciona ao body
                                if (hasUtmParams) {
                                    requestBody.utmParams = utmParams;
                                    console.log('🔗 Parâmetros UTM capturados e enviados:', utmParams);
                                } else {
                                    console.warn('⚠️ Nenhum parâmetro UTM encontrado na URL ou storage');
                                }
                            } catch (e) {
                                console.error('Erro ao capturar parâmetros UTM:', e);
                            }
                        }
                        
                        // Faz a requisição para o PHP
                        const response = await originalFetch(phpEndpoint, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                ...(options.headers || {})
                            },
                            body: JSON.stringify(requestBody)
                        });
                        
                        const data = await response.json();
                        
                        console.log(`✅ Resposta de ${phpEndpoint}:`, data);
                        
                        // Para payevo-check-status, adapta o formato da resposta
                        if (functionName === 'payevo-check-status') {
                            // Cria uma resposta compatível com o formato esperado pelo Supabase
                            const adaptedData = {
                                mapped_status: data.mapped_status || data.status || 'waiting_payment',
                                status: data.status || 'waiting_payment',
                                ...data
                            };
                            
                            // Retorna uma Response object compatível
                            return new Response(JSON.stringify(adaptedData), {
                                status: response.status,
                                statusText: response.statusText,
                                headers: response.headers
                            });
                        }
                        
                        // Para process-payment, retorna direto
                        return new Response(JSON.stringify(data), {
                            status: response.status,
                            statusText: response.statusText,
                            headers: response.headers
                        });
                        
                    } catch (error) {
                        console.error(`❌ Erro ao chamar ${phpEndpoint}:`, error);
                        // Retorna erro no formato esperado
                        return new Response(JSON.stringify({
                            error: {
                                message: error.message || 'Erro de conexão',
                                details: error
                            }
                        }), {
                            status: 500,
                            statusText: 'Internal Server Error',
                            headers: { 'Content-Type': 'application/json' }
                        });
                    }
                }
            }
        }
        
        // Para todas as outras requisições, usa o fetch original
        return originalFetch.apply(this, arguments);
    };
    
    // Também intercepta XMLHttpRequest caso o código use
    const originalXHROpen = XMLHttpRequest.prototype.open;
    const originalXHRSend = XMLHttpRequest.prototype.send;
    
    XMLHttpRequest.prototype.open = function(method, url, ...args) {
        this._interceptedUrl = url;
        this._interceptedMethod = method;
        return originalXHROpen.apply(this, [method, url, ...args]);
    };
    
    XMLHttpRequest.prototype.send = function(body) {
        const urlString = this._interceptedUrl;
        
        // Verifica se é uma chamada para Supabase Edge Functions
        if (urlString && (urlString.includes(supabaseDomain) || urlString.includes(supabaseDomainAlt))) {
            const functionMatch = urlString.match(/\/functions\/v1\/([^\/\?]+)/);
            
            if (functionMatch) {
                const functionName = functionMatch[1];
                const phpEndpoint = functionMap[functionName];
                
                if (phpEndpoint) {
                    console.log(`🔄 [XHR] Interceptando chamada para ${functionName}, redirecionando para ${phpEndpoint}`);
                    
                    // Prepara o body
                    let requestBody = {};
                    if (body) {
                        try {
                            requestBody = typeof body === 'string' ? JSON.parse(body) : body;
                        } catch(e) {
                            requestBody = { raw: body };
                        }
                    }
                    
                    // Para payevo-check-status, ajusta o formato
                    if (functionName === 'payevo-check-status' && !requestBody.order_id && requestBody.transactionId) {
                        requestBody.order_id = requestBody.transactionId;
                    }
                    
                    // Captura parâmetros UTM para process-payment (XHR)
                    if (functionName === 'process-payment') {
                        try {
                            const getPreservedParams = () => {
                                return sessionStorage.getItem('__preserved_url_params') || 
                                       localStorage.getItem('__preserved_url_params') ||
                                       sessionStorage.getItem('preserved_url_params') || 
                                       localStorage.getItem('preserved_url_params') ||
                                       window.__preservedParams ||
                                       '';
                            };
                            
                            const utmKeys = [
                                'utm_source', 'utm_medium', 'utm_campaign',
                                'utm_term', 'utm_content', 'click_id',
                                'fbclid', 'gclid', 'msclkid', 'ttclid'
                            ];
                            
                            const currentUrl = new URL(window.location.href);
                            const urlParams = currentUrl.searchParams;
                            const preservedParamsStr = getPreservedParams();
                            let preservedParams = null;
                            if (preservedParamsStr) {
                                try {
                                    preservedParams = new URLSearchParams(preservedParamsStr);
                                } catch (e) {
                                    console.error('Erro ao parsear parâmetros preservados:', e);
                                }
                            }
                            
                            const utmParams = {};
                            let hasUtmParams = false;
                            
                            for (const key of utmKeys) {
                                const value = urlParams.get(key);
                                if (value) {
                                    utmParams[key] = value;
                                    hasUtmParams = true;
                                }
                            }
                            
                            if (preservedParams) {
                                for (const key of utmKeys) {
                                    if (!utmParams[key]) {
                                        const value = preservedParams.get(key);
                                        if (value) {
                                            utmParams[key] = value;
                                            hasUtmParams = true;
                                        }
                                    }
                                }
                            }
                            
                            if (hasUtmParams) {
                                requestBody.utmParams = utmParams;
                                console.log('🔗 [XHR] Parâmetros UTM capturados e enviados:', utmParams);
                            }
                        } catch (e) {
                            console.error('Erro ao capturar parâmetros UTM (XHR):', e);
                        }
                    }
                    
                    // Substitui a URL
                    this._interceptedUrl = phpEndpoint;
                    this._interceptedMethod = 'POST';
                    
                    // Atualiza o body para JSON
                    body = JSON.stringify(requestBody);
                    
                    // Atualiza headers se necessário
                    if (this.setRequestHeader) {
                        this.setRequestHeader('Content-Type', 'application/json');
                    }
                    
                    // Chama o original com a nova URL
                    originalXHROpen.call(this, 'POST', phpEndpoint, ...(this._xhrArgs || []));
                }
            }
        }
        
        return originalXHRSend.apply(this, [body]);
    };
    
    console.log('✅ Interceptor de fetch instalado com sucesso! Todas as chamadas para Supabase serão redirecionadas para PHP.');
})();
