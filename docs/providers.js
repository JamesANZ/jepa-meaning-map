// The LLM services Jepper can use. The first model in each list is the default.
// Checked December 2026. Names change, so "Another model" lets people type one.
const PROVIDERS = {
  claude: { name: "Claude", models: ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"] },
  // OpenAI only allows tools here when reasoning is switched off.
  openai: { name: "OpenAI", url: "https://api.openai.com/v1", models: ["gpt-6-luna", "gpt-6-sol"], extra: { reasoning_effort: "none" } },
  gemini: { name: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai", models: ["gemini-3.8-flash"] },
  grok: { name: "Grok", url: "https://api.x.ai/v1", models: ["grok-4.7"] },
  mistral: { name: "Mistral", url: "https://api.mistral.ai/v1", models: ["mistral-large-latest", "mistral-small-latest"] },
  deepseek: { name: "DeepSeek", url: "https://api.deepseek.com", models: ["deepseek-flash", "deepseek-v4-pro"] },
  qwen: { name: "Qwen (Alibaba)", url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", models: ["qwen3.8-flash", "qwen3.7-plus", "qwen4-max"], global: true },
  kimi: { name: "Kimi (Moonshot)", url: "https://api.moonshot.ai/v1", models: ["kimi-k3.2-flash", "kimi-k3.1-pro"], global: true },
  glm: { name: "GLM (Z.ai)", url: "https://api.z.ai/api/paas/v4", models: ["glm-5.4"], global: true },
  minimax: { name: "MiniMax", url: "https://api.minimax.io/v1", models: ["MiniMax-M3.1-Flash", "MiniMax-M3"], global: true },
  openrouter: { name: "OpenRouter (many models, one key)", url: "https://openrouter.ai/api/v1", models: ["~anthropic/claude-sonnet-latest", "~openai/gpt-sol-latest"] },
  other: { name: "Something else", models: [] },
};
