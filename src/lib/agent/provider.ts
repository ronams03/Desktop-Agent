import { PROVIDER_PRESETS } from "./defaults";
import type { ProviderSettings } from "./types";

/**
 * Shared (client + server) provider readiness check.
 * Returns a short human-readable reason when the agent cannot call a model,
 * or null when the configuration looks usable.
 */
export function providerConfigError(provider: ProviderSettings): string | null {
  if (!provider.baseUrl?.trim()) {
    return "Base URL is missing";
  }
  if (!provider.model?.trim()) {
    return "No model is selected";
  }
  const preset = PROVIDER_PRESETS[provider.preset];
  const needsKey = preset ? preset.needsKey : true;
  if (needsKey && !provider.apiKey?.trim()) {
    return "No API key is configured";
  }
  return null;
}

/** Actionable message used by the chat endpoint when the provider is not ready. */
export function providerNotConfiguredMessage(provider: ProviderSettings): string {
  const reason = providerConfigError(provider) ?? "Provider is not configured";
  return (
    `AI provider not configured — ${reason}. ` +
    "Open Settings → AI Provider, add your API key (or connect a local model server such as Ollama or LM Studio), then press Save."
  );
}
