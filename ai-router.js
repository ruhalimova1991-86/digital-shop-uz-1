
'use strict';

/**
 * DIGITAL SHOP UZ — Multi-provider AI router
 * Node.js 18+
 * Gemini, OpenAI, Anthropic, xAI, OpenRouter,
 * DeepSeek va Groq.
 */

const DEFAULT_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 60000;
const DEFAULT_MAX_TOKENS = Number(process.env.AI_MAX_OUTPUT_TOKENS) || 2048;

class AIProviderError extends Error {
  constructor(provider, message, status = null) {
    super(`${provider}: ${message}`);
    this.name = 'AIProviderError';
    this.provider = provider;
    this.status = status;
  }
}

const CONFIGS = {
  gemini: {
    key: 'GEMINI_API_KEY',
    model: 'GEMINI_MODEL',
    defaultModel: 'gemini-2.5-flash-lite',
    endpoint: model =>
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
  },

  openai: {
    key: 'OPENAI_API_KEY',
    model: 'OPENAI_MODEL',
    defaultModel: 'gpt-4o-mini',
    base: 'https://api.openai.com/v1'
  },

  anthropic: {
    key: 'ANTHROPIC_API_KEY',
    model: 'ANTHROPIC_MODEL',
    defaultModel: 'claude-sonnet-4-5',
    endpoint: 'https://api.anthropic.com/v1/messages'
  },

  xai: {
    key: 'XAI_API_KEY',
    model: 'XAI_MODEL',
    defaultModel: 'grok-3-mini',
    base: 'https://api.x.ai/v1'
  },

  openrouter: {
    key: 'OPENROUTER_API_KEY',
    model: 'OPENROUTER_MODEL',
    defaultModel: 'openrouter/auto',
    base: 'https://openrouter.ai/api/v1'
  },

  deepseek: {
    key: 'DEEPSEEK_API_KEY',
    model: 'DEEPSEEK_MODEL',
    defaultModel: 'deepseek-chat',
    base: 'https://api.deepseek.com/v1'
  },

  groq: {
    key: 'GROQ_API_KEY',
    model: 'GROQ_MODEL',
    defaultModel: 'llama-3.3-70b-versatile',
    base: 'https://api.groq.com/openai/v1'
  }
};

function normalizeTier(tier) {
  const value = String(tier || 'free').toLowerCase();

  if (value === 'pro') return 'pro';
  if (value === 'plus') return 'plus';

  return 'std';
}

function getProviderOrder() {
  const configured = String(process.env.AI_PROVIDER_ORDER || '')
    .split(',')
    .map(x => x.trim().toLowerCase())
    .filter(Boolean);

  const defaults = [
    'gemini',
    'openai',
    'anthropic',
    'xai',
    'openrouter',
    'deepseek',
    'groq'
  ];

  return [...new Set([...configured, ...defaults])]
    .filter(name => CONFIGS[name]);
}

function resolveModel(name, config, tier = 'std') {
  const suffix = normalizeTier(tier).toUpperCase();

  const tierModel = process.env[
    `${name.toUpperCase()}_MODEL_${suffix}`
  ];

  const regularModel = process.env[config.model];

  return String(
    tierModel || regularModel || config.defaultModel
  ).trim();
}

function providerConfigs(tier = 'std') {
  const available = [];

  for (const name of getProviderOrder()) {
    const config = CONFIGS[name];

    const apiKey = String(
      process.env[config.key] || ''
    ).trim();

    if (!apiKey) continue;

    const model = resolveModel(name, config, tier);

    // MUHIM: config dan keyin model yoziladi.
    // Shunda model nomi qayta bosilib ketmaydi.
    available.push({
      ...config,
      name,
      apiKey,
      model
    });
  }

  return available;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();

  const timer = setTimeout(
    () => controller.abort(),
    timeoutMs
  );

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error(`So‘rov vaqti tugadi (${timeoutMs} ms).`);
    }

    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function requestJson(provider, url, options, timeoutMs) {
  let response;

  try {
    response = await fetchWithTimeout(
      url,
      options,
      timeoutMs
    );
  } catch (error) {
    throw new AIProviderError(provider, error.message);
  }

  const raw = await response.text();

  let data;

  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = { raw };
  }

  if (!response.ok) {
    const message =
      data?.error?.message ||
      data?.message ||
      raw ||
      `HTTP ${response.status}`;

    throw new AIProviderError(
      provider,
      message,
      response.status
    );
  }

  return data;
}

function extractOpenAIText(data) {
  const content = data?.choices?.[0]?.message?.content;

  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map(part => part?.text || '')
      .join('\n')
      .trim();
  }

  return '';
}

async function callOpenAICompatible(config, prompt, options) {
  const messages = [];

  if (options.systemPrompt) {
    messages.push({
      role: 'system',
      content: options.systemPrompt
    });
  }

  messages.push({
    role: 'user',
    content: prompt
  });

  const data = await requestJson(
    config.name,
    `${config.base}/chat/completions`,
    {
      method: 'POST',

      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',

        ...(config.name === 'openrouter'
          ? {
              'HTTP-Referer':
                process.env.OPENROUTER_SITE_URL ||
                'https://digital-shop-uz.local',

              'X-Title':
                process.env.OPENROUTER_APP_NAME ||
                'Digital Shop UZ'
            }
          : {})
      },

      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: options.temperature,
        max_tokens: options.maxOutputTokens
      })
    },
    options.timeoutMs
  );

  const answer = extractOpenAIText(data);

  if (!answer) {
    throw new AIProviderError(
      config.name,
      'AI bo‘sh javob qaytardi.'
    );
  }

  return answer;
}

async function callGemini(config, prompt, options) {
  const data = await requestJson(
    'gemini',
    `${config.endpoint(config.model)}?key=${encodeURIComponent(config.apiKey)}`,
    {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json'
      },

      body: JSON.stringify({
        systemInstruction: options.systemPrompt
          ? {
              parts: [{ text: options.systemPrompt }]
            }
          : undefined,

        contents: [
          {
            role: 'user',
            parts: [{ text: prompt }]
          }
        ],

        generationConfig: {
          temperature: options.temperature,
          maxOutputTokens: options.maxOutputTokens
        }
      })
    },
    options.timeoutMs
  );

  const answer = data?.candidates?.[0]?.content?.parts
    ?.map(part => part.text || '')
    .join('')
    .trim();

  if (!answer) {
    throw new AIProviderError(
      'gemini',
      data?.promptFeedback?.blockReason ||
      'AI bo‘sh javob qaytardi.'
    );
  }

  return answer;
}

async function callAnthropic(config, prompt, options) {
  const data = await requestJson(
    'anthropic',
    config.endpoint,
    {
      method: 'POST',

      headers: {
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },

      body: JSON.stringify({
        model: config.model,
        max_tokens: options.maxOutputTokens,
        temperature: options.temperature,
        system: options.systemPrompt || undefined,

        messages: [
          {
            role: 'user',
            content: prompt
          }
        ]
      })
    },
    options.timeoutMs
  );

  const answer = (data?.content || [])
    .filter(item => item.type === 'text')
    .map(item => item.text)
    .join('\n')
    .trim();

  if (!answer) {
    throw new AIProviderError(
      'anthropic',
      'AI bo‘sh javob qaytardi.'
    );
  }

  return answer;
}

async function callProvider(config, prompt, options) {
  if (config.name === 'gemini') {
    return callGemini(config, prompt, options);
  }

  if (config.name === 'anthropic') {
    return callAnthropic(config, prompt, options);
  }

  return callOpenAICompatible(config, prompt, options);
}

async function listAIProviders(tier = 'std') {
  return Object.entries(CONFIGS).map(([name, config]) => ({
    provider: name,

    configured: Boolean(
      String(process.env[config.key] || '').trim()
    ),

    model: resolveModel(name, config, tier)
  }));
}

async function askAI(prompt, options = {}) {
  const text = String(prompt || '').trim();

  if (!text) {
    throw new AIProviderError(
      'router',
      'Savol bo‘sh bo‘lmasligi kerak.'
    );
  }

  if (typeof fetch !== 'function') {
    throw new AIProviderError(
      'router',
      'Node.js 18 yoki undan yangi versiya kerak.'
    );
  }

  const tier = normalizeTier(options.tier);

  const configs = providerConfigs(tier);

  const selected = options.provider
    ? String(options.provider).toLowerCase()
    : '';

  const candidates = selected
    ? configs.filter(item => item.name === selected)
    : configs;

  if (!candidates.length) {
    const message = selected
      ? `Tanlangan provider sozlanmagan: ${selected}.`
      : 'Hech qanday AI API kaliti topilmadi.';

    const error = new AIProviderError(
      selected || 'router',
      message
    );

    if (options.throwOnError) throw error;

    return options.withMeta
      ? {
          answer: message,
          provider: null,
          model: null,
          tier
        }
      : message;
  }

  const requestOptions = {
    systemPrompt:
      options.systemPrompt ||
      'Sen Digital Shop UZ yordamchi AI assistentisan. O‘zbek tilida aniq, foydali va xushmuomala javob ber.',

    temperature:
      Number.isFinite(Number(options.temperature))
        ? Number(options.temperature)
        : 0.7,

    maxOutputTokens:
      Number(options.maxOutputTokens) ||
      DEFAULT_MAX_TOKENS,

    timeoutMs:
      Number(options.timeoutMs) ||
      DEFAULT_TIMEOUT_MS
  };

  const errors = [];

  // Providerlar ketma-ket sinovdan o'tadi.
  for (const config of candidates) {
    try {
      console.log(
        `[AI:${config.name}] So‘rov yuborilmoqda. Model: ${config.model}`
      );

      const answer = await callProvider(
        config,
        text,
        requestOptions
      );

      console.log(
        `[AI:${config.name}] Muvaffaqiyatli javob olindi.`
      );

      if (options.withMeta) {
        return {
          answer,
          text: answer,
          provider: config.name,
          model: config.model,
          tier
        };
      }

      return answer;

    } catch (error) {
      errors.push(error);

      console.error(
        `[AI:${config.name}] XATOLIK:`,
        error.message
      );

      // Bitta provider aniq tanlangan bo'lsa,
      // boshqa providerga o'tilmaydi.
      if (selected) break;

      console.log(
        `[AI:${config.name}] Keyingi provider sinab ko‘riladi.`
      );
    }
  }

  const finalError = new AIProviderError(
    'router',
    errors.map(error => error.message).join(' | ') ||
    'AI provayderlar javob bermadi.'
  );

  if (options.throwOnError) {
    throw finalError;
  }

  const answer =
    'AI xizmatlarining barchasida vaqtinchalik xatolik yuz berdi. Keyinroq urinib ko‘ring.';

  return options.withMeta
    ? {
        answer,
        text: answer,
        provider: null,
        model: null,
        tier,
        error: finalError.message
      }
    : answer;
}

module.exports = {
  askAI,
  listAIProviders,
  AIProviderError
};

