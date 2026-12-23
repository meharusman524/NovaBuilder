// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BlogImagePickerModal from './BlogImagePickerModal';
import { BLOG_IMAGE_STYLES, DEFAULT_NEGATIVE_PROMPT } from '~/lib/blog/blogImageService';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

describe('BlogImagePickerModal upgrades', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders all 8 visual style cards with swatch previews and avoids auto-generating in local-engine mode', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};

      if (body.action === 'status') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: 'ready', endpoint: 'http://127.0.0.1:7865', checkedPath: '/health' }),
        } as Response;
      }

      throw new Error(`Unexpected generate call on modal open: ${String(input)} ${JSON.stringify(body)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <BlogImagePickerModal
        open={true}
        mode="cover"
        initialQuery="Fast Offline Apps"
        articleSlug="fast-offline-apps"
        engineMode="local-engine"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    for (const style of BLOG_IMAGE_STYLES) {
      expect(screen.getByText(style.label)).toBeTruthy();
    }

    expect(screen.getByText(`${BLOG_IMAGE_STYLES.length} styles`)).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText('Local AI Ready')).toBeTruthy();
    });

    const generateCalls = fetchMock.mock.calls.filter(([, init]) => {
      const parsed = init?.body ? JSON.parse(String(init.body)) : {};

      return parsed.action === 'generate';
    });

    expect(generateCalls).toHaveLength(0);
    expect(screen.getByText('Edit your prompt & style above, then click Generate Image.')).toBeTruthy();
  });

  it('disables style cards, shows elapsed timer and Stop button while generating, and cancels cleanly', async () => {
    vi.useFakeTimers();

    const pendingGenerate = createDeferred<Response>();

    let capturedSignal: AbortSignal | undefined;

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};

      if (body.action === 'status') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: 'ready', endpoint: 'http://127.0.0.1:7865', checkedPath: '/health' }),
        } as Response;
      }

      if (body.action === 'generate') {
        capturedSignal = init?.signal ?? undefined;
        capturedSignal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          pendingGenerate.reject(err);
        });

        return pendingGenerate.promise;
      }

      return { ok: false, status: 404, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <BlogImagePickerModal
        open={true}
        mode="cover"
        initialQuery="Local SD Test"
        articleSlug="local-sd-test"
        engineMode="local-engine"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    const generateButton = screen.getByRole('button', { name: /Generate Image/i });
    fireEvent.click(generateButton);

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText('Running Local AI Image Engine (CPU)')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Stop$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Stop Generation/i })).toBeTruthy();

    const cinematicCard = screen.getByRole('button', { name: /Cinematic/i });
    expect((cinematicCard as HTMLButtonElement).disabled).toBe(true);

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getByText('Elapsed: 0:03')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Stop Generation/i }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(capturedSignal?.aborted).toBe(true);
    expect(screen.queryByText('Local AI Failed')).toBeNull();
    expect((screen.getByRole('button', { name: /Cinematic/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('toggles Advanced Options and keeps clickable Recent variations history across Canvas variations', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ status: 'standard', endpoint: 'http://127.0.0.1:7865', checkedPath: null }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <BlogImagePickerModal
        open={true}
        mode="cover"
        initialQuery="Variation History Test"
        articleSlug="variation-history-test"
        engineMode="canvas"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    // Open Advanced Options
    fireEvent.click(screen.getByRole('button', { name: /Advanced Options/i }));
    expect(screen.getByText('Aspect Ratio')).toBeTruthy();
    expect(screen.getByText('Quality / Speed')).toBeTruthy();
    expect(screen.getByText('Seed Control')).toBeTruthy();

    const negativeInput = screen.getByLabelText(/Negative Prompt/i) as HTMLInputElement;
    expect(negativeInput.value).toBe(DEFAULT_NEGATIVE_PROMPT);

    fireEvent.change(negativeInput, { target: { value: 'watermark, logo' } });
    fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
    expect(negativeInput.value).toBe(DEFAULT_NEGATIVE_PROMPT);

    // Lock seed toggle
    const lockBtn = screen.getByRole('button', { name: /^Lock$/i });
    fireEvent.click(lockBtn);
    expect(screen.getByRole('button', { name: /^Locked$/i })).toBeTruthy();

    // Generate another style to build history
    fireEvent.click(screen.getByRole('button', { name: /Neon Tech/i }));
    fireEvent.click(screen.getByRole('button', { name: /New Variation/i }));

    await waitFor(() => {
      expect(screen.getByText(/Recent variations \(/i)).toBeTruthy();
    });

    const thumbnails = screen.getAllByRole('button', { name: /Variation \d+/i });
    expect(thumbnails.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(thumbnails[0]);
  });

  it('supports offline Enhance Prompt + Undo, Zoom Lightbox, Download button, and Adjust & Title Overlay', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ status: 'standard', endpoint: 'http://127.0.0.1:7865', checkedPath: null }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <BlogImagePickerModal
        open={true}
        mode="cover"
        initialQuery="coffee desk"
        articleSlug="coffee-desk"
        engineMode="canvas"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    const promptBox = screen.getByLabelText(/1\. Headline or visual description/i) as HTMLTextAreaElement;
    expect(promptBox.value).toBe('coffee desk');

    fireEvent.click(screen.getByRole('button', { name: /Enhance Prompt/i }));
    expect(promptBox.value.length).toBeGreaterThan('coffee desk'.length);
    expect(promptBox.value).toContain('coffee desk');

    fireEvent.click(screen.getByRole('button', { name: /Undo Enhance/i }));
    expect(promptBox.value).toBe('coffee desk');

    // Download button present
    expect(screen.getByRole('button', { name: /Download image as JPG/i })).toBeTruthy();

    // Zoom Lightbox opens & closes
    fireEvent.click(screen.getByRole('button', { name: /Zoom preview/i }));
    expect(screen.getByRole('dialog', { name: /Zoomed image preview/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Close zoom preview/i }));
    expect(screen.queryByRole('dialog', { name: /Zoomed image preview/i })).toBeNull();

    // Adjust & Title Overlay panel
    fireEvent.click(screen.getByRole('button', { name: /Adjust & Title Overlay/i }));

    const overlayCheckbox = screen.getByLabelText(/Bake headline title overlay/i) as HTMLInputElement;
    expect(overlayCheckbox.checked).toBe(false);
    fireEvent.click(overlayCheckbox);
    expect(overlayCheckbox.checked).toBe(true);
    expect(screen.getByRole('button', { name: /Reset Adjustments/i })).toBeTruthy();
  });
});
