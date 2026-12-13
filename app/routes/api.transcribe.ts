import type { ActionFunctionArgs } from 'react-router';
import { getApiKeysFromCookie, getProviderSettingsFromCookie } from '~/lib/api/cookies';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.transcribe');

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const formData = await request.formData();
    const audioFile = formData.get('audio') as Blob | null;

    if (!audioFile || audioFile.size === 0) {
      return Response.json({ error: 'No audio file provided' }, { status: 400 });
    }

    const cookieHeader = request.headers.get('Cookie');
    const cookieApiKeys = getApiKeysFromCookie(cookieHeader);
    const cookieProviderSettings = getProviderSettingsFromCookie(cookieHeader);

    const headerKeys = request.headers.get('X-Api-Keys');
    const headerSettings = request.headers.get('X-Provider-Settings');

    let headerApiKeys: Record<string, string> = {};
    let headerProviderSettings: Record<string, { baseUrl?: string }> = {};

    if (headerKeys) {
      try {
        headerApiKeys = JSON.parse(headerKeys);
      } catch {
        // ignore
      }
    }

    if (headerSettings) {
      try {
        headerProviderSettings = JSON.parse(headerSettings);
      } catch {
        // ignore
      }
    }

    const apiKeys: Record<string, string> = {
      ...cookieApiKeys,
      ...headerApiKeys,
    };

    const providerSettings = {
      ...cookieProviderSettings,
      ...headerProviderSettings,
    };

    const arrayBuffer = await audioFile.arrayBuffer();
    const base64Audio = Buffer.from(arrayBuffer).toString('base64');
    const mimeType = audioFile.type || 'audio/webm';

    // 1. Try Google Gemini API if Google API key is available
    const googleApiKey = apiKeys.Google || process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY;

    if (googleApiKey) {
      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${googleApiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: 'Please transcribe the speech in this audio recording accurately. Return ONLY the transcribed text in the language spoken. Do not add explanations, conversational comments, or quotes.',
                    },
                    {
                      inlineData: {
                        mimeType,
                        data: base64Audio,
                      },
                    },
                  ],
                },
              ],
            }),
          },
        );

        if (response.ok) {
          const data = (await response.json()) as any;
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

          if (text) {
            return Response.json({ text });
          }
        } else {
          logger.debug(`Google audio transcription returned status ${response.status}`);
        }
      } catch (err) {
        logger.debug('Google audio transcription error:', err);
      }
    }

    // 2. Try Groq Whisper API if Groq key is available
    const groqApiKey = apiKeys.Groq || process.env.GROQ_API_KEY;

    if (groqApiKey) {
      try {
        const groqFormData = new FormData();
        groqFormData.append('file', audioFile, 'audio.webm');
        groqFormData.append('model', 'whisper-large-v3-turbo');

        const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${groqApiKey}`,
          },
          body: groqFormData,
        });

        if (response.ok) {
          const data = (await response.json()) as any;

          if (data?.text) {
            return Response.json({ text: data.text.trim() });
          }
        }
      } catch (err) {
        logger.debug('Groq Whisper audio transcription error:', err);
      }
    }

    // 3. Try OpenAI Whisper API if OpenAI key is available
    const openAIApiKey = apiKeys.OpenAI || process.env.OPENAI_API_KEY;

    if (openAIApiKey) {
      try {
        const openAIFormData = new FormData();
        openAIFormData.append('file', audioFile, 'audio.webm');
        openAIFormData.append('model', 'whisper-1');

        const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${openAIApiKey}`,
          },
          body: openAIFormData,
        });

        if (response.ok) {
          const data = (await response.json()) as any;

          if (data?.text) {
            return Response.json({ text: data.text.trim() });
          }
        }
      } catch (err) {
        logger.debug('OpenAI Whisper audio transcription error:', err);
      }
    }

    // 4. Optional local/custom OpenAI-compatible Whisper server (e.g., faster-whisper-server / speaches)
    const customWhisperUrl =
      process.env.WHISPER_API_URL ||
      (providerSettings.OpenAILike?.baseUrl
        ? `${providerSettings.OpenAILike.baseUrl.replace(/\/+$/, '')}/audio/transcriptions`
        : undefined);

    if (customWhisperUrl) {
      try {
        const customFormData = new FormData();
        customFormData.append('file', audioFile, 'audio.webm');
        customFormData.append('model', process.env.WHISPER_MODEL || 'whisper-1');

        const headers: Record<string, string> = {};

        if (apiKeys.OpenAILike) {
          headers.Authorization = `Bearer ${apiKeys.OpenAILike}`;
        }

        const response = await fetch(customWhisperUrl, {
          method: 'POST',
          headers,
          body: customFormData,
          signal: AbortSignal.timeout(8000),
        });

        if (response.ok) {
          const data = (await response.json()) as any;

          if (data?.text) {
            return Response.json({ text: data.text.trim() });
          }
        }
      } catch (err) {
        logger.debug('Custom Whisper transcription error:', err);
      }
    }

    // Return clean JSON response so clients can seamlessly fall back to in-browser offline Whisper
    return Response.json({ text: '', unavailable: true });
  } catch (error) {
    logger.error('Audio transcription error:', error);
    return Response.json({ error: 'Failed to transcribe audio' }, { status: 500 });
  }
}
