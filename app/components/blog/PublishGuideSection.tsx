import {
  BookOpenCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Maximize2,
  X,
} from 'lucide-react';
import { useState } from 'react';

export type GuidePlatform = 'wordpress' | 'blogger';

interface GuideStep {
  number: string;
  method: string;
  title: string;
  summary: string;
  bullets: string[];
  tip: string;
  imageSrc: string;
  imageAlt: string;
  imageGuideNote: string;
  copyItems?: Array<{ label: string; value: string }>;
  actionLink?: { label: string; href: string };
}

const WORDPRESS_STEPS: GuideStep[] = [
  {
    number: '01',
    method: 'Method A · Direct Upload',
    title: 'Create a WordPress Application Password',
    summary:
      'Generate a one-time Application Password in WordPress so NovaBuilder can push drafts or live posts without using your main login password.',
    bullets: [
      'Open your WordPress Admin Dashboard (yoursite.com/wp-admin) and go to Users → Profile.',
      'Scroll down to the Application Passwords section.',
      'Enter "NovaBuilder" in New Application Password Name and click Add New Application Password.',
      'Copy the generated 24-character password right away (spaces are automatically handled).',
    ],
    tip: 'Make sure Settings → Permalinks in WordPress is set to "Post name" instead of "Plain" so the REST API endpoint is active.',
    imageSrc: '/assets/blog-guide/wp_step_app_password_1797151905770.jpg',
    imageAlt: 'WordPress Profile screen showing Application Passwords creation and generated password box',
    imageGuideNote:
      'Look at Users → Profile in the left menu, type "NovaBuilder" in the input box, click the blue button, and copy the password box on the right.',
    copyItems: [{ label: 'WP Profile Path', value: '/wp-admin/profile.php#application-passwords' }],
  },
  {
    number: '02',
    method: 'Method A · Direct Upload',
    title: 'Enter Site Details & Upload Your Post',
    summary:
      'Fill in the WordPress form above, pick Draft or Live status, and send your formatted article with headings and cover image.',
    bullets: [
      'Enter your WordPress Site URL including https:// (for example https://myblog.com).',
      'Type your WordPress Username and paste the Application Password you copied in Step 01.',
      'Choose "Save as WordPress Draft" to review inside WordPress first, or "Publish Live on WordPress".',
      'Click Upload to WordPress. A confirmation link to your new WordPress post appears as soon as it finishes.',
    ],
    tip: 'Your credentials stay in memory for this upload only and are never saved to browser storage or cookies.',
    imageSrc: '/assets/blog-guide/wp_step_live_publish_1797151906604.jpg',
    imageAlt: 'Published WordPress blog post preview showing cover banner, title, subheadings, and live confirmation',
    imageGuideNote:
      'Shows how your cover image, H1 title, H2 subheadings, and bullet points appear cleanly once uploaded to WordPress.',
  },
  {
    number: '03',
    method: 'Method B · No Password Needed',
    title: 'Download & Import WordPress .xml File',
    summary:
      'Prefer manual upload or using a host that blocks REST logins? Export a standard WordPress WXR (.xml) file and import it in seconds.',
    bullets: [
      'Click WordPress .xml at the top-right of the Publish to WordPress panel to download your article file.',
      'In WordPress Admin, open Tools → Import, find WordPress, and click Run Importer (install it first if prompted).',
      'Click Choose File, select the downloaded -wordpress.xml file, and click Upload file and import.',
      'Assign an author on the next screen and open Posts → All Posts to review your imported draft.',
    ],
    tip: 'The .xml file automatically includes your article category, SEO focus tags, excerpt, and body HTML.',
    imageSrc: '/assets/blog-guide/wp_step_xml_import_1797151906391.jpg',
    imageAlt: 'WordPress Tools Import screen selecting an XML file and clicking Upload file and import',
    imageGuideNote:
      'Go to Tools → Import in the left sidebar, click Choose File under the WordPress card, select your .xml file, and click Upload file and import.',
  },
];

const BLOGGER_STEPS: GuideStep[] = [
  {
    number: '00',
    method: 'Recommended · Connect Once (Auto-Refresh Token)',
    title: 'Connect Google Cloud Credentials So You Never Re-Enter Tokens',
    summary:
      'Set up an OAuth 2.0 Client ID & Secret once in Google Cloud Console so NovaBuilder saves your Blogger connection, refreshes expired tokens automatically, and lists all your blogs.',
    bullets: [
      'Open Google Cloud Console → APIs & Services → Library, search "Blogger API v3", and click Enable.',
      'Open Credentials (https://console.cloud.google.com/apis/credentials), click Create Credentials → OAuth client ID → Web application.',
      'Under Authorized redirect URIs, paste your app callback URL ending in /auth/blogger/callback (copy it directly from the Upload to Blogger card above).',
      'Copy the Client ID and Client Secret into "OAuth App Setup" inside the Upload to Blogger panel above (or set GOOGLE_BLOGGER_CLIENT_ID and GOOGLE_BLOGGER_CLIENT_SECRET in .env). Optionally add an API Key as GOOGLE_BLOGGER_API_KEY for URL lookup.',
      'Click Connect Google Blogger once—NovaBuilder stores a refresh token securely on the server, auto-saves your Blog ID, and lets you publish, schedule, or update posts anytime.',
    ],
    tip: 'If you prefer zero setup, use Method A (.xml Import) or Method B (Copy HTML) below—or paste a manual 1-hour token from Step 04.',
    imageSrc: '/assets/blog-guide/blogger_detail_oauth_playground_1797152488368.jpg',
    imageAlt: 'Google OAuth 2.0 flow for connecting Blogger API v3 and refreshing tokens automatically',
    imageGuideNote:
      'Once your Google Cloud Client ID & Secret are saved in OAuth App Setup (or .env), clicking Connect Google Blogger handles authorization and token refresh automatically.',
    copyItems: [
      { label: 'Google Cloud Credentials', value: 'https://console.cloud.google.com/apis/credentials' },
      { label: 'Blogger API Scope', value: 'https://www.googleapis.com/auth/blogger' },
    ],
  },
  {
    number: '01',
    method: 'Method A · Easiest (No Token Needed)',
    title: 'Download & Import Blogger .xml File',
    summary:
      'Fastest method for Blogger: export a Blogger Atom (.xml) file and import it in Blogger Settings—no Blog ID or OAuth token required.',
    bullets: [
      'Click Download Blogger .xml in the Upload to Blogger panel above.',
      'Open blogger.com, sign in with your Gmail, choose your blog on the top-left, and click Settings.',
      'Scroll down to Manage blog and click Import content.',
      'Check "I am not a robot", pick your downloaded -blogger.xml file, and click Import.',
    ],
    tip: 'Turn off "Publish all imported posts automatically" inside Blogger if you want the post saved as a Draft first.',
    imageSrc: '/assets/blog-guide/blogger_step_xml_import_1797151906539.jpg',
    imageAlt: 'Blogger Settings Manage blog section showing Import content dialog selecting an XML file',
    imageGuideNote:
      'Inside Settings → Manage blog, click IMPORT CONTENT, click Choose file in the popup, complete the captcha, and click IMPORT.',
  },
  {
    number: '02',
    method: 'Method B · Fast 1-Click HTML Paste',
    title: 'Paste Blogger Post HTML into HTML View',
    summary:
      'Want to post a single article without touching Settings? Copy clean Blogger-ready HTML and paste it straight into a new Blogger post.',
    bullets: [
      'Click Copy Blogger Post HTML in the Upload to Blogger panel.',
      'In Blogger Dashboard click + New Post to open the post editor.',
      'Click the top-left editor icon and switch from Compose view to HTML view (<>).',
      'Paste the copied HTML, switch back to Compose view to preview your cover image and headings, then click Publish.',
    ],
    tip: 'If you uploaded a local image file in the left rail, switch Cover Image URL to a public https:// image link before copying—or insert the image directly in Blogger.',
    imageSrc: '/assets/blog-guide/blogger_step_html_paste_1797151907914.jpg',
    imageAlt: 'Blogger Post Editor switched to HTML view with pasted blog post code and formatted preview',
    imageGuideNote:
      'Switch the top-left toolbar button to HTML (<>), paste your copied code on the left, and switch back to preview the formatted post.',
  },
  {
    number: '03',
    method: 'Method C · Direct API Upload (1 of 3)',
    title: 'Find Your Numeric Blogger Blog ID from the URL',
    summary:
      'To use the Direct Upload form directly from NovaBuilder, first grab your 19-digit Blog ID from your Blogger dashboard web address.',
    bullets: [
      'Open https://www.blogger.com in your browser and select the blog you want to publish to.',
      'Click Posts (or Settings) in the left menu so the dashboard URL loads in the browser address bar.',
      'Look at the address bar URL: https://www.blogger.com/blog/posts/2399953281029481 (or ?blogID=2399953281029481).',
      'Copy ONLY those numeric digits (do not copy https:// or slashes) — that number is your Blogger Blog ID.',
    ],
    tip: 'Your Blog ID never changes for that blog, so you can save it in your notes for future uploads.',
    imageSrc: '/assets/blog-guide/blogger_step_blogid_oauth_1797151907641.jpg',
    imageAlt: 'Browser address bar highlighting numeric Blogger Blog ID and Google OAuth 2.0 blogger scope token',
    imageGuideNote:
      'Top half shows the browser URL bar: highlight and copy ONLY the numbers after /posts/ or blogID=. Bottom half shows the Blogger OAuth scope needed in the next step.',
    copyItems: [{ label: 'Blogger Dashboard', value: 'https://www.blogger.com' }],
  },
  {
    number: '04',
    method: 'Method C · Direct API Upload (2 of 3)',
    title: 'Get a Google OAuth Access Token (OAuth Playground)',
    summary:
      'Generate a temporary 1-hour Access Token using Google’s official OAuth 2.0 Playground so NovaBuilder has permission to post to your blog.',
    bullets: [
      'Open https://developers.google.com/oauthplayground in a new browser tab.',
      'Under "Step 1 · Select & authorize APIs" on the left, scroll down and expand Blogger API v3.',
      'Check the scope https://www.googleapis.com/auth/blogger (you can copy-paste it into the scope box too), then click the blue "Authorize APIs" button and sign in with your Blogger Gmail.',
      'Under "Step 2 · Exchange authorization code for tokens", click "Exchange authorization code for tokens".',
      'In Step 3 on the right, copy the entire "Access token" string (it always starts with ya29.a0...).',
    ],
    tip: 'If the token expires after 60 minutes, simply click "Exchange authorization code for tokens" or authorize again to get a fresh ya29.a0 token.',
    imageSrc: '/assets/blog-guide/blogger_detail_oauth_playground_1797152488368.jpg',
    imageAlt:
      'Google OAuth 2.0 Playground 3-step visual guide selecting Blogger API v3, exchanging code, and copying ya29.a0 Access token',
    imageGuideNote:
      'Follow the 3 numbered callouts left to right: (1) Expand Blogger API v3, check .../auth/blogger & click Authorize APIs → (2) Click Exchange authorization code for tokens → (3) Copy the ya29.a0 Access token.',
    copyItems: [
      { label: 'OAuth Playground URL', value: 'https://developers.google.com/oauthplayground' },
      { label: 'Blogger API Scope', value: 'https://www.googleapis.com/auth/blogger' },
    ],
    actionLink: {
      label: 'Get Google OAuth Access Token',
      href: 'https://developers.google.com/oauthplayground',
    },
  },
  {
    number: '05',
    method: 'Method C · Direct API Upload (3 of 3)',
    title: 'Paste Blog ID & Token, Choose Draft or Live, and Upload',
    summary:
      'Once you have your numeric Blog ID and ya29.a0 Access Token, enter them into NovaBuilder’s Upload to Blogger card to push your article.',
    bullets: [
      'Paste the numeric Blog ID from Step 03 into the "Blogger Blog ID" box above.',
      'Paste the ya29.a0... Access Token from Step 04 into the "Google OAuth Access Token" box.',
      'Select "Save as Blogger Draft" (safest—lets you inspect formatting in Blogger first) or "Publish Live on Blogger".',
      'Click Upload to Blogger. Within seconds you will see the green confirmation message with your Blogger post URL.',
    ],
    tip: 'Your Access Token stays strictly in memory for that single request and is never saved to cookies or server logs.',
    imageSrc: '/assets/blog-guide/blogger_detail_paste_upload_1797152487941.jpg',
    imageAlt:
      'Upload to Blogger form showing numbered inputs for Blog ID, OAuth Access Token, status selector, Upload button, and success message',
    imageGuideNote:
      'Follow arrows 1 to 4: (1) Paste Blog ID → (2) Paste ya29.a0... Token → (3) Pick Draft or Publish Live → (4) Click Upload to Blogger to see the green confirmation.',
  },
];

interface PublishGuideSectionProps {
  activePlatform: GuidePlatform;
  onPlatformChange: (platform: GuidePlatform) => void;
}

export function PublishGuideSection({ activePlatform, onPlatformChange }: PublishGuideSectionProps) {
  const [isOpen, setIsOpen] = useState(true);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [zoomedStep, setZoomedStep] = useState<GuideStep | null>(null);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);

  const steps = activePlatform === 'wordpress' ? WORDPRESS_STEPS : BLOGGER_STEPS;

  const handleCopySnippet = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedValue(value);
      setTimeout(() => setCopiedValue(null), 1600);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  return (
    <section
      aria-label="Step-by-step WordPress and Blogger publishing guide"
      className="rounded-2xl border border-white/[0.08] bg-[#130F28]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/[0.08]">
        <div className="flex items-center gap-3 min-w-0">
          <BookOpenCheck size={18} className="text-purple-300 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white">
              Step-by-Step Publishing Guide ({activePlatform === 'wordpress' ? 'WordPress' : 'Blogger'})
            </h3>
            <p className="text-xs text-gray-400">
              Visual walkthrough for beginners—follow either direct upload or 1-click XML/HTML import.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#0B0918] p-0.5">
            <button
              type="button"
              onClick={() => {
                onPlatformChange('wordpress');
                setIsOpen(true);
              }}
              style={{
                backgroundColor: activePlatform === 'wordpress' ? '#6D28D9' : 'transparent',
                color: activePlatform === 'wordpress' ? '#FFFFFF' : '#9CA3AF',
              }}
              className="rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              WordPress Guide
            </button>
            <button
              type="button"
              onClick={() => {
                onPlatformChange('blogger');
                setIsOpen(true);
              }}
              style={{
                backgroundColor: activePlatform === 'blogger' ? '#6D28D9' : 'transparent',
                color: activePlatform === 'blogger' ? '#FFFFFF' : '#9CA3AF',
              }}
              className="rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              Blogger Guide
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            style={{ backgroundColor: '#1A1630' }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-gray-200 hover:border-purple-400/45 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            <span>{isOpen ? 'Hide Guide' : 'Show Guide'}</span>
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="divide-y divide-white/[0.08]">
          {steps.map((step) => {
            const hasImageError = Boolean(failedImages[step.imageSrc]);

            return (
              <div
                key={`${activePlatform}-${step.number}`}
                className="p-5 grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-5 items-start"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs text-purple-300">
                    <span className="font-mono font-semibold tabular-nums">Step {step.number}</span>
                    <span aria-hidden="true" className="text-gray-500">
                      ·
                    </span>
                    <span className="text-gray-300">{step.method}</span>
                  </div>

                  <h4 className="text-base font-semibold text-white">{step.title}</h4>
                  <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">{step.summary}</p>

                  <ol className="space-y-2 pt-1">
                    {step.bullets.map((bullet, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 text-xs text-gray-200 leading-relaxed">
                        <span className="font-mono text-[11px] text-purple-300 tabular-nums pt-0.5 shrink-0">
                          {idx + 1}.
                        </span>
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ol>

                  {((step.copyItems && step.copyItems.length > 0) || step.actionLink) && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {step.actionLink && (
                        <a
                          href={step.actionLink.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ backgroundColor: '#1A1630' }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/40 px-2.5 py-1.5 text-[11px] font-medium text-purple-200 hover:border-purple-400/70 hover:text-white"
                        >
                          <span>{step.actionLink.label}</span>
                          <ExternalLink size={12} />
                        </a>
                      )}
                      {step.copyItems?.map((item) => (
                        <button
                          key={item.value}
                          type="button"
                          onClick={() => void handleCopySnippet(item.value)}
                          style={{ backgroundColor: '#1A1630' }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-[11px] text-purple-200 hover:border-purple-400/50 cursor-pointer"
                        >
                          {copiedValue === item.value ? (
                            <Check size={12} className="text-emerald-400" />
                          ) : (
                            <Copy size={12} />
                          )}
                          <span>
                            Copy {item.label}: <span className="font-mono text-gray-200">{item.value}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  <p className="text-[11px] text-gray-400 pt-1">
                    <span className="font-semibold text-gray-200">Tip:</span> {step.tip}
                  </p>
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setZoomedStep(step)}
                    style={{ backgroundColor: '#0B0918' }}
                    aria-label={`Enlarge ${step.title} screenshot`}
                    className="group relative block w-full overflow-hidden rounded-xl border border-white/[0.1] text-left cursor-pointer"
                  >
                    <div className="aspect-video w-full bg-[#17132D] overflow-hidden">
                      {!hasImageError ? (
                        <img
                          src={step.imageSrc}
                          alt={step.imageAlt}
                          referrerPolicy="no-referrer"
                          onError={() => setFailedImages((prev) => ({ ...prev, [step.imageSrc]: true }))}
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#23194B] to-[#120E28] p-4 text-center">
                          <ImageIcon size={20} className="text-purple-300" />
                          <span className="text-xs font-medium text-gray-200">{step.title}</span>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-white/[0.08] text-[11px] text-gray-300">
                      <span className="truncate">{step.title}</span>
                      <span className="inline-flex items-center gap-1 text-purple-300 shrink-0">
                        <Maximize2 size={11} />
                        <span>Zoom</span>
                      </span>
                    </div>
                  </button>
                  <p className="text-[11px] text-gray-400 leading-relaxed px-0.5">
                    <span className="font-medium text-gray-200">In this image:</span> {step.imageGuideNote}
                  </p>
                </div>
              </div>
            );
          })}

          <div className="px-5 py-4 bg-[#0F0C20]/70 space-y-1.5 text-xs text-gray-300">
            <div className="font-semibold text-white">Quick Troubleshooting</div>
            <p className="text-gray-400">
              <span className="text-gray-200">Cover images on external blogs:</span> Enter a public{' '}
              <span className="font-mono text-purple-300">https://</span> Cover Image URL in the left rail before
              exporting or uploading so WordPress and Blogger can display it remotely.
            </p>
            <p className="text-gray-400">
              <span className="text-gray-200">WordPress 401 or 404 error:</span> Confirm you generated an Application
              Password (not your main login password) and enabled non-Plain permalinks in WordPress Settings.
            </p>
            <p className="text-gray-400">
              <span className="text-gray-200">Blogger 401 or 403 error:</span> Ensure you selected the{' '}
              <span className="font-mono text-purple-300">https://www.googleapis.com/auth/blogger</span> scope and
              signed in with the exact Google account that owns your Blog ID.
            </p>
          </div>
        </div>
      )}

      {zoomedStep && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomedStep.title}
          onClick={() => setZoomedStep(null)}
          className="fixed inset-0 z-[260] flex items-center justify-center bg-black/85 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl overflow-hidden rounded-2xl border border-white/[0.15] bg-[#130F28] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
              <div className="text-sm font-semibold text-white truncate">
                Step {zoomedStep.number} · {zoomedStep.title}
              </div>
              <button
                type="button"
                aria-label="Close image preview"
                onClick={() => setZoomedStep(null)}
                style={{ backgroundColor: '#1A1630' }}
                className="rounded-lg border border-white/[0.1] p-1.5 text-gray-300 hover:text-white cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="bg-[#0B0918] p-3 space-y-2.5">
              <img
                src={zoomedStep.imageSrc}
                alt={zoomedStep.imageAlt}
                referrerPolicy="no-referrer"
                className="w-full max-h-[70vh] object-contain rounded-lg"
              />
              <p className="text-xs text-gray-300 px-1">{zoomedStep.imageGuideNote}</p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
