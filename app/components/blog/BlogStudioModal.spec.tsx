// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlogStudioModal } from '~/components/blog/BlogStudioModal';
import { blogAnalyticsStore, resetBlogAnalytics } from '~/lib/blog/blogAnalyticsStore';
import { blogDraftsStore } from '~/lib/blog/blogDraftStore';
import { providersStore } from '~/lib/stores/settings';
import { workbenchStore } from '~/lib/stores/workbench';
import { WORK_DIR } from '~/utils/constants';

describe('BlogStudioModal UI & publishing flows', () => {
  beforeEach(() => {
    localStorage.clear();
    blogDraftsStore.set([]);
    resetBlogAnalytics();
    workbenchStore.files.set({});
    vi.stubGlobal(
      'ResizeObserver',
      class ResizeObserver {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders language selector, cover presets, appends structured FAQ/Key Takeaways, and previews SERP & OG cards', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('Ollama offline'));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="AI Code Editors in 2026" />
      </MemoryRouter>,
    );

    const languageSelect = screen.getByLabelText('Output Language') as unknown as HTMLSelectElement;
    expect(languageSelect.value).toBe('English');
    fireEvent.change(languageSelect, { target: { value: 'Urdu' } });
    expect(languageSelect.value).toBe('Urdu');

    // Verify topic pre-fill & offline fallback section appends
    expect((screen.getByLabelText('Topic or Working Prompt') as HTMLTextAreaElement).value).toBe(
      'AI Code Editors in 2026',
    );

    fireEvent.click(screen.getByRole('button', { name: '+ Key Takeaways' }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Key Takeaways')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '+ FAQ Section' }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Frequently Asked Questions')).toBeTruthy();
    });

    // Switch to SERP & Social Preview tab
    fireEvent.click(screen.getByRole('button', { name: 'SERP & Social Preview' }));
    expect(await screen.findByText('Live Google Search Result Preview')).toBeTruthy();
    expect(screen.getByText('OpenGraph Social Share Preview')).toBeTruthy();
    expect(screen.getByText(/https:\/\/yourblog\.com\/blog\/ai-code-editors-in-2026/)).toBeTruthy();
  });

  it('prompts user with /blog route scaffolding vs new Editorial Blog site when active workspace is non-blog', async () => {
    workbenchStore.files.set({
      [`${WORK_DIR}/src/App.tsx`]: {
        type: 'file',
        isBinary: false,
        content: 'export default function App() { return <h1>CRM Dashboard</h1>; }',
      },
    });

    const saveSpy = vi.spyOn(workbenchStore, 'saveFileContent').mockResolvedValue(true);
    const onClose = vi.fn();

    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={onClose} initialTopic="CRM Scaling Playbook" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Insert into Blog Site' }));

    expect(screen.getByRole('alertdialog', { name: 'Choose how to publish article' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Scaffold /blog Route in Current Project' }));

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(
        `${WORK_DIR}/src/data/blogPosts.ts`,
        expect.stringContaining('crm-scaling-playbook'),
      );
      expect(saveSpy).toHaveBeenCalledWith(`${WORK_DIR}/public/blog.html`, expect.any(String));
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('exposes AI Provider/Model selectors and guides unconfigured users to Models & Providers without calling /api/llmcall', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ isSet: false }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const openModelsListener = vi.fn();
    document.addEventListener('open-models', openModelsListener);

    try {
      render(
        <MemoryRouter>
          <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Edge Caching Guide" />
        </MemoryRouter>,
      );

      const providerSelect = screen.getByLabelText('AI Provider') as unknown as HTMLSelectElement;
      const modelSelect = screen.getByLabelText('Model') as unknown as HTMLSelectElement;

      expect(providerSelect).toBeTruthy();
      expect(modelSelect).toBeTruthy();

      fireEvent.change(providerSelect, { target: { value: 'Anthropic' } });
      expect(providerSelect.value).toBe('Anthropic');

      fireEvent.click(screen.getByRole('button', { name: 'Generate Full Article' }));

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toMatch(/No API key or active local endpoint is configured for Anthropic/i);

      // Should preflight /api/check-env-key and never send a doomed POST /api/llmcall
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]?.[0]).toContain('/api/check-env-key?provider=Anthropic');

      const addKeyBtn = screen.getByRole('button', { name: 'Add API Key in Models & Providers' });
      fireEvent.click(addKeyBtn);
      expect(openModelsListener).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('open-models', openModelsListener);
    }
  });

  it('switches to WordPress & Blogger tab and publishes to WordPress REST API', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 77,
        link: 'https://mysite.com/blog/edge-guide',
        status: 'draft',
        title: 'Edge Caching Guide',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Edge Caching Guide" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'WordPress & Blogger' }));

    expect(await screen.findByRole('button', { name: 'WordPress .xml' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download Blogger .xml' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy Blogger Post HTML' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('WordPress Site URL'), {
      target: { value: 'https://mysite.com' },
    });
    fireEvent.change(screen.getByLabelText('WordPress Username'), {
      target: { value: 'usman' },
    });
    fireEvent.change(screen.getByLabelText('Application Password'), {
      target: { value: 'test-app-pass' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Upload to WordPress' }));

    await waitFor(() => {
      expect(screen.getByText(/Uploaded to WordPress: https:\/\/mysite\.com\/blog\/edge-guide/)).toBeTruthy();
    });

    expect(fetchMock).toHaveBeenCalledWith('/api/blog/publish-wordpress', expect.objectContaining({ method: 'POST' }));
  });

  it('supports uploading a custom cover image and afterwards changing the Cover Image URL freely', async () => {
    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Custom Cover Workflow" />
      </MemoryRouter>,
    );

    const fileInput = screen.getByLabelText('Upload custom cover image') as HTMLInputElement;
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const customFile = new File([pngBytes], 'custom-banner.png', { type: 'image/png' });

    fireEvent.change(fileInput, { target: { files: [customFile] } });

    await waitFor(() => {
      expect(screen.getByText('Custom image uploaded')).toBeTruthy();
    });

    const previewImg = screen.getByAltText('Custom Cover Workflow') as HTMLImageElement;
    expect(previewImg.getAttribute('src')).toMatch(/^data:image\/png;base64,/);

    // After uploading a custom image, user can type/change Cover Image URL to any custom URL
    const coverInput = screen.getByLabelText('Cover Image URL') as HTMLInputElement;
    fireEvent.change(coverInput, { target: { value: 'https://cdn.example.com/my-custom-cover.jpg' } });

    await waitFor(() => {
      expect(coverInput.value).toBe('https://cdn.example.com/my-custom-cover.jpg');
      expect((screen.getByAltText('Custom Cover Workflow') as HTMLImageElement).getAttribute('src')).toBe(
        'https://cdn.example.com/my-custom-cover.jpg',
      );
    });

    // Clearing the URL input should stay empty instead of snapping back to picsum seed
    fireEvent.click(screen.getByRole('button', { name: 'Clear cover image URL' }));
    expect(coverInput.value).toBe('');

    // Verify custom URL is reflected in both Left Rail & OpenGraph Social Share Preview
    fireEvent.change(coverInput, { target: { value: 'https://cdn.example.com/final-cover.webp' } });
    fireEvent.click(screen.getByRole('button', { name: 'SERP & Social Preview' }));

    const previewImgs = screen.getAllByAltText('Custom Cover Workflow') as HTMLImageElement[];
    expect(previewImgs.length).toBeGreaterThanOrEqual(2);
    previewImgs.forEach((img) => {
      expect(img.getAttribute('src')).toBe('https://cdn.example.com/final-cover.webp');
    });
  });

  it('renders step-by-step WordPress & Blogger guide with images and lightbox zoom', async () => {
    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Guide Verification Post" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'WordPress & Blogger' }));

    expect(await screen.findByText('Step-by-Step Publishing Guide (WordPress)')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Create a WordPress Application Password' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Download & Import WordPress .xml File' })).toBeTruthy();

    const wpAppImg = screen.getByAltText(
      'WordPress Profile screen showing Application Passwords creation and generated password box',
    ) as HTMLImageElement;
    expect(wpAppImg.getAttribute('src')).toContain('/assets/blog-guide/wp_step_app_password_');

    // Switch to Blogger Guide and check step titles & detailed Blog ID / OAuth Playground images
    fireEvent.click(screen.getByRole('button', { name: 'Blogger Guide' }));
    expect(screen.getByText('Step-by-Step Publishing Guide (Blogger)')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Download & Import Blogger .xml File' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Paste Blogger Post HTML into HTML View' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Find Your Numeric Blogger Blog ID from the URL' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Get a Google OAuth Access Token (OAuth Playground)' })).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Paste Blog ID & Token, Choose Draft or Live, and Upload' }),
    ).toBeTruthy();

    const oauthPlaygroundImg = screen.getByAltText(
      'Google OAuth 2.0 Playground 3-step visual guide selecting Blogger API v3, exchanging code, and copying ya29.a0 Access token',
    ) as HTMLImageElement;
    expect(oauthPlaygroundImg.getAttribute('src')).toContain('/assets/blog-guide/blogger_detail_oauth_playground_');

    const bloggerXmlImg = screen.getByAltText(
      'Blogger Settings Manage blog section showing Import content dialog selecting an XML file',
    ) as HTMLImageElement;
    expect(bloggerXmlImg.getAttribute('src')).toContain('/assets/blog-guide/blogger_step_xml_import_');

    // Open and close zoom preview
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge Download & Import Blogger .xml File screenshot' }));
    expect(screen.getByRole('dialog', { name: 'Download & Import Blogger .xml File' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close image preview' }));
    expect(screen.queryByRole('dialog', { name: 'Download & Import Blogger .xml File' })).toBeNull();
  });

  it('displays live SEO score checker and keyword density analyzer with interactive tracking', async () => {
    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Cloud Edge Caching" />
      </MemoryRouter>,
    );

    // Metrics bar should show live SEO score button
    const metricsScoreBtn = screen.getByRole('button', { name: /SEO \d+\/100/ });
    fireEvent.click(metricsScoreBtn);

    expect(await screen.findByRole('region', { name: 'SEO score summary' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'SEO audit checklist' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Keyword density analyzer' })).toBeTruthy();

    // Add a paragraph section first so content exists to measure
    fireEvent.click(screen.getByRole('button', { name: 'Edit Article to Improve Score' }));
    fireEvent.click(screen.getByRole('button', { name: 'Write First Paragraph Section' }));

    fireEvent.change(screen.getByLabelText('Section 1 body'), {
      target: {
        value: 'Cloud edge caching reduces latency significantly. Reliable cloud edge caching helps global users.',
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'SEO Score & Density' }));

    const trackInput = screen.getByLabelText('Track new focus keyword');
    fireEvent.change(trackInput, { target: { value: 'edge caching' } });
    fireEvent.click(screen.getByRole('button', { name: 'Track' }));

    await waitFor(() => {
      expect(screen.getByText('3×')).toBeTruthy();
      expect(screen.getByText('Title · Slug')).toBeTruthy();
    });
  });

  it('tracks article views, reading time, and keyword rankings in the Dashboard tab', async () => {
    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="React Edge Analytics" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Dashboard' }));

    expect(await screen.findByRole('region', { name: 'Key performance metrics' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Article performance table' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Keyword rankings tracker' })).toBeTruthy();

    // Log a snapshot with views, reading time, and a keyword ranking
    fireEvent.click(screen.getByRole('button', { name: 'Log Snapshot' }));
    fireEvent.change(screen.getByLabelText('Article Views'), { target: { value: '420' } });
    fireEvent.change(screen.getByLabelText('Average reading minutes'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Average reading seconds'), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText('Optional Keyword Rank Update'), {
      target: { value: 'react edge analytics' },
    });
    fireEvent.change(screen.getByLabelText('SERP Position (#)'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Snapshot' }));

    await waitFor(() => {
      expect(screen.getAllByText('420').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('4m 15s').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('#5').length).toBeGreaterThanOrEqual(1);
    });

    // Update rank inline and verify delta appears
    fireEvent.click(screen.getByRole('button', { name: 'Update rank for react edge analytics' }));
    fireEvent.change(screen.getByLabelText('Edit rank for react edge analytics'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rank for react edge analytics' }));

    await waitFor(() => {
      expect(screen.getAllByText('#2').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('+3')).toBeTruthy();
      expect(Object.keys(blogAnalyticsStore.get()).length).toBeGreaterThan(0);
    });

    // Reset and verify empty onboarding + Load Sample Data works
    fireEvent.click(screen.getByRole('button', { name: 'Reset Data' }));
    expect(screen.getByRole('button', { name: 'Load Sample Tracking Data' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load Sample Tracking Data' }));
    expect(screen.getByRole('button', { name: 'Reset Data' })).toBeTruthy();
  });

  it('persists saved Blogger Blog ID and supports connected Google OAuth blog selection with posting options', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = String(input);

      if (urlStr.includes('/api/blog/blogger-oauth/status')) {
        return {
          ok: true,
          json: async () => ({
            configured: true,
            hasApiKey: true,
            callbackUrl: 'https://ais.example.run.app/auth/blogger/callback',
            connected: true,
            hasRefreshToken: true,
            blogs: [{ id: '88776655', name: 'Saved Blogger Site', url: 'https://savedsite.blogspot.com/' }],
          }),
        } as Response;
      }

      if (urlStr.includes('/api/blog/publish-blogger')) {
        return {
          ok: true,
          json: async () => ({
            id: 'post-999',
            url: 'https://savedsite.blogspot.com/2026/12/scheduled-article.html',
            status: 'SCHEDULED',
            title: 'Blogger Auto Refresh Test',
          }),
        } as Response;
      }

      return { ok: true, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Blogger Auto Refresh Test" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'WordPress & Blogger' }));

    await waitFor(() => {
      expect(screen.getByText(/Google Blogger Connected · Auto-Refresh Active/)).toBeTruthy();
    });

    const blogSelect = screen.getByLabelText('Select & Save Your Blogger Site') as unknown as HTMLSelectElement;
    expect(blogSelect.value).toBe('88776655');
    expect((screen.getByLabelText(/Blogger Blog ID/) as HTMLInputElement).value).toBe('88776655');
    expect(localStorage.getItem('novabuilder_blogger_site_prefs_v1')).toContain('88776655');

    // Switch publish mode to Schedule and fill schedule date + labels
    fireEvent.change(screen.getByLabelText('Blogger publish status'), { target: { value: 'schedule' } });
    fireEvent.change(screen.getByLabelText('Schedule publish date and time'), {
      target: { value: '2026-12-25T10:30' },
    });
    fireEvent.change(screen.getByLabelText('Post Labels / Tags'), {
      target: { value: 'Guides, Blogger, SEO' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Upload to Blogger' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Uploaded to Blogger: https:\/\/savedsite\.blogspot\.com\/2026\/12\/scheduled-article\.html/),
      ).toBeTruthy();
    });

    // After publishing once, draft remembers postId and offers Update on Blogger
    expect(screen.getByRole('button', { name: 'Update on Blogger' })).toBeTruthy();
  });

  it('validates Blogger Blog ID & credentials client-side, supports URL lookup, and never persists secrets in localStorage', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = String(input);

      if (urlStr.includes('/api/blog/blogger-oauth/status')) {
        return {
          ok: true,
          json: async () => ({
            configured: true,
            hasApiKey: false,
            callbackUrl: 'https://ais.example.run.app/auth/blogger/callback',
            connected: false,
            hasRefreshToken: false,
            blogs: [],
          }),
        } as Response;
      }

      if (urlStr.includes('/api/blog/blogger-lookup')) {
        return {
          ok: true,
          json: async () => ({
            id: '11223344',
            name: 'Lookup Engineering Blog',
            url: 'https://lookup-eng.blogspot.com/',
          }),
        } as Response;
      }

      return { ok: true, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Blogger Lookup & Validation" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'WordPress & Blogger' }));

    // Clicking Upload without Blog ID fails client-side validation before POSTing /api/blog/publish-blogger
    fireEvent.click(await screen.findByRole('button', { name: 'Upload to Blogger' }));

    const blogIdAlert = await screen.findByRole('alert');
    expect(blogIdAlert.textContent).toMatch(/Blogger Blog ID/i);
    expect(fetchMock).not.toHaveBeenCalledWith('/api/blog/publish-blogger', expect.anything());

    // Look up blog ID by public Blogger URL
    fireEvent.change(screen.getByLabelText('Find Site by Public Blog URL'), {
      target: { value: 'https://lookup-eng.blogspot.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find Blog ID' }));

    await waitFor(() => {
      expect((screen.getByLabelText(/Blogger Blog ID/) as HTMLInputElement).value).toBe('11223344');
    });

    // Clicking Upload without OAuth connection or manual token fails client-side validation
    fireEvent.click(screen.getByRole('button', { name: 'Upload to Blogger' }));

    const authAlert = await screen.findByRole('alert');
    expect(authAlert.textContent).toMatch(/OAuth Access Token/i);
    expect(fetchMock).not.toHaveBeenCalledWith('/api/blog/publish-blogger', expect.anything());

    // Entering secrets in memory and saving site selection never writes tokens/keys to localStorage
    fireEvent.change(screen.getByLabelText(/Google OAuth Access Token/), {
      target: { value: 'ya29.secret-in-memory-token' },
    });
    fireEvent.change(screen.getByLabelText(/Google Blogger API Key/), {
      target: { value: 'AIzaSySecretKey123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Site Selection' }));

    const storedPrefs = localStorage.getItem('novabuilder_blogger_site_prefs_v1') || '';
    expect(storedPrefs).toContain('11223344');
    expect(storedPrefs).not.toContain('ya29.secret-in-memory-token');
    expect(storedPrefs).not.toContain('AIzaSySecretKey123');
  });

  it('filters AI Provider list to enabled providers and dynamically loads custom provider models with API keys', async () => {
    const initialProviders = providersStore.get();
    const prevCookie = document.cookie;

    try {
      providersStore.set({
        Anthropic: {
          name: 'Anthropic',
          staticModels: [{ name: 'claude-sonnet-4-6', label: 'Claude', provider: 'Anthropic', maxTokenAllowed: 8000 }],
          settings: { enabled: false },
        },
        Groq: {
          name: 'Groq',
          staticModels: [{ name: 'llama-3.3-70b-versatile', label: 'Llama', provider: 'Groq', maxTokenAllowed: 8000 }],
          settings: { enabled: true },
        },
        'free-ai': {
          name: 'free-ai',
          displayName: 'Free AI',
          isCustom: true,
          staticModels: [],
          settings: {
            enabled: true,
            isCustom: true,
            displayName: 'Free AI',
            baseUrl: 'https://api.example.com/v1',
          },
        },
      });
      document.cookie = 'apiKeys=' + encodeURIComponent(JSON.stringify({ 'free-ai': 'sk-custom-test' }));
      document.cookie = 'selectedProvider=Anthropic';
      document.cookie = 'selectedModel=claude-sonnet-4-6';

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const urlStr = String(input);

        if (urlStr.includes('/api/models/free-ai')) {
          return {
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({
              modelList: [
                { name: 'free-gpt-4o', label: 'Free GPT-4o', provider: 'free-ai', maxTokenAllowed: 8192 },
                { name: 'free-deepseek-r1', label: 'Free DeepSeek R1', provider: 'free-ai', maxTokenAllowed: 8192 },
              ],
            }),
          } as Response;
        }

        return {
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ modelList: [] }),
        } as Response;
      });
      vi.stubGlobal('fetch', fetchMock);

      render(
        <MemoryRouter>
          <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Custom Provider Sync Test" />
        </MemoryRouter>,
      );

      const providerSelect = screen.getByLabelText('AI Provider') as unknown as HTMLSelectElement;
      const optionValues = Array.from(providerSelect.options).map((o) => o.value);

      // Disabled Anthropic must not appear; only enabled Groq + Free AI appear
      expect(optionValues).toEqual(['Groq', 'free-ai']);

      fireEvent.change(providerSelect, { target: { value: 'free-ai' } });

      await waitFor(() => {
        const modelSelect = screen.getByLabelText('Model') as unknown as HTMLSelectElement;
        const modelOptions = Array.from(modelSelect.options).map((o) => o.value);
        expect(modelOptions).toContain('free-gpt-4o');
        expect(modelOptions).toContain('free-deepseek-r1');
        expect(modelSelect.value).toBe('free-gpt-4o');
      });

      const customModelCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/models/free-ai')) as
        [RequestInfo | URL, RequestInit?] | undefined;
      expect(customModelCall).toBeTruthy();

      const headers = (customModelCall?.[1]?.headers || {}) as Record<string, string>;
      expect(headers['X-Api-Keys']).toContain('sk-custom-test');
      expect(headers['X-Provider-Settings']).toContain('https://api.example.com/v1');
    } finally {
      providersStore.set(initialProviders);
      document.cookie = prevCookie;
      document.cookie = 'selectedProvider=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
      document.cookie = 'selectedModel=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
      document.cookie = 'apiKeys=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    }
  });

  it('renders the Blog Studio image engine status badge and verifies 127.0.0.1:7865 status on click', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = String(input);

      if (urlStr === '/api/blog/images') {
        return {
          ok: true,
          json: async () => ({
            status: 'ready',
            engineReady: true,
            endpoint: 'http://127.0.0.1:7865',
            checkedPath: '/sdapi/v1/sd-models',
          }),
        } as Response;
      }

      return { ok: true, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Status Badge Test" />
      </MemoryRouter>,
    );

    const statusBadge = screen.getByRole('button', { name: 'Local image engine status' });
    expect(statusBadge.textContent).toContain('Image Engine: Offline Canvas');

    fireEvent.click(statusBadge);

    await waitFor(() => {
      expect(statusBadge.textContent).toContain('Image Engine: Local AI Ready');
      expect(screen.getByText('Local Engine Ready')).toBeTruthy();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/blog/images',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ action: 'status' }),
      }),
    );
  });

  it('opens inline OAuth App Setup when Blogger OAuth is unconfigured and saves credentials without writing secrets to localStorage', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);

      if (urlStr.includes('/api/blog/blogger-oauth/status')) {
        return {
          ok: true,
          json: async () => ({
            configured: false,
            usingCustomCredentials: false,
            hasApiKey: false,
            callbackUrl: 'https://ais.example.run.app/auth/blogger/callback',
            connected: false,
            hasRefreshToken: false,
            blogs: [],
          }),
        } as Response;
      }

      if (urlStr.includes('/api/blog/blogger-oauth/url')) {
        return {
          ok: false,
          status: 400,
          json: async () => ({
            configured: false,
            callbackUrl: 'https://ais.example.run.app/auth/blogger/callback',
            error: 'Google Blogger OAuth credentials are not configured yet. Open "OAuth App Setup" to enter them.',
          }),
        } as Response;
      }

      if (urlStr.includes('/api/blog/blogger-oauth/config') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            configured: true,
            usingCustomCredentials: true,
            hasApiKey: false,
            callbackUrl: 'https://ais.example.run.app/auth/blogger/callback',
          }),
        } as Response;
      }

      return { ok: true, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Blogger OAuth Config Test" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'WordPress & Blogger' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Google Blogger (OAuth)' }));

    // Unconfigured 400 opens the inline Google Cloud OAuth App Setup card with Redirect URI
    const redirectUriInput = (await screen.findByLabelText(/Authorized Redirect URI/)) as HTMLInputElement;
    expect(redirectUriInput.value).toBe('https://ais.example.run.app/auth/blogger/callback');

    fireEvent.change(screen.getByLabelText('Google OAuth Client ID'), {
      target: { value: 'my-client.apps.googleusercontent.com' },
    });
    fireEvent.change(screen.getByLabelText('Google OAuth Client Secret'), {
      target: { value: 'GOCSPX-secret-value' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save OAuth Credentials' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/blog/blogger-oauth/config',
        expect.objectContaining({
          method: 'POST',
          credentials: 'include',
        }),
      );
      expect(screen.getByRole('button', { name: 'Connect Google Blogger' })).toBeTruthy();
    });

    // Ensure secrets were never persisted to localStorage
    const allLocalStorage = JSON.stringify(localStorage);
    expect(allLocalStorage).not.toContain('GOCSPX-secret-value');
    expect(allLocalStorage).not.toContain('my-client.apps.googleusercontent.com');
  });

  it('supports 1-click Save & Connect Google Blogger, shows readiness steps, and refreshes connected blogs', async () => {
    let savedConfig = false;
    let statusCalls = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);

      if (urlStr.includes('/api/blog/blogger-oauth/status')) {
        statusCalls += 1;

        if (statusCalls === 1) {
          return {
            ok: true,
            json: async () => ({
              configured: false,
              usingCustomCredentials: false,
              hasApiKey: false,
              callbackUrl: 'https://ais.example.run.app/auth/blogger/callback',
              connected: false,
              hasRefreshToken: false,
              blogs: [],
            }),
          } as Response;
        }

        return {
          ok: true,
          json: async () => ({
            configured: true,
            usingCustomCredentials: true,
            hasApiKey: false,
            callbackUrl: 'https://ais.example.run.app/auth/blogger/callback',
            connected: true,
            hasRefreshToken: true,
            blogs: [{ id: '11223344', name: 'Nova Engineering Blog', url: 'https://novaeng.blogspot.com/' }],
          }),
        } as Response;
      }

      if (urlStr.includes('/api/blog/blogger-oauth/config') && init?.method === 'POST') {
        savedConfig = true;

        return {
          ok: true,
          json: async () => ({
            ok: true,
            configured: true,
            usingCustomCredentials: true,
            hasApiKey: false,
            callbackUrl: 'https://ais.example.run.app/auth/blogger/callback',
          }),
        } as Response;
      }

      if (urlStr.includes('/api/blog/blogger-oauth/url')) {
        return {
          ok: savedConfig,
          status: savedConfig ? 200 : 400,
          json: async () => ({
            configured: savedConfig,
            callbackUrl: 'https://ais.example.run.app/auth/blogger/callback',
            url: savedConfig ? 'https://accounts.google.com/o/oauth2/v2/auth?client_id=oneclick' : undefined,
          }),
        } as Response;
      }

      return { ok: true, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => ({ closed: true }) as unknown as Window);

    try {
      render(
        <MemoryRouter>
          <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="One-Click Blogger OAuth Test" />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'WordPress & Blogger' }));

      // Readiness checklist appears with 3 guided steps
      expect(await screen.findByLabelText('Blogger publishing readiness')).toBeTruthy();
      expect(screen.getByText('1. OAuth App')).toBeTruthy();
      expect(screen.getByText('2. Google Sign-In')).toBeTruthy();
      expect(screen.getByText('3. Target Blog')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: 'Set up' }));
      fireEvent.change(await screen.findByLabelText('Google OAuth Client ID'), {
        target: { value: 'oneclick-client.apps.googleusercontent.com' },
      });
      fireEvent.change(screen.getByLabelText('Google OAuth Client Secret'), {
        target: { value: 'GOCSPX-oneclick-secret' },
      });

      fireEvent.click(screen.getByRole('button', { name: 'Save & Connect Google Blogger' }));

      await waitFor(() => {
        expect(savedConfig).toBe(true);
        expect(openSpy).toHaveBeenCalledWith(
          'https://accounts.google.com/o/oauth2/v2/auth?client_id=oneclick',
          'novabuilder-blogger-oauth',
          expect.any(String),
        );
      });

      // Simulate OAuth callback popup completion message
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'BLOGGER_OAUTH_SUCCESS' },
          origin: window.location.origin,
        }),
      );

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Refresh Blogs' })).toBeTruthy();
        expect((screen.getByLabelText(/Blogger Blog ID/) as HTMLInputElement).value).toBe('11223344');
      });

      fireEvent.click(screen.getByRole('button', { name: 'Refresh Blogs' }));

      await waitFor(() => {
        expect(statusCalls).toBeGreaterThanOrEqual(3);
      });
    } finally {
      openSpy.mockRestore();
    }
  });

  it('browses built-in professional templates, applies with Undo support, and updates Blogger pre-designed layouts in preview & export', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    render(
      <MemoryRouter>
        <BlogStudioModal open={true} onClose={vi.fn()} initialTopic="Cloudflare Workers Caching" />
      </MemoryRouter>,
    );

    // Empty editor state shows quick Browse Post Templates CTA
    fireEvent.click(screen.getByRole('button', { name: 'Browse Post Templates' }));

    // Templates & Layouts view renders filter buttons, templates, and live Blogger preview iframe
    expect(await screen.findByText('Professional Blog Post Templates')).toBeTruthy();
    expect(screen.getByText('Pre-Designed Blogger Post Layouts')).toBeTruthy();

    // Filter by Reviews and apply Product Review & Verdict template
    fireEvent.click(screen.getByRole('button', { name: 'Reviews' }));
    expect(screen.getByText('Product Review & Verdict', { selector: 'h4' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Use Template' }));

    await waitFor(() => {
      const iframe = screen.getByTitle('Blogger post layout preview') as HTMLIFrameElement;
      expect(iframe.getAttribute('srcdoc') || iframe.srcdoc).toContain('Quick Verdict');
      expect(iframe.getAttribute('srcdoc') || iframe.srcdoc).toContain('Cloudflare Workers Caching');
    });

    // Switch layout directly to Step-by-Step Tutorial via radiogroup
    const tutorialRadio = screen.getByRole('radio', { name: /Step-by-Step Tutorial/i });
    fireEvent.click(tutorialRadio);

    await waitFor(() => {
      const iframe = screen.getByTitle('Blogger post layout preview') as HTMLIFrameElement;
      const doc = iframe.getAttribute('srcdoc') || iframe.srcdoc;
      expect(doc).toContain('data-blogger-layout="tutorial-guide"');
      expect(doc).toContain('[01]');
    });

    // Copy Blogger HTML from Templates & Layouts copies the tutorial-guide layout HTML
    fireEvent.click(screen.getByRole('button', { name: 'Copy Blogger HTML' }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalled();

      const copiedHtml = writeTextMock.mock.calls.at(-1)?.[0] as string;
      expect(copiedHtml).toContain('data-blogger-layout="tutorial-guide"');
    });

    // Jump to WordPress & Blogger tab and verify Blogger Post Layout selector stays synced
    fireEvent.click(screen.getByRole('button', { name: /Export \/ Upload to Blogger/i }));

    const layoutSelect = (await screen.findByLabelText('Blogger post layout')) as HTMLSelectElement;
    expect(layoutSelect.value).toBe('tutorial-guide');

    // Change layout directly in WordPress & Blogger tab and verify copied HTML updates
    fireEvent.change(layoutSelect, { target: { value: 'comparison-brief' } });
    fireEvent.click(screen.getByRole('button', { name: 'Copy Blogger Post HTML' }));

    await waitFor(() => {
      const copiedHtml = writeTextMock.mock.calls.at(-1)?.[0] as string;
      expect(copiedHtml).toContain('data-blogger-layout="comparison-brief"');
    });

    // Verify Article Editor populated template sections & supports Undo
    fireEvent.click(screen.getByRole('button', { name: 'Article Editor' }));

    const titleInput = screen.getByLabelText(/Article Title \(H1\)/i) as HTMLInputElement;
    expect(titleInput.value).toContain('Cloudflare Workers Caching');
    expect(screen.getByDisplayValue('Buyer Questions Answered (FAQ)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    fireEvent.click(screen.getByRole('button', { name: 'WordPress & Blogger' }));
    await waitFor(() => {
      const revertedSelect = screen.getByLabelText('Blogger post layout') as HTMLSelectElement;
      expect(revertedSelect.value).toBe('tutorial-guide');
    });
  });
});
