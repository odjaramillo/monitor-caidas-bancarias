import type { BankView } from './bank-view.js';
import type { StatusView } from './status.js';

export interface ShareData {
  title: string;
  text: string;
  url: string;
}

const BASE_URL = 'https://monitor-caidas-bancarias.vercel.app';

// Builds the share text for a bank. Never says a bank is down (R4).
export function buildShareText(view: StatusView, bankView: BankView): string {
  const { entrada, salida } = bankView;
  const windowMinutes = view.windowMinutes;

  const parts = [`${bankView.name}: ${entrada.summary}`, salida.summary];

  return `${parts.join('; ')} (últimos ${windowMinutes} minutos). ${BASE_URL}/?banco=${bankView.bank}`;
}

// Builds the share URL for a bank.
export function buildShareUrl(bankId: string): string {
  return `${BASE_URL}/?banco=${bankId}`;
}

// Shares using Web Share API if available, otherwise falls back to clipboard.
export async function shareBank(
  shareData: ShareData,
  onSuccess?: () => void,
  onError?: (error: Error) => void
): Promise<void> {
  if (navigator.share) {
    try {
      await navigator.share({
        title: shareData.title,
        text: shareData.text,
        url: shareData.url
      });
      onSuccess?.();
      return;
    } catch (error) {
      // User cancelled or other error - fall back to clipboard
      if (error instanceof DOMException && error.name === 'AbortError') {
        onError?.(error);
        return;
      }
      // Fall through to clipboard for other errors
    }
  }

  // Clipboard fallback
  try {
    await navigator.clipboard.writeText(shareData.text);
    onSuccess?.();
  } catch {
    onError?.(new Error('No se pudo copiar al portapapeles'));
  }
}
