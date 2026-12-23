import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  KeyRound,
  LayoutTemplate,
  Link2,
  Loader2,
  RefreshCw,
  Rocket,
  Search,
} from 'lucide-react';
import React, { Suspense, lazy, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import type { GuidePlatform } from '~/components/blog/PublishGuideSection';
import { saveBloggerSitePrefs, saveWordPressSitePrefs } from '~/lib/blog/blogDraftStore';
import { BLOGGER_LAYOUT_PRESETS, getBloggerLayoutPresetById } from '~/lib/blog/blogPostTemplates';
import type { BlogArticleDraft, BloggerLayoutId } from '~/types/blog';

const LazyPublishGuideSection = lazy(() =>
  import('~/components/blog/PublishGuideSection').then((mod) => ({ default: mod.PublishGuideSection })),
);

export interface BlogExternalPublishTabProps {
  activeDraft: BlogArticleDraft;
  isUploadedCover: boolean;
  copiedFormat: 'md' | 'html' | 'blogger-html' | null;
  onCopy: (format: 'md' | 'html' | 'blogger-html') => void;
  guidePlatform: GuidePlatform;
  setGuidePlatform: (platform: GuidePlatform) => void;
  guideSectionRef: React.RefObject<HTMLDivElement | null>;

  // WordPress
  wpSiteUrl: string;
  setWpSiteUrl: (val: string) => void;
  wpUsername: string;
  setWpUsername: (val: string) => void;
  wpAppPassword: string;
  setWpAppPassword: (val: string) => void;
  wpStatus: 'draft' | 'publish';
  setWpStatus: (val: 'draft' | 'publish') => void;
  wpBusy: boolean;
  wpError: string | null;
  wpPublishedLink: string | null;
  onDownloadWordPressXml: () => void;
  onPublishWordPress: () => void;

  // Blogger
  bloggerBlogId: string;
  setBloggerBlogId: (val: string) => void;
  bloggerBlogName: string;
  setBloggerBlogName: (val: string) => void;
  bloggerLookupUrl: string;
  setBloggerLookupUrl: (val: string) => void;
  bloggerToken: string;
  setBloggerToken: (val: string) => void;
  bloggerApiKey: string;
  setBloggerApiKey: (val: string) => void;
  bloggerLabelsInput: string;
  setBloggerLabelsInput: (val: string) => void;
  bloggerOAuthConfigured: boolean;
  bloggerOAuthUsingCustomCredentials: boolean;
  bloggerOAuthCallbackUrl: string;
  bloggerOAuthSetupOpen: boolean;
  setBloggerOAuthSetupOpen: (val: boolean) => void;
  bloggerClientIdInput: string;
  setBloggerClientIdInput: (val: string) => void;
  bloggerClientSecretInput: string;
  setBloggerClientSecretInput: (val: string) => void;
  bloggerOAuthConfigBusy: boolean;
  onSaveBloggerOAuthConfig: () => void;
  onSaveAndConnectBloggerOAuth?: () => void;
  onClearBloggerOAuthConfig: () => void;
  bloggerOAuthConnected: boolean;
  bloggerHasRefreshToken: boolean;
  bloggerOAuthSessionExpired?: boolean;
  bloggerHasServerApiKey?: boolean;
  bloggerOAuthBlogs: Array<{ id: string; name: string; url: string }>;
  bloggerOAuthBlogsError?: string | null;
  bloggerOAuthBusy: boolean;
  bloggerLookupBusy: boolean;
  bloggerPublishMode: 'draft' | 'publish' | 'schedule';
  setBloggerPublishMode: (val: 'draft' | 'publish' | 'schedule') => void;
  bloggerScheduledAt: string;
  setBloggerScheduledAt: (val: string) => void;
  bloggerIncludeCover: boolean;
  setBloggerIncludeCover: (val: boolean) => void;
  bloggerPostAction: 'create' | 'update';
  setBloggerPostAction: (val: 'create' | 'update') => void;
  bloggerBusy: boolean;
  bloggerError: string | null;
  bloggerPublishedUrl: string | null;
  onDownloadBloggerXml: () => void;
  onConnectBloggerOAuth: () => void;
  onRefreshBloggerOAuthStatus?: () => void;
  onDisconnectBloggerOAuth: () => void;
  onLookupBloggerByUrl: () => void;
  onPublishBlogger: () => void;
  onSelectBloggerLayout?: (layoutId: BloggerLayoutId) => void;
  onOpenTemplatesAndLayouts?: () => void;
}

export function BlogExternalPublishTab({
  activeDraft,
  isUploadedCover,
  copiedFormat,
  onCopy,
  guidePlatform,
  setGuidePlatform,
  guideSectionRef,
  wpSiteUrl,
  setWpSiteUrl,
  wpUsername,
  setWpUsername,
  wpAppPassword,
  setWpAppPassword,
  wpStatus,
  setWpStatus,
  wpBusy,
  wpError,
  wpPublishedLink,
  onDownloadWordPressXml,
  onPublishWordPress,
  bloggerBlogId,
  setBloggerBlogId,
  bloggerBlogName,
  setBloggerBlogName,
  bloggerLookupUrl,
  setBloggerLookupUrl,
  bloggerToken,
  setBloggerToken,
  bloggerApiKey,
  setBloggerApiKey,
  bloggerLabelsInput,
  setBloggerLabelsInput,
  bloggerOAuthConfigured,
  bloggerOAuthUsingCustomCredentials,
  bloggerOAuthCallbackUrl,
  bloggerOAuthSetupOpen,
  setBloggerOAuthSetupOpen,
  bloggerClientIdInput,
  setBloggerClientIdInput,
  bloggerClientSecretInput,
  setBloggerClientSecretInput,
  bloggerOAuthConfigBusy,
  onSaveBloggerOAuthConfig,
  onSaveAndConnectBloggerOAuth,
  onClearBloggerOAuthConfig,
  bloggerOAuthConnected,
  bloggerHasRefreshToken,
  bloggerOAuthSessionExpired = false,
  bloggerHasServerApiKey = false,
  bloggerOAuthBlogs,
  bloggerOAuthBlogsError = null,
  bloggerOAuthBusy,
  bloggerLookupBusy,
  bloggerPublishMode,
  setBloggerPublishMode,
  bloggerScheduledAt,
  setBloggerScheduledAt,
  bloggerIncludeCover,
  setBloggerIncludeCover,
  bloggerPostAction,
  setBloggerPostAction,
  bloggerBusy,
  bloggerError,
  bloggerPublishedUrl,
  onDownloadBloggerXml,
  onConnectBloggerOAuth,
  onRefreshBloggerOAuthStatus,
  onDisconnectBloggerOAuth,
  onLookupBloggerByUrl,
  onPublishBlogger,
  onSelectBloggerLayout,
  onOpenTemplatesAndLayouts,
}: BlogExternalPublishTabProps) {
  const [copiedRedirectUri, setCopiedRedirectUri] = useState(false);
  const [manualAuthOpen, setManualAuthOpen] = useState(false);
  const [showManualBlogId, setShowManualBlogId] = useState(false);
  const bloggerTokenInputRef = useRef<HTMLInputElement | null>(null);

  const hasManualToken = Boolean(bloggerToken.trim());
  const isBloggerAuthReady = bloggerOAuthConnected || hasManualToken;
  const isOAuthAppReady = bloggerOAuthConfigured || hasManualToken;
  const isTargetBlogReady = Boolean(bloggerBlogId.trim());
  const trimmedClientIdInput = bloggerClientIdInput.trim();
  const hasConnectedBlogs = bloggerOAuthConnected && bloggerOAuthBlogs.length > 0;
  const shouldShowManualBlogFields = !hasConnectedBlogs || showManualBlogId;
  const shouldShowManualAuthPanel = manualAuthOpen || hasManualToken || Boolean(bloggerApiKey.trim());

  const showClientIdFormatHint =
    Boolean(trimmedClientIdInput) && !trimmedClientIdInput.endsWith('.apps.googleusercontent.com');

  const onlyApiKeyEntered = !isBloggerAuthReady && (Boolean(bloggerApiKey.trim()) || bloggerHasServerApiKey);

  const resolvedCallbackUrl =
    bloggerOAuthCallbackUrl ||
    (typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/auth/blogger/callback`
      : 'http://localhost:3000/auth/blogger/callback');

  const handleCopyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(resolvedCallbackUrl);
      setCopiedRedirectUri(true);
      toast.success('Copied Blogger OAuth callback URL.');
      setTimeout(() => setCopiedRedirectUri(false), 1800);
    } catch {
      toast.error('Clipboard access is unavailable.');
    }
  };

  return (
    <div className="flex-1 overflow-y-auto modern-scrollbar p-5 space-y-6">
      {isUploadedCover && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 px-4 py-2.5 text-xs text-amber-200">
          Your custom uploaded cover image embeds cleanly into NovaBuilder Blog Sites and HTML exports. For external
          WordPress/Blogger uploads, switch Cover Image URL in the left rail to a public https:// link (or uncheck
          Include Cover Image below).
        </div>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="rounded-2xl border border-white/[0.08] bg-[#130F28] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Publish to WordPress</h3>
              <p className="text-xs text-gray-400 mt-0.5">
                Upload directly via WordPress REST API (Application Password) or download a WXR import file.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setGuidePlatform('wordpress');
                  guideSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                style={{ backgroundColor: 'transparent' }}
                className="text-xs text-purple-300 hover:text-purple-200 underline-offset-2 hover:underline whitespace-nowrap cursor-pointer"
              >
                Step Guide
              </button>
              <button
                type="button"
                onClick={onDownloadWordPressXml}
                style={{ backgroundColor: '#1A1630' }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-xs text-purple-200 hover:border-purple-400/45 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download size={13} />
                <span>WordPress .xml</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="wp-site-url" className="block text-xs font-medium text-gray-300 mb-1">
                WordPress Site URL
              </label>
              <input
                id="wp-site-url"
                type="url"
                value={wpSiteUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  setWpSiteUrl(val);
                  saveWordPressSitePrefs({ siteUrl: val, username: wpUsername });
                }}
                placeholder="https://yourwordpresssite.com"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="wp-username" className="block text-xs font-medium text-gray-300 mb-1">
                  WordPress Username
                </label>
                <input
                  id="wp-username"
                  type="text"
                  value={wpUsername}
                  onChange={(e) => {
                    const val = e.target.value;
                    setWpUsername(val);
                    saveWordPressSitePrefs({ siteUrl: wpSiteUrl, username: val });
                  }}
                  placeholder="admin"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="wp-app-password" className="block text-xs font-medium text-gray-300 mb-1">
                  Application Password
                </label>
                <input
                  id="wp-app-password"
                  type="password"
                  autoComplete="off"
                  value={wpAppPassword}
                  onChange={(e) => setWpAppPassword(e.target.value)}
                  placeholder="xxxx xxxx xxxx xxxx"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <select
                aria-label="WordPress publish status"
                value={wpStatus}
                onChange={(e) => setWpStatus(e.target.value === 'publish' ? 'publish' : 'draft')}
                className="rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-gray-100 focus:border-purple-500/60 focus:outline-none"
              >
                <option value="draft" className="bg-[#130F28] text-gray-100">
                  Save as WordPress Draft
                </option>
                <option value="publish" className="bg-[#130F28] text-gray-100">
                  Publish Live on WordPress
                </option>
              </select>

              <button
                type="button"
                disabled={wpBusy}
                onClick={onPublishWordPress}
                style={{ background: 'linear-gradient(90deg, #6D28D9 0%, #7C3AED 100%)' }}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {wpBusy ? <Loader2 size={13} className="animate-spin" /> : <Rocket size={13} />}
                <span>{wpBusy ? 'Uploading...' : 'Upload to WordPress'}</span>
              </button>
            </div>

            {wpError && (
              <p
                role="alert"
                className="rounded-lg border border-rose-500/35 bg-rose-950/30 p-2.5 text-xs text-rose-200"
              >
                {wpError}
              </p>
            )}

            {wpPublishedLink && (
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/30 p-2.5 text-xs text-emerald-200 flex items-center justify-between gap-2">
                <span className="truncate">Uploaded to WordPress: {wpPublishedLink}</span>
              </div>
            )}

            <p className="text-[11px] text-gray-400">
              No Application Password? Click <span className="text-gray-200">WordPress .xml</span> above and upload in
              WordPress Dashboard → Tools → Import → WordPress.
            </p>
          </div>
        </section>

        <section className="rounded-2xl border border-white/[0.08] bg-[#130F28] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Upload to Blogger</h3>
              <p className="text-xs text-gray-400 mt-0.5">
                Connect your Google account once to publish, schedule, or update posts—or export offline XML/HTML.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setGuidePlatform('blogger');
                guideSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              style={{ backgroundColor: 'transparent' }}
              className="text-xs text-purple-300 hover:text-purple-200 underline-offset-2 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Step Guide
            </button>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#0B0918]/75 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="blogger-post-layout-select" className="text-xs font-medium text-gray-200">
                Pre-Designed Post Layout
              </label>
              {onOpenTemplatesAndLayouts && (
                <button
                  type="button"
                  onClick={onOpenTemplatesAndLayouts}
                  style={{ backgroundColor: 'transparent' }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-purple-300 hover:text-purple-200 underline-offset-2 hover:underline whitespace-nowrap cursor-pointer"
                >
                  <LayoutTemplate size={12} />
                  <span>Browse Templates &amp; Live Preview</span>
                </button>
              )}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <select
                id="blogger-post-layout-select"
                aria-label="Blogger post layout"
                value={activeDraft.bloggerLayout || 'standard'}
                onChange={(e) => onSelectBloggerLayout?.(e.target.value as BloggerLayoutId)}
                className="flex-1 rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-1.5 text-xs text-white focus:border-purple-500/60 focus:outline-none"
              >
                {BLOGGER_LAYOUT_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id} className="bg-[#130F28] text-white">
                    {preset.name}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-gray-400 truncate sm:max-w-[52%]">
                {getBloggerLayoutPresetById(activeDraft.bloggerLayout).tagline}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onDownloadBloggerXml}
              style={{ backgroundColor: '#1A1630' }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/35 px-3 py-2 text-xs font-semibold text-purple-100 hover:bg-purple-600/30 whitespace-nowrap cursor-pointer"
            >
              <Download size={13} />
              <span>Download Blogger .xml</span>
            </button>

            <button
              type="button"
              onClick={() => onCopy('blogger-html')}
              style={{ backgroundColor: '#1A1630' }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-2 text-xs font-medium text-gray-200 hover:border-purple-400/45 whitespace-nowrap cursor-pointer"
            >
              {copiedFormat === 'blogger-html' ? (
                <Check size={13} className="text-emerald-400" />
              ) : (
                <FileCode2 size={13} />
              )}
              <span>Copy Blogger Post HTML</span>
            </button>
          </div>

          <div className="border-t border-white/[0.08] pt-3 space-y-3">
            {/* Compact Status & Single OAuth Action Bar */}
            <div
              aria-label="Blogger publishing readiness"
              className="grid grid-cols-3 gap-2 rounded-xl border border-white/[0.08] bg-[#0B0918]/75 p-2"
            >
              <div className="flex items-center justify-between gap-1.5 rounded-lg bg-[#130F28]/70 px-2.5 py-1.5">
                <span className="text-[11px] font-medium text-gray-200 truncate">1. OAuth App</span>
                {isOAuthAppReady ? (
                  <Check size={13} className="text-emerald-400 shrink-0" />
                ) : (
                  <span className="text-[10px] text-amber-300 shrink-0">Setup</span>
                )}
              </div>
              <div className="flex items-center justify-between gap-1.5 rounded-lg bg-[#130F28]/70 px-2.5 py-1.5">
                <span className="text-[11px] font-medium text-gray-200 truncate">2. Sign-In</span>
                {isBloggerAuthReady ? (
                  <Check size={13} className="text-emerald-400 shrink-0" />
                ) : (
                  <span className="text-[10px] text-amber-300 shrink-0">
                    {onlyApiKeyEntered ? 'Key only' : 'Needed'}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-1.5 rounded-lg bg-[#130F28]/70 px-2.5 py-1.5">
                <span className="text-[11px] font-medium text-gray-200 truncate">3. Target Blog</span>
                {isTargetBlogReady ? (
                  <Check size={13} className="text-emerald-400 shrink-0" />
                ) : (
                  <span className="text-[10px] text-amber-300 shrink-0">Select</span>
                )}
              </div>
            </div>

            {bloggerOAuthSessionExpired && !bloggerOAuthConnected && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-[11px] text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <span>Your previous Google Blogger session expired or was revoked.</span>
                <button
                  type="button"
                  disabled={bloggerOAuthBusy}
                  onClick={onConnectBloggerOAuth}
                  style={{ backgroundColor: '#1A1630' }}
                  className="rounded border border-amber-400/40 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/20 cursor-pointer"
                >
                  Reconnect
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-gray-200">
                  {bloggerOAuthConnected ? (
                    <span className="text-emerald-300 font-semibold">
                      Google Blogger Connected
                      {bloggerHasRefreshToken ? ' · Auto-Refresh Active' : ''}
                    </span>
                  ) : hasManualToken ? (
                    <span className="text-emerald-300 font-semibold">Using Manual Access Token</span>
                  ) : (
                    <span>Direct Blogger API v3 Connection</span>
                  )}
                </p>
                {!bloggerOAuthConnected && !hasManualToken && (
                  <p className="text-[11px] text-gray-400">
                    {bloggerOAuthConfigured
                      ? bloggerOAuthUsingCustomCredentials
                        ? 'Custom OAuth app saved on server.'
                        : 'Server OAuth credentials ready.'
                      : 'Configure your Google OAuth app once or use a 1-hour manual token.'}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {!bloggerOAuthConnected && (
                  <button
                    type="button"
                    disabled={bloggerOAuthBusy}
                    onClick={onConnectBloggerOAuth}
                    style={{ backgroundColor: '#1A1630' }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/45 px-2.5 py-1.5 text-[11px] font-semibold text-purple-200 hover:bg-purple-600/20 disabled:opacity-60 cursor-pointer"
                  >
                    {bloggerOAuthBusy ? <Loader2 size={11} className="animate-spin" /> : <Link2 size={11} />}
                    <span>{bloggerOAuthConfigured ? 'Connect Google Blogger' : 'Connect Google Blogger (OAuth)'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setBloggerOAuthSetupOpen(!bloggerOAuthSetupOpen)}
                  style={{ backgroundColor: '#1A1630' }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] px-2.5 py-1.5 text-[11px] font-medium text-gray-200 hover:border-purple-400/45 hover:text-white cursor-pointer"
                >
                  <KeyRound size={11} />
                  <span>{bloggerOAuthSetupOpen ? 'Hide Setup' : 'OAuth Setup'}</span>
                </button>

                {bloggerOAuthConnected && (
                  <>
                    {onRefreshBloggerOAuthStatus && (
                      <button
                        type="button"
                        disabled={bloggerOAuthBusy}
                        onClick={onRefreshBloggerOAuthStatus}
                        style={{ backgroundColor: '#1A1630' }}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] px-2.5 py-1.5 text-[11px] text-gray-200 hover:border-purple-400/45 hover:text-white disabled:opacity-60 cursor-pointer"
                      >
                        <RefreshCw size={10} className={bloggerOAuthBusy ? 'animate-spin' : ''} />
                        <span>Refresh Blogs</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={bloggerOAuthBusy}
                      onClick={onDisconnectBloggerOAuth}
                      style={{ backgroundColor: '#1A1630' }}
                      className="rounded-lg border border-white/[0.12] px-2.5 py-1.5 text-[11px] text-gray-300 hover:border-rose-400/40 hover:text-rose-200 cursor-pointer"
                    >
                      Disconnect
                    </button>
                  </>
                )}
              </div>
            </div>

            {bloggerOAuthSetupOpen && (
              <div
                aria-label="Google Blogger OAuth App Setup"
                className="rounded-xl border border-purple-400/30 bg-[#0F0C20] p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-purple-100">Google Cloud OAuth App Setup</p>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      Stored securely server-side via HttpOnly session (never written to browser storage).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <a
                      href="https://console.cloud.google.com/apis/library/blogger.googleapis.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-purple-300 hover:text-purple-200 underline-offset-2 hover:underline whitespace-nowrap"
                    >
                      <span>Enable Blogger API</span>
                      <ExternalLink size={10} />
                    </a>
                    <a
                      href="https://console.cloud.google.com/apis/credentials/consent"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-purple-300 hover:text-purple-200 underline-offset-2 hover:underline whitespace-nowrap"
                    >
                      <span>Consent Screen</span>
                      <ExternalLink size={10} />
                    </a>
                    <a
                      href="https://console.cloud.google.com/apis/credentials"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-purple-300 hover:text-purple-200 underline-offset-2 hover:underline whitespace-nowrap"
                    >
                      <span>Credentials</span>
                      <ExternalLink size={10} />
                    </a>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="blogger-oauth-redirect-uri"
                    className="block text-[11px] font-medium text-gray-300 mb-1"
                  >
                    Authorized Redirect URI (add in Google Cloud Console)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="blogger-oauth-redirect-uri"
                      type="text"
                      readOnly
                      value={resolvedCallbackUrl}
                      className="flex-1 rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 text-[11px] text-purple-200 font-mono focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyRedirectUri()}
                      style={{ backgroundColor: '#1A1630' }}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-[11px] font-medium text-gray-200 hover:border-purple-400/45 whitespace-nowrap cursor-pointer"
                    >
                      {copiedRedirectUri ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                      <span>{copiedRedirectUri ? 'Copied' : 'Copy URI'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="blogger-oauth-client-id"
                      className="block text-[11px] font-medium text-gray-300 mb-1"
                    >
                      Google OAuth Client ID
                    </label>
                    <input
                      id="blogger-oauth-client-id"
                      type="text"
                      autoComplete="off"
                      value={bloggerClientIdInput}
                      onChange={(e) => setBloggerClientIdInput(e.target.value)}
                      placeholder="123456-xxx.apps.googleusercontent.com"
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none font-mono"
                    />
                    {showClientIdFormatHint && (
                      <p className="mt-1 text-[10px] text-amber-300">
                        Google Web Client IDs usually end with .apps.googleusercontent.com.
                      </p>
                    )}
                  </div>
                  <div>
                    <label
                      htmlFor="blogger-oauth-client-secret"
                      className="block text-[11px] font-medium text-gray-300 mb-1"
                    >
                      Google OAuth Client Secret
                    </label>
                    <input
                      id="blogger-oauth-client-secret"
                      type="password"
                      autoComplete="off"
                      value={bloggerClientSecretInput}
                      onChange={(e) => setBloggerClientSecretInput(e.target.value)}
                      placeholder="GOCSPX-..."
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none font-mono"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={bloggerOAuthConfigBusy || bloggerOAuthBusy}
                    onClick={onSaveAndConnectBloggerOAuth || onSaveBloggerOAuthConfig}
                    style={{ background: 'linear-gradient(90deg, #6D28D9 0%, #7C3AED 100%)' }}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
                  >
                    {bloggerOAuthConfigBusy || bloggerOAuthBusy ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : (
                      <Link2 size={11} />
                    )}
                    <span>{bloggerOAuthConfigBusy ? 'Saving...' : 'Save & Connect Google Blogger'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={bloggerOAuthConfigBusy || bloggerOAuthBusy}
                    onClick={onSaveBloggerOAuthConfig}
                    style={{ backgroundColor: '#1A1630' }}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] px-2.5 py-1.5 text-[11px] font-medium text-gray-200 hover:border-purple-400/45 disabled:opacity-60 cursor-pointer"
                  >
                    <span>Save Only</span>
                  </button>

                  {bloggerOAuthUsingCustomCredentials && (
                    <button
                      type="button"
                      disabled={bloggerOAuthConfigBusy}
                      onClick={onClearBloggerOAuthConfig}
                      style={{ backgroundColor: '#1A1630' }}
                      className="rounded-lg border border-white/[0.12] px-2.5 py-1.5 text-[11px] text-gray-300 hover:border-rose-400/40 hover:text-rose-200 disabled:opacity-60 cursor-pointer"
                    >
                      Clear Saved Credentials
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Target Blog Selection (clean single flow) */}
            {hasConnectedBlogs && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="blogger-site-select" className="text-xs font-medium text-gray-300">
                    Your Blogger Site
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowManualBlogId((prev) => !prev)}
                    style={{ backgroundColor: 'transparent' }}
                    className="text-[11px] text-purple-300 hover:text-purple-200 underline-offset-2 hover:underline cursor-pointer"
                  >
                    {showManualBlogId ? 'Hide manual Blog ID' : 'Use a different Blog ID?'}
                  </button>
                </div>
                <select
                  id="blogger-site-select"
                  value={bloggerBlogId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const chosen = bloggerOAuthBlogs.find((b) => b.id === nextId);
                    setBloggerBlogId(nextId);
                    setBloggerBlogName(chosen?.name || '');
                    setBloggerLookupUrl(chosen?.url || '');
                    saveBloggerSitePrefs({
                      blogId: nextId,
                      blogName: chosen?.name,
                      blogUrl: chosen?.url,
                    });
                  }}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white focus:border-purple-500/60 focus:outline-none"
                >
                  {bloggerOAuthBlogs.map((blog) => (
                    <option key={blog.id} value={blog.id} className="bg-[#130F28] text-white">
                      {blog.name} ({blog.url || blog.id})
                    </option>
                  ))}
                </select>
                {bloggerBlogId.trim() && (
                  <p className="text-[10px] text-gray-400 font-mono">Selected Blog ID: {bloggerBlogId.trim()}</p>
                )}
              </div>
            )}

            {bloggerOAuthConnected && bloggerOAuthBlogsError && (
              <div
                role="alert"
                className="rounded-lg border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-[11px] text-amber-200"
              >
                Google signed in, but listing your blogs failed: {bloggerOAuthBlogsError}. Make sure{' '}
                <strong className="text-amber-100">Blogger API v3</strong> is enabled in your Google Cloud project, then
                click <strong className="text-amber-100">Refresh Blogs</strong>.
              </div>
            )}

            {bloggerOAuthConnected && !bloggerOAuthBlogsError && bloggerOAuthBlogs.length === 0 && (
              <div className="rounded-lg border border-white/[0.08] bg-[#0B0918] px-3 py-2 text-[11px] text-gray-300">
                Signed in to Google, but no Blogger sites were found for this account yet. Create a blog at{' '}
                <a
                  href="https://www.blogger.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-purple-300 hover:text-purple-200 underline"
                >
                  blogger.com
                </a>{' '}
                and click Refresh Blogs, or enter a Blog ID below.
              </div>
            )}

            {shouldShowManualBlogFields && (
              <div className="space-y-2.5">
                <div>
                  <label htmlFor="blogger-lookup-url" className="block text-xs font-medium text-gray-300 mb-1">
                    Find Site by Public Blog URL
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="blogger-lookup-url"
                      type="url"
                      value={bloggerLookupUrl}
                      onChange={(e) => setBloggerLookupUrl(e.target.value)}
                      placeholder="https://yourblog.blogspot.com"
                      className="flex-1 rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={bloggerLookupBusy}
                      onClick={onLookupBloggerByUrl}
                      style={{ backgroundColor: '#1A1630' }}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] px-3 py-2 text-xs font-medium text-purple-200 hover:border-purple-400/45 whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      {bloggerLookupBusy ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
                      <span>Find Blog ID</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="blogger-blog-id" className="block text-xs font-medium text-gray-300 mb-1">
                    Blogger Blog ID {bloggerBlogName ? `(${bloggerBlogName})` : '(auto-saved)'}
                  </label>
                  <input
                    id="blogger-blog-id"
                    type="text"
                    value={bloggerBlogId}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setBloggerBlogId(nextVal);
                      saveBloggerSitePrefs({
                        blogId: nextVal.trim(),
                        blogName: bloggerBlogName,
                        blogUrl: bloggerLookupUrl.trim() || undefined,
                      });
                    }}
                    placeholder="e.g. 239995328102"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none font-mono"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="blogger-labels-input" className="block text-xs font-medium text-gray-300 mb-1">
                Post Labels / Tags
              </label>
              <input
                id="blogger-labels-input"
                type="text"
                value={bloggerLabelsInput}
                onChange={(e) => setBloggerLabelsInput(e.target.value)}
                placeholder="Comma-separated labels (defaults to Category & Keywords)"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
              />
            </div>

            {/* Optional Collapsible Manual Token & Read-Only Lookup Key */}
            <div className="rounded-xl border border-white/[0.08] bg-[#0B0918]/60">
              <button
                type="button"
                onClick={() => setManualAuthOpen((prev) => !prev)}
                aria-expanded={shouldShowManualAuthPanel}
                style={{ backgroundColor: 'transparent' }}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] font-medium text-gray-300 hover:text-white cursor-pointer"
              >
                <span>Manual 1-Hour Token &amp; URL Lookup Key (Optional)</span>
                {shouldShowManualAuthPanel ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>

              {shouldShowManualAuthPanel && (
                <div className="border-t border-white/[0.06] px-3 py-3 space-y-3">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <label htmlFor="blogger-token" className="block text-xs font-medium text-gray-300">
                        Manual OAuth Access Token{' '}
                        {bloggerOAuthConnected ? '(optional override)' : '(expires in 1 hour)'}
                      </label>
                      <a
                        href="https://developers.google.com/oauthplayground"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-purple-300 hover:text-purple-200 underline-offset-2 hover:underline whitespace-nowrap shrink-0"
                      >
                        <span>OAuth Playground</span>
                        <ExternalLink size={11} />
                      </a>
                    </div>
                    <input
                      ref={bloggerTokenInputRef}
                      id="blogger-token"
                      type="password"
                      autoComplete="off"
                      value={bloggerToken}
                      onChange={(e) => setBloggerToken(e.target.value)}
                      placeholder="ya29.a0..."
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="blogger-api-key" className="block text-xs font-medium text-gray-300 mb-1">
                      Public Blog Lookup API Key (Read-Only)
                    </label>
                    <input
                      id="blogger-api-key"
                      type="password"
                      autoComplete="off"
                      value={bloggerApiKey}
                      onChange={(e) => setBloggerApiKey(e.target.value)}
                      placeholder="AIzaSy... (only for URL lookup & stats — cannot publish)"
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none font-mono"
                    />
                    <p className="mt-1 text-[10px] text-gray-400">
                      Only used for <span className="text-gray-200">Find Blog ID</span> or syncing stats without OAuth.
                      Tokens and keys stay strictly in session memory.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-gray-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bloggerIncludeCover}
                  onChange={(e) => setBloggerIncludeCover(e.target.checked)}
                  className="rounded border-white/20 bg-[#0B0918] text-purple-600 focus:ring-purple-500"
                />
                <span>Include Cover Image in Post</span>
              </label>

              {activeDraft.publishedToBlogger?.postId &&
                activeDraft.publishedToBlogger.blogId === bloggerBlogId.trim() && (
                  <select
                    aria-label="Blogger post action"
                    value={bloggerPostAction}
                    onChange={(e) => setBloggerPostAction(e.target.value === 'create' ? 'create' : 'update')}
                    className="rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 text-xs text-purple-200 focus:border-purple-500/60 focus:outline-none"
                  >
                    <option value="update" className="bg-[#130F28] text-white">
                      Update Existing Post (#{activeDraft.publishedToBlogger.postId.slice(-6)})
                    </option>
                    <option value="create" className="bg-[#130F28] text-white">
                      Create as New Post
                    </option>
                  </select>
                )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Blogger publish status"
                  value={bloggerPublishMode}
                  onChange={(e) => {
                    const next = e.target.value;
                    setBloggerPublishMode(next === 'publish' || next === 'schedule' ? next : 'draft');
                  }}
                  className="rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-gray-100 focus:border-purple-500/60 focus:outline-none"
                >
                  <option value="draft" className="bg-[#130F28] text-gray-100">
                    Save as Blogger Draft
                  </option>
                  <option value="publish" className="bg-[#130F28] text-gray-100">
                    Publish Live on Blogger
                  </option>
                  <option value="schedule" className="bg-[#130F28] text-gray-100">
                    Schedule Publish Date &amp; Time
                  </option>
                </select>

                {bloggerPublishMode === 'schedule' && (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5">
                    <Calendar size={12} className="text-purple-300 shrink-0" />
                    <input
                      type="datetime-local"
                      aria-label="Schedule publish date and time"
                      value={bloggerScheduledAt}
                      onChange={(e) => setBloggerScheduledAt(e.target.value)}
                      className="bg-transparent text-xs text-gray-100 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={bloggerBusy}
                onClick={onPublishBlogger}
                style={{ background: 'linear-gradient(90deg, #6D28D9 0%, #7C3AED 100%)' }}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {bloggerBusy ? <Loader2 size={13} className="animate-spin" /> : <Rocket size={13} />}
                <span>
                  {bloggerBusy
                    ? 'Uploading...'
                    : bloggerPostAction === 'update' && activeDraft.publishedToBlogger?.blogId === bloggerBlogId.trim()
                      ? 'Update on Blogger'
                      : 'Upload to Blogger'}
                </span>
              </button>
            </div>

            {bloggerError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/35 bg-rose-950/30 p-3 text-xs text-rose-200 space-y-2"
              >
                <p>{bloggerError}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {!bloggerOAuthSetupOpen && !bloggerOAuthConnected && (
                    <button
                      type="button"
                      onClick={() => setBloggerOAuthSetupOpen(true)}
                      style={{ backgroundColor: '#1A1630' }}
                      className="rounded border border-purple-400/40 px-2.5 py-1 text-[11px] font-medium text-purple-200 hover:bg-purple-600/20 cursor-pointer"
                    >
                      Open OAuth Setup
                    </button>
                  )}
                  {!bloggerOAuthConnected && !hasManualToken && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualAuthOpen(true);
                        window.setTimeout(() => bloggerTokenInputRef.current?.focus(), 0);
                      }}
                      style={{ backgroundColor: '#1A1630' }}
                      className="rounded border border-white/[0.15] px-2.5 py-1 text-[11px] font-medium text-gray-200 hover:border-purple-400/45 cursor-pointer"
                    >
                      Paste 1-Hour Access Token
                    </button>
                  )}
                </div>
              </div>
            )}

            {bloggerPublishedUrl && (
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/30 p-2.5 text-xs text-emerald-200 flex items-center justify-between gap-2">
                <span className="truncate">Uploaded to Blogger: {bloggerPublishedUrl}</span>
                {/^https?:\/\//i.test(bloggerPublishedUrl) && (
                  <a
                    href={bloggerPublishedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-emerald-100 hover:underline whitespace-nowrap shrink-0"
                  >
                    <span>Open</span>
                    <ExternalLink size={11} />
                  </a>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      <div ref={guideSectionRef}>
        <Suspense
          fallback={
            <div className="rounded-2xl border border-white/[0.08] bg-[#130F28] px-5 py-6 text-xs text-gray-400">
              Loading publishing guide…
            </div>
          }
        >
          <LazyPublishGuideSection activePlatform={guidePlatform} onPlatformChange={setGuidePlatform} />
        </Suspense>
      </div>
    </div>
  );
}

export default BlogExternalPublishTab;
