// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UserHomeApp from './UserHomeApp';

vi.mock('~/lib/services/voiceTranscription.client', () => ({
  getPreferredMediaMimeType: () => 'audio/webm',
  preloadLocalWhisper: vi.fn(),
  transcribeAudioRecording: vi.fn(async () => ({
    text: 'build me a calculator app',
    source: 'local-whisper',
  })),
}));

describe('UserHomeApp voice dictation fallback', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('seamlessly falls back to local mic recording when Web Speech throws a network error and transcribes into the prompt', async () => {
    const trackStop = vi.fn();

    class FakeMediaRecorder {
      state: 'inactive' | 'recording' = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: ((e: Event) => void) | null = null;

      start() {
        this.state = 'recording';
        this.ondataavailable?.({ data: new Blob(['fake-audio'], { type: 'audio/webm' }) });
      }

      stop() {
        this.state = 'inactive';
        this.onstop?.(new Event('stop'));
      }
    }

    class NetworkFailingSpeechRecognition {
      continuous = false;
      interimResults = false;
      lang = 'en-US';
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;

      start() {
        setTimeout(() => {
          this.onerror?.({ error: 'network' });
          this.onend?.();
        }, 0);
      }

      stop() {
        this.onend?.();
      }
    }

    const getUserMediaMock = vi.fn(async () => ({
      active: true,
      getTracks: () => [{ stop: trackStop }],
    }));

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: getUserMediaMock,
      },
    });

    vi.stubGlobal('MediaRecorder', Object.assign(FakeMediaRecorder, { isTypeSupported: () => true }));
    vi.stubGlobal('SpeechRecognition', NetworkFailingSpeechRecognition);

    render(
      <MemoryRouter>
        <UserHomeApp />
      </MemoryRouter>,
    );

    const startMicButton = screen.getByTitle('Start voice dictation (works online & offline)');
    fireEvent.click(startMicButton);

    // Wait for LiveVoiceModal to open and acquire microphone ONCE (no duplicate lock conflict)
    await waitFor(() => {
      expect(screen.getByText('Listening to your voice...')).toBeTruthy();
      expect(screen.getByText('Local Mic Recording Active')).toBeTruthy();
    });

    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Voice input error: network/i)).toBeNull();

    // Clicking Done & Insert Text transcribes the local mic recording and inserts it into the prompt
    fireEvent.click(screen.getByRole('button', { name: /Done & Insert Text/i }));

    await waitFor(() => {
      const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
      expect(textarea.value).toBe('build me a calculator app');
    });

    expect(trackStop).toHaveBeenCalled();
  });

  it('shows clean unavailable status and Retry/Upload fallback when microphone permission is denied', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          throw new DOMException('Permission denied', 'NotAllowedError');
        }),
      },
    });

    render(
      <MemoryRouter>
        <UserHomeApp />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTitle('Start voice dictation (works online & offline)'));

    await waitFor(() => {
      expect(screen.getByText('Microphone Unavailable')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
      expect(screen.getByRole('button', { name: /Upload Audio Clip/i })).toBeTruthy();
    });

    expect(screen.queryByText('Connecting...')).toBeNull();
  });
});
