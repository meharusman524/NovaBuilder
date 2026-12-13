import * as RadixDialog from '@radix-ui/react-dialog';
import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import {
  getPreferredMediaMimeType,
  preloadLocalWhisper,
  transcribeAudioRecording,
} from '~/lib/services/voiceTranscription.client';
import { classNames } from '~/utils/classNames';

interface LiveVoiceModalProps {
  open: boolean;
  onClose: () => void;
  onTranscriptComplete: (transcript: string) => void;
}

export function LiveVoiceModal({ open, onClose, onTranscriptComplete }: LiveVoiceModalProps) {
  const [transcript, setTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeStatus, setTranscribeStatus] = useState('Transcribing...');
  const [usingLocalMicFallback, setUsingLocalMicFallback] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [isEmbeddedFrame, setIsEmbeddedFrame] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [waveAmplitudes, setWaveAmplitudes] = useState<number[]>([15, 20, 15, 25, 18, 22, 15, 20, 24, 18, 15, 20]);

  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<any>(null);
  const timerRef = useRef<any>(null);
  const finalTranscriptRef = useRef<string>('');
  const speechDisabledRef = useRef<boolean>(false);
  const audioFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      setIsEmbeddedFrame(typeof window !== 'undefined' && window.self !== window.top);
    } catch {
      setIsEmbeddedFrame(true);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    if (!open) {
      cleanupAudio();
      setTranscript('');
      setSeconds(0);
      setIsListening(false);
      setIsTranscribing(false);
      setUsingLocalMicFallback(false);
      setPermissionError(null);
    } else {
      finalTranscriptRef.current = '';
      audioChunksRef.current = [];
      speechDisabledRef.current = false;
      setTranscript('');
      setSeconds(0);
      setUsingLocalMicFallback(false);
      setPermissionError(null);

      const startSpeechRecognition = (hasAudioStream: boolean) => {
        const SpeechRecognitionClass = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;

        if (!SpeechRecognitionClass || !isOnline) {
          if (hasAudioStream) {
            setUsingLocalMicFallback(true);
            preloadLocalWhisper();
          }

          return false;
        }

        try {
          const recognition = new SpeechRecognitionClass();
          recognition.continuous = true;
          recognition.interimResults = true;
          recognition.lang = navigator.language || 'en-US';

          recognition.onresult = (event: any) => {
            let interim = '';

            for (let i = event.resultIndex; i < event.results.length; i++) {
              const item = event.results[i];
              const text = item[0]?.transcript || '';

              if (item.isFinal) {
                finalTranscriptRef.current += (finalTranscriptRef.current ? ' ' : '') + text.trim();
              } else {
                interim += ' ' + text;
              }
            }

            const combined = (finalTranscriptRef.current + interim).trim();

            if (combined) {
              setTranscript(combined);
            }
          };

          recognition.onerror = (event: any) => {
            if (
              event.error === 'network' ||
              event.error === 'service-not-allowed' ||
              event.error === 'language-not-supported'
            ) {
              speechDisabledRef.current = true;

              if (hasAudioStream) {
                setUsingLocalMicFallback(true);
                preloadLocalWhisper();
              } else {
                setIsListening(false);
                setPermissionError(
                  'Live speech service is unavailable offline or blocked here. Enable microphone access or upload an audio clip below.',
                );
              }
            } else if (event.error === 'not-allowed' || event.error === 'audio-capture') {
              speechDisabledRef.current = true;

              if (!hasAudioStream) {
                setIsListening(false);
                setPermissionError(getMicrophoneErrorMessage(event.error, isEmbeddedFrame));
              }
            }
          };

          recognition.onend = () => {
            if (isMounted && !speechDisabledRef.current && (streamRef.current?.active || !hasAudioStream)) {
              try {
                recognition.start();
              } catch {
                // ignore restart failures
              }
            }
          };

          recognition.start();
          recognitionRef.current = recognition;

          return true;
        } catch {
          if (hasAudioStream) {
            setUsingLocalMicFallback(true);
            preloadLocalWhisper();
          }

          return false;
        }
      };

      async function initAudioAndRecognition() {
        if (retryNonce > 0) {
          await new Promise((r) => setTimeout(r, 60));
        }

        if (!isMounted) {
          return;
        }

        let stream: MediaStream | null = null;
        let mediaError: unknown = null;

        if (navigator.mediaDevices?.getUserMedia) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            });
          } catch (firstErr) {
            const errName = firstErr instanceof DOMException ? firstErr.name : '';

            // Retry with bare { audio: true } for virtual/Bluetooth/strict audio drivers
            if (
              errName === 'OverconstrainedError' ||
              errName === 'NotReadableError' ||
              errName === 'NotFoundError' ||
              errName === 'TypeError'
            ) {
              try {
                stream = await navigator.mediaDevices.getUserMedia({ audio: true });
              } catch (fallbackErr) {
                mediaError = fallbackErr;
              }
            } else {
              mediaError = firstErr;
            }
          }
        } else {
          mediaError = new Error('Microphone audio input is not supported in this environment.');
        }

        if (!isMounted) {
          stream?.getTracks().forEach((t) => t.stop());
          return;
        }

        if (!stream) {
          // Try SpeechRecognition-only mode if browser Web Speech API works without getUserMedia
          const speechStarted = startSpeechRecognition(false);

          if (speechStarted) {
            setIsListening(true);
            timerRef.current = setInterval(() => {
              setSeconds((s) => s + 1);
            }, 1000);

            return;
          }

          console.warn('Microphone permission request:', mediaError);
          setPermissionError(getMicrophoneErrorMessage(mediaError, isEmbeddedFrame));
          setIsListening(false);

          return;
        }

        streamRef.current = stream;
        setIsListening(true);

        // Start timer
        timerRef.current = setInterval(() => {
          setSeconds((s) => s + 1);
        }, 1000);

        // Set up real-time Web Audio Analyser for live wave loop visualizer
        try {
          const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;

          if (AudioContextClass) {
            const audioCtx = new AudioContextClass();
            audioContextRef.current = audioCtx;

            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 64;
            analyser.smoothingTimeConstant = 0.8;
            analyserRef.current = analyser;

            const source = audioCtx.createMediaStreamSource(stream);
            source.connect(analyser);

            const dataArray = new Uint8Array(analyser.frequencyBinCount);

            const updateWaves = () => {
              if (!analyserRef.current || !isMounted) {
                return;
              }

              analyserRef.current.getByteFrequencyData(dataArray);

              // Extract 12 frequency sample bands for wave heights
              const bands: number[] = [];
              const step = Math.max(1, Math.floor(dataArray.length / 12));

              for (let i = 0; i < 12; i++) {
                const val = dataArray[i * step] || 0;
                const height = Math.min(100, Math.max(15, Math.round((val / 255) * 100)));
                bands.push(height);
              }

              setWaveAmplitudes(bands);
              animFrameRef.current = requestAnimationFrame(updateWaves);
            };

            animFrameRef.current = requestAnimationFrame(updateWaves);
          }
        } catch (audioErr) {
          console.warn('Audio visualization unavailable:', audioErr);
        }

        // Set up MediaRecorder so we always have local audio capture (works offline & when Web Speech fails)
        if (typeof MediaRecorder !== 'undefined') {
          try {
            const preferredMime = getPreferredMediaMimeType();
            const recorder = new MediaRecorder(stream, preferredMime ? { mimeType: preferredMime } : undefined);

            recorder.ondataavailable = (e) => {
              if (e.data.size > 0) {
                audioChunksRef.current.push(e.data);
              }
            };

            recorder.start(250);
            mediaRecorderRef.current = recorder;
          } catch (recErr) {
            console.warn('MediaRecorder init error:', recErr);
          }
        }

        // Set up SpeechRecognition (Web Speech API) if online and supported
        startSpeechRecognition(true);
      }

      void initAudioAndRecognition();
    }

    return () => {
      isMounted = false;
      cleanupAudio();
    };
  }, [open, retryNonce, isEmbeddedFrame]);

  function cleanupAudio() {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (recognitionRef.current) {
      try {
        speechDisabledRef.current = true;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }

      recognitionRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      try {
        void audioContextRef.current.close();
      } catch {
        // ignore
      }

      audioContextRef.current = null;
    }
  }

  const handleStopAndInsert = async () => {
    // 1. If we already have live text from speech recognition, insert it immediately!
    const availableText = transcript.trim();

    if (availableText) {
      cleanupAudio();
      onTranscriptComplete(availableText);
      onClose();

      return;
    }

    // 2. Otherwise transcribe the locally recorded microphone audio (server or offline browser Whisper)
    setIsTranscribing(true);
    setTranscribeStatus('Transcribing voice...');

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }

    // Give a brief moment for last audio chunks to flush
    await new Promise((r) => setTimeout(r, 250));

    const mime = mediaRecorderRef.current?.mimeType || getPreferredMediaMimeType() || 'audio/webm';
    const chunks = [...audioChunksRef.current];
    cleanupAudio();

    if (chunks.length > 0) {
      const audioBlob = new Blob(chunks, { type: mime });

      const result = await transcribeAudioRecording(audioBlob, {
        onStatus: (msg) => setTranscribeStatus(msg),
      });

      if (result.text.trim()) {
        setIsTranscribing(false);
        onTranscriptComplete(result.text.trim());
        onClose();

        return;
      }

      if (result.error) {
        toast.info(result.error);
      }
    } else if (seconds > 0) {
      toast.info('No audio detected from microphone. Please check your input device.');
    }

    setIsTranscribing(false);
    onClose();
  };

  const handleAudioFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) {
      return;
    }

    setIsTranscribing(true);
    setTranscribeStatus('Transcribing uploaded audio...');

    try {
      const result = await transcribeAudioRecording(file, {
        onStatus: (msg) => setTranscribeStatus(msg),
      });

      if (result.text.trim()) {
        setIsTranscribing(false);
        onTranscriptComplete(result.text.trim());
        onClose();

        return;
      }

      toast.info(result.error || 'Could not detect speech in that audio file.');
    } catch {
      toast.error('Failed to transcribe uploaded audio file.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remSecs = secs % 60;

    return `${mins}:${remSecs < 10 ? '0' : ''}${remSecs}`;
  };

  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
          <RadixDialog.Overlay className="absolute inset-0 bg-black/80 backdrop-blur-md" />
          <RadixDialog.Content
            aria-describedby={undefined}
            className="relative w-full max-w-lg rounded-3xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-8 text-bolt-elements-textPrimary shadow-2xl outline-none flex flex-col items-center text-center"
          >
            <input
              ref={audioFileInputRef}
              type="file"
              accept="audio/*"
              onChange={(e) => void handleAudioFileUpload(e)}
              className="hidden"
            />

            {/* Header Icon & Title */}
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-500 to-indigo-600 text-white shadow-md mb-4">
              <svg
                viewBox="0 0 24 24"
                className="h-6 w-6 fill-none stroke-current"
                strokeWidth="2.2"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 3l2.4 5.6L20 11l-5.6 2.4L12 19l-2.4-5.6L4 11l5.6-2.4L12 3z"
                />
              </svg>
            </div>

            <RadixDialog.Title className="text-xl font-bold tracking-tight mb-1">
              Listening to your voice...
            </RadixDialog.Title>
            <p className="text-xs text-bolt-elements-textSecondary mb-6">
              {usingLocalMicFallback
                ? 'Recording directly from your microphone for offline/local transcription. Tap Done when finished.'
                : 'Speak into your microphone in any language. Tap Done when finished.'}
            </p>

            {/* Error Message if permission blocked */}
            {permissionError && (
              <div className="w-full p-3 mb-6 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-400 text-left space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <span className="i-ph:warning-circle text-base shrink-0 mt-0.5 text-red-400" />
                    <span>{permissionError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      cleanupAudio();
                      setPermissionError(null);
                      setIsListening(false);
                      setRetryNonce((n) => n + 1);
                    }}
                    className="px-2.5 py-1 rounded bg-red-500 text-white font-medium hover:bg-red-600 shrink-0 text-xs transition-colors"
                  >
                    Retry
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {isEmbeddedFrame && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/40 bg-purple-500/15 px-2.5 py-1 text-[11px] font-medium text-purple-200 hover:bg-purple-500/25 transition-colors"
                    >
                      <span className="i-ph:arrow-square-out text-sm" />
                      <span>Open in New Tab</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => audioFileInputRef.current?.click()}
                    disabled={isTranscribing}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-bolt-elements-textPrimary hover:bg-white/10 transition-colors disabled:opacity-50"
                  >
                    <span className="i-ph:upload-simple text-sm" />
                    <span>Upload Audio Clip</span>
                  </button>
                </div>
              </div>
            )}

            {/* Live Reactive Waveform Visualizer */}
            <div className="flex items-center justify-center gap-2 h-24 mb-6 w-full px-4">
              {waveAmplitudes.map((amp, idx) => (
                <div
                  key={idx}
                  className={classNames(
                    'w-2 rounded-full transition-all duration-75',
                    isListening
                      ? 'bg-gradient-to-t from-purple-600 via-indigo-500 to-cyan-400 shadow-[0_0_12px_rgba(139,92,246,0.6)]'
                      : 'bg-bolt-elements-borderColor',
                  )}
                  style={{
                    height: `${amp}%`,
                  }}
                />
              ))}
            </div>

            {/* Timer and Recording Status */}
            <div className="flex items-center gap-2 text-xs font-mono text-bolt-elements-textSecondary mb-4">
              <span
                className={classNames(
                  'inline-block h-2 w-2 rounded-full',
                  isListening
                    ? 'bg-red-500 animate-pulse'
                    : permissionError
                      ? 'bg-amber-500'
                      : 'bg-bolt-elements-textTertiary animate-pulse',
                )}
              />
              <span>{formatTime(seconds)}</span>
              <span className="text-bolt-elements-textTertiary">•</span>
              <span className="text-bolt-elements-textTertiary">
                {isListening
                  ? usingLocalMicFallback
                    ? 'Local Mic Recording Active'
                    : 'Microphone Active'
                  : permissionError
                    ? 'Microphone Unavailable'
                    : 'Connecting...'}
              </span>
            </div>

            {/* Live Transcription Box */}
            <div className="w-full min-h-[110px] max-h-[180px] overflow-y-auto modern-scrollbar rounded-2xl bg-bolt-elements-background-depth-2 p-4 mb-6 text-sm text-left border border-bolt-elements-borderColor shadow-inner">
              {transcript ? (
                <span className="text-bolt-elements-textPrimary leading-relaxed">{transcript}</span>
              ) : (
                <span className="text-bolt-elements-textTertiary italic flex items-center gap-2">
                  <span className={classNames('i-ph:microphone text-base', isListening && 'animate-bounce')} />
                  {permissionError
                    ? 'Microphone is unavailable here — click Retry, open in a new tab, or upload an audio clip.'
                    : usingLocalMicFallback
                      ? 'Recording your voice... text will be transcribed automatically when you tap Done'
                      : 'Listening... speak now and words will appear here'}
                </span>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3 w-full">
              <button
                type="button"
                onClick={onClose}
                disabled={isTranscribing}
                className="flex-1 rounded-xl py-3 px-4 text-sm font-medium border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 text-bolt-elements-textSecondary hover:bg-bolt-elements-item-backgroundActive transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleStopAndInsert}
                disabled={isTranscribing || (!!permissionError && !transcript.trim())}
                className="flex-1 rounded-xl py-3 px-4 text-sm font-semibold bg-gradient-to-r from-purple-500 to-indigo-600 text-white hover:from-purple-600 hover:to-indigo-700 transition-all shadow-lg shadow-purple-500/25 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isTranscribing ? (
                  <>
                    <span className="i-svg-spinners:90-ring-with-bg text-base" />
                    <span>{transcribeStatus}</span>
                  </>
                ) : (
                  <>
                    <span className="i-ph:check-bold text-base" />
                    <span>Done & Insert Text</span>
                  </>
                )}
              </button>
            </div>
          </RadixDialog.Content>
        </div>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

function getMicrophoneErrorMessage(error: unknown, isEmbeddedFrame: boolean): string {
  const errName =
    typeof error === 'string'
      ? error
      : error instanceof DOMException
        ? error.name
        : error && typeof error === 'object' && 'name' in error
          ? String((error as { name?: unknown }).name)
          : '';

  if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError' || errName === 'audio-capture') {
    return 'No microphone was detected. Connect or enable a microphone and click Retry, or upload an audio clip below.';
  }

  if (errName === 'NotReadableError' || errName === 'TrackStartError') {
    return 'Your microphone is currently in use by another app or tab. Close other recordings and click Retry.';
  }

  if (
    isEmbeddedFrame &&
    (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'not-allowed')
  ) {
    return 'Microphone access is blocked in this embedded preview frame or browser permissions. Open NovaBuilder in a new tab to use your mic, or upload an audio clip below.';
  }

  return 'Microphone access is required. Please click "Allow" when prompted, or enable microphone access in your system/browser settings.';
}
