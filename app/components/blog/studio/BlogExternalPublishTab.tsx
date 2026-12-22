import {
  Calendar,
  Check,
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
  const bloggerTokenInputRef = useRef<HTMLInputElement | null>(null);

  const hasManualToken = Boolean(bloggerToken.trim());
  const isBloggerAuthReady = bloggerOAuthConnected || hasManualToken;
  const isOAuthAppReady = bloggerOAuthConfigured || hasManualToken;
  const isTargetBlogReady = Boolean(bloggerBlogId.trim());
  const trimmedClientIdInput = bloggerClientIdInput.trim();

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
          Your custom uploaded cover image embeds cleanly into NovaBuilder Blog Sites and HTML exports. For WordPress
          and Blogger external publishing, switch Cover Image URL in the left rail to a public https:// image URL if you
          want it embedded remotely.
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
                Import instantly with a Blogger Atom XML file, copy HTML into Blogger editor, or push via Blogger API
                v3.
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
            <div
              aria-label="Blogger publishing readiness"
              className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl border border-white/[0.08] bg-[#0B0918]/75 p-2.5"
            >
              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#130F28]/70 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-gray-200">1. OAuth App</p>
                  <p className="text-[10px] text-gray-400 truncate">
                    {bloggerOAuthConfigured
                      ? bloggerOAuthUsingCustomCredentials
                        ? 'Custom app saved'
                        : 'Server credentials active'
                      : hasManualToken
                        ? 'Using manual token'
                        : 'Client ID & Secret needed'}
                  </p>
                </div>
                {isOAuthAppReady ? (
                  <Check size={14} className="text-emerald-400 shrink-0" />
                ) : (
                  <button
                    type="button"
                    onClick={() => setBloggerOAuthSetupOpen(true)}
                    style={{ backgroundColor: '#1A1630' }}
                    className="rounded border border-purple-400/35 px-2 py-0.5 text-[10px] font-semibold text-purple-200 hover:bg-purple-600/20 shrink-0 cursor-pointer"
                  >
                    Set up
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#130F28]/70 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-gray-200">2. Google Sign-In</p>
                  <p className="text-[10px] text-gray-400 truncate">
                    {bloggerOAuthConnected
                      ? bloggerHasRefreshToken
                        ? 'Signed in · Auto-refresh'
                        : 'Signed in'
                      : hasManualToken
                        ? 'Access token entered'
                        : onlyApiKeyEntered
                          ? 'API key is read-only'
                          : 'Sign in or paste token'}
                  </p>
                </div>
                {isBloggerAuthReady ? (
                  <Check size={14} className="text-emerald-400 shrink-0" />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (bloggerOAuthConfigured) {
                        onConnectBloggerOAuth();
                      } else {
                        setBloggerOAuthSetupOpen(true);
                      }
                    }}
                    style={{ backgroundColor: '#1A1630' }}
                    className="rounded border border-purple-400/35 px-2 py-0.5 text-[10px] font-semibold text-purple-200 hover:bg-purple-600/20 shrink-0 cursor-pointer"
                  >
                    {bloggerOAuthConfigured ? 'Sign in' : 'Configure'}
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#130F28]/70 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-gray-200">3. Target Blog</p>
                  <p className="text-[10px] text-gray-400 truncate">
                    {isTargetBlogReady ? bloggerBlogName || `ID ${bloggerBlogId.trim()}` : 'Select or find Blog ID'}
                  </p>
                </div>
                {isTargetBlogReady ? (
                  <Check size={14} className="text-emerald-400 shrink-0" />
                ) : (
                  <span className="text-[10px] font-medium text-amber-300 shrink-0">Pending</span>
                )}
              </div>
            </div>

            {bloggerOAuthSessionExpired && !bloggerOAuthConnected && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-[11px] text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <span>Your previous Google Blogger session expired or was revoked. Reconnect to load your blogs.</span>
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
              <p className="text-xs font-medium text-gray-200">
                Direct Blogger API v3 Posting Credentials &amp; Options
              </p>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setBloggerOAuthSetupOpen(!bloggerOAuthSetupOpen)}
                  style={{ backgroundColor: '#1A1630' }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] px-2.5 py-1 text-[11px] font-medium text-gray-200 hover:border-purple-400/45 hover:text-white cursor-pointer"
                >
                  <KeyRound size={11} />
                  <span>{bloggerOAuthSetupOpen ? 'Hide OAuth Setup' : 'OAuth App Setup'}</span>
                </button>

                {bloggerOAuthConnected ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-emerald-300">
                      Google Blogger Connected
                      {bloggerHasRefreshToken ? ' · Auto-Refresh Active' : ''}
                    </span>
                    {onRefreshBloggerOAuthStatus && (
                      <button
                        type="button"
                        disabled={bloggerOAuthBusy}
                        onClick={onRefreshBloggerOAuthStatus}
                        style={{ backgroundColor: '#1A1630' }}
                        className="inline-flex items-center gap-1 rounded-md border border-white/[0.12] px-2 py-1 text-[11px] text-gray-200 hover:border-purple-400/45 hover:text-white disabled:opacity-60 cursor-pointer"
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
                      className="rounded-md border border-white/[0.12] px-2 py-1 text-[11px] text-gray-300 hover:border-rose-400/40 hover:text-rose-200 cursor-pointer"
                    >
                      Disconnect
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={bloggerOAuthBusy}
                    onClick={onConnectBloggerOAuth}
                    style={{ backgroundColor: '#1A1630' }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/40 px-2.5 py-1 text-[11px] font-semibold text-purple-200 hover:bg-purple-600/20 disabled:opacity-60 cursor-pointer"
                  >
                    {bloggerOAuthBusy ? <Loader2 size={11} className="animate-spin" /> : <Link2 size={11} />}
                    <span>{bloggerOAuthConfigured ? 'Connect Google Blogger' : 'Connect Google Blogger (OAuth)'}</span>
                  </button>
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
                      Save your Google Cloud Web Application Client ID &amp; Secret once (stored server-side in a secure
                      HttpOnly session; never saved in browser storage).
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

                <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-gray-300 bg-[#0B0918]/70 rounded-lg border border-white/[0.06] p-2.5">
                  <li>1. Enable Blogger API v3 and add yourself under Test Users if in Testing mode.</li>
                  <li>2. Create a Web application OAuth Client and add the Authorized Redirect URI below.</li>
                  <li>3. Paste Client ID &amp; Secret below, then click Save &amp; Connect Google Blogger.</li>
                </ol>

                <div>
                  <label
                    htmlFor="blogger-oauth-redirect-uri"
                    className="block text-[11px] font-medium text-gray-300 mb-1"
                  >
                    Authorized Redirect URI (paste into Google Cloud Console)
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

                <div className="flex flex-wrap items-center justify-between gap-2">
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/35 px-3 py-1.5 text-[11px] font-semibold text-purple-100 hover:bg-purple-600/20 disabled:opacity-60 cursor-pointer"
                    >
                      <KeyRound size={11} />
                      <span>{bloggerOAuthConfigBusy ? 'Saving...' : 'Save OAuth Credentials'}</span>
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

                  <span className="text-[11px] text-gray-400">
                    Or skip setup and paste a 1-hour Access Token below.
                  </span>
                </div>
              </div>
            )}

            {bloggerOAuthConnected && bloggerOAuthBlogs.length > 0 && (
              <div>
                <label htmlFor="blogger-site-select" className="block text-xs font-medium text-gray-300 mb-1">
                  Select &amp; Save Your Blogger Site
                </label>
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
              </div>
            )}

            {bloggerOAuthConnected && bloggerOAuthBlogs.length === 0 && (
              <div className="rounded-lg border border-white/[0.08] bg-[#0B0918] px-3 py-2 text-[11px] text-gray-300">
                Signed in to Google, but no Blogger sites were returned for this account yet. Create a blog at{' '}
                <a
                  href="https://www.blogger.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-purple-300 hover:text-purple-200 underline"
                >
                  blogger.com
                </a>{' '}
                and click Refresh Blogs, or enter your Blog ID manually below.
              </div>
            )}

            <div className="space-y-3">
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
                  onChange={(e) => setBloggerBlogId(e.target.value)}
                  placeholder="e.g. 239995328102"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none font-mono"
                />
              </div>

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

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="blogger-token" className="block text-xs font-medium text-gray-300">
                    Google OAuth Access Token {bloggerOAuthConnected ? '(optional — using OAuth)' : ''}
                  </label>
                  <a
                    href="https://developers.google.com/oauthplayground"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-purple-300 hover:text-purple-200 underline-offset-2 hover:underline whitespace-nowrap shrink-0"
                  >
                    <span>Get Google OAuth Access Token</span>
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
                  Google Blogger API Key (Console Credentials)
                </label>
                <input
                  id="blogger-api-key"
                  type="password"
                  autoComplete="off"
                  value={bloggerApiKey}
                  onChange={(e) => setBloggerApiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none font-mono"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  saveBloggerSitePrefs({
                    blogId: bloggerBlogId,
                    blogName: bloggerBlogName,
                    blogUrl: bloggerLookupUrl.trim() || undefined,
                  });
                  toast.success('Blogger site selection saved (tokens stay in session memory only).');
                }}
                style={{ backgroundColor: '#1A1630' }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-purple-400/40 px-3 py-2 text-xs font-semibold text-purple-200 hover:bg-purple-600/20 cursor-pointer"
              >
                Save Site Selection
              </button>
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

            {bloggerIncludeCover && isUploadedCover && (
              <p className="text-[11px] text-amber-300">
                Uploaded local cover images cannot be hotlinked on Blogger — switch to an https:// Cover URL in the left
                rail or uncheck Include Cover Image.
              </p>
            )}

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
                      Open OAuth App Setup
                    </button>
                  )}
                  {!bloggerOAuthConnected && !hasManualToken && (
                    <button
                      type="button"
                      onClick={() => bloggerTokenInputRef.current?.focus()}
                      style={{ backgroundColor: '#1A1630' }}
                      className="rounded border border-white/[0.15] px-2.5 py-1 text-[11px] font-medium text-gray-200 hover:border-purple-400/45 cursor-pointer"
                    >
                      Paste 1-Hour Access Token
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onDownloadBloggerXml}
                    style={{ backgroundColor: '#1A1630' }}
                    className="rounded border border-white/[0.15] px-2.5 py-1 text-[11px] font-medium text-gray-200 hover:border-purple-400/45 cursor-pointer"
                  >
                    Export .xml Instead
                  </button>
                </div>
              </div>
            )}

            {bloggerPublishedUrl && (
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/30 p-2.5 text-xs text-emerald-200 truncate">
                Uploaded to Blogger: {bloggerPublishedUrl}
              </div>
            )}

            <p className="text-[11px] text-gray-400">
              Quickest offline method: click <span className="text-gray-200">Download Blogger .xml</span> and import it
              under Blogger Settings → Manage blog → Import content.
            </p>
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
