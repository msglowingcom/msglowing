import { useState } from 'react';
import { ArrowUpRight, Play } from 'lucide-react';
import { TikTokIcon } from '../BrandIcons';
import {
  extractTikTokHandle,
  extractTikTokVideoId,
  getTikTokEmbedUrl,
  normalizeTikTokVideoList,
  sanitizeTikTokUrl,
} from '../../utils/tiktok';

interface TikTokShowcaseSectionProps {
  shopName: string;
  tiktokUrl?: string;
  tiktokVideos?: string[];
}

export function TikTokShowcaseSection({
  shopName,
  tiktokUrl,
  tiktokVideos,
}: TikTokShowcaseSectionProps) {
  const [playingIds, setPlayingIds] = useState<Record<string, boolean>>({});

  const profileUrl = sanitizeTikTokUrl(tiktokUrl || '');
  const handle = extractTikTokHandle(profileUrl) || '@msglowing07';
  const videos = normalizeTikTokVideoList(tiktokVideos);

  if (!profileUrl && videos.length === 0) return null;

  return (
    <section
      id="tiktok"
      className="border-t border-[#e5dfd3] bg-[#faf8f5]"
      aria-labelledby="tiktok-showcase-heading"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
        {videos.length === 0 ? (
          <div className="rounded-2xl bg-gradient-to-br from-[#171513] via-[#121110] to-[#0d0c0b] border border-[#c9a24b]/35 px-6 sm:px-10 py-10 sm:py-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2.5 max-w-xl">
              <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#d4b263]">
                <TikTokIcon className="w-3.5 h-3.5" />
                <span>As Seen on TikTok</span>
              </p>
              <h2
                id="tiktok-showcase-heading"
                className="font-display text-3xl sm:text-4xl font-medium text-white leading-[1.1] text-balance"
              >
                See our latest arrivals up close on TikTok.
              </h2>
              <p className="text-sm text-neutral-300/85 leading-relaxed">
                Real-light bag videos, strap fittings, colour comparisons, and daily packing clips on{' '}
                <span className="font-medium text-white">{handle}</span>.
              </p>
            </div>
            {profileUrl && (
              <a
                href={profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl bg-[#d4b263] text-[#121110] hover:bg-[#e0c178] transition-colors text-sm font-semibold whitespace-nowrap shrink-0"
              >
                <TikTokIcon className="w-4 h-4 shrink-0" />
                <span>Follow {handle}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </a>
            )}
          </div>
        ) : (
          <div className="space-y-8 sm:space-y-10">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-2">
                <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#9a7420]">
                  <TikTokIcon className="w-3.5 h-3.5" />
                  <span>{handle} on TikTok</span>
                </p>
                <h2
                  id="tiktok-showcase-heading"
                  className="font-display text-3xl sm:text-4xl lg:text-5xl font-medium text-[#121110] leading-[1.08] text-balance"
                >
                  Seen in real light
                </h2>
              </div>
              {profileUrl && (
                <a
                  href={profileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-[#121110] bg-white text-[#121110] hover:bg-[#121110] hover:text-white transition-colors text-xs font-semibold tracking-wide whitespace-nowrap w-fit"
                >
                  <TikTokIcon className="w-3.5 h-3.5" />
                  <span>Follow {handle}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {videos.map((url, idx) => {
                const videoId = extractTikTokVideoId(url);
                const embedUrl = videoId ? getTikTokEmbedUrl(videoId) : '';
                const isPlaying = Boolean(videoId && playingIds[videoId]);

                return (
                  <article
                    key={url}
                    className="group relative rounded-2xl overflow-hidden border border-[#e3dacb] bg-[#121110] shadow-sm flex flex-col"
                  >
                    <div className="relative w-full aspect-[9/14] sm:aspect-[9/13] bg-gradient-to-b from-[#1e1b18] via-[#141210] to-[#0b0a09]">
                      {isPlaying && embedUrl ? (
                        <iframe
                          src={embedUrl}
                          title={`${shopName} TikTok video ${idx + 1}`}
                          allow="encrypted-media; fullscreen"
                          loading="lazy"
                          className="absolute inset-0 w-full h-full border-0 bg-[#121110]"
                        />
                      ) : videoId ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPlayingIds((prev) => ({
                              ...prev,
                              [videoId]: true,
                            }))
                          }
                          aria-label={`Play ${shopName} TikTok video ${idx + 1}`}
                          className="absolute inset-0 w-full h-full flex flex-col items-center justify-between p-6 text-center cursor-pointer"
                        >
                          <div className="w-full flex items-center justify-between text-[11px] text-neutral-300">
                            <span className="inline-flex items-center gap-1.5 font-medium text-neutral-100">
                              <TikTokIcon className="w-3.5 h-3.5 text-[#d4b263]" />
                              <span>{handle}</span>
                            </span>
                            <span className="font-mono text-neutral-400 tabular-nums">
                              0{idx + 1}
                            </span>
                          </div>

                          <div className="space-y-4">
                            <span className="w-16 h-16 rounded-full bg-[#d4b263] text-[#121110] group-hover:scale-105 group-hover:bg-[#e5c77e] transition-all flex items-center justify-center mx-auto shadow-xl shadow-black/40">
                              <Play className="w-7 h-7 fill-current ml-0.5" />
                            </span>
                            <div className="space-y-1">
                              <p className="font-display text-2xl text-white">
                                Tap to Play Video
                              </p>
                              <p className="text-xs text-neutral-400">
                                {shopName} Showcase Clip #{idx + 1}
                              </p>
                            </div>
                          </div>

                          <span className="text-[11px] uppercase tracking-[0.18em] text-[#d4b263]/90">
                            Loads only when tapped
                          </span>
                        </button>
                      ) : (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="absolute inset-0 w-full h-full flex flex-col items-center justify-between p-6 text-center"
                        >
                          <div className="w-full flex items-center justify-between text-[11px] text-neutral-300">
                            <span className="inline-flex items-center gap-1.5 font-medium text-neutral-100">
                              <TikTokIcon className="w-3.5 h-3.5 text-[#d4b263]" />
                              <span>{handle}</span>
                            </span>
                            <ArrowUpRight className="w-4 h-4 text-[#d4b263]" />
                          </div>

                          <div className="space-y-4">
                            <span className="w-16 h-16 rounded-full border border-[#d4b263]/60 bg-white/[0.06] text-[#d4b263] group-hover:bg-[#d4b263] group-hover:text-[#121110] transition-all flex items-center justify-center mx-auto">
                              <Play className="w-7 h-7 fill-current ml-0.5" />
                            </span>
                            <div className="space-y-1">
                              <p className="font-display text-2xl text-white">
                                Watch on TikTok
                              </p>
                              <p className="text-xs text-neutral-400">
                                {shopName} Featured Video #{idx + 1}
                              </p>
                            </div>
                          </div>

                          <span className="text-[11px] uppercase tracking-[0.18em] text-[#d4b263]/90">
                            Opens TikTok app
                          </span>
                        </a>
                      )}
                    </div>

                    <div className="px-4 py-3 bg-[#171513] border-t border-white/10 flex items-center justify-between gap-2 text-xs">
                      <span className="text-neutral-300 truncate">
                        Video #{idx + 1} · {shopName}
                      </span>
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#d4b263] hover:text-[#ebd08a] font-medium whitespace-nowrap shrink-0"
                      >
                        <span>TikTok</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
