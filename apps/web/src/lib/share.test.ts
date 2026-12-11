import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildShareText, buildShareUrl, shareBank } from './share.js';
import { fullStatus } from './status-fixture.js';
import { buildBankView } from './bank-view.js';
import { buildStatusView } from './status.js';

const updatedAtMs = Date.parse('2026-10-28T14:05:30.000Z');

describe('buildShareUrl', () => {
  it('builds the correct URL for a bank id', () => {
    expect(buildShareUrl('mercantil')).toBe(
      'https://monitor-caidas-bancarias.vercel.app/?banco=mercantil'
    );
    expect(buildShareUrl('banesco')).toBe(
      'https://monitor-caidas-bancarias.vercel.app/?banco=banesco'
    );
  });
});

describe('buildShareText', () => {
  it('builds text with entrada and salida summaries, window minutes, and URL (R4)', () => {
    const withAlerts = buildStatusView(
      fullStatus({
        'banesco-mercantil': ['muchos_reportes', 12],
        'venezuela-mercantil': ['posibles_problemas', 1],
        'mercantil-bnc': ['posibles_problemas', 3],
        'plaza-bnc': ['normal', 1]
      })
    );
    const bankView = buildBankView(withAlerts.all, 'mercantil');

    const text = buildShareText(withAlerts, bankView);

    // Contains bank name
    expect(text).toContain('Mercantil:');
    // Contains entrada summary
    expect(text).toContain('2 de 9 bancos tienen reportes enviando a Mercantil');
    // Contains salida summary
    expect(text).toContain('1 de 9 bancos tiene reportes recibiendo de Mercantil');
    // Contains window minutes
    expect(text).toContain('(últimos 15 minutos)');
    // Contains URL
    expect(text).toContain('https://monitor-caidas-bancarias.vercel.app/?banco=mercantil');
    // Never says a bank is down (R4)
    expect(text).not.toMatch(/caíd/i);
  });

  it('handles all normal pairs', () => {
    const allNormal = buildStatusView(fullStatus());
    const bankView = buildBankView(allNormal.all, 'plaza');

    const text = buildShareText(allNormal, bankView);

    expect(text).toContain('Banco Plaza:');
    expect(text).toContain('Ninguno de los 9 bancos tiene reportes enviando a Banco Plaza');
    expect(text).toContain('Ninguno de los 9 bancos tiene reportes recibiendo de Banco Plaza');
    expect(text).toContain('(últimos 15 minutos)');
    expect(text).toContain('https://monitor-caidas-bancarias.vercel.app/?banco=plaza');
  });
});

describe('shareBank', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(updatedAtMs);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('uses navigator.share when available and resolves on success', async () => {
    const mockShare = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share: mockShare });

    let success = false;
    await shareBank(
      { title: 'Test', text: 'Hello', url: 'https://example.com' },
      () => (success = true)
    );

    expect(mockShare).toHaveBeenCalledWith({
      title: 'Test',
      text: 'Hello',
      url: 'https://example.com'
    });
    expect(success).toBe(true);
  });

  it('calls onError when navigator.share is aborted by user', async () => {
    const abortError = new DOMException('User cancelled', 'AbortError');
    const mockShare = vi.fn().mockRejectedValue(abortError);
    vi.stubGlobal('navigator', { share: mockShare, clipboard: { writeText: vi.fn() } });

    let error: Error | undefined;
    await shareBank(
      { title: 'Test', text: 'Hello', url: 'https://example.com' },
      () => {},
      (e) => (error = e)
    );

    expect(error).toBe(abortError);
  });

  it('falls back to clipboard when navigator.share is not available', async () => {
    const mockWriteText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText: mockWriteText } });
    // Ensure navigator.share is undefined
    vi.stubGlobal('navigator', {
      ...navigator,
      share: undefined,
      clipboard: { writeText: mockWriteText }
    });

    let success = false;
    await shareBank(
      { title: 'Test', text: 'Hello', url: 'https://example.com' },
      () => (success = true)
    );

    expect(mockWriteText).toHaveBeenCalledWith('Hello');
    expect(success).toBe(true);
  });

  it('falls back to clipboard when navigator.share rejects with non-AbortError', async () => {
    const mockShare = vi.fn().mockRejectedValue(new Error('Share failed'));
    const mockWriteText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      share: mockShare,
      clipboard: { writeText: mockWriteText }
    });

    let success = false;
    await shareBank(
      { title: 'Test', text: 'Hello', url: 'https://example.com' },
      () => (success = true)
    );

    expect(mockShare).toHaveBeenCalled();
    expect(mockWriteText).toHaveBeenCalledWith('Hello');
    expect(success).toBe(true);
  });

  it('calls onError when both share and clipboard fail', async () => {
    const mockShare = vi.fn().mockRejectedValue(new Error('Share failed'));
    const mockWriteText = vi.fn().mockRejectedValue(new Error('Clipboard failed'));
    vi.stubGlobal('navigator', {
      share: mockShare,
      clipboard: { writeText: mockWriteText }
    });

    let error: Error | undefined;
    await shareBank(
      { title: 'Test', text: 'Hello', url: 'https://example.com' },
      () => {},
      (e) => (error = e)
    );

    expect(error).toBeDefined();
    expect(error?.message).toBe('No se pudo copiar al portapapeles');
  });
});
